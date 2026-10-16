import { timingSafeEqual } from 'node:crypto';
import { createLocalJWKSet, decodeJwt, jwtVerify, type JSONWebKeySet } from 'jose';

const SUPPORTED_ALGORITHMS = new Set(['ES384', 'ES256', 'RS256']);
const JWKS_CACHE_MS = 5 * 60_000;
const MAX_TOKEN_TTL_SECONDS = 5 * 60;

export type TrustedOidcProvider = Readonly<{
  issuer: string;
  audience: string;
  jwksUri: string;
  clientIds: readonly string[];
  algorithms: readonly string[];
}>;

export interface TerminologyBearerAuthenticator {
  authorize(token: string): Promise<boolean>;
}

type JwksCacheEntry = {
  loadedAt: number;
  promise: Promise<ReturnType<typeof createLocalJWKSet>>;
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

export function createTerminologyBearerAuthenticator(options: Readonly<{
  serviceToken?: string;
  trustedOidcProviders?: readonly TrustedOidcProvider[];
  fetchImplementation?: typeof fetch;
}>): TerminologyBearerAuthenticator {
  const serviceToken = clean(options.serviceToken);
  const providers = [...(options.trustedOidcProviders ?? [])];
  const fetchImplementation = options.fetchImplementation ?? fetch;
  const jwksCache = new Map<string, JwksCacheEntry>();

  const resolveJwks = async (provider: TrustedOidcProvider) => {
    const cached = jwksCache.get(provider.jwksUri);
    if (cached && Date.now() - cached.loadedAt < JWKS_CACHE_MS) return cached.promise;
    const promise = (async () => {
      const response = await fetchImplementation(new URL(provider.jwksUri));
      if (!response.ok) throw new Error(`OIDC JWKS download failed (${response.status})`);
      const document = await response.json() as JSONWebKeySet;
      if (!document || !Array.isArray(document.keys)) throw new Error('OIDC JWKS response is invalid');
      return createLocalJWKSet(document);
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
      if (serviceToken && constantTimeEqual(serviceToken, supplied)) return true;
      try {
        const unverified = decodeJwt(supplied);
        const provider = providers.find((candidate) => candidate.issuer === unverified.iss);
        if (!provider) return false;
        const { payload } = await jwtVerify(supplied, await resolveJwks(provider), {
          issuer: provider.issuer,
          audience: provider.audience,
          algorithms: [...provider.algorithms],
          typ: 'at+jwt',
          clockTolerance: 5,
        });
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
