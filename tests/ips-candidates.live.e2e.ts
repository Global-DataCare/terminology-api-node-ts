// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * Complete live E2E journey:
 * 1. Read the canonical IPS all-sections fixture and select its exact Body weight
 *    LOINC coding and Essential hypertension SNOMED CT coding.
 * 2. Start the real terminology HTTP server with a server-only UMLS API key and
 *    a distinct portal-to-service bearer token.
 * 3. Submit each fixture display as text through the authenticated HTTP endpoint,
 *    constrained respectively to LOINC and ICD-10.
 * 4. Cross the live NLM UMLS boundary and receive JSON:API resources containing
 *    LOINC 29463-7, ICD-10 I10, WHO ATC and SNOMED veterinary candidates.
 * Authorization invariant: neither the UMLS key nor an unauthenticated request
 * can cross the public terminology boundary.
 * Persistence invariant: neither queries nor candidate documents are persisted;
 * this read-only journey changes no IPS, catalog or terminology source data.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CandidateService } from '../dist/candidate-service.js';
import { createTerminologyServer } from '../dist/http-api.js';
import { UmlsClient } from '../dist/umls-client.js';

type Coding = { system?: string; code?: string; display?: string };

function collectCodings(value: unknown, output: Coding[] = []): Coding[] {
  if (Array.isArray(value)) value.forEach((item) => collectCodings(item, output));
  else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.system === 'string' && typeof record.code === 'string') output.push(record as Coding);
    Object.values(record).forEach((item) => collectCodings(item, output));
  }
  return output;
}

test('live: IPS text yields usable LOINC and ICD-10 candidates through UMLS', async (t) => {
  const apiKey = process.env.UMLS_API_KEY?.trim();
  const fixturePath = process.env.IPS_ALL_SECTIONS_FIXTURE?.trim();
  assert(apiKey, 'UMLS_API_KEY is required; a skipped live boundary is not passing evidence');
  assert(fixturePath, 'IPS_ALL_SECTIONS_FIXTURE is required; the canonical fixture must be explicit');
  const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
  const codings = collectCodings(fixture);
  const weight = codings.find(({ system, code }) => system === 'http://loinc.org' && code === '29463-7');
  const hypertension = codings.find(({ system, code }) => system === 'http://snomed.info/sct' && code === '59621000');
  assert.equal(weight?.display, 'Body weight');
  assert.equal(hypertension?.display, 'Essential hypertension');

  const server = createTerminologyServer({
    serviceToken: 'live-portal-token',
    candidateService: new CandidateService(new UmlsClient({ apiKey })),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const endpoint = `http://127.0.0.1:${address.port}/v1/terminology/candidates`;

  const cases = [
    { text: weight.display, system: 'http://loinc.org', source: 'LNC', resourceType: 'Observation', field: 'Observation.code', expected: '29463-7' },
    { text: hypertension.display, system: 'http://hl7.org/fhir/sid/icd-10', source: 'ICD10', resourceType: 'Condition', field: 'Condition.code', expected: 'I10' },
  ];
  for (const candidateCase of cases) {
    const query = new URLSearchParams({
      fhirVersion: 'R4',
      text: candidateCase.text!, language: 'en', sector: 'health-care', jurisdiction: 'CA-BC',
      resourceType: candidateCase.resourceType, field: candidateCase.field, source: candidateCase.source, limit: '50',
    });
    const response = await fetch(`${endpoint}?${query}`, {
      headers: { authorization: 'Bearer live-portal-token' },
    });
    assert.equal(response.status, 200);
    const serialized = await response.text();
    assert(!serialized.includes(apiKey));
    const document = JSON.parse(serialized);
    const resource = document.data.find(({ id }: { id: string }) => id === candidateCase.system);
    assert(resource, `Missing ${candidateCase.system} resource`);
    assert.equal(typeof resource.attributes[candidateCase.expected], 'string');
  }

  for (const candidateCase of [{
    text: 'penicillin', sector: 'health-care', resourceType: 'AllergyIntolerance',
    field: 'AllergyIntolerance.code', source: 'ATC', system: 'http://www.whocc.no/atc',
  }, {
    text: 'canine distemper', sector: 'animal-care', resourceType: 'Condition',
    field: 'Condition.code', source: 'SNOMEDCT_VET', system: 'http://snomed.info/sct',
  }]) {
    const query = new URLSearchParams({
      fhirVersion: 'R4',
      text: candidateCase.text, language: 'en', sector: candidateCase.sector, jurisdiction: 'CA-BC',
      resourceType: candidateCase.resourceType, field: candidateCase.field, source: candidateCase.source, limit: '50',
    });
    const response = await fetch(`${endpoint}?${query}`, { headers: { authorization: 'Bearer live-portal-token' } });
    assert.equal(response.status, 200);
    const document = await response.json();
    const resource = document.data.find(({ id }: { id: string }) => id === candidateCase.system);
    assert(resource, `Missing ${candidateCase.source} live resource`);
    assert.equal(resource.meta.sources.includes(candidateCase.source), true);
    assert.equal(Object.keys(resource.attributes).length > 0, true);
  }
});
