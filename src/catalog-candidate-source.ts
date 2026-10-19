import type {
  CandidateSearchInput,
  CandidateSource,
  TerminologyCandidate,
  TerminologyCatalogDocument,
} from './contracts.js';

function normalized(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('en');
}

const SEARCH_STOP_WORDS = new Set(['and', 'con', 'de', 'del', 'el', 'en', 'la', 'las', 'los', 'of', 'the', 'with']);

function clinicalTokens(value: string): readonly string[] {
  return (normalized(value).match(/[a-z0-9]+/g) ?? [])
    .filter((token) => token.length >= 3 && !SEARCH_STOP_WORDS.has(token));
}

function containsEveryClinicalWord(query: string, display: string): boolean {
  const requested = clinicalTokens(query);
  const available = clinicalTokens(display);
  return requested.length > 0 && requested.every((left) => available.some((right) => (
    left === right || (Math.min(left.length, right.length) >= 5 && (
      left.includes(right) || right.includes(left) || left.slice(0, 5) === right.slice(0, 5)
    ))
  )));
}

function languageRank(requested: string, available: string): number | undefined {
  const request = requested.trim().toLowerCase();
  const candidate = available.trim().toLowerCase();
  if (request === candidate) return 0;
  const requestBase = request.split('-')[0];
  const candidateBase = candidate.split('-')[0];
  if (requestBase !== candidateBase) return undefined;
  if (request.includes('-') && candidate.includes('-')) return undefined;
  return 1;
}

/** Searches only imported, provenance-labelled catalog fragments. */
export class CatalogCandidateSource implements CandidateSource {
  readonly #catalogs: readonly TerminologyCatalogDocument[];

  public constructor(catalogs: readonly TerminologyCatalogDocument[]) {
    this.#catalogs = catalogs;
  }

  public async search(input: CandidateSearchInput): Promise<readonly TerminologyCandidate[]> {
    const query = normalized(input.text);
    const systems = new Set(input.systems ?? []);
    const sources = new Set(input.sources ?? []);
    const codePrefixes = input.codePrefixes ?? [];
    const candidates: Array<TerminologyCandidate & { rank: number; languageRank: number }> = [];

    for (const catalog of this.#catalogs) {
      for (const resource of catalog.data) {
        const lifecycleStatus = resource.meta?.lifecycleStatus ?? catalog.meta?.lifecycleStatus;
        if (lifecycleStatus === 'inactive') continue;
        const source = typeof resource.meta?.source === 'string' ? resource.meta.source : '';
        const terminologyVersion = typeof resource.meta?.versionId === 'string'
          ? resource.meta.versionId
          : typeof catalog.meta?.versionId === 'string' ? catalog.meta.versionId : '';
        const language = resource.language ?? catalog.language ?? '';
        const localeRank = languageRank(input.language, language);
        if (!source || localeRank === undefined) continue;
        if (systems.size > 0 && !systems.has(resource.id)) continue;
        if (sources.size > 0 && !sources.has(source)) continue;
        for (const [code, display] of Object.entries(resource.attributes)) {
          if (codePrefixes.length && !codePrefixes.some((prefix) => code.startsWith(prefix))) continue;
          const searchable = normalized(display);
          const index = searchable.indexOf(query);
          if (index < 0 && !containsEveryClinicalWord(query, display)) continue;
          candidates.push({
            source,
            system: resource.id,
            code,
            display,
            language: language.toLowerCase().split('-')[0]!,
            ...(terminologyVersion ? { terminologyVersion } : {}),
            rank: index === 0 ? 0 : index > 0 ? 1 : 2,
            languageRank: localeRank,
          });
        }
      }
    }
    const identities = new Set<string>();
    return candidates
      .sort((left, right) => left.languageRank - right.languageRank
        || left.rank - right.rank || left.display.localeCompare(right.display))
      .filter((candidate) => {
        const identity = `${candidate.source}\u0000${candidate.system}\u0000${candidate.code}`;
        if (identities.has(identity)) return false;
        identities.add(identity);
        return true;
      })
      .slice(0, input.limit ?? 20)
      .map(({ rank: _rank, languageRank: _languageRank, ...candidate }) => candidate);
  }
}
