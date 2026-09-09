export type TerminologyCatalogResource = Readonly<{
  type?: string;
  id: string;
  language?: string;
  attributes: Readonly<Record<string, string>>;
  meta?: Readonly<Record<string, unknown>>;
}>;

export type TerminologyCatalogDocument = Readonly<{
  id?: string;
  language?: string;
  version?: string;
  data: readonly TerminologyCatalogResource[];
  meta?: Readonly<Record<string, unknown>>;
}>;

export type CandidateSearchInput = Readonly<{
  text: string;
  language: string;
  systems?: readonly string[];
  /** Exact source scopes selected by the governed use-case policy. */
  sources?: readonly string[];
  limit?: number;
}>;

export type TerminologyCandidate = Readonly<{
  source: string;
  system: string;
  code: string;
  display: string;
  language?: string;
}>;

export interface CandidateSource {
  search(input: CandidateSearchInput): Promise<readonly TerminologyCandidate[]>;
}

export type ExactCodeLookupInput = Readonly<{
  system: string;
  code: string;
  version?: string;
  language: string;
  sources?: readonly string[];
}>;

export type ExactCodeLabels = Readonly<{
  system: string;
  code: string;
  version?: string;
  text?: string;
  display?: string;
  textLanguage?: string;
  displayLanguage?: 'en';
}>;

export type TerminologySystemResource = Readonly<{
  type: 'terminology-system';
  id: string;
  attributes: Readonly<Record<string, string>>;
  meta: Readonly<{
    language: string;
    sources: readonly string[];
  }>;
}>;

export type TerminologyCandidateDocument = Readonly<{
  jsonapi: Readonly<{ version: '1.1' }>;
  data: readonly TerminologySystemResource[];
  meta: Readonly<{
    count: number;
    language: string;
  }>;
}>;
