// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. A server-side caller supplies a bounded clinical phrase and allowed systems.
 * 2. UMLS returns source codes; reviewed local catalogs may replace their labels.
 * 3. The service groups candidates by canonical system in JSON:API resources.
 * 4. Code identity is never inferred or translated, and unresolved labels remain honest.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CandidateService } from '../src/candidate-service.ts';
import { CatalogCandidateSource } from '../src/catalog-candidate-source.ts';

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

test('reports the language asserted by an imported global fragment', async () => {
  const service = new CandidateService(new CatalogCandidateSource([{
    language: 'en-US',
    data: [{
      id: 'http://snomed.info/sct',
      attributes: { '386661006': 'Fever' },
      meta: { source: 'SNOMED_GPS', license: 'https://creativecommons.org/licenses/by/4.0/' },
    }],
  }]));

  const response = await service.search({
    text: 'fever', language: 'en', sources: ['SNOMED_GPS'], limit: 10,
  });
  assert.equal(response.data[0]?.meta.language, 'en');
  assert.deepEqual(response.data[0]?.meta.sources, ['SNOMED_GPS']);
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

test('resolves an exact code to local text and international English display without guessing', () => {
  const service = new CandidateService({ search: async () => [] }, [{
    language: 'es',
    data: [{
      id: 'http://www.whocc.no/atcvet',
      attributes: { QI07AA90: 'Vacuna antirrabica' },
      meta: { source: 'ATCVET', license: 'reviewed-test-catalog' },
    }],
  }, {
    language: 'en',
    data: [{
      id: 'http://www.whocc.no/atcvet',
      attributes: { QI07AA90: 'Rabies vaccine' },
      meta: { source: 'ATCVET', license: 'reviewed-test-catalog' },
    }],
  }]);

  assert.deepEqual(service.lookup({
    system: 'http://www.whocc.no/atcvet',
    code: 'QI07AA90',
    language: 'es-ES',
  }), {
    system: 'http://www.whocc.no/atcvet',
    code: 'QI07AA90',
    text: 'Vacuna antirrabica',
    display: 'Rabies vaccine',
    textLanguage: 'es',
    displayLanguage: 'en',
  });
  assert.equal(service.lookup({
    system: 'http://www.whocc.no/atcvet',
    code: 'UNKNOWN',
    language: 'es',
  }), undefined);
});
