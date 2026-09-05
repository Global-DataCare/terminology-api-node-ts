import type {
  CandidateSearchInput,
  CandidateSource,
  TerminologyCandidateDocument,
  TerminologyCatalogDocument,
} from './contracts.js';

function normalizedLanguage(value: string | undefined): string {
  return (value ?? '').trim().replaceAll('_', '-').toLowerCase();
}

function languageCandidates(value: string): readonly string[] {
  const locale = normalizedLanguage(value);
  const base = locale.split('-')[0] ?? '';
  return [...new Set([locale, base].filter(Boolean))];
}

type LocalLabel = Readonly<{ display: string; language: string }>;

/** Resolves UMLS candidates and reviewed catalog labels without changing code identity. */
export class CandidateService {
  readonly #source: CandidateSource;
  readonly #labels = new Map<string, LocalLabel>();

  public constructor(
    source: CandidateSource,
    catalogs: readonly TerminologyCatalogDocument[] = [],
  ) {
    this.#source = source;
    for (const catalog of catalogs) {
      const documentLanguage = normalizedLanguage(catalog.language);
      for (const resource of catalog.data) {
        const language = normalizedLanguage(resource.language) || documentLanguage;
        if (!language || !resource.id) continue;
        for (const [code, display] of Object.entries(resource.attributes)) {
          if (code && display) this.#labels.set(this.#key(language, resource.id, code), { display, language });
        }
      }
    }
  }

  public async search(input: CandidateSearchInput): Promise<TerminologyCandidateDocument> {
    const candidates = await this.#source.search(input);
    const resources = new Map<string, {
      attributes: Record<string, string>;
      languages: Set<string>;
      sources: Set<string>;
    }>();
    const identities = new Set<string>();
    let count = 0;

    for (const candidate of candidates) {
      const identity = `${candidate.system}\u0000${candidate.code}`;
      let resource = resources.get(candidate.system);
      if (!resource) {
        resource = { attributes: {}, languages: new Set(), sources: new Set() };
        resources.set(candidate.system, resource);
      }
      resource.sources.add(candidate.source);
      if (identities.has(identity)) continue;
      identities.add(identity);

      const local = this.#lookup(input.language, candidate.system, candidate.code);
      Object.defineProperty(resource.attributes, candidate.code, {
        value: local?.display ?? candidate.display,
        enumerable: true,
        configurable: true,
        writable: true,
      });
      resource.languages.add(local?.language ?? candidate.language ?? 'und');
      count += 1;
    }

    return {
      jsonapi: { version: '1.1' },
      data: [...resources.entries()].map(([system, resource]) => ({
        type: 'terminology-system',
        id: system,
        attributes: resource.attributes,
        meta: {
          language: resource.languages.size === 1 ? [...resource.languages][0]! : 'mul',
          sources: [...resource.sources],
        },
      })),
      meta: { count, language: input.language },
    };
  }

  #lookup(language: string, system: string, code: string): LocalLabel | undefined {
    for (const candidate of languageCandidates(language)) {
      const label = this.#labels.get(this.#key(candidate, system, code));
      if (label) return label;
    }
    return undefined;
  }

  #key(language: string, system: string, code: string): string {
    return `${language}\u0000${system}\u0000${code}`;
  }
}
