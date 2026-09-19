import { CandidateService } from './candidate-service.js';
import { CatalogCandidateSource } from './catalog-candidate-source.js';
import { loadCatalogDirectory } from './catalog-store.js';
import { CompositeCandidateSource } from './composite-candidate-source.js';
import { createTerminologyServer } from './http-api.js';
import { EncryptedFileReviewedMappingStore } from './reviewed-mapping-store.js';
import { UmlsClient } from './umls-client.js';
import { SnomedFhirClient } from './snomed-fhir-client.js';
import { parseSnomedEditionVersions } from './snomed-edition-config.js';
import { loadVeterinaryBiologicCatalogFile } from './veterinary-biologic-catalog.js';

const apiKey = process.env.UMLS_API_KEY?.trim();
if (!apiKey) throw new Error('UMLS_API_KEY is required');
if (process.env.NODE_ENV === 'production' && !process.env.TERMINOLOGY_SERVICE_TOKEN?.trim()) {
  throw new Error('TERMINOLOGY_SERVICE_TOKEN is required in production');
}
const catalogDirectory = process.env.TERMINOLOGY_CATALOG_DIR?.trim() ?? './catalogs';
const catalogs = await loadCatalogDirectory(catalogDirectory);
const source = new UmlsClient({
  apiKey,
  ...(process.env.UMLS_BASE_URL ? { baseUrl: process.env.UMLS_BASE_URL } : {}),
});
const candidateSource = new CompositeCandidateSource([
  new CatalogCandidateSource(catalogs),
  source,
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
const reviewedMappings = reviewedMappingKey
  ? await EncryptedFileReviewedMappingStore.open({
      file: process.env.REVIEWED_MAPPING_FILE?.trim() || `${catalogDirectory}/reviewed-mappings.jsonl`,
      encryptionKey: Buffer.from(reviewedMappingKey, 'base64'),
    })
  : undefined;
const veterinaryBiologicCatalogFile = process.env.VETERINARY_BIOLOGIC_CATALOG_FILE?.trim();
const veterinaryBiologicCatalog = veterinaryBiologicCatalogFile
  ? await loadVeterinaryBiologicCatalogFile(veterinaryBiologicCatalogFile)
  : undefined;
const server = createTerminologyServer({
  candidateService: new CandidateService(candidateSource, catalogs, snomedValueSets),
  ...(reviewedMappings ? { reviewedMappings } : {}),
  ...(veterinaryBiologicCatalog ? { veterinaryBiologicCatalog } : {}),
  ...(process.env.TERMINOLOGY_SERVICE_TOKEN
    ? { serviceToken: process.env.TERMINOLOGY_SERVICE_TOKEN }
    : {}),
});
const port = Number(process.env.PORT ?? 8080);
server.listen(port, '0.0.0.0');
