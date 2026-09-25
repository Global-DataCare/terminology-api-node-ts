// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. Load de-identified clinical phrases sampled from the imported workbook.
 * 2. Use the normalized English lookup phrase selected for code-display search.
 * 3. Cross the real UMLS boundary and retain every acceptable one-or-many candidate.
 * 4. Never expose the UMLS credential and never auto-select a clinical code.
 * 5. Reject known irrelevant candidates even when UMLS returns them for a nearby search.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { UmlsClient } from '../dist/umls-client.js';

test('live: workbook phrases resolve every expected SNOMED candidate', async () => {
  const apiKey = process.env.UMLS_API_KEY?.trim();
  assert(apiKey, 'UMLS_API_KEY is required; a skipped live boundary is not passing evidence');
  const fixture = JSON.parse(await readFile(new URL('./fixtures/workbook-clinical-terms.en.json', import.meta.url), 'utf8')) as {
    data: readonly Readonly<{
      id: string;
      lookupTextEnglish: string;
      codingSystem?: string;
      specialty?: string;
      acceptableCandidates: readonly Readonly<{ system: string; code: string }>[];
      forbiddenCandidateDisplays?: readonly string[];
    }>[];
  };
  const client = new UmlsClient({ apiKey });

  for (const item of fixture.data) {
    const candidates = await client.search({
      text: item.lookupTextEnglish,
      language: 'en',
      systems: [item.codingSystem ?? 'http://snomed.info/sct'],
      ...(item.codingSystem ? { system: item.codingSystem } : {}),
      ...(item.specialty ? { specialty: item.specialty } : {}),
      semanticGroup: 'Disorders',
      sources: ['SNOMEDCT_US'],
      limit: 50,
    });
    const identities = new Set(candidates.map(({ system, code }) => `${system}|${code}`));
    for (const expected of item.acceptableCandidates) {
      assert.equal(identities.has(`${expected.system}|${expected.code}`), true, `${item.id} did not resolve ${expected.code}`);
    }
    const displays = candidates.map(({ display }) => display.toLowerCase());
    for (const forbidden of item.forbiddenCandidateDisplays ?? []) {
      assert.equal(
        displays.some((display) => display.includes(forbidden.toLowerCase())),
        false,
        `${item.id} returned forbidden candidate ${forbidden}`,
      );
    }
    if (item.id === 'veterinary-sesamoid-fracture') {
      assert.ok(candidates.length > 0, 'the real UMLS boundary returned no relevant sesamoid-fracture candidate');
      assert.ok(
        candidates.every(({ display }) => /sesamoid|fractur/i.test(display)),
        'the real UMLS boundary returned an unrelated sesamoid-fracture candidate',
      );
    }
  }
});
