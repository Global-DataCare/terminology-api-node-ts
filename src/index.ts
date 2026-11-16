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
import { Pool } from 'pg';
import { PostgresTerminologyStore } from './postgres-terminology-store.js';
import { PersistingCandidateSource } from './persisting-candidate-source.js';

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
const gpsConceptIds = new Set(catalogs.flatMap((catalog) => catalog.data.flatMap((resource) => {
  const source = resource.meta?.source ?? catalog.meta?.source;
  const lifecycle = resource.meta?.lifecycleStatus ?? catalog.meta?.lifecycleStatus;
  return source === 'SNOMED_GPS' && lifecycle !== 'inactive' ? Object.keys(resource.attributes) : [];
})));
const gpsVersions = new Set(catalogs.flatMap(catalog => catalog.data.flatMap(resource => {
  const source = resource.meta?.source ?? catalog.meta?.source;
  const lifecycle = resource.meta?.lifecycleStatus ?? catalog.meta?.lifecycleStatus;
  const version = resource.meta?.versionId ?? catalog.meta?.versionId ?? catalog.version;
  return source === 'SNOMED_GPS' && lifecycle !== 'inactive' && typeof version === 'string' && version.trim()
    ? [version.trim()] : [];
})));
if (gpsConceptIds.size && gpsVersions.size !== 1) throw new Error('GPS membership requires one pinned release');
const databaseUrl = process.env.TERMINOLOGY_DATABASE_URL?.trim();
const databasePool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 10 }) : undefined;
const postgresStore = databasePool ? new PostgresTerminologyStore(databasePool) : undefined;
if (postgresStore) {
  await postgresStore.migrate();
  const synchronized = await postgresStore.syncCatalogs(catalogs);
  process.stdout.write(`${JSON.stringify({ event: 'terminology_catalogs_synchronized', ...synchronized })}\n`);
}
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
const umls = runtimeConfig.umlsEnabled ? new UmlsClient({
  apiKey: runtimeConfig.umlsApiKey!,
  ...(process.env.UMLS_BASE_URL ? { baseUrl: process.env.UMLS_BASE_URL } : {}),
  ...(gpsConceptIds.size ? { sourceScopeCodeFilters: { SNOMED_GPS: gpsConceptIds } } : {}),
  ...(gpsVersions.size ? { sourceScopeVersions: { SNOMED_GPS: [...gpsVersions][0]! } } : {}),
}) : undefined;
const candidateSource = new CompositeCandidateSource([
  new AtcVetSpeciesCandidateSource(),
  postgresStore ?? new CatalogCandidateSource(catalogs),
  ...(umls ? [postgresStore
    ? new PersistingCandidateSource(umls, async (candidates) => {
        await postgresStore.upsertCandidates(candidates, 'UMLS');
      })
    : umls] : []),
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
  candidateService: new CandidateService(candidateSource, postgresStore ? [] : catalogs, snomedValueSets, {
    lookup: async (input) => {
      const stored = await postgresStore?.lookup(input);
      if (stored?.text && stored.display) return stored;
      const resolved = await ncbiTaxonomy?.lookup(input) ?? await umls?.lookup(input);
      if (resolved && postgresStore) await postgresStore.upsertExactLabels(resolved, 'online-exact-lookup');
      if (!stored) return resolved;
      if (!resolved) return stored;
      return {
        ...resolved,
        ...stored,
        ...(stored.text ? { text: stored.text, textLanguage: stored.textLanguage } : {}),
        ...(stored.display ? { display: stored.display, displayLanguage: stored.displayLanguage } : {}),
      };
    },
  }),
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

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => void databasePool?.end().finally(() => process.exit(0)));
  });
}

function requiredSnapshotSetting(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required when TERMINOLOGY_PUBLIC_BASE_URL is configured`);
  return value;
}
