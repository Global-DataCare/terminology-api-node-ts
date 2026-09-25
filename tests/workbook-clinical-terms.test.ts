// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. A DataConv workbook row contributes de-identified clinical text and governed FHIR field context.
 * 2. The terminology service may return one or several acceptable candidates across allowed systems.
 * 3. Ambiguous inputs retain every candidate for model ranking and later human selection.
 * 4. Expected displays are English because confirmed DataConv search claims use code-display, not local free text.
 * 5. A fixture may reject a known irrelevant candidate without inventing an unverified replacement code.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

type FixtureCase = Readonly<{
  id: string;
  text: string;
  sector: 'animal-care' | 'health-care';
  resourceType: string;
  field: string;
  codingSystem?: string;
  specialty?: string;
  ambiguityExpected: boolean;
  acceptableCandidates: readonly Readonly<{ system: string; code: string; display: string }>[];
  forbiddenCandidateDisplays?: readonly string[];
}>;

test('workbook fixture preserves one-or-many governed candidate expectations', async () => {
  const file = new URL('./fixtures/workbook-clinical-terms.en.json', import.meta.url);
  const document = JSON.parse(await readFile(file, 'utf8')) as { data: readonly FixtureCase[] };

  assert.ok(document.data.length >= 8);
  for (const item of document.data) {
    assert.ok(item.id && item.text && item.resourceType && item.field);
    assert.equal(item.field, `${item.resourceType}.code`);
    assert.ok(item.acceptableCandidates.length >= 1 || (item.forbiddenCandidateDisplays?.length ?? 0) >= 1);
    if (item.acceptableCandidates.length) {
      assert.equal(item.ambiguityExpected, item.acceptableCandidates.length > 1);
    }
    if (item.codingSystem) assert.match(item.codingSystem, /^https?:\/\//);
    if (item.specialty) assert.match(item.specialty, /^[\x20-\x7E]+$/);
    for (const candidate of item.acceptableCandidates) {
      assert.match(candidate.system, /^https?:\/\//);
      assert.ok(candidate.code.trim());
      assert.match(candidate.display, /^[\x20-\x7E]+$/);
    }
  }

  const otitis = document.data.find(({ id }) => id === 'veterinary-otitis-unspecified');
  assert.ok(otitis);
  assert.equal(otitis.ambiguityExpected, true);
  assert.deepEqual(
    otitis.acceptableCandidates.map(({ display }) => display),
    ['Otitis media', 'Otitis externa'],
  );

  const fracture = document.data.find(({ id }) => id === 'veterinary-sesamoid-fracture');
  assert.ok(fracture);
  assert.equal(fracture.codingSystem, 'http://snomed.info/sct');
  assert.equal(fracture.specialty, 'veterinary orthopedics');
  assert.deepEqual(fracture.forbiddenCandidateDisplays, ['Otitis externa']);
});
