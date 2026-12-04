import type { ClinicalTerminologyCandidate } from 'sos-data-utils-ts/clinical-terminology';
import type { TerminologyLabelDesignation, TerminologyLabelProvenance } from 'terminology-data-utils-ts';

export type ResolvedLabelProvenance = Pick<TerminologyLabelProvenance, 'sourceId' | 'sourceVersion' | 'policy'>
  & Readonly<{ designation: TerminologyLabelDesignation }>;

export type TerminologyCatalogResource = Readonly<{
  type?: 'terminology-system' | 'terminology-value-set';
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
  /** Optional canonical Coding.system URI selected by the caller. */
  system?: string;
  /** Optional non-identifying clinical specialty context used by candidate sources. */
  specialty?: string;
  /** Server-derived UMLS semantic group for the governed FHIR resource family. */
  semanticGroup?: string;
  /** Exact source scopes selected by the governed use-case policy. */
  sources?: readonly string[];
  limit?: number;
  /** Required creation subset; constrained fields must never fall back to an unconstrained source. */
  valueSet?: import('./ips-value-sets.js').CanonicalValueSet;
  jurisdiction?: string;
  /** Canonical FHIR SearchParameter flat claim selected by the BFF. */
  claim?: string;
  /** Exact animal species context; it constrains ATCvet QI candidates. */
  ncbiTaxonomyId?: string;
  /** Server-derived terminology code prefixes, never caller-authored. */
  codePrefixes?: readonly string[];
}>;

export type ValueSetExpansionInput = Readonly<{
  language: string;
  jurisdiction?: string;
  version?: string;
  offset: number;
  count: number;
  resourceType: string;
  field: string;
  claim: string;
  valueSet: import('./ips-value-sets.js').CanonicalValueSet;
}>;

export type ValueSetOption = Readonly<{
  system: string;
  code: string;
  display: string;
  localizedDisplay: string;
  resolvedLanguage: string;
  fallbackUsed: boolean;
}>;

export type ValueSetExpansionPage = Readonly<{
  options: readonly ValueSetOption[];
  total: number;
  offset: number;
  terminologyVersions?: Readonly<Record<string, string>>;
}>;

export type ValueSetOptionsDocument = Readonly<{
  jsonapi: Readonly<{ version: '1.1' }>;
  data: readonly Readonly<{
    type: 'terminology-option';
    id: string;
    attributes: ValueSetOption;
  }>[];
  meta: Readonly<{
    count: number;
    total: number;
    offset: number;
    language: string;
    resourceType: string;
    field: string;
    claim: string;
    valueSet: import('./ips-value-sets.js').CanonicalValueSet;
    terminologyVersions?: Readonly<Record<string, string>>;
  }>;
}>;

/** Shared SOS/Vet/UHC candidate shape; source policy remains deployment-governed. */
export type TerminologyCandidate = ClinicalTerminologyCandidate;

export interface CandidateSource {
  search(input: CandidateSearchInput): Promise<readonly TerminologyCandidate[]>;
}

export interface ValueSetCandidateSource extends CandidateSource {
  lookup(input: ExactCodeLookupInput): Promise<ExactCodeLabels | undefined>;
  expandValueSet(input: ValueSetExpansionInput): Promise<ValueSetExpansionPage>;
}

/** Exact-code fallback used only after reviewed local catalog labels miss. */
export interface ExactCodeLabelSource {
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
  textProvenance?: ResolvedLabelProvenance;
  /** False keeps a historic code translatable while preventing new selection. */
  active?: boolean;
}>;

export type TerminologySystemResource = Readonly<{
  type: 'terminology-system';
  id: string;
  attributes: Readonly<Record<string, string>>;
  meta: Readonly<{
    language: string;
    sources: readonly string[];
    labels?: Readonly<Record<string, Readonly<{
      text: string;
      display: string;
      textLanguage: string;
      displayLanguage: string;
      textProvenance?: ResolvedLabelProvenance;
    }>>>;
  }>;
}>;

export type TerminologyCandidateDocument = Readonly<{
  jsonapi: Readonly<{ version: '1.1' }>;
  data: readonly TerminologySystemResource[];
  meta: Readonly<{
    count: number;
    language: string;
    terminologyVersions?: Readonly<Record<string, string>>;
    claim?: string;
    ncbiTaxonomyId?: string;
  }>;
}>;
