import type {
  ResolvedLabelProvenance,
  CandidateSearchInput,
  CandidateSource,
  ExactCodeLabelSource,
  ExactCodeLabels,
  ExactCodeLookupInput,
  TerminologyCandidateDocument,
  TerminologyCatalogDocument,
  ValueSetCandidateSource,
  ValueSetExpansionInput,
  ValueSetOptionsDocument,
} from './contracts.js';
import { catalogLabelProvenance } from './catalog-label-provenance.js';

function normalizedLanguage(value: string | undefined): string {
  return (value ?? '').trim().replaceAll('_', '-').toLowerCase();
}

function languageCandidates(value: string): readonly string[] {
  const locale = normalizedLanguage(value);
  const base = locale.split('-')[0] ?? '';
  return [...new Set([locale, base].filter(Boolean))];
}

type LocalLabel = Readonly<{ display: string; language: string; source?: string; active?: boolean; terminologyVersion?: string; provenance?: ResolvedLabelProvenance }>;

/** Resolves UMLS candidates and reviewed catalog labels without changing code identity. */
export class CandidateService {
  readonly #source: CandidateSource;
  readonly #labels = new Map<string, LocalLabel[]>();
  readonly #valueSetSource: ValueSetCandidateSource | undefined;
  readonly #exactLabelSource: ExactCodeLabelSource | undefined;

  public constructor(
    source: CandidateSource,
    catalogs: readonly TerminologyCatalogDocument[] = [],
    valueSetSource?: ValueSetCandidateSource,
    exactLabelSource?: ExactCodeLabelSource,
  ) {
    this.#source = source;
    this.#valueSetSource = valueSetSource;
    this.#exactLabelSource = exactLabelSource;
    for (const catalog of catalogs) {
      const documentLanguage = normalizedLanguage(catalog.language);
      for (const resource of catalog.data) {
        const language = normalizedLanguage(resource.language) || documentLanguage;
        const source = typeof resource.meta?.source === 'string' ? resource.meta.source : undefined;
        if (!language || !resource.id) continue;
        const provenance = catalogLabelProvenance(catalog, resource, source ?? '');
        const version = resource.meta?.versionId ?? catalog.meta?.versionId ?? catalog.version;
        for (const [code, display] of Object.entries(resource.attributes)) {
          if (code && display) {
            const lifecycleStatus = resource.meta?.lifecycleStatus ?? catalog.meta?.lifecycleStatus;
            const active = lifecycleStatus === 'active' ? true : lifecycleStatus === 'inactive' ? false : undefined;
            const label = { display, language, ...(source ? { source } : {}), ...(active === undefined ? {} : { active }),
              ...(typeof version === 'string' ? { terminologyVersion: version } : {}),
              ...(provenance ? { provenance: { sourceId: provenance.sourceId, sourceVersion: provenance.sourceVersion, policy: provenance.policy, designation: provenance.designations[code]! } } : {}),
            };
            for (const indexedLanguage of new Set([language, language.split('-')[0]!])) {
              const key = this.#key(indexedLanguage, resource.id, code);
              const labels = this.#labels.get(key) ?? [];
              labels.push(label);
              this.#labels.set(key, labels);
            }
          }
        }
      }
    }
  }

