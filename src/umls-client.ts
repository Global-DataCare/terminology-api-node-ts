import type { CandidateSearchInput, CandidateSource, TerminologyCandidate } from './contracts.js';

const DEFAULT_BASE_URL = 'https://uts-ws.nlm.nih.gov/rest';

const DEFAULT_SYSTEM_SOURCES: Readonly<Record<string, readonly string[]>> = {
  'http://loinc.org': ['LNC'],
  'http://snomed.info/sct': ['SNOMEDCT_US', 'SNOMEDCT_VET', 'SCTSPA'],
  'http://hl7.org/fhir/sid/icd-10': ['ICD10'],
  'http://hl7.org/fhir/sid/icd-10-cm': ['ICD10CM'],
  'http://www.nlm.nih.gov/research/umls/rxnorm': ['RXNORM'],
  'http://unitsofmeasure.org': ['UCUM'],
  'http://www.whocc.no/atc': ['ATC'],
};

type UmlsSearchResult = Readonly<{
  ui?: unknown;
  rootSource?: unknown;
  name?: unknown;
}>;

const SEARCH_STOP_WORDS = new Set([
  'and', 'con', 'del', 'des', 'de', 'el', 'en', 'for', 'la', 'las', 'los', 'of', 'the', 'with',
]);

function comparableTokens(value: string): readonly string[] {
  return (value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((token) => token.length >= 3 && !SEARCH_STOP_WORDS.has(token));
}

function sharesClinicalTerm(text: string, code: string, display: string): boolean {
  if (text.trim().toLowerCase() === code.trim().toLowerCase()) return true;
  const requested = comparableTokens(text);
  const candidate = comparableTokens(display);
  return requested.some((left) => candidate.some((right) => {
    if (left === right) return true;
    const sharedPrefixLength = Math.min(5, left.length, right.length);
    return sharedPrefixLength === 5 && (
      left.includes(right) || right.includes(left)
      || left.slice(0, sharedPrefixLength) === right.slice(0, sharedPrefixLength)
    );
  }));
}

function isUsableSourceCode(source: string, code: string): boolean {
  if (source === 'LNC') return /^\d{1,7}-[\dX]$/.test(code);
  if (source === 'ICD10' || source === 'ICD10CM') {
    return /^[A-Z][0-9][0-9A-Z](?:\.[0-9A-Z]{1,4})?$/.test(code);
  }
  if (source.startsWith('SNOMEDCT_') || source === 'SCTSPA' || source === 'RXNORM') {
    return /^\d+$/.test(code);
  }
  return true;
}

export class UmlsUpstreamError extends Error {
  public constructor(status: number) {
    super(`UMLS request failed with status ${status}`);
    this.name = 'UmlsUpstreamError';
  }
}

export type UmlsClientOptions = Readonly<{
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
  systemSources?: Readonly<Record<string, readonly string[]>>;
}>;

/** Server-only adapter for the NLM UMLS REST search endpoint. */
export class UmlsClient implements CandidateSource {
  readonly #apiKey: string;
  readonly #baseUrl: URL;
  readonly #fetch: typeof globalThis.fetch;
  readonly #systemSources: Readonly<Record<string, readonly string[]>>;
  readonly #sourceSystems: ReadonlyMap<string, string>;

  public constructor(options: UmlsClientOptions) {
    if (!options.apiKey.trim()) throw new Error('UMLS_API_KEY is required');
    this.#apiKey = options.apiKey;
    this.#baseUrl = new URL((options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '') + '/');
    this.#fetch = options.fetch ?? globalThis.fetch;
    this.#systemSources = options.systemSources ?? DEFAULT_SYSTEM_SOURCES;
    this.#sourceSystems = new Map(
      Object.entries(this.#systemSources).flatMap(([system, sources]) => (
        sources.map((source) => [source, system] as const)
      )),
    );
  }

  public async search(input: CandidateSearchInput): Promise<readonly TerminologyCandidate[]> {
    const sources = this.#resolveSources(input.systems);
    const governedSources = this.#governedHostedSources(sources, input.sources, input.language);
    if (governedSources.length === 0) return [];
    const url = new URL('search/current', this.#baseUrl);
    url.searchParams.set('string', input.text);
    url.searchParams.set('returnIdType', 'code');
    url.searchParams.set('searchType', 'words');
    // UMLS documents that `words` requires every query word; partial search
    // deliberately relaxes that invariant and can surface unrelated terms.
    url.searchParams.set('partialSearch', 'false');
    url.searchParams.set('includeObsolete', 'false');
    url.searchParams.set('includeSuppressible', 'false');
    url.searchParams.set('pageSize', '200');
    url.searchParams.set('sabs', governedSources.join(','));
    if (input.semanticGroup) url.searchParams.set('semanticGroups', input.semanticGroup);
    url.searchParams.set('apiKey', this.#apiKey);

    const response = await this.#fetch(url, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new UmlsUpstreamError(response.status);
    const body = await response.json() as { result?: { results?: UmlsSearchResult[] } };
    const limit = Math.max(1, Math.min(50, Math.trunc(input.limit ?? 20)));
    const candidates: TerminologyCandidate[] = [];

    for (const item of body.result?.results ?? []) {
      const source = typeof item.rootSource === 'string' ? item.rootSource : '';
      const system = this.#sourceSystems.get(source);
      const code = typeof item.ui === 'string' ? item.ui.trim() : '';
      const display = typeof item.name === 'string' ? item.name.trim() : '';
      if (!system || !code || !display || !governedSources.includes(source)
        || !isUsableSourceCode(source, code) || !sharesClinicalTerm(input.text, code, display)) continue;
      candidates.push({
        source: this.#canonicalSourceScope(source, input.sources),
        system,
        code,
        display,
      });
      if (candidates.length >= limit) break;
    }
    return candidates;
  }

  #resolveSources(systems: readonly string[] | undefined): string[] {
    const requested = systems?.length ? systems : Object.keys(this.#systemSources);
    // A composite request may deliberately target a catalog-only system such
    // as ATCvet. This adapter contributes no candidates in that case; it must
    // not fail the catalog adapter's otherwise valid result.
    return [...new Set(requested.flatMap((system) => this.#systemSources[system] ?? []))];
  }

  #governedHostedSources(
    availableSources: readonly string[],
    requestedScopes: readonly string[] | undefined,
    language: string,
  ): string[] {
    if (!requestedScopes?.length) return [...availableSources];
    const resolved: string[] = [];
    for (const scope of requestedScopes) {
      if (availableSources.includes(scope)) {
        resolved.push(scope);
        continue;
      }
      if (scope === 'SNOMED_CT') {
        const languageCode = language.trim().toLowerCase().split('-')[0];
        const edition = languageCode === 'es' ? 'SCTSPA' : 'SNOMEDCT_US';
        if (availableSources.includes(edition)) resolved.push(edition);
      }
      // SNOMED_GPS and ATCVET are local catalog scopes, not UMLS SAB names.
    }
    return [...new Set(resolved)];
  }

  #canonicalSourceScope(source: string, requestedScopes: readonly string[] | undefined): string {
    if (!requestedScopes?.length || requestedScopes.includes(source)) return source;
    if ((source === 'SCTSPA' || source === 'SNOMEDCT_US') && requestedScopes.includes('SNOMED_CT')) {
      return 'SNOMED_CT';
    }
    return source;
  }
}
