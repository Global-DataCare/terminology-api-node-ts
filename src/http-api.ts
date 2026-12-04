import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type {
  CandidateSearchInput,
  ExactCodeLabels,
  ExactCodeLookupInput,
  ReviewedMappingContext,
  ReviewedMappingRecordInput,
  ReviewedMappingStore,
  TerminologyCandidate,
  TerminologyCandidateDocument,
  ValueSetExpansionInput,
  ValueSetOptionsDocument,
} from './contracts.js';
import { atcVetImmunologicalCodePrefixes } from './atcvet-species.js';
import { terminologyCapabilities } from './terminology-capabilities.js';
import type { TerminologySnapshotDistribution } from './snapshot-distribution.js';
import { createTerminologyBearerAuthenticator, type TerminologyBearerAuthenticator } from './oidc-bearer-auth.js';

type CandidateServiceLike = Readonly<{
  search(input: CandidateSearchInput): Promise<TerminologyCandidateDocument>;
  lookup?(input: ExactCodeLookupInput): ExactCodeLabels | undefined | Promise<ExactCodeLabels | undefined>;
  expandValueSet?(input: ValueSetExpansionInput): ValueSetOptionsDocument | Promise<ValueSetOptionsDocument>;
}>;

type ApiOptions = Readonly<{
  candidateService: CandidateServiceLike;
  serviceToken?: string;
  bearerAuthenticator?: TerminologyBearerAuthenticator;
  reviewedMappings?: ReviewedMappingStore;
  snapshotDistribution?: TerminologySnapshotDistribution;
}>;

async function authorized(
  request: IncomingMessage,
  bearerAuthenticator: TerminologyBearerAuthenticator | undefined,
): Promise<boolean> {
  if (!bearerAuthenticator) return true;
  const supplied = request.headers.authorization?.replace(/^Bearer\s+/i, '') ?? '';
  if (!supplied) return false;
  return bearerAuthenticator.authorize(supplied);
}

function send(response: ServerResponse, status: number, document: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/vnd.api+json',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(document));
}

function sendSnapshotBytes(response: ServerResponse, bytes: Uint8Array): void {
  response.writeHead(200, {
    'content-type': 'application/vnd.api+json',
    'content-length': String(bytes.byteLength),
    'cache-control': 'private, max-age=3600, immutable',
  });
  response.end(bytes);
}

function errorDocument(status: string, code: string, detail: string): unknown {
  return { errors: [{ status, code, detail }] };
}

function parseInput(url: URL): CandidateSearchInput {
  const text = (url.searchParams.get('text') ?? '').trim();
  const language = (url.searchParams.get('language') ?? 'en').trim() || 'en';
  const system = (url.searchParams.get('system') ?? '').trim();
  const specialty = (url.searchParams.get('specialty') ?? '').trim();
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit === null ? 20 : Number(rawLimit);
  if (text.length < 2 || text.length > 160) throw new Error('text must contain between 2 and 160 characters');
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language)) throw new Error('language must be a valid BCP 47 language tag');
  if (system && !URL.canParse(system)) throw new Error('system must be an absolute URI');
  if (specialty.length > 100 || /[\u0000-\u001F\u007F]/.test(specialty)) {
    throw new Error('specialty must contain at most 100 printable characters');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error('limit must be an integer from 1 to 50');
  const [capability] = terminologyCapabilities(parseCapabilityInput(url, true));
  if (!capability) throw new Error('field is not supported for the resource type');
  const requestedSources = [...new Set(url.searchParams.getAll('source').map((value) => value.trim()).filter(Boolean))];
  const allowed = new Map<string, string>(capability.attributes.sources.map((source) => [source.id, source.system]));
  let sources = requestedSources.length
    ? requestedSources
    : capability.attributes.sources.map((source) => source.id);
  if (sources.some((source) => !allowed.has(source))) throw new Error('source is not available for this sector and jurisdiction');
  if (system) {
    sources = sources.filter((source) => allowed.get(source) === system);
    if (!sources.length) throw new Error('system is not available for this sector and jurisdiction');
  }
  const systems = [...new Set(sources.map((source) => allowed.get(source)!))];
  const claim = (url.searchParams.get('claim') ?? capability.attributes.flatClaims?.code ?? '').trim();
  const ncbiTaxonomyId = (url.searchParams.get('ncbiTaxonomyId') ?? '').trim();
  const requiresAnimalSpecies = url.searchParams.has('claim') && claim === 'Immunization.vaccine-code'
    && capability.attributes.sector.startsWith('animal-');
  const codePrefixes = requiresAnimalSpecies
    ? atcVetImmunologicalCodePrefixes(ncbiTaxonomyId)
    : undefined;
  return {
    text, language, systems, sources, limit,
    ...(system ? { system } : {}),
    ...(specialty ? { specialty } : {}),
    ...(capability.attributes.resourceType === 'Condition' ? { semanticGroup: 'Disorders' } : {}),
    ...(claim ? { claim } : {}),
    ...(ncbiTaxonomyId ? { ncbiTaxonomyId } : {}),
    ...(codePrefixes ? { codePrefixes } : {}),
    ...(url.searchParams.get('jurisdiction')?.trim()
      ? { jurisdiction: url.searchParams.get('jurisdiction')!.trim().toUpperCase() }
      : {}),
    ...(capability.attributes.creationValueSet ? { valueSet: capability.attributes.creationValueSet } : {}),
  };
}

