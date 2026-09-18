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
  /** Required creation subset; constrained fields must never fall back to an unconstrained source. */
  valueSet?: import('./ips-value-sets.js').CanonicalValueSet;
}>;

export type TerminologyCandidate = Readonly<{
  source: string;
  system: string;
  code: string;
  display: string;
  language?: string;
  terminologyVersion?: string;
}>;

export interface CandidateSource {
  search(input: CandidateSearchInput): Promise<readonly TerminologyCandidate[]>;
}

export interface ValueSetCandidateSource extends CandidateSource {
  lookup(input: ExactCodeLookupInput): Promise<ExactCodeLabels | undefined>;
}

export type ReviewedMappingContext = Readonly<{
  text: string;
  language: string;
  fhirVersion: string;
  sector: string;
  jurisdiction: string;
  resourceType: string;
  field: string;
}>;

export type ReviewedMappingRecordInput = ReviewedMappingContext & Readonly<{
  candidates: readonly TerminologyCandidate[];
  chosen: Readonly<{ system: string; code: string }>;
  reviewerKind: 'controller' | 'member' | 'professional';
  reviewState: 'pending' | 'approved';
  terminologyVersion: string;
  /** Opaque professional attestation/audit reference; its keyed digest alone is stored. */
  approvalEvidence?: string;
}>;

export interface ReviewedMappingStore {
  record(input: ReviewedMappingRecordInput): Promise<Readonly<{ id: string; reviewState: 'pending' | 'approved' }>>;
  findApproved(input: ReviewedMappingContext): Promise<TerminologyCandidate | undefined>;
}

export type ExactCodeLookupInput = Readonly<{
  system: string;
  code: string;
  version?: string;
  language: string;
  sources?: readonly string[];
  valueSet?: import('./ips-value-sets.js').CanonicalValueSet;
}>;

export type ExactCodeLabels = Readonly<{
  system: string;
  code: string;
  version?: string;
  text?: string;
  display?: string;
  textLanguage?: string;
  displayLanguage?: 'en';
  valueSetMember?: true;
  terminologyVersion?: string;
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
    terminologyVersions?: Readonly<Record<string, string>>;
  }>;
}>;
