/**
 * Flow contract:
 * 1. A server-side caller supplies a bounded clinical phrase and allowed systems.
 * 2. UMLS returns source codes; reviewed local catalogs may replace their labels.
 * 3. The service groups candidates by canonical system in JSON:API resources.
 * 4. Code identity is never inferred or translated, and unresolved labels remain honest.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CandidateService } from '../src/candidate-service.ts';

test('groups UMLS candidates in JSON:API resources and applies reviewed translations', async () => {
  const service = new CandidateService({
    search: async () => [
      { source: 'LNC', system: 'http://loinc.org', code: '8310-5', display: 'Body temperature' },
      { source: 'SNOMEDCT_US', system: 'http://snomed.info/sct', code: '386661006', display: 'Fever' },
    ],
  }, [{
    language: 'es',
    data: [{
      id: 'http://loinc.org',
      attributes: { '8310-5': 'Temperatura corporal' },
    }],
  }]);

  const response = await service.search({
    text: 'fiebre',
    language: 'es-ES',
    systems: ['http://loinc.org', 'http://snomed.info/sct'],
    limit: 10,
  });

  assert.deepEqual(response, {
    jsonapi: { version: '1.1' },
    data: [{
      type: 'terminology-system',
      id: 'http://loinc.org',
      attributes: { '8310-5': 'Temperatura corporal' },
      meta: { language: 'es', sources: ['LNC'] },
    }, {
      type: 'terminology-system',
      id: 'http://snomed.info/sct',
      attributes: { '386661006': 'Fever' },
      meta: { language: 'und', sources: ['SNOMEDCT_US'] },
    }],
    meta: { count: 2, language: 'es-ES' },
  });
});

test('deduplicates system and code while preserving the first UMLS ranking', async () => {
  const service = new CandidateService({
    search: async () => [
      { source: 'SNOMEDCT_US', system: 'http://snomed.info/sct', code: '386661006', display: 'Fever' },
      { source: 'SCTSPA', system: 'http://snomed.info/sct', code: '386661006', display: 'Fiebre' },
    ],
  });

  const response = await service.search({ text: 'fever', language: 'en', limit: 10 });
  assert.deepEqual(response.data[0]?.attributes, { '386661006': 'Fever' });
  assert.deepEqual(response.data[0]?.meta.sources, ['SNOMEDCT_US', 'SCTSPA']);
  assert.equal(response.meta.count, 1);
});
