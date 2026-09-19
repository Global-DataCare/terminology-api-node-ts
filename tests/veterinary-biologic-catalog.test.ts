// Flow contract: a veterinary BFF queries one regional authority catalog by exact NCBI species, while product authorization, ATCvet class and target disease remain separate response fields.
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  VETERINARY_BIOLOGIC_PRODUCT_TEST_DATA,
  VeterinaryBiologicAuthorizationRegions,
  VeterinarySpeciesTaxonomy,
} from 'vet-data-utils-ts/veterinary-biologic-product';
import { VeterinaryBiologicCatalog, loadVeterinaryBiologicCatalogFile } from '../dist/veterinary-biologic-catalog.js';

test('returns regional products for one exact species without collapsing their codings', () => {
  const catalog = new VeterinaryBiologicCatalog(Object.values(VETERINARY_BIOLOGIC_PRODUCT_TEST_DATA));
  const result = catalog.search({
    region: VeterinaryBiologicAuthorizationRegions.Ca,
    speciesTaxonomyCode: VeterinarySpeciesTaxonomy.Dog.code,
    targetDisease: { system: 'http://snomed.info/sct', code: '14168008' },
    limit: 20,
  });

  assert.equal(result.meta.count, 1);
  assert.equal(result.data[0]?.type, 'veterinary-biologic-product');
  assert.deepEqual(result.data[0]?.attributes.authorization.identifiers, [
    { kind: 'cfia-ccvb-number', value: 'test-ca-ccvb-1' },
    { kind: 'usda-code', value: 'test-usda-code-1' },
  ]);
  assert.deepEqual(result.data[0]?.attributes.atcVetCodes, ['QI07AA90']);
  assert.deepEqual(result.data[0]?.attributes.targetDiseases, [
    { system: 'http://snomed.info/sct', code: '14168008', display: 'Rabies' },
  ]);
});

test('limits and deterministically orders regional catalog results', () => {
  const catalog = new VeterinaryBiologicCatalog([
    VETERINARY_BIOLOGIC_PRODUCT_TEST_DATA.caDogRabies,
    {
      ...VETERINARY_BIOLOGIC_PRODUCT_TEST_DATA.caDogRabies,
      productName: 'Another test product',
      authorization: {
        ...VETERINARY_BIOLOGIC_PRODUCT_TEST_DATA.caDogRabies.authorization,
        identifiers: [{ kind: 'cfia-ccvb-number', value: 'test-ca-ccvb-2' }],
      },
    },
  ]);
  const result = catalog.search({
    region: VeterinaryBiologicAuthorizationRegions.Ca,
    speciesTaxonomyCode: VeterinarySpeciesTaxonomy.Dog.code,
    limit: 1,
  });
  assert.equal(result.meta.count, 2);
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0]?.attributes.productName, 'Another test product');
});

test('loads normalized authority records from the deployment-owned catalog file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'veterinary-products-'));
  const file = join(directory, 'catalog.json');
  await writeFile(file, JSON.stringify({ data: Object.values(VETERINARY_BIOLOGIC_PRODUCT_TEST_DATA) }), 'utf8');
  const catalog = await loadVeterinaryBiologicCatalogFile(file);
  const result = catalog.search({
    region: VeterinaryBiologicAuthorizationRegions.EuEea,
    speciesTaxonomyCode: VeterinarySpeciesTaxonomy.Dog.code,
    limit: 20,
  });
  assert.equal(result.meta.count, 1);
  assert.equal(result.data[0]?.attributes.source, 'ema-upd');
});
