// Flow contract: every authenticated BFF uses the same reviewed terminology API; browsers and model services do not own mappings.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createTerminologyServer } from '../dist/http-api.js';

test('records and resolves a professionally approved exact mapping through JSON:API', async (t) => {
  let recorded: Record<string, unknown> | undefined;
  const reviewedMappings = {
    record: async (input: Record<string, unknown>) => { recorded = input; return { id: 'mapping-1', reviewState: 'approved' as const }; },
    findApproved: async () => ({ source: 'SNOMED_GPS', system: 'http://snomed.info/sct', code: '123', display: 'Otitis' }),
  };
  const server = createTerminologyServer({
    serviceToken: 'bff-secret', reviewedMappings,
    candidateService: { search: async () => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: 'es' } }) },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/v1/terminology`;
  const headers = { authorization: 'Bearer bff-secret', 'content-type': 'application/json' };
  const body = {
    text: 'otitis', language: 'es-ES', fhirVersion: 'R4', sector: 'animal-care', jurisdiction: 'CA-BC',
    resourceType: 'Condition', field: 'Condition.code', reviewerKind: 'professional', reviewState: 'approved',
    terminologyVersion: '2026-09', candidates: [{ source: 'SNOMED_GPS', system: 'http://snomed.info/sct', code: '123', display: 'Otitis' }],
    approvalEvidence: 'audit-event:01HZZZZZZZZZZZZZ',
    chosen: { system: 'http://snomed.info/sct', code: '123' },
  };
  const created = await fetch(`${base}/reviews`, { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal(created.status, 201);
  assert.equal(recorded?.text, 'otitis');

  const query = new URLSearchParams(Object.fromEntries(Object.entries(body).filter(([key, value]) =>
    ['text', 'language', 'fhirVersion', 'sector', 'jurisdiction', 'resourceType', 'field'].includes(key) && typeof value === 'string')));
  const found = await fetch(`${base}/reviewed-match?${query}`, { headers: { authorization: 'Bearer bff-secret' } });
  assert.equal(found.status, 200);
  const document = await found.json() as { data: { attributes: { code: string } } };
  assert.equal(document.data.attributes.code, '123');

  const unauthorized = await fetch(`${base}/reviews`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(unauthorized.status, 401);
});

test('serves an approved exact mapping before calling catalogs, UMLS or an LLM', async (t) => {
  let upstreamCalls = 0;
  const server = createTerminologyServer({
    serviceToken: 'bff-secret',
    reviewedMappings: {
      record: async () => ({ id: 'unused', reviewState: 'pending' }),
      findApproved: async () => ({ source: 'SNOMED_GPS', system: 'http://snomed.info/sct', code: '123', display: 'Otitis' }),
    },
    candidateService: { search: async () => {
      upstreamCalls += 1;
      return { jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: 'es' } };
    } },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const query = new URLSearchParams({
    text: 'otitis', language: 'es-ES', fhirVersion: 'R4', sector: 'animal-care', jurisdiction: 'CA-BC',
    resourceType: 'Condition', field: 'Condition.code', limit: '10',
  });
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${query}`, {
    headers: { authorization: 'Bearer bff-secret' },
  });
  assert.equal(response.status, 200);
  const document = await response.json() as { data: Array<{ attributes: Record<string, string> }>; meta: Record<string, unknown> };
  assert.equal(document.data[0]?.attributes['123'], 'Otitis');
  assert.equal(document.meta.reviewedExact, true);
  assert.equal(upstreamCalls, 0);
});
