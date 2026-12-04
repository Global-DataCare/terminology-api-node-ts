// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. A server-side caller supplies a bounded clinical phrase and allowed systems.
 * 2. UMLS returns source codes; reviewed local catalogs may replace their labels.
 * 3. The service groups candidates by canonical system in JSON:API resources.
 * 4. Code identity is never inferred or translated, and unresolved labels remain honest.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CandidateService } from '../dist/candidate-service.js';
import { CatalogCandidateSource } from '../src/catalog-candidate-source.ts';
import { IpsValueSets } from '../dist/ips-value-sets.js';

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

test('resolves an exact code to local text and international English display without guessing', async () => {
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

  assert.deepEqual(await service.lookup({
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
  assert.equal(await service.lookup({
    system: 'http://www.whocc.no/atcvet',
    code: 'UNKNOWN',
    language: 'es',
  }), undefined);
});

test('uses an exact upstream only after the reviewed local catalog misses', async () => {
  let upstreamCalls = 0;
  const service = new CandidateService({ search: async () => [] }, [{
    language: 'en',
    data: [{
      id: 'https://www.ncbi.nlm.nih.gov/taxonomy',
      attributes: { 9615: 'Canis lupus familiaris' },
      meta: { source: 'NCBI_TAXONOMY', license: 'configured-source' },
    }],
  }], undefined, {
    lookup: async (input) => {
      upstreamCalls += 1;
      return { system: input.system, code: input.code, display: 'Felis catus', displayLanguage: 'en' };
    },
  });

  assert.equal((await service.lookup({
    system: 'https://www.ncbi.nlm.nih.gov/taxonomy', code: '9615', language: 'en',
  }))?.display, 'Canis lupus familiaris');
  assert.equal(upstreamCalls, 0);
  assert.equal((await service.lookup({
    system: 'https://www.ncbi.nlm.nih.gov/taxonomy', code: '9685', language: 'es',
  }))?.display, 'Felis catus');
  assert.equal(upstreamCalls, 1);
});

test('never labels localized candidate text as canonical English display', async () => {
  let exactCalls = 0;
  const service = new CandidateService({
    search: async () => [{
      source: 'ICD10', system: 'http://hl7.org/fhir/sid/icd-10', code: 'J45', display: 'Asma', language: 'es',
    }],
  }, [{
    language: 'es',
    data: [{
      id: 'http://hl7.org/fhir/sid/icd-10', attributes: { J45: 'Asma' },
      meta: { source: 'ICD10', license: 'official-test-catalog' },
    }],
  }], undefined, {
    lookup: async (input) => {
      exactCalls += 1;
      return {
        system: input.system, code: input.code,
        display: 'Asthma', displayLanguage: 'en',
      };
    },
  });

  const response = await service.search({
    text: 'asma', language: 'es', claim: 'Condition.code', sources: ['ICD10'],
  });
  assert.equal(exactCalls, 1);
  assert.deepEqual(response.data[0]?.meta.labels?.J45, {
    text: 'Asma', textLanguage: 'es', display: 'Asthma', displayLanguage: 'en',
  });
});

test('routes a bound IPS field only to its ValueSet source and never falls back to unconstrained UMLS', async () => {
  let unconstrainedCalls = 0;
  let boundSearchCalls = 0;
  const service = new CandidateService({
    search: async () => {
      unconstrainedCalls += 1;
      return [{ source: 'SNOMED_CT', system: 'http://snomed.info/sct', code: '386661006', display: 'Fever' }];
    },
  }, [], {
    search: async () => {
      boundSearchCalls += 1;
      return [{
        source: 'SNOMED_IPS', system: 'http://snomed.info/sct', code: '39579001', display: 'Anaphylaxis',
        terminologyVersion: 'http://snomed.info/sct/999991001000101/version/20240701',
      }];
    },
    lookup: async () => undefined,
  });

  const response = await service.search({
    text: 'ana', language: 'en', limit: 10, valueSet: IpsValueSets.AllergyReaction,
  });

  assert.equal(unconstrainedCalls, 0);
  assert.equal(boundSearchCalls, 1);
  assert.deepEqual(response.data[0]?.attributes, { '39579001': 'Anaphylaxis' });
  assert.deepEqual(response.meta.terminologyVersions, {
    'http://snomed.info/sct': 'http://snomed.info/sct/999991001000101/version/20240701',
  });
});

test('falls back to a catalog label and reports its language when the English label is absent', async () => {
  const input = { text: 'asma', language: 'es-ES', claim: 'Condition.code', sources: ['ICD10'] };
  const source = {
    search: async () => [
      { source: 'ICD10', system: 'http://hl7.org/fhir/sid/icd-10', code: 'J45', display: 'Asma', language: 'es' },
      { source: 'ICD10', system: 'http://hl7.org/fhir/sid/icd-10', code: 'J46', display: 'Status asthmaticus', language: 'en' },
    ],
  };
  const service = new CandidateService(source, [], undefined, {
    lookup: async ({ code, system }) => code === 'J45'
      ? { system, code, text: 'Asma', textLanguage: 'es' }
      : { system, code, display: 'Status asthmaticus', displayLanguage: 'en' },
  });

  const [group] = (await service.search(input)).data;
  assert.deepEqual(group.attributes, { J45: 'Asma', J46: 'Status asthmaticus' });
  assert.deepEqual(group.meta.labels, {
    J45: { text: 'Asma', textLanguage: 'es', display: 'Asma', displayLanguage: 'es' },
    J46: { text: 'Status asthmaticus', textLanguage: 'en', display: 'Status asthmaticus', displayLanguage: 'en' },
  });
});

test('looks in English when a governed query matches only the English catalog', async () => {
  const source = new CatalogCandidateSource([{
    language: 'en',
    data: [{
      id: 'http://hl7.org/fhir/sid/icd-10',
      attributes: { J45: 'Asthma' },
      meta: { source: 'ICD10', license: 'official-test-catalog' },
    }],
  }]);
  const response = await new CandidateService(source).search({
    text: 'asthma', language: 'es', claim: 'Condition.code', sources: ['ICD10'],
  });
  assert.deepEqual(response.data[0]?.meta.labels?.J45, {
    text: 'Asthma', textLanguage: 'en', display: 'Asthma', displayLanguage: 'en',
  });
});
