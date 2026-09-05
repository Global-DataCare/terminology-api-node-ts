import type { CandidateSearchInput, CandidateSource, TerminologyCandidate } from './contracts.js';

/** Fan-out adapter that preserves every candidate's original source scope. */
export class CompositeCandidateSource implements CandidateSource {
  readonly #sources: readonly CandidateSource[];

  public constructor(sources: readonly CandidateSource[]) {
    this.#sources = sources;
  }

  public async search(input: CandidateSearchInput): Promise<readonly TerminologyCandidate[]> {
    const batches = await Promise.all(this.#sources.map((source) => source.search(input)));
    const identities = new Set<string>();
    const combined: TerminologyCandidate[] = [];
    for (const candidate of batches.flat()) {
      const identity = `${candidate.source}\u0000${candidate.system}\u0000${candidate.code}`;
      if (identities.has(identity)) continue;
      identities.add(identity);
      combined.push(candidate);
      if (combined.length >= (input.limit ?? 20)) break;
    }
    return combined;
  }
}
