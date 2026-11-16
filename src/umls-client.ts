import type {
  CandidateSearchInput,
  CandidateSource,
  ExactCodeLabels,
  ExactCodeLabelSource,
  ExactCodeLookupInput,
  TerminologyCandidate,
} from './contracts.js';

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

export type UmlsSourceMetadata = Readonly<{
  source: string;
  language: string;
  version: string;
  name: string;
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
  /** Membership filters required before a hosted full edition can serve a bounded source such as GPS. */
  sourceScopeCodeFilters?: Readonly<Record<string, ReadonlySet<string>>>;
  /** Version of the verified bounded membership set, not the hosted label edition. */
  sourceScopeVersions?: Readonly<Record<string, string>>;
}>;

/** Server-only adapter for the NLM UMLS REST search endpoint. */
export class UmlsClient implements CandidateSource, ExactCodeLabelSource {
  readonly #apiKey: string;
  readonly #baseUrl: URL;
  readonly #fetch: typeof globalThis.fetch;
  readonly #systemSources: Readonly<Record<string, readonly string[]>>;
  readonly #sourceSystems: ReadonlyMap<string, string>;
  readonly #sourceScopeCodeFilters: Readonly<Record<string, ReadonlySet<string>>>;
  readonly #sourceScopeVersions: Readonly<Record<string, string>>;

  public constructor(options: UmlsClientOptions) {
    if (!options.apiKey.trim()) throw new Error('UMLS_API_KEY is required');
    this.#apiKey = options.apiKey;
    this.#baseUrl = new URL((options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '') + '/');
    this.#fetch = options.fetch ?? globalThis.fetch;
    this.#systemSources = options.systemSources ?? DEFAULT_SYSTEM_SOURCES;
    this.#sourceScopeCodeFilters = options.sourceScopeCodeFilters ?? {};
    this.#sourceScopeVersions = options.sourceScopeVersions ?? {};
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
      const canonicalSource = this.#canonicalSourceScope(source, input.sources);
      const membership = this.#sourceScopeCodeFilters[canonicalSource];
      if (membership && !membership.has(code)) continue;
      candidates.push({
        source: canonicalSource,
        system,
        code,
        display,
        language: source === 'SCTSPA' ? 'es' : 'en',
        ...(membership && this.#sourceScopeVersions[canonicalSource]
          ? { terminologyVersion: this.#sourceScopeVersions[canonicalSource] } : {}),
      });
      if (candidates.length >= limit) break;
    }
    return candidates;
  }

  /** Resolves labels by immutable source code; it never infers one code from free text. */
  public async lookup(input: ExactCodeLookupInput): Promise<ExactCodeLabels | undefined> {
    const requested = this.#governedHostedSources(
      this.#resolveSources([input.system]), input.sources, input.language,
    );
    const english = this.#governedHostedSources(
      this.#resolveSources([input.system]), input.sources, 'en',
    );
    const localSource = requested[0];
    const englishSource = english[0];
    if (!localSource && !englishSource) return undefined;
    const canonicalScope = input.sources?.length === 1 ? input.sources[0]! : undefined;
    const membership = canonicalScope ? this.#sourceScopeCodeFilters[canonicalScope] : undefined;
    if (membership && !membership.has(input.code)) return undefined;
    const requestedLanguage = input.language.trim().toLowerCase().split('-')[0] || 'und';
    const localSourceHasRequestedLanguage = requestedLanguage === 'en' || localSource === 'SCTSPA';
    const [text, display] = await Promise.all([
      localSource && localSourceHasRequestedLanguage ? this.#lookupSourceCode(localSource, input.code) : undefined,
      englishSource ? this.#lookupSourceCode(englishSource, input.code) : undefined,
    ]);
    if (!text && !display) return undefined;
    return {
      system: input.system,
      code: input.code,
      ...(input.version ? { version: input.version } : {}),
      ...(text ? { text, textLanguage: localSource === 'SCTSPA' ? 'es' : 'en' } : {}),
      ...(display ? { display, displayLanguage: 'en' as const } : {}),
    };
  }

  /** Returns the installed UMLS source languages and pinned source versions used by deployment admission. */
  public async sourceMetadata(requiredSources: readonly string[]): Promise<readonly UmlsSourceMetadata[]> {
    const url = new URL('metadata/current/sources', this.#baseUrl);
    url.searchParams.set('apiKey', this.#apiKey);
    const response = await this.#fetch(url, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new UmlsUpstreamError(response.status);
    const body = await response.json() as { result?: readonly Readonly<{
      abbreviation?: unknown;
      expandedForm?: unknown;
      preferredName?: unknown;
      language?: Readonly<{ abbreviation?: unknown; expandedForm?: unknown }>;
    }>[] };
    const required = new Set(requiredSources);
    return (body.result ?? []).flatMap((item) => {
      const source = typeof item.abbreviation === 'string' ? item.abbreviation : '';
      const name = typeof item.preferredName === 'string' ? item.preferredName
        : typeof item.expandedForm === 'string' ? item.expandedForm : '';
      const language = typeof item.language?.abbreviation === 'string'
        ? item.language.abbreviation.toLowerCase()
        : '';
      const version = name.match(/(?:19|20)\d{2}(?:[_-]?\d{2}(?:[_-]?\d{2})?)?/)?.[0]?.replaceAll('_', '') ?? '';
      return required.has(source) && name && language && version ? [{ source, language, version, name }] : [];
    });
  }

  async #lookupSourceCode(source: string, code: string): Promise<string | undefined> {
    const url = new URL('search/current', this.#baseUrl);
    url.searchParams.set('string', code);
    url.searchParams.set('returnIdType', 'code');
    url.searchParams.set('inputType', 'sourceUi');
    url.searchParams.set('searchType', 'exact');
    url.searchParams.set('includeObsolete', 'false');
    url.searchParams.set('includeSuppressible', 'false');
    url.searchParams.set('pageSize', '10');
    url.searchParams.set('sabs', source);
    url.searchParams.set('apiKey', this.#apiKey);
    const response = await this.#fetch(url, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new UmlsUpstreamError(response.status);
    const body = await response.json() as { result?: { results?: UmlsSearchResult[] } };
    const exact = (body.result?.results ?? []).find((item) => (
      item.rootSource === source && item.ui === code && typeof item.name === 'string' && item.name.trim()
    ));
    return typeof exact?.name === 'string' ? exact.name.trim() : undefined;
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
      if (scope === 'SNOMED_GPS' && this.#sourceScopeCodeFilters.SNOMED_GPS) {
        const languageCode = language.trim().toLowerCase().split('-')[0];
        const edition = languageCode === 'es' ? 'SCTSPA' : 'SNOMEDCT_US';
        if (availableSources.includes(edition)) resolved.push(edition);
      }
      // ATCVET remains a local catalog scope.
    }
    return [...new Set(resolved)];
  }

  #canonicalSourceScope(source: string, requestedScopes: readonly string[] | undefined): string {
    if (!requestedScopes?.length || requestedScopes.includes(source)) return source;
    if ((source === 'SCTSPA' || source === 'SNOMEDCT_US') && requestedScopes.includes('SNOMED_CT')) {
      return 'SNOMED_CT';
    }
    if ((source === 'SCTSPA' || source === 'SNOMEDCT_US') && requestedScopes.includes('SNOMED_GPS')) {
      return 'SNOMED_GPS';
    }
    return source;
  }
}
