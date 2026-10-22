import { createPublicKey, timingSafeEqual, verify, type JsonWebKey } from 'node:crypto';
import { createLocalJWKSet, decodeJwt, decodeProtectedHeader, jwtVerify, type JSONWebKeySet, type JWTPayload } from 'jose';

const ML_DSA_ALGORITHMS = new Set(['ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87']);
const SUPPORTED_ALGORITHMS = new Set(['ES384', 'ES256', 'RS256', ...ML_DSA_ALGORITHMS]);
const JWKS_CACHE_MS = 5 * 60_000;
const MAX_TOKEN_TTL_SECONDS = 5 * 60;

export type TrustedOidcProvider = Readonly<{
  issuer: string;
  audience: string;
  jwksUri: string;
  clientIds: readonly string[];
  algorithms: readonly string[];
}>;

export type StaticServiceToken = Readonly<{
  id: string;
  token: string;
}>;

export interface TerminologyBearerAuthenticator {
  authorize(token: string): Promise<boolean>;
}

type JwksCacheEntry = {
  loadedAt: number;
  promise: Promise<JSONWebKeySet>;
};

export function parseTrustedOidcProviders(value: string | undefined): TrustedOidcProvider[] {
  if (!value?.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('TERMINOLOGY_TRUSTED_OIDC_PROVIDERS_JSON must be valid JSON');
  }
  if (!Array.isArray(parsed)) throw new Error('TERMINOLOGY_TRUSTED_OIDC_PROVIDERS_JSON must be an array');
  const issuers = new Set<string>();
  return parsed.map((raw, index) => {
    const item = record(raw);
    const issuer = requiredString(item.iss ?? item.issuer, `providers[${index}].iss`);
    const audience = requiredString(item.aud ?? item.audience, `providers[${index}].aud`);
    const jwksUri = requiredHttpsUrl(item.jwksUri ?? item.jwks_uri, `providers[${index}].jwksUri`);
    const clientIds = stringArray(item.clientIds, `providers[${index}].clientIds`);
    const algorithms = item.algorithms === undefined
      ? ['ES384']
      : stringArray(item.algorithms, `providers[${index}].algorithms`);
    if (algorithms.some((algorithm) => !SUPPORTED_ALGORITHMS.has(algorithm))) {
      throw new Error(`providers[${index}].algorithms contains an unsupported algorithm`);
    }
    if (issuers.has(issuer)) throw new Error(`duplicate trusted issuer: ${issuer}`);
    issuers.add(issuer);
    return { issuer, audience, jwksUri, clientIds, algorithms };
  });
}

export function parseStaticServiceTokens(value: string | undefined): StaticServiceToken[] {
  if (!value?.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('TERMINOLOGY_STATIC_SERVICE_TOKENS_JSON must be valid JSON');
  }
  const entries = record(parsed);
  if (!Object.keys(entries).length || Array.isArray(parsed)) {
    throw new Error('TERMINOLOGY_STATIC_SERVICE_TOKENS_JSON must be a non-empty object');
  }
  const tokens = new Set<string>();
  return Object.entries(entries).map(([id, rawToken]) => {
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(id)) {
      throw new Error('static service token ids must use lowercase letters, digits and hyphens');
    }
    const token = requiredString(rawToken, `static service token ${id}`);
    if (token.length < 32) throw new Error(`static service token ${id} must contain at least 32 characters`);
    if (tokens.has(token)) throw new Error('static service tokens must be unique');
    tokens.add(token);
    return { id, token };
  });
}

