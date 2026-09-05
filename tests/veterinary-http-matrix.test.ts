// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. A portal resolves field capabilities for every veterinary FHIR creation form.
 * 2. It may request one or several returned sources, using the default for an individual flow.
 * 3. The API recomputes policy from sector and jurisdiction and rejects privilege expansion.
 * 4. Countries outside SNOMED membership retain GPS/IPS while never receiving SNOMEDCT_VET.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createTerminologyServer } from '../dist/http-api.js';
import { VeterinaryTerminologyFields } from '../dist/terminology-capabilities.js';
import { TerminologySourceScopes } from '../dist/veterinary-use-case-policy.js';

const cases = [
  ['Condition', VeterinaryTerminologyFields.ConditionCode],
  ['Procedure', VeterinaryTerminologyFields.ProcedureCode],
  ['DiagnosticReport', VeterinaryTerminologyFields.DiagnosticReportCode],
  ['Observation', VeterinaryTerminologyFields.ObservationCode],
  ['AllergyIntolerance', VeterinaryTerminologyFields.AllergyIntoleranceCode],
  ['Immunization', VeterinaryTerminologyFields.ImmunizationVaccineCode],
] as const;

test('enforces the complete member and non-member veterinary candidate matrix', async (t) => {
  const received: Array<{ resourceType: string; country: string; sources: readonly string[] }> = [];
  let context = { resourceType: '', country: '' };
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async (input) => {
        received.push({ ...context, sources: input.sources ?? [] });
        return { jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/v1/terminology`;
  const headers = { authorization: 'Bearer portal-secret' };

  for (const country of ['CA', 'MX'] as const) {
    for (const [resourceType, field] of cases) {
      context = { resourceType, country };
      const coordinates = new URLSearchParams({ fhirVersion: 'R4', sector: 'animal-care', jurisdiction: country, resourceType, field });
      const response = await fetch(`${base}/capabilities?${coordinates}`, { headers });
      assert.equal(response.status, 200);
      const document = await response.json() as { data: Array<{ attributes: { sources: Array<{ id: string }> } }> };
      const sources = document.data[0]?.attributes.sources.map(({ id }) => id) ?? [];
      const query = new URLSearchParams({ ...Object.fromEntries(coordinates), text: 'clinical term', language: 'en' });
      sources.forEach((source) => query.append('source', source));
      assert.equal((await fetch(`${base}/candidates?${query}`, { headers })).status, 200);
    }
  }

  assert.equal(received.length, cases.length * 2);
  assert.equal(received.filter(({ country, sources }) => country === 'MX'
    && sources.includes(TerminologySourceScopes.SnomedVeterinary)).length, 0);
  assert.equal(received.some(({ country, sources }) => country === 'MX'
    && sources.includes(TerminologySourceScopes.SnomedGps)), true);
  assert.equal(received.some(({ country, sources }) => country === 'CA'
    && sources.includes(TerminologySourceScopes.SnomedVeterinary)), true);
});
