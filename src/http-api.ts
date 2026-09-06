import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { CandidateSearchInput, TerminologyCandidateDocument } from './contracts.js';
import { terminologyCapabilities } from './terminology-capabilities.js';

type CandidateServiceLike = Readonly<{
  search(input: CandidateSearchInput): Promise<TerminologyCandidateDocument>;
}>;

type ApiOptions = Readonly<{
  candidateService: CandidateServiceLike;
  serviceToken?: string;
}>;

function authorized(request: IncomingMessage, serviceToken: string | undefined): boolean {
  if (!serviceToken) return true;
  const supplied = request.headers.authorization?.replace(/^Bearer\s+/i, '') ?? '';
  const expectedBuffer = Buffer.from(serviceToken);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

function send(response: ServerResponse, status: number, document: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/vnd.api+json',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(document));
}

function errorDocument(status: string, code: string, detail: string): unknown {
  return { errors: [{ status, code, detail }] };
}

function parseInput(url: URL): CandidateSearchInput {
  const text = (url.searchParams.get('text') ?? '').trim();
  const language = (url.searchParams.get('language') ?? '').trim();
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit === null ? 20 : Number(rawLimit);
  if (text.length < 2 || text.length > 160) throw new Error('text must contain between 2 and 160 characters');
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language)) throw new Error('language must be a valid BCP 47 language tag');
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error('limit must be an integer from 1 to 50');
  const [capability] = terminologyCapabilities(parseCapabilityInput(url, true));
  if (!capability) throw new Error('field is not supported for the resource type');
  const requestedSources = [...new Set(url.searchParams.getAll('source').map((value) => value.trim()).filter(Boolean))];
  const allowed = new Map<string, string>(capability.attributes.sources.map((source) => [source.id, source.system]));
  const sources = requestedSources.length
    ? requestedSources
    : capability.attributes.sources.map((source) => source.id);
  if (sources.some((source) => !allowed.has(source))) throw new Error('source is not available for this sector and jurisdiction');
  const systems = [...new Set(sources.map((source) => allowed.get(source)!))];
  return { text, language, systems, sources, limit };
}

function parseCapabilityInput(url: URL, requireField: boolean) {
  const sector = (url.searchParams.get('sector') ?? '').trim();
  const fhirVersion = (url.searchParams.get('fhirVersion') ?? '').trim();
  const jurisdiction = (url.searchParams.get('jurisdiction') ?? '').trim();
  const resourceType = (url.searchParams.get('resourceType') ?? '').trim();
  const field = (url.searchParams.get('field') ?? '').trim();
  if (!sector) throw new Error('sector is required');
  if (!fhirVersion) throw new Error('fhirVersion is required');
  if (!jurisdiction) throw new Error('jurisdiction is required');
  if (requireField && !resourceType) throw new Error('resourceType is required');
  if (requireField && !field) throw new Error('field is required');
  return {
    sector,
    fhirVersion,
    jurisdiction,
    ...(resourceType ? { resourceType } : {}),
    ...(field ? { field } : {}),
  };
}

function isQueryError(error: unknown): error is Error {
  if (!(error instanceof Error)) return false;
  return error.message.startsWith('text ')
    || error.message.startsWith('language ')
    || error.message.startsWith('limit ')
    || error.message.endsWith(' is required')
    || error.message.startsWith('source ')
    || error.message.startsWith('field ')
    || error.message.startsWith('unsupported_')
    || error.message.startsWith('invalid_');
}

/** Creates the framework-neutral HTTP boundary used by portals through their BFF. */
export function createTerminologyServer(options: ApiOptions) {
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://terminology.local');
    if (request.method === 'GET' && url.pathname === '/health') {
      send(response, 200, { jsonapi: { version: '1.1' }, meta: { status: 'ok' } });
      return;
    }
    const isCapabilities = request.method === 'GET' && url.pathname === '/v1/terminology/capabilities';
    const isCandidates = request.method === 'GET' && url.pathname === '/v1/terminology/candidates';
    if (!isCapabilities && !isCandidates) {
      send(response, 404, errorDocument('404', 'not_found', 'Route not found'));
      return;
    }
    if (!authorized(request, options.serviceToken)) {
      send(response, 401, errorDocument('401', 'unauthorized', 'A valid service bearer token is required'));
      return;
    }
    try {
      if (isCapabilities) {
        const input = parseCapabilityInput(url, false);
        const data = terminologyCapabilities(input);
        send(response, 200, {
          jsonapi: { version: '1.1' },
          data,
          meta: { count: data.length, sector: input.sector, jurisdiction: input.jurisdiction },
        });
        return;
      }
      const input = parseInput(url);
      send(response, 200, await options.candidateService.search(input));
    } catch (error) {
      if (isQueryError(error)) {
        send(response, 400, errorDocument('400', 'invalid_query', error.message));
        return;
      }
      const status = error instanceof Error && error.name === 'UmlsUpstreamError' ? 502 : 500;
      send(response, status, errorDocument(String(status), status === 502 ? 'terminology_upstream_failed' : 'internal_error', 'Terminology candidates are temporarily unavailable'));
    }
  });
}