function parseLookupInput(url: URL): ExactCodeLookupInput {
  const system = (url.searchParams.get('system') ?? '').trim();
  const code = (url.searchParams.get('code') ?? '').trim();
  const version = (url.searchParams.get('version') ?? '').trim();
  const language = (url.searchParams.get('language') ?? 'en').trim() || 'en';
  if (!system || !URL.canParse(system)) throw new Error('system must be an absolute URI');
  if (!code || code.length > 160) throw new Error('code must contain between 1 and 160 characters');
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language)) throw new Error('language must be a valid BCP 47 language tag');
  const [capability] = terminologyCapabilities(parseCapabilityInput(url, true));
  if (!capability) throw new Error('field is not supported for the resource type');
  const sources = capability.attributes.sources
    .filter((source) => source.system === system)
    .map((source) => source.id);
  if (!sources.length) throw new Error('system is not available for this sector and jurisdiction');
  if (system === 'https://www.ncbi.nlm.nih.gov/taxonomy' && !/^[1-9]\d{0,9}$/.test(code)) {
    throw new Error('code must be an NCBI TaxId');
  }
  return {
    system, code, language, sources,
    ...(version ? { version } : {}),
    ...(capability.attributes.creationValueSet ? { valueSet: capability.attributes.creationValueSet } : {}),
  };
}

function parseCapabilityInput(url: URL, requireField: boolean) {
  const sector = (url.searchParams.get('sector') ?? '').trim();
  const fhirVersion = (url.searchParams.get('fhirVersion') ?? 'R4').trim() || 'R4';
  const jurisdiction = (url.searchParams.get('jurisdiction') ?? '').trim();
  const claim = (url.searchParams.get('claim') ?? '').trim();
  const claimSeparator = claim.indexOf('.');
  const schemaOrgResourceType = claim.match(/^org\.schema\.([A-Z][A-Za-z0-9]*)\./)?.[1];
  if (claim && (claimSeparator < 1 || !(
    /^[A-Z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9.:-]*$/.test(claim)
    || /^org\.schema\.[A-Z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9-]*)+$/.test(claim)
  ))) {
    throw new Error('claim must be a canonical resource-qualified flat claim');
  }
  const resourceType = (url.searchParams.get('resourceType')
    ?? (schemaOrgResourceType ?? (claim ? claim.slice(0, claimSeparator) : ''))).trim();
  const field = (url.searchParams.get('field') ?? '').trim();
  if (!sector) throw new Error('sector is required');
  if (requireField && !resourceType) throw new Error('resourceType is required');
  if (requireField && !field && !claim) throw new Error('claim is required');
  if (claim && url.searchParams.get('resourceType') && url.searchParams.get('resourceType') !== resourceType) {
    throw new Error('resourceType conflicts with claim');
  }
  return {
    sector,
    fhirVersion,
    jurisdiction,
    ...(resourceType ? { resourceType } : {}),
    ...(field ? { field } : {}),
    ...(claim ? { claim } : {}),
  };
}