  public async search(input: CandidateSearchInput): Promise<TerminologyCandidateDocument> {
    if (input.valueSet && !this.#valueSetSource) throw new Error('value_set_source_unavailable');
    const candidates = await (input.valueSet ? this.#valueSetSource! : this.#source).search(input);
    const resources = new Map<string, {
      attributes: Record<string, string>;
      labels: Record<string, { text: string; display: string; textLanguage: string; displayLanguage: 'en'; textProvenance?: ResolvedLabelProvenance }>;
      languages: Set<string>;
      sources: Set<string>;
    }>();
    const identities = new Set<string>();
    const terminologyVersions: Record<string, string> = {};
    let count = 0;

    for (const candidate of candidates) {
      const identity = `${candidate.system}\u0000${candidate.code}`;
      if (candidate.terminologyVersion) {
        const priorVersion = terminologyVersions[candidate.system];
        if (priorVersion && priorVersion !== candidate.terminologyVersion) {
          throw new Error('mixed_terminology_versions');
        }
        terminologyVersions[candidate.system] = candidate.terminologyVersion;
      }
      let resource = resources.get(candidate.system);
      if (!resource) {
        resource = { attributes: {}, labels: {}, languages: new Set(), sources: new Set() };
        resources.set(candidate.system, resource);
      }
      resource.sources.add(candidate.source);
      if (identities.has(identity)) continue;
      identities.add(identity);

      const local = this.#lookup(input.language, candidate.system, candidate.code, [candidate.source]);
      const international = this.#lookup('en', candidate.system, candidate.code, [candidate.source]);
      const candidateLanguage = normalizedLanguage(candidate.language);
      const requestedLanguages = languageCandidates(input.language);
      const candidateIsRequested = candidateLanguage
        ? requestedLanguages.includes(candidateLanguage) || requestedLanguages.includes(candidateLanguage.split('-')[0]!)
        : false;
      const candidateIsEnglish = candidateLanguage === 'en' || candidateLanguage.startsWith('en-');
      const exact = input.claim && this.#exactLabelSource && (!local || !international)
        ? await this.#exactLabelSource.lookup({
            system: candidate.system,
            code: candidate.code,
            language: input.language,
            sources: [candidate.source],
          })
        : undefined;
      const text = local?.display ?? exact?.text ?? (candidateIsRequested ? candidate.display : candidate.display);
      const display = international?.display ?? exact?.display ?? (candidateIsEnglish ? candidate.display : undefined);
      if (input.claim && !display) throw new Error('canonical_english_label_missing');
      Object.defineProperty(resource.attributes, candidate.code, {
        value: text,
        enumerable: true,
        configurable: true,
        writable: true,
      });
      resource.languages.add(local?.language ?? candidate.language ?? 'und');
      if (input.claim) {
        resource.labels[candidate.code] = {
          text,
          display: display!,
          textLanguage: local?.language ?? exact?.textLanguage ?? candidate.language ?? 'und',
          displayLanguage: 'en',
          ...(local?.provenance ? { textProvenance: local.provenance } : {}),
        };
      }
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
          ...(input.claim ? { labels: resource.labels } : {}),
        },
      })),
      meta: {
        count, language: input.language,
        ...(Object.keys(terminologyVersions).length ? { terminologyVersions } : {}),
        ...(input.claim ? { claim: input.claim } : {}),
        ...(input.ncbiTaxonomyId ? { ncbiTaxonomyId: input.ncbiTaxonomyId } : {}),
      },
    };
  }

  /** Resolves reviewed labels for one exact code; it never performs text search or code inference. */
  public async lookup(input: ExactCodeLookupInput): Promise<ExactCodeLabels | undefined> {
    if (input.valueSet) {
      if (!this.#valueSetSource) throw new Error('value_set_source_unavailable');
      return await this.#valueSetSource.lookup(input);
    }
    const text = this.#lookup(input.language, input.system, input.code, input.sources);
    const display = this.#lookup('en', input.system, input.code, input.sources);
    if (!text && !display) return await this.#exactLabelSource?.lookup(input);
    return {
      system: input.system,
      code: input.code,
      ...(input.version ? { version: input.version } : {}),
      ...(text ? { text: text.display, textLanguage: text.language } : {}),
      ...(display ? { display: display.display, displayLanguage: 'en' as const } : {}),
      ...(text?.active !== undefined ? { active: text.active } : display?.active !== undefined ? { active: display.active } : {}),
      ...(text?.provenance ? { textProvenance: text.provenance } : {}),
      ...(text?.terminologyVersion ? { terminologyVersion: text.terminologyVersion } : {}),
    };
  }

  /** Returns one UI-safe page from the ValueSet bound by server capability policy. */
  public async expandValueSet(input: ValueSetExpansionInput): Promise<ValueSetOptionsDocument> {
    if (!this.#valueSetSource) throw new Error('value_set_source_unavailable');
    const page = await this.#valueSetSource.expandValueSet(input);
    return {
      jsonapi: { version: '1.1' },
      data: page.options.map((option) => ({
        type: 'terminology-option',
        id: `${option.system}|${option.code}`,
        attributes: option,
      })),
      meta: {
        count: page.options.length,
        total: page.total,
        offset: page.offset,
        language: input.language,
        resourceType: input.resourceType,
        field: input.field,
        claim: input.claim,
        valueSet: input.valueSet,
        ...(page.terminologyVersions ? { terminologyVersions: page.terminologyVersions } : {}),
      },
    };
  }

  #lookup(language: string, system: string, code: string, sources?: readonly string[]): LocalLabel | undefined {
    for (const candidate of languageCandidates(language)) {
      const labels = this.#labels.get(this.#key(candidate, system, code)) ?? [];
      const label = labels.find((value) => !sources?.length || !value.source || sources.includes(value.source));
      if (label) return label;
    }
    return undefined;
  }

  #key(language: string, system: string, code: string): string {
    return `${language}\u0000${system}\u0000${code}`;
  }
}
