// Flow contract: a subscribed BFF presents a short-lived backend access token whose trusted issuer key, audience and client identity are verified before terminology data is returned.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  createTerminologyBearerAuthenticator,
  parseStaticServiceTokens,
  parseTrustedOidcProviders,
} from '../dist/oidc-bearer-auth.js';
import { createTerminologyServer } from '../dist/http-api.js';

const issuer = 'https://identity.example';
const audience = 'https://terminology.example';
const jwksUri = 'https://identity.example/.well-known/jwks.json';
const clientId = 'portal-bff';

test('accepts independently revocable static service tokens without weakening unknown-token rejection', async () => {
  const staticServiceTokens = parseStaticServiceTokens(JSON.stringify({
    accuro: 'accuro-development-token-with-at-least-32-characters',
    'existing-consumer': 'existing-consumer-token-with-at-least-32-characters',
  }));
  const authenticator = createTerminologyBearerAuthenticator({ staticServiceTokens });

  assert.equal(await authenticator.authorize('accuro-development-token-with-at-least-32-characters'), true);
  assert.equal(await authenticator.authorize('existing-consumer-token-with-at-least-32-characters'), true);
  assert.equal(await authenticator.authorize('unknown-development-token-with-at-least-32-characters'), false);
  assert.throws(
    () => parseStaticServiceTokens(JSON.stringify({ accuro: 'too-short' })),
    /at least 32 characters/,
  );
});

test('accepts an RFC 9964 ML-DSA-44 backend access token from an allowlisted client', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ml-dsa-44');
  const publicJwk = publicKey.export({ format: 'jwk' });
  publicJwk.kid = 'issuer-pqc-key-1';
  publicJwk.alg = 'ML-DSA-44';
  publicJwk.use = 'sig';
  const authenticator = createTerminologyBearerAuthenticator({
    trustedOidcProviders: [{
      issuer,
      audience,
      jwksUri,
      clientIds: [clientId],
      algorithms: ['ML-DSA-44'],
    }],
    fetchImplementation: async () => Response.json({ keys: [publicJwk] }),
  });
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({
    alg: 'ML-DSA-44', kid: publicJwk.kid, typ: 'at+jwt',
  })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    iss: issuer,
    aud: audience,
    sub: `service:${clientId}`,
    client_id: clientId,
    azp: clientId,
    iat: now,
    exp: now + 300,
  })).toString('base64url');
  const signature = sign(null, Buffer.from(`${header}.${payload}`, 'ascii'), privateKey).toString('base64url');

  const token = `${header}.${payload}.${signature}`;
  assert.equal(await authenticator.authorize(token), true);
  assert.equal(await authenticator.authorize(`${header}.${payload}.${signature.slice(0, -2)}AA`), false);
});

test('accepts an ES256 token from the Global DataCare portal BFF through its JWKS', async () => {
  const globalDataCareIssuer = 'https://globaldatacare.es';
  const globalDataCareClientId = 'globaldatacare-portal-bff';
  const globalDataCareJwksUri = 'https://globaldatacare.es/.well-known/jwks.json';
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = 'globaldatacare-es256-key-1';
  publicJwk.alg = 'ES256';
  publicJwk.use = 'sig';
  const [provider] = parseTrustedOidcProviders(JSON.stringify([{
    iss: globalDataCareIssuer,
    aud: audience,
    jwksUri: globalDataCareJwksUri,
    clientIds: [globalDataCareClientId],
    algorithms: ['ES256'],
  }]));
  assert(provider);
  const authenticator = createTerminologyBearerAuthenticator({
    trustedOidcProviders: [provider],
    fetchImplementation: async (input) => {
      assert.equal(String(input), globalDataCareJwksUri);
      return Response.json({ keys: [publicJwk] });
    },
  });
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({
    client_id: globalDataCareClientId,
    azp: globalDataCareClientId,
  })
    .setProtectedHeader({ alg: 'ES256', kid: publicJwk.kid, typ: 'at+jwt' })
    .setIssuer(globalDataCareIssuer)
    .setAudience(audience)
    .setSubject(`service:${globalDataCareClientId}`)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(privateKey);

  assert.equal(await authenticator.authorize(token), true);
});

test('accepts only a signed short-lived token from an allowlisted backend client', async (t) => {
  const { publicKey, privateKey } = await generateKeyPair('ES384');
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = 'issuer-key-1';
  publicJwk.alg = 'ES384';
  publicJwk.use = 'sig';
  let jwksRequests = 0;
  const authenticator = createTerminologyBearerAuthenticator({
    trustedOidcProviders: [{
      issuer,
      audience,
      jwksUri,
      clientIds: [clientId],
      algorithms: ['ES384'],
    }],
    fetchImplementation: async (input) => {
      assert.equal(String(input), jwksUri);
      jwksRequests += 1;
      return Response.json({ keys: [publicJwk] });
    },
  });
  const server = createTerminologyServer({
    bearerAuthenticator: authenticator,
    candidateService: {
      search: async (input) => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } }),
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const endpoint = `http://127.0.0.1:${address.port}/v1/terminology/capabilities?sector=health-care`;

  const issue = async (overrides: Record<string, unknown> = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ client_id: clientId, azp: clientId, ...overrides })
      .setProtectedHeader({ alg: 'ES384', kid: publicJwk.kid, typ: 'at+jwt' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(`service:${clientId}`)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(privateKey);
  };
  const request = (token: string) => fetch(endpoint, { headers: { authorization: `Bearer ${token}` } });

  assert.equal((await request(await issue())).status, 200);
  assert.equal((await request(await issue())).status, 200);
  assert.equal(jwksRequests, 1, 'the verified JWKS is reused inside its bounded cache window');
  assert.equal((await request(await issue({ client_id: 'untrusted-bff', azp: 'untrusted-bff' }))).status, 401);

  const now = Math.floor(Date.now() / 1000);
  const longLived = await new SignJWT({ client_id: clientId, azp: clientId })
    .setProtectedHeader({ alg: 'ES384', kid: publicJwk.kid, typ: 'at+jwt' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + 3_600)
    .sign(privateKey);
  assert.equal((await request(longLived)).status, 401);
});

test('parses an explicit issuer, audience, JWKS and backend-client allowlist', () => {
  assert.deepEqual(parseTrustedOidcProviders(JSON.stringify([{
    iss: issuer,
    aud: audience,
    jwksUri,
    clientIds: [clientId],
    algorithms: ['ES384'],
  }])), [{
    issuer,
    audience,
    jwksUri,
    clientIds: [clientId],
    algorithms: ['ES384'],
  }]);
  assert.throws(
    () => parseTrustedOidcProviders(JSON.stringify([{ iss: issuer, aud: audience, jwksUri, clientIds: [] }])),
    /clientIds/,
  );
});