function parseValueSetExpansionInput(url: URL): ValueSetExpansionInput {
  const language = (url.searchParams.get('language') ?? 'en').trim() || 'en';
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language)) {
    throw new Error('language must be a valid BCP 47 language tag');
  }
  const offset = Number(url.searchParams.get('offset') ?? '0');
  const count = Number(url.searchParams.get('count') ?? '50');
  const version = (url.searchParams.get('version') ?? '').trim();
  if (!Number.isInteger(offset) || offset < 0) throw new Error('offset must be a non-negative integer');
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('count must be an integer from 1 to 100');
  if (version && !/^http:\/\/snomed\.info\/sct\/[^/]+\/version\/[^/]+$/.test(version)) {
    throw new Error('version must be an absolute SNOMED version URI');
  }
  const context = parseCapabilityInput(url, false);
  const requestedResourceType = (url.searchParams.get('resourceType') ?? '').trim();
  const claim = (url.searchParams.get('claim') ?? '').trim();
  const field = (url.searchParams.get('field') ?? '').trim();
  if (!claim && !field) throw new Error('claim or field is required');
  const canonicalPath = claim || field;
  const separatorIndex = canonicalPath.indexOf('.');
  const derivedResourceType = canonicalPath.slice(0, separatorIndex);
  if (separatorIndex < 1 || !/^[A-Z][A-Za-z0-9]*$/.test(derivedResourceType)) {
    throw new Error(`${claim ? 'claim' : 'field'} must start with its FHIR resource type`);
  }
  if (requestedResourceType && requestedResourceType !== derivedResourceType) {
    throw new Error('resourceType conflicts with claim or field');
  }
  const resourceType = requestedResourceType || derivedResourceType;
  const capability = terminologyCapabilities({ ...context, resourceType })
    .find((candidate) => (
      (field && candidate.attributes.elementPath === field)
      || (claim && candidate.attributes.flatClaims?.code === claim)
    ));
  if (!capability) throw new Error('field is not supported for the resource type');
  if (!capability.attributes.creationValueSet) throw new Error('field has no governed creation ValueSet');
  const canonicalClaim = capability.attributes.flatClaims?.code;
  if (!canonicalClaim) throw new Error('field has no canonical flat claim');
  return {
    language,
    ...(context.jurisdiction ? { jurisdiction: context.jurisdiction } : {}),
    ...(version ? { version } : {}),
    offset,
    count,
    resourceType,
    field: capability.attributes.elementPath,
    claim: canonicalClaim,
    valueSet: capability.attributes.creationValueSet,
  };
}

function reviewedContext(value: Record<string, unknown>): ReviewedMappingContext {
  const sector = String(value.sector ?? '').trim();
  const fhirVersion = String(value.fhirVersion ?? '').trim() || 'R4';
  const jurisdiction = String(value.jurisdiction ?? '').trim();
  const claim = String(value.claim ?? '').trim();
  const [claimCapability] = claim ? terminologyCapabilities({ sector, fhirVersion, jurisdiction, claim }) : [];
  if (claim && !claimCapability) throw new Error('claim is not supported for the resource type');
  const context = {
    text: String(value.text ?? '').trim(), language: String(value.language ?? '').trim() || 'en',
    fhirVersion, sector, jurisdiction,
    resourceType: claimCapability?.attributes.resourceType ?? String(value.resourceType ?? '').trim(),
    field: claimCapability?.attributes.elementPath ?? String(value.field ?? '').trim(),
  };
  if (context.text.length < 2 || context.text.length > 160) throw new Error('text must contain between 2 and 160 characters');
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(context.language)) throw new Error('language must be a valid BCP 47 language tag');
  const [capability] = terminologyCapabilities(context);
  if (!capability) throw new Error('field is not supported for the resource type');
  return context;
}

function parseReviewedQuery(url: URL): ReviewedMappingContext {
  return reviewedContext(Object.fromEntries(url.searchParams.entries()));
}

async function readJsonObject(request: IncomingMessage): Promise<Record<string, unknown>> {
  if (!/^application\/(?:json|vnd\.api\+json)(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new Error('content-type must be application/json');
  }
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > 32_768) throw new Error('review body must not exceed 32768 bytes');
    chunks.push(buffer);
  }
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('review body must be a JSON object');
  return parsed as Record<string, unknown>;
}