export function createTerminologyBearerAuthenticator(options: Readonly<{
  serviceToken?: string;
  staticServiceTokens?: readonly StaticServiceToken[];
  trustedOidcProviders?: readonly TrustedOidcProvider[];
  fetchImplementation?: typeof fetch;
}>): TerminologyBearerAuthenticator {
  const serviceToken = clean(options.serviceToken);
  const staticServiceTokens = [
    ...(serviceToken ? [{ id: 'legacy', token: serviceToken }] : []),
    ...(options.staticServiceTokens ?? []),
  ];
  const providers = [...(options.trustedOidcProviders ?? [])];
  const fetchImplementation = options.fetchImplementation ?? fetch;
  const jwksCache = new Map<string, JwksCacheEntry>();

  const resolveJwks = async (provider: TrustedOidcProvider): Promise<JSONWebKeySet> => {
    const cached = jwksCache.get(provider.jwksUri);
    if (cached && Date.now() - cached.loadedAt < JWKS_CACHE_MS) return cached.promise;
    const promise = (async () => {
      const response = await fetchImplementation(new URL(provider.jwksUri));
      if (!response.ok) throw new Error(`OIDC JWKS download failed (${response.status})`);
      const document = await response.json() as JSONWebKeySet;
      if (!document || !Array.isArray(document.keys)) throw new Error('OIDC JWKS response is invalid');
      return document;
    })();
    jwksCache.set(provider.jwksUri, { loadedAt: Date.now(), promise });
    try {
      return await promise;
    } catch (error) {
      jwksCache.delete(provider.jwksUri);
      throw error;
    }
  };

  return {
    async authorize(token: string): Promise<boolean> {
      const supplied = clean(token);
      if (!supplied) return false;
      let staticTokenMatches = false;
      for (const candidate of staticServiceTokens) {
        staticTokenMatches = constantTimeEqual(candidate.token, supplied) || staticTokenMatches;
      }
      if (staticTokenMatches) return true;
      try {
        const unverified = decodeJwt(supplied);
        const provider = providers.find((candidate) => candidate.issuer === unverified.iss);
        if (!provider) return false;
        const protectedHeader = decodeProtectedHeader(supplied);
        const algorithm = clean(protectedHeader.alg);
        if (!provider.algorithms.includes(algorithm)) return false;
        const payload = ML_DSA_ALGORITHMS.has(algorithm)
          ? await verifyMlDsaJwt(supplied, provider, await resolveJwks(provider))
          : (await jwtVerify(supplied, createLocalJWKSet(await resolveJwks(provider)), {
              issuer: provider.issuer,
              audience: provider.audience,
              algorithms: [...provider.algorithms.filter((candidate) => !ML_DSA_ALGORITHMS.has(candidate))],
              typ: 'at+jwt',
              clockTolerance: 5,
            })).payload;
        if (!payload) return false;
        if (!Number.isInteger(payload.iat) || !Number.isInteger(payload.exp)) return false;
        if (payload.exp! <= payload.iat! || payload.exp! - payload.iat! > MAX_TOKEN_TTL_SECONDS) return false;
        const clientId = clean(payload.client_id);
        const authorizedParty = clean(payload.azp);
        if (!clientId || !authorizedParty || clientId !== authorizedParty) return false;
        return provider.clientIds.includes(clientId);
      } catch {
        return false;
      }
    },
  };
}

async function verifyMlDsaJwt(
  token: string,
  provider: TrustedOidcProvider,
  jwks: JSONWebKeySet,
): Promise<JWTPayload | undefined> {
  const parts = token.split('.');
  if (parts.length !== 3) return undefined;
  const header = decodeProtectedHeader(token);
  const algorithm = clean(header.alg);
  const keyId = clean(header.kid);
  if (header.typ !== 'at+jwt' || !ML_DSA_ALGORITHMS.has(algorithm) || !keyId) return undefined;
  const publicJwk = jwks.keys.find((key) => key.kid === keyId
    && key.alg === algorithm
    && (!key.use || key.use === 'sig'));
  if (!publicJwk || publicJwk.kty !== 'AKP') return undefined;
  const valid = verify(
    null,
    Buffer.from(`${parts[0]}.${parts[1]}`, 'ascii'),
    createPublicKey({ key: publicJwk as JsonWebKey, format: 'jwk' }),
    Buffer.from(parts[2]!, 'base64url'),
  );
  if (!valid) return undefined;
  const payload = decodeJwt(token);
  const now = Math.floor(Date.now() / 1_000);
  const audienceMatches = payload.aud === provider.audience
    || (Array.isArray(payload.aud) && payload.aud.includes(provider.audience));
  if (payload.iss !== provider.issuer || !audienceMatches) return undefined;
  if (!Number.isInteger(payload.exp) || payload.exp! <= now - 5) return undefined;
  if (payload.nbf !== undefined && (!Number.isInteger(payload.nbf) || payload.nbf! > now + 5)) return undefined;
  if (!Number.isInteger(payload.iat) || payload.iat! > now + 5) return undefined;
  return payload;
}

function constantTimeEqual(expected: string, supplied: string): boolean {
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function requiredString(value: unknown, name: string): string {
  const result = clean(value);
  if (!result) throw new Error(`${name} is required`);
  return result;
}

function requiredHttpsUrl(value: unknown, name: string): string {
  const result = requiredString(value, name);
  if (!URL.canParse(result) || new URL(result).protocol !== 'https:') throw new Error(`${name} must be an HTTPS URL`);
  return new URL(result).toString();
}

function stringArray(value: unknown, name: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${name} must be a non-empty string array`);
  const result = [...new Set(value.map(clean).filter(Boolean))];
  if (!result.length || result.length !== value.length) throw new Error(`${name} must be a non-empty string array`);
  return result;
}
