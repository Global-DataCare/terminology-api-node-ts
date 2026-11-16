import { CandidateService } from './candidate-service.js';
import type { CandidateSource, ExactCodeLabelSource, TerminologyCatalogDocument, ValueSetCandidateSource } from './contracts.js';
import type { PostgresTerminologyStore } from './postgres-terminology-store.js';

/** Compose database/upstream retrieval with the mounted catalog presentation layer. */
export function createCandidateService(input: Readonly<{
  candidateSource: CandidateSource;
  catalogs: readonly TerminologyCatalogDocument[];
  postgresStore?: Pick<PostgresTerminologyStore, 'lookup' | 'upsertExactLabels'>;
  snomedValueSets?: ValueSetCandidateSource;
  ncbiTaxonomy?: ExactCodeLabelSource;
  umls?: ExactCodeLabelSource;
}>): CandidateService {
  const { candidateSource, catalogs, postgresStore, snomedValueSets, ncbiTaxonomy, umls } = input;
  return new CandidateService(candidateSource, catalogs, snomedValueSets, {
    lookup: async lookup => {
      const stored = await postgresStore?.lookup(lookup);
      if (stored?.text && stored.display) return stored;
      const resolved = await ncbiTaxonomy?.lookup(lookup) ?? await umls?.lookup(lookup);
      if (resolved && postgresStore) await postgresStore.upsertExactLabels(resolved, 'online-exact-lookup');
      if (!stored) return resolved;
      if (!resolved) return stored;
      return {
        ...resolved, ...stored,
        ...(stored.text ? { text: stored.text, textLanguage: stored.textLanguage } : {}),
        ...(stored.display ? { display: stored.display, displayLanguage: stored.displayLanguage } : {}),
      };
    },
  });
}
