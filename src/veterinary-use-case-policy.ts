export const TerminologySystems = Object.freeze({
  Loinc: 'http://loinc.org',
  SnomedCt: 'http://snomed.info/sct',
  Icd10: 'http://hl7.org/fhir/sid/icd-10',
  Ichi: 'http://id.who.int/ichi',
  AtcVet: 'http://www.whocc.no/atcvet',
  Atc: 'http://www.whocc.no/atc',
  NcbiTaxonomy: 'https://www.ncbi.nlm.nih.gov/taxonomy',
} as const);

export const TerminologySourceScopes = Object.freeze({
  Loinc: 'LNC',
  SnomedGps: 'SNOMED_GPS',
  SnomedIps: 'SNOMED_IPS',
  SnomedCt: 'SNOMED_CT',
  SnomedVeterinary: 'SNOMEDCT_VET',
  Icd10: 'ICD10',
  Ichi: 'ICHI',
  AtcVet: 'ATCVET',
  Atc: 'ATC',
  NcbiTaxonomy: 'NCBI_TAXONOMY',
} as const);

export type TerminologySourceScope = typeof TerminologySourceScopes[keyof typeof TerminologySourceScopes];

export const VeterinaryTerminologyUseCases = Object.freeze([
  'Patient',
  'Condition',
  'Procedure',
  'DiagnosticReport',
  'Observation',
  'AllergyIntolerance',
  'Immunization',
  'MedicationStatement',
] as const);

export type VeterinaryTerminologyUseCase = typeof VeterinaryTerminologyUseCases[number];

/**
 * ISO 3166-1 alpha-2 territories named on the official SNOMED member page.
 * The prose currently says 53 while the regional lists name 54; the executable
 * policy follows every named territory and must be reviewed with each release.
 * https://www.snomed.org/members
 */
export const SnomedMemberCountryCodes = Object.freeze([
  'AR', 'BZ', 'CA', 'CL', 'CR', 'SV', 'JM', 'US', 'UY',
  'AD', 'AT', 'BE', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'HU',
  'IS', 'IE', 'IL', 'JO', 'LV', 'LT', 'LU', 'MT', 'NL', 'NO', 'PT', 'QA',
  'SI', 'SA', 'SK', 'ZA', 'ES', 'SE', 'CH', 'AE', 'GB',
  'AU', 'BN', 'HK', 'IN', 'ID', 'MY', 'MN', 'NZ', 'KR', 'SG', 'TH', 'UZ',
] as const);

const SOURCE_SYSTEMS: Readonly<Record<TerminologySourceScope, string>> = Object.freeze({
  [TerminologySourceScopes.Loinc]: TerminologySystems.Loinc,
  [TerminologySourceScopes.SnomedGps]: TerminologySystems.SnomedCt,
  [TerminologySourceScopes.SnomedIps]: TerminologySystems.SnomedCt,
  [TerminologySourceScopes.SnomedCt]: TerminologySystems.SnomedCt,
  [TerminologySourceScopes.SnomedVeterinary]: TerminologySystems.SnomedCt,
  [TerminologySourceScopes.Icd10]: TerminologySystems.Icd10,
  [TerminologySourceScopes.Ichi]: TerminologySystems.Ichi,
  [TerminologySourceScopes.AtcVet]: TerminologySystems.AtcVet,
  [TerminologySourceScopes.Atc]: TerminologySystems.Atc,
  [TerminologySourceScopes.NcbiTaxonomy]: TerminologySystems.NcbiTaxonomy,
});

/**
 * Returns search sources rather than only code-system URIs: GPS/IPS and the
 * licensed veterinary extension share the SNOMED URI but have different use
 * rights. GPS remains available globally and contains no veterinary extension.
 * https://docs.snomed.org/implementation-guides/gps-implementation-guide/technical-application
 */
export function veterinaryCandidatePolicy(
  useCase: VeterinaryTerminologyUseCase,
  countryCode: string,
): Readonly<{ sources: readonly TerminologySourceScope[]; systems: readonly string[] }> {
  const member = (SnomedMemberCountryCodes as readonly string[]).includes(countryCode.trim().toUpperCase());
  const snomed = member
    ? [TerminologySourceScopes.SnomedGps, TerminologySourceScopes.SnomedCt, TerminologySourceScopes.SnomedVeterinary] as const
    : [TerminologySourceScopes.SnomedGps] as const;
  let sources: readonly TerminologySourceScope[];
  switch (useCase) {
    case 'Patient':
      sources = snomed;
      break;
    case 'Condition':
      sources = [...snomed, TerminologySourceScopes.Icd10];
      break;
    case 'Procedure':
      sources = [TerminologySourceScopes.Ichi, ...snomed];
      break;
    case 'DiagnosticReport':
    case 'Observation':
      sources = [TerminologySourceScopes.Loinc];
      break;
    case 'AllergyIntolerance':
      sources = [...snomed, TerminologySourceScopes.AtcVet];
      break;
    case 'Immunization':
      // WHO ATCvet QI classifies veterinary immunologicals. GPS may provide
      // globally usable vaccine concepts; the veterinary extension is additive.
      // https://atcddd.fhi.no/atcvet/atcvet_index/?code=QI
      sources = [TerminologySourceScopes.AtcVet, ...snomed];
      break;
    case 'MedicationStatement':
      sources = [TerminologySourceScopes.AtcVet, ...snomed];
      break;
  }
  return {
    sources: Object.freeze([...sources]),
    systems: Object.freeze([...new Set(sources.map((source) => SOURCE_SYSTEMS[source]))]),
  };
}

/** Human IPS-oriented counterpart; the full SNOMED fragment is member-only. */
export function humanCandidatePolicy(
  useCase: VeterinaryTerminologyUseCase,
  countryCode: string,
): Readonly<{ sources: readonly TerminologySourceScope[]; systems: readonly string[] }> {
  const member = (SnomedMemberCountryCodes as readonly string[]).includes(countryCode.trim().toUpperCase());
  const snomed = member
    ? [TerminologySourceScopes.SnomedGps, TerminologySourceScopes.SnomedCt] as const
    : [TerminologySourceScopes.SnomedGps] as const;
  let sources: readonly TerminologySourceScope[];
  switch (useCase) {
    case 'Patient':
      sources = snomed;
      break;
    case 'Condition':
      sources = [...snomed, TerminologySourceScopes.Icd10];
      break;
    case 'Procedure':
      sources = [TerminologySourceScopes.Ichi, ...snomed];
      break;
    case 'DiagnosticReport':
    case 'Observation':
      sources = [TerminologySourceScopes.Loinc];
      break;
    case 'AllergyIntolerance':
      sources = [...snomed, TerminologySourceScopes.Atc];
      break;
    case 'Immunization':
      sources = [TerminologySourceScopes.Atc, ...snomed];
      break;
    case 'MedicationStatement':
      sources = [TerminologySourceScopes.Atc, ...snomed];
      break;
  }
  return {
    sources: Object.freeze([...sources]),
    systems: Object.freeze([...new Set(sources.map((source) => SOURCE_SYSTEMS[source]))]),
  };
}
