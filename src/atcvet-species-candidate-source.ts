import { AtcVetImmunologicalSpecies } from './atcvet-species.js';
import type { CandidateSearchInput, CandidateSource, TerminologyCandidate } from './contracts.js';
import { TerminologySourceScopes, TerminologySystems } from './veterinary-use-case-policy.js';

function normalized(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('en');
}

/**
 * Retrieves only the closed NCBI species set that can scope an ATCvet QI
 * search. Selection remains the responsibility of DataConv/model/reviewer.
 */
export class AtcVetSpeciesCandidateSource implements CandidateSource {
  public async search(input: CandidateSearchInput): Promise<readonly TerminologyCandidate[]> {
    if (input.systems?.length && !input.systems.includes(TerminologySystems.NcbiTaxonomy)) return [];
    if (input.sources?.length && !input.sources.includes(TerminologySourceScopes.NcbiTaxonomy)) return [];
    const query = normalized(input.text);
    if (!query) return [];
    return AtcVetImmunologicalSpecies
      .filter((species) => normalized(species.scientificName).startsWith(query)
        || normalized(species.commonName).startsWith(query))
      .slice(0, input.limit ?? 20)
      .map((species) => ({
        system: TerminologySystems.NcbiTaxonomy,
        code: species.ncbiTaxonomyId,
        display: species.scientificName,
        language: 'en',
        source: TerminologySourceScopes.NcbiTaxonomy,
      }));
  }
}