function parseReviewedRecord(value: Record<string, unknown>): ReviewedMappingRecordInput {
  const context = reviewedContext(value);
  if (!Array.isArray(value.candidates)) throw new Error('review candidates are required');
  const candidates = value.candidates.map((candidateValue) => {
    if (!candidateValue || typeof candidateValue !== 'object' || Array.isArray(candidateValue)) throw new Error('review candidate is invalid');
    const candidate = candidateValue as Record<string, unknown>;
    const language = String(candidate.language ?? '').trim();
    if (language && !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language)) {
      throw new Error('review candidate language is invalid');
    }
    const parsed: TerminologyCandidate = {
      ...(language ? { language } : {}),
      source: String(candidate.source ?? '').trim(), system: String(candidate.system ?? '').trim(),
      code: String(candidate.code ?? '').trim(), display: String(candidate.display ?? '').trim(),
    };
    if (!parsed.source || !parsed.system || !parsed.code || !parsed.display) throw new Error('review candidate is invalid');
    return parsed;
  });
  const [capability] = terminologyCapabilities(context);
  const allowed = new Set(capability!.attributes.sources.map((source) => `${source.id}\0${source.system}`));
  if (candidates.some((candidate) => !allowed.has(`${candidate.source}\0${candidate.system}`))) {
    throw new Error('review candidate is outside the governed source policy');
  }
  if (!value.chosen || typeof value.chosen !== 'object' || Array.isArray(value.chosen)) throw new Error('review chosen code is required');
  const chosenValue = value.chosen as Record<string, unknown>;
  const reviewerKind = String(value.reviewerKind ?? '') as ReviewedMappingRecordInput['reviewerKind'];
  const reviewState = String(value.reviewState ?? '') as ReviewedMappingRecordInput['reviewState'];
  if (!['controller', 'member', 'professional'].includes(reviewerKind)) throw new Error('reviewerKind is invalid');
  if (!['pending', 'approved'].includes(reviewState)) throw new Error('reviewState is invalid');
  return {
    ...context, candidates,
    chosen: { system: String(chosenValue.system ?? '').trim(), code: String(chosenValue.code ?? '').trim() },
    reviewerKind, reviewState, terminologyVersion: String(value.terminologyVersion ?? '').trim(),
    ...(typeof value.approvalEvidence === 'string' ? { approvalEvidence: value.approvalEvidence.trim() } : {}),
  };
}

function isQueryError(error: unknown): error is Error {
  if (!(error instanceof Error)) return false;
  return error.message.startsWith('text ')
    || error.message.startsWith('language ')
    || error.message.startsWith('limit ')
    || error.message.startsWith('offset ')
    || error.message.startsWith('count ')
    || error.message.startsWith('version ')
    || error.message.endsWith(' is required')
    || error.message.startsWith('source ')
    || error.message.startsWith('field ')
    || error.message.startsWith('claim ')
    || error.message.startsWith('resourceType ')
    || error.message.startsWith('system ')
    || error.message.startsWith('code ')
    || error.message.startsWith('region ')
    || error.message.startsWith('species ')
    || error.message.startsWith('ncbiTaxonomyId ')
    || error.message.startsWith('targetDisease')
    || error.message.startsWith('content-type ')
    || error.message.startsWith('review ')
    || error.message.startsWith('reviewed mapping ')
    || error.message.startsWith('only a professional ')
    || error.message.startsWith('chosen code ')
    || error.message.startsWith('unsupported_')
    || error.message.startsWith('invalid_');
}

