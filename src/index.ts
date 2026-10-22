import { CandidateService } from './candidate-service.js';
import { CatalogCandidateSource } from './catalog-candidate-source.js';
import { loadCatalogDirectory } from './catalog-store.js';
import { CompositeCandidateSource } from './composite-candidate-source.js';
import { createTerminologyServer } from './http-api.js';
import { EncryptedFileReviewedMappingStore } from './reviewed-mapping-store.js';
import { UmlsClient } from './umls-client.js';
import { SnomedFhirClient } from './snomed-fhir-client.js';
import { parseSnomedEditionVersions } from './snomed-edition-config.js';
import { NcbiTaxonomyClient } from './ncbi-taxonomy-client.js';
import { buildTerminologySnapshotDistribution } from './snapshot-distribution.js';
import { AtcVetSpeciesCandidateSource } from './atcvet-species-candidate-source.js';
import {
  createTerminologyBearerAuthenticator,
  parseStaticServiceTokens,
  parseTrustedOidcProviders,
} from './oidc-bearer-auth.js';
import { parseTerminologyRuntimeConfig } from './runtime-config.js';

const runtimeConfig = parseTerminologyRuntimeConfig(process.env);
const trustedOidcProviders = parseTrustedOidcProviders(process.env.TERMINOLOGY_TRUSTED_OIDC_PROVIDERS_JSON);
const staticServiceTokens = parseStaticServiceTokens(process.env.TERMINOLOGY_STATIC_SERVICE_TOKENS_JSON);
if (process.env.NODE_ENV === 'production'
  && !process.env.TERMINOLOGY_SERVICE_TOKEN?.trim()
  && !staticServiceTokens.length
  && !trustedOidcProviders.length) {
  throw new Error('a static service token or TERMINOLOGY_TRUSTED_OIDC_PROVIDERS_JSON is required in production');
}
const catalogDirectory = process.env.TERMINOLOGY_CATALOG_DIR?.trim() ?? './catalogs';
const catalogs = await loadCatalogDirectory(catalogDirectory);
const snapshotPublicBaseUrl = process.env.TERMINOLOGY_PUBLIC_BASE_URL?.trim();
const snapshotProfile = snapshotPublicBaseUrl ? {
  sector: requiredSnapshotSetting('TERMINOLOGY_SNAPSHOT_SECTOR'),
  jurisdiction: requiredSnapshotSetting('TERMINOLOGY_SNAPSHOT_JURISDICTION'),
  release: requiredSnapshotSetting('TERMINOLOGY_SNAPSHOT_RELEASE'),
} : undefined;
const snapshotDistribution = snapshotProfile ? buildTerminologySnapshotDistribution({
  catalogs,
  ...snapshotProfile,
  fhirVersion: 'R4',
  generatedAt: new Date().toISOString(),
  downloadUrl: new URL('/v1/terminology/snapshot', snapshotPublicBaseUrl).toString(),
}) : undefined;
const candidateSource = new CompositeCandidateSource([
  new AtcVetSpeciesCandidateSource(),
  new CatalogCandidateSource(catalogs),
  ...(runtimeConfig.umlsEnabled ? [new UmlsClient({
    apiKey: runtimeConfig.umlsApiKey!,
    ...(process.env.UMLS_BASE_URL ? { baseUrl: process.env.UMLS_BASE_URL } : {}),
  })] : []),
]);
const snomedFhirBaseUrl = process.env.SNOMED_FHIR_BASE_URL?.trim();
const snomedValueSets = snomedFhirBaseUrl
  ? new SnomedFhirClient({
      baseUrl: snomedFhirBaseUrl,
      ...(process.env.SNOMED_FHIR_AUTHORIZATION?.trim()
        ? { authorization: process.env.SNOMED_FHIR_AUTHORIZATION.trim() }
        : {}),
      editionVersions: parseSnomedEditionVersions(process.env.SNOMED_EDITION_VERSIONS_JSON),
    })
  : undefined;
const reviewedMappingKey = process.env.REVIEWED_MAPPING_ENCRYPTION_KEY_BASE64?.trim();
const ncbiEmail = process.env.NCBI_EUTILS_EMAIL?.trim();
const ncbiTaxonomy = ncbiEmail
  ? new NcbiTaxonomyClient({
      email: ncbiEmail,
      tool: process.env.NCBI_EUTILS_TOOL?.trim() || 'globaldatacare-terminology',
      ...(process.env.NCBI_EUTILS_API_KEY?.trim() ? { apiKey: process.env.NCBI_EUTILS_API_KEY.trim() } : {}),
      ...(process.env.NCBI_EUTILS_BASE_URL?.trim() ? { baseUrl: process.env.NCBI_EUTILS_BASE_URL.trim() } : {}),
    })
  : undefined;
const reviewedMappings = reviewedMappingKey
  ? await EncryptedFileReviewedMappingStore.open({
      file: process.env.REVIEWED_MAPPING_FILE?.trim() || `${catalogDirectory}/reviewed-mappings.jsonl`,
      encryptionKey: Buffer.from(reviewedMappingKey, 'base64'),
    })
  : undefined;
const server = createTerminologyServer({
  candidateService: new CandidateService(candidateSource, catalogs, snomedValueSets, ncbiTaxonomy),
  ...(snapshotDistribution ? { snapshotDistribution } : {}),
  ...(reviewedMappings ? { reviewedMappings } : {}),
  ...((process.env.TERMINOLOGY_SERVICE_TOKEN?.trim() || staticServiceTokens.length || trustedOidcProviders.length)
    ? {
        bearerAuthenticator: createTerminologyBearerAuthenticator({
          ...(process.env.TERMINOLOGY_SERVICE_TOKEN?.trim()
            ? { serviceToken: process.env.TERMINOLOGY_SERVICE_TOKEN.trim() }
            : {}),
          staticServiceTokens,
          trustedOidcProviders,
        }),
      }
    : {}),
});
const port = Number(process.env.PORT ?? 8080);
server.listen(port, '0.0.0.0');

function requiredSnapshotSetting(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required when TERMINOLOGY_PUBLIC_BASE_URL is configured`);
  return value;
}
