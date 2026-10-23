import type { CandidateSearchInput, CandidateSource, TerminologyCandidate } from './contracts.js';

/** Copies authoritative online labels into the normalized local store after each successful lookup. */
export class PersistingCandidateSource implements CandidateSource {
  readonly #upstream: CandidateSource;
  readonly #persist: (candidates: readonly TerminologyCandidate[]) => Promise<void>;

  public constructor(
    upstream: CandidateSource,
    persist: (candidates: readonly TerminologyCandidate[]) => Promise<void>,
  ) {
    this.#upstream = upstream;
    this.#persist = persist;
  }

  public async search(input: CandidateSearchInput): Promise<readonly TerminologyCandidate[]> {
    const candidates = await this.#upstream.search(input);
    if (candidates.length) await this.#persist(candidates);
    return candidates;
  }
}