/** Creates the framework-neutral HTTP boundary used by portals through their BFF. */
export function createTerminologyServer(options: ApiOptions) {
  const bearerAuthenticator = options.bearerAuthenticator
    ?? (options.serviceToken ? createTerminologyBearerAuthenticator({ serviceToken: options.serviceToken }) : undefined);
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://terminology.local');
    if (request.method === 'GET' && url.pathname === '/health') {
      send(response, 200, { jsonapi: { version: '1.1' }, meta: { status: 'ok' } });
      return;
    }
    const isCapabilities = request.method === 'GET' && url.pathname === '/v1/terminology/capabilities';
    const isCandidates = request.method === 'GET' && url.pathname === '/v1/terminology/candidates';
    const isLabels = request.method === 'GET' && url.pathname === '/v1/terminology/labels';
    const isValueSetOptions = request.method === 'GET' && url.pathname === '/v1/terminology/value-set-options';
    const isReviewedMatch = request.method === 'GET' && url.pathname === '/v1/terminology/reviewed-match';
    const isReview = request.method === 'POST' && url.pathname === '/v1/terminology/reviews';
    const isManifest = request.method === 'GET' && url.pathname === '/v1/terminology/manifest';
    const isSnapshot = request.method === 'GET' && url.pathname === '/v1/terminology/snapshot';
    if (!isCapabilities && !isCandidates && !isLabels && !isValueSetOptions && !isReviewedMatch && !isReview
      && !isManifest && !isSnapshot) {
      send(response, 404, errorDocument('404', 'not_found', 'Route not found'));
      return;
    }
    if (!await authorized(request, bearerAuthenticator)) {
      send(response, 401, errorDocument('401', 'unauthorized', 'A valid service bearer token is required'));
      return;
    }
    try {
      if (isManifest || isSnapshot) {
        if (!options.snapshotDistribution) throw new Error('terminology_snapshot_distribution_unavailable');
        if (isManifest) send(response, 200, options.snapshotDistribution.manifest);
        else sendSnapshotBytes(response, options.snapshotDistribution.bytes);
        return;
      }
      if (isReviewedMatch) {
        if (!options.reviewedMappings) throw new Error('reviewed_mapping_store_unavailable');
        const input = parseReviewedQuery(url);
        const match = await options.reviewedMappings.findApproved(input);
        send(response, 200, {
          jsonapi: { version: '1.1' },
          data: match ? { type: 'reviewed-terminology-match', id: `${match.system}|${match.code}`, attributes: match } : null,
          meta: { language: input.language, exact: true },
        });
        return;
      }
      if (isReview) {
        if (!options.reviewedMappings) throw new Error('reviewed_mapping_store_unavailable');
        const result = await options.reviewedMappings.record(parseReviewedRecord(await readJsonObject(request)));
        send(response, 201, {
          jsonapi: { version: '1.1' },
          data: { type: 'reviewed-terminology-review', id: result.id, attributes: { reviewState: result.reviewState } },
        });
        return;
      }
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
      if (isLabels) {
        if (!options.candidateService.lookup) throw new Error('exact_lookup_unavailable');
        const input = parseLookupInput(url);
        const labels = await options.candidateService.lookup(input);
        send(response, 200, {
          jsonapi: { version: '1.1' },
          data: labels ? {
            type: 'terminology-label',
            id: `${input.system}|${input.code}`,
            attributes: labels,
          } : null,
          meta: { language: input.language, displayLanguage: 'en' },
        });
        return;
      }
      if (isValueSetOptions) {
        if (!options.candidateService.expandValueSet) throw new Error('value_set_expansion_unavailable');
        send(response, 200, await options.candidateService.expandValueSet(parseValueSetExpansionInput(url)));
        return;
      }
      const input = parseInput(url);
      if (options.reviewedMappings && url.searchParams.get('jurisdiction')?.trim()) {
        const match = await options.reviewedMappings.findApproved(parseReviewedQuery(url));
        if (match) {
          const labels = match.language && options.candidateService.lookup
            ? await options.candidateService.lookup({
                system: match.system, code: match.code, language: input.language, sources: [match.source],
              })
            : undefined;
          const display = labels?.display ?? match.display;
          const displayLanguage = labels?.displayLanguage ?? match.language;
          const text = labels?.text ?? display;
          const textLanguage = labels?.textLanguage ?? displayLanguage;
          send(response, 200, {
            jsonapi: { version: '1.1' },
            data: [{
              type: 'terminology-system', id: match.system,
              attributes: { [match.code]: text },
              meta: {
                language: textLanguage ?? input.language,
                sources: [match.source],
                ...(displayLanguage && textLanguage ? {
                  labels: { [match.code]: { text, textLanguage, display, displayLanguage } },
                } : {}),
              },
            }],
            meta: { count: 1, language: input.language, reviewedExact: true },
          });
          return;
        }
      }
      send(response, 200, await options.candidateService.search(input));
    } catch (error) {
      if (isQueryError(error)) {
        send(response, 400, errorDocument('400', 'invalid_query', error.message));
        return;
      }
      const status = error instanceof Error
        && (error.name === 'UmlsUpstreamError'
          || error.name === 'SnomedFhirUpstreamError'
          || error.name === 'NcbiTaxonomyUpstreamError') ? 502 : 500;
      send(response, status, errorDocument(String(status), status === 502 ? 'terminology_upstream_failed' : 'internal_error', 'Terminology candidates are temporarily unavailable'));
    }
  });
}
