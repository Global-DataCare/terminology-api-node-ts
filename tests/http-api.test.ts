/**
 * Flow contract:
 * 1. A portal BFF calls GET /v1/terminology/candidates with its bearer credential.
 * 2. The API validates the bounded text, locale, systems and result limit.
 * 3. Successful responses use the JSON:API media type and the historic code-to-label attributes shape.
 * 4. Invalid or unauthorized calls fail before any UMLS request is made.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createTerminologyServer } from '../src/http-api.ts';

test('serves an authenticated JSON:API candidate response', async (t) => {
  let calls = 0;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async () => {
        calls += 1;
        return {
          jsonapi: { version: '1.1' as const },
          data: [{
            type: 'terminology-system' as const,
            id: 'http://loinc.org',
            attributes: { '8310-5': 'Temperatura corporal' },
            meta: { language: 'es', sources: ['LNC'] },
          }],
          meta: { count: 1, language: 'es-ES' },
        };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');

  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?text=fiebre&language=es-ES&system=http%3A%2F%2Floinc.org&limit=10`, {
    headers: { authorization: 'Bearer portal-secret' },
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/vnd.api+json');
  assert.deepEqual(await response.json(), {
    jsonapi: { version: '1.1' },
    data: [{
      type: 'terminology-system',
      id: 'http://loinc.org',
      attributes: { '8310-5': 'Temperatura corporal' },
      meta: { language: 'es', sources: ['LNC'] },
    }],
    meta: { count: 1, language: 'es-ES' },
  });
  assert.equal(calls, 1);
});

test('rejects unauthorized and overlong clinical text before UMLS', async (t) => {
  let calls = 0;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: { search: async () => { calls += 1; throw new Error('unexpected'); } },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/v1/terminology/candidates`;

  const unauthorized = await fetch(`${base}?text=fever&language=en`);
  assert.equal(unauthorized.status, 401);

  const invalid = await fetch(`${base}?text=${'a'.repeat(161)}&language=en`, {
    headers: { authorization: 'Bearer portal-secret' },
  });
  assert.equal(invalid.status, 400);
  assert.equal(calls, 0);
});
