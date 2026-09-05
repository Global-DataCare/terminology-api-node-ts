// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. One governed request may span private imported fragments and hosted UMLS sources.
 * 2. Each adapter receives the same exact source allowlist and cannot broaden it.
 * 3. Results preserve source identity so equal SNOMED URIs do not erase license scope.
 * 4. The composite performs no automatic clinical selection or persistence.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CompositeCandidateSource } from '../src/composite-candidate-source.ts';

test('combines catalog and UMLS candidates without losing source scope', async () => {
  const inputSeen: unknown[] = [];
  const source = new CompositeCandidateSource([{
    search: async (input) => {
      inputSeen.push(input);
      return [{ source: 'SNOMED_GPS', system: 'http://snomed.info/sct', code: '386661006', display: 'Fever' }];
    },
  }, {
    search: async (input) => {
      inputSeen.push(input);
      return [{ source: 'ICD10', system: 'http://hl7.org/fhir/sid/icd-10', code: 'R50.9', display: 'Fever' }];
    },
  }]);
  const input = { text: 'fever', language: 'en', sources: ['SNOMED_GPS', 'ICD10'], limit: 10 } as const;

  const candidates = await source.search(input);
  assert.equal(inputSeen.length, 2);
  assert.deepEqual(candidates.map(({ source: candidateSource }) => candidateSource), ['SNOMED_GPS', 'ICD10']);
});
