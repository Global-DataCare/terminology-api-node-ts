import type {
  CandidateSearchInput,
  CandidateSource,
  TerminologyCandidate,
  TerminologyCatalogDocument,
} from './contracts.js';

function normalized(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('en');
}

function languageMatches(requested: string, available: string): boolean {
  const request = requested.trim().toLowerCase();
  const candidate = available.trim().toLowerCase();
  return request === candidate || request.split('-')[0] === candidate.split('-')[0];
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
    const candidates: Array<TerminologyCandidate & { rank: number }> = [];

    for (const catalog of this.#catalogs) {
      for (const resource of catalog.data) {
        const lifecycleStatus = resource.meta?.lifecycleStatus ?? catalog.meta?.lifecycleStatus;
        if (lifecycleStatus === 'inactive') continue;
        const source = typeof resource.meta?.source === 'string' ? resource.meta.source : '';
        const language = resource.language ?? catalog.language ?? '';
        if (!source || !languageMatches(input.language, language)) continue;
        if (systems.size > 0 && !systems.has(resource.id)) continue;
        if (sources.size > 0 && !sources.has(source)) continue;
        for (const [code, display] of Object.entries(resource.attributes)) {
          if (codePrefixes.length && !codePrefixes.some((prefix) => code.startsWith(prefix))) continue;
          const searchable = normalized(display);
          const index = searchable.indexOf(query);
          if (index < 0) continue;
          candidates.push({
            source,
            system: resource.id,
            code,
            display,
            language: language.toLowerCase().split('-')[0]!,
            rank: index === 0 ? 0 : 1,
          });
        }
      }
    }
    return candidates
      .sort((left, right) => left.rank - right.rank || left.display.localeCompare(right.display))
      .slice(0, input.limit ?? 20)
      .map(({ rank: _rank, ...candidate }) => candidate);
  }
}
