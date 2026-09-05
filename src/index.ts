import { CandidateService } from './candidate-service.js';
import { CatalogCandidateSource } from './catalog-candidate-source.js';
import { loadCatalogDirectory } from './catalog-store.js';
import { CompositeCandidateSource } from './composite-candidate-source.js';
import { createTerminologyServer } from './http-api.js';
import { UmlsClient } from './umls-client.js';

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
const server = createTerminologyServer({
  candidateService: new CandidateService(candidateSource, catalogs),
  ...(process.env.TERMINOLOGY_SERVICE_TOKEN
    ? { serviceToken: process.env.TERMINOLOGY_SERVICE_TOKEN }
    : {}),
});
const port = Number(process.env.PORT ?? 8080);
server.listen(port, '0.0.0.0');
