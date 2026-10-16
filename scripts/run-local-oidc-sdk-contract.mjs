// Flow contract: the released GDC server wallet signs a short-lived backend token, the local terminology API verifies its JWKS, and the packed terminology SDK completes an exact-label request.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { NodeManagedWallet } from 'gdc-sdk-node-ts';
import { TerminologyClient } from 'terminology-sdk-node-ts/terminology-client';
import { createTerminologyServer } from '../dist/http-api.js';
import { createTerminologyBearerAuthenticator } from '../dist/oidc-bearer-auth.js';

const issuer = 'https://identity.local.example';
const audience = 'https://terminology.local.example';
const jwksUri = `${issuer}/.well-known/jwks.json`;
const clientId = 'local-portal-bff';
const context = {
  runtime: { runtimeId: 'local-oidc-issuer', runtimeType: 'web-bff' },
};
const wallet = new NodeManagedWallet({
  policy: { defaults: { 'openid-id-token-signing': 'ML-DSA-44' } },
});
await wallet.provisionManagedKeys(context, {
  ownerScope: 'runtime',
  purposes: ['openid-id-token-signing'],
  seedMaterial: 'synthetic-local-contract-seed-not-for-production',
  mode: 'deterministic',
});
const jwks = {
  keys: (await wallet.getPublicJwks(context, {
    ownerScope: 'runtime', purpose: 'openid-id-token-signing',
  })).map(({ publicJwk }) => publicJwk),
};

const accessTokenProvider = async () => {
  const now = Math.floor(Date.now() / 1_000);
  return wallet.signCompactJws(context, {
    header: { typ: 'at+jwt' },
    claims: {
      iss: issuer, sub: `service:${clientId}`, aud: audience,
      client_id: clientId, azp: clientId, iat: now, exp: now + 300,
    },
    key: { ownerScope: 'runtime', purpose: 'openid-id-token-signing' },
  });
};

const bearerAuthenticator = createTerminologyBearerAuthenticator({
  trustedOidcProviders: [{
    issuer, audience, jwksUri, clientIds: [clientId], algorithms: ['ML-DSA-44'],
  }],
  fetchImplementation: async (input) => {
    assert.equal(String(input), jwksUri);
    return Response.json(jwks);
  },
});
const server = createTerminologyServer({
  bearerAuthenticator,
  candidateService: {
    search: async (input) => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } }),
    lookup: async (input) => ({
      system: input.system,
      code: input.code,
      text: 'Temperatura corporal',
      display: 'Body temperature',
      textLanguage: 'es',
      displayLanguage: 'en',
    }),
  },
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const address = server.address();
  assert(address && typeof address === 'object');
  const client = new TerminologyClient({
    baseUrl: `http://127.0.0.1:${address.port}`,
    accessTokenProvider,
  });
  assert.deepEqual(await client.resolveCodeLabels({
    system: 'http://loinc.org', code: '8310-5', param: 'Observation.code',
    language: 'es', sector: 'health-care', jurisdiction: 'ES',
  }), {
    system: 'http://loinc.org', code: '8310-5', text: 'Temperatura corporal',
    display: 'Body temperature', language: 'es',
  });
  process.stdout.write('local_oidc_sdk_contract_ok\n');
} finally {
  server.close();
  await once(server, 'close');
}
