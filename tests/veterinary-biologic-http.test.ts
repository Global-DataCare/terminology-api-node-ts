// Flow contract: an authenticated BFF lists regional veterinary products by exact NCBI species; broad labels fail and the API never substitutes ATCvet for the authority identifier or target disease.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import {
  VETERINARY_BIOLOGIC_PRODUCT_TEST_DATA,
  VeterinaryBiologicAuthorizationRegions,
  VeterinarySpeciesTaxonomy,
} from 'vet-data-utils-ts/veterinary-biologic-product';
import { createTerminologyServer } from '../dist/http-api.js';
import { VeterinaryBiologicCatalog } from '../dist/veterinary-biologic-catalog.js';

test('serves the governed regional product catalog through the authenticated terminology API', async (t) => {
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: { search: async () => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: 'en' } }) },
    veterinaryBiologicCatalog: new VeterinaryBiologicCatalog(Object.values(VETERINARY_BIOLOGIC_PRODUCT_TEST_DATA)),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const query = new URLSearchParams({
    region: VeterinaryBiologicAuthorizationRegions.Ca,
    species: VeterinarySpeciesTaxonomy.Dog.code,
    targetDiseaseSystem: 'http://snomed.info/sct',
    targetDiseaseCode: '14168008',
    limit: '20',
  });

  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/veterinary-products?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  });
  assert.equal(response.status, 200);
  const document = await response.json() as { data: Array<{ attributes: Record<string, unknown> }> };
  assert.equal(document.data.length, 1);
  assert.deepEqual(document.data[0]?.attributes.authorization, VETERINARY_BIOLOGIC_PRODUCT_TEST_DATA.caDogRabies.authorization);
  assert.deepEqual(document.data[0]?.attributes.targetDiseases, VETERINARY_BIOLOGIC_PRODUCT_TEST_DATA.caDogRabies.targetDiseases);

  const broad = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/veterinary-products?region=CA&species=dog`, {
    headers: { authorization: 'Bearer portal-secret' },
  });
  assert.equal(broad.status, 400);
});
