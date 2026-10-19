import { defineFlatSearchParameter } from 'fhir-data-utils-ts/search-parameters';
import {
  TerminologySourceScopes,
  TerminologySystems,
  humanCandidatePolicy,
  veterinaryCandidatePolicy,
  type TerminologySourceScope,
  type VeterinaryTerminologyUseCase,
} from './veterinary-use-case-policy.js';
import { IpsValueSets, type CanonicalValueSet } from './ips-value-sets.js';

export const VeterinaryTerminologyFields = Object.freeze({
  PatientAnimalBreed: 'Patient.extension:animal.extension:breed',
  ConditionCode: 'Condition.code',
  ConditionSeverity: 'Condition.severity',
  ProcedureCode: 'Procedure.code',
  ProcedureReasonCode: 'Procedure.reasonCode',
  DiagnosticReportCode: 'DiagnosticReport.code',
  ObservationCode: 'Observation.code',
  ObservationComponentCode: 'Observation.component.code',
  ObservationValueCodeableConcept: 'Observation.valueCodeableConcept',
  AllergyIntoleranceCode: 'AllergyIntolerance.code',
  AllergyReactionManifestation: 'AllergyIntolerance.reaction.manifestation',
  ImmunizationVaccineCode: 'Immunization.vaccineCode',
  ImmunizationReasonCode: 'Immunization.reasonCode',
  ImmunizationTargetDisease: 'Immunization.protocolApplied.targetDisease',
  ImmunizationSite: 'Immunization.site',
  MedicationStatementCode: 'MedicationStatement.code',
} as const);

/** Cross-sector non-FHIR fields whose codes are displayed through terminology. */
export const CrossSectorTerminologyFields = Object.freeze({
  AnimalSpecies: 'org.schema.Organization.member.additionalType',
  QualificationCredentialCategory: 'org.schema.EducationalOccupationalCredential.credentialCategory',
} as const);

export const EducationTerminologySourceScopes = Object.freeze({
  SyntheticDemo: 'SYNTHETIC_EDUCATION_DEMO',
} as const);

export const EducationTerminologySystems = Object.freeze({
  SyntheticQualification: 'urn:antifraud:terminology:synthetic:education-qualification',
} as const);

type FlatClaimProjection = Readonly<{ code: string; text?: string; display?: string }>;

type FieldProfile = Readonly<{
  resourceType: VeterinaryTerminologyUseCase;
  field: string;
  defaultSource: TerminologySourceScope;
  sources(useCaseSources: readonly TerminologySourceScope[], countryCode: string, sector: string): readonly TerminologySourceScope[];
  flatClaims?: FlatClaimProjection;
  creationValueSet?: CanonicalValueSet;
  animalOnly?: boolean;
}>;

const snomedOnly = (sources: readonly TerminologySourceScope[]) => sources.filter(
  (source) => source === TerminologySourceScopes.SnomedGps
    || source === TerminologySourceScopes.SnomedCt
    || source === TerminologySourceScopes.SnomedVeterinary,
);

const FIELD_PROFILES: readonly FieldProfile[] = Object.freeze([
  field('Patient', VeterinaryTerminologyFields.PatientAnimalBreed, TerminologySourceScopes.SnomedGps, snomedOnly, undefined, undefined, true),
  primary('Condition', VeterinaryTerminologyFields.ConditionCode, TerminologySourceScopes.SnomedGps, {
    code: 'Condition.code', text: 'Condition.code-text', display: 'Condition.code-display',
  }),
  field('Condition', VeterinaryTerminologyFields.ConditionSeverity, TerminologySourceScopes.SnomedGps, snomedOnly),
  primary('Procedure', VeterinaryTerminologyFields.ProcedureCode, TerminologySourceScopes.Ichi, {
    code: 'Procedure.code', text: 'Procedure.code-text', display: 'Procedure.code-display',
  }),
  field('Procedure', VeterinaryTerminologyFields.ProcedureReasonCode, TerminologySourceScopes.SnomedGps, snomedOnly),
  primary('DiagnosticReport', VeterinaryTerminologyFields.DiagnosticReportCode, TerminologySourceScopes.Loinc, {
    code: 'DiagnosticReport.code', text: 'DiagnosticReport.code-text', display: 'DiagnosticReport.code-display',
  }),
  primary('Observation', VeterinaryTerminologyFields.ObservationCode, TerminologySourceScopes.Loinc, {
    code: 'Observation.code', text: 'Observation.code-text', display: 'Observation.code-display',
  }),
  field('Observation', VeterinaryTerminologyFields.ObservationComponentCode, TerminologySourceScopes.Loinc,
    (sources) => sources),
  field('Observation', VeterinaryTerminologyFields.ObservationValueCodeableConcept, TerminologySourceScopes.SnomedGps,
    (_sources, countryCode) => veterinaryCandidatePolicy('Procedure', countryCode).sources),
  primary('AllergyIntolerance', VeterinaryTerminologyFields.AllergyIntoleranceCode, TerminologySourceScopes.SnomedGps, {
    code: 'AllergyIntolerance.code', text: 'AllergyIntolerance.code-text', display: 'AllergyIntolerance.code-display',
  }),
  field('AllergyIntolerance', VeterinaryTerminologyFields.AllergyReactionManifestation, TerminologySourceScopes.SnomedIps,
    () => [TerminologySourceScopes.SnomedIps], {
      code: 'AllergyIntolerance.manifestation',
    }, IpsValueSets.AllergyReaction),
  field('Immunization', VeterinaryTerminologyFields.ImmunizationVaccineCode, TerminologySourceScopes.AtcVet,
    (sources, _countryCode, sector) => sector.startsWith('animal-')
      ? sources.filter((source) => source === TerminologySourceScopes.AtcVet)
      : sources, {
      code: 'Immunization.vaccine-code', text: 'Immunization.vaccine-code-text', display: 'Immunization.vaccine-code-display',
    }),
  field('Immunization', VeterinaryTerminologyFields.ImmunizationReasonCode, TerminologySourceScopes.SnomedGps, snomedOnly),
  field('Immunization', VeterinaryTerminologyFields.ImmunizationTargetDisease, TerminologySourceScopes.SnomedGps, snomedOnly, {
    code: 'Immunization.target-disease', text: 'Immunization.target-disease-text', display: 'Immunization.target-disease-display',
  }),
  field('Immunization', VeterinaryTerminologyFields.ImmunizationSite, TerminologySourceScopes.SnomedGps, snomedOnly),
  primary('MedicationStatement', VeterinaryTerminologyFields.MedicationStatementCode, TerminologySourceScopes.AtcVet, {
    code: 'MedicationStatement.code', text: 'MedicationStatement.code-text', display: 'MedicationStatement.code-display',
  }),
]);

const SOURCE_SYSTEM: Readonly<Record<TerminologySourceScope, string>> = Object.freeze({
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

export type TerminologyCapabilityResource = Readonly<{
  type: 'terminology-capability';
  id: string;
  attributes: Readonly<{
    sector: string;
    jurisdiction: string;
    fhirVersion: 'R4';
    resourceType: VeterinaryTerminologyUseCase | 'Organization' | 'EducationalOccupationalCredential';
    elementPath: string;
    flatClaims?: FlatClaimProjection;
    defaultSource: string;
    sources: readonly Readonly<{
      id: string;
      system: string;
      availability: 'hosted' | 'catalog' | 'terminology-server';
      globallyUsable: boolean;
    }>[];
    creationValueSet?: CanonicalValueSet;
  }>;
}>;

/**
 * Returns governed terminology capabilities for a sector and jurisdiction.
 * Canonical flat claims are public selectors; FHIR element paths are
 * projection metadata and legacy compatibility coordinates derived here.
 */
export function terminologyCapabilities(input: Readonly<{
  fhirVersion?: string;
  sector: string;
  jurisdiction?: string;
  resourceType?: string;
  field?: string;
  claim?: string;
}>): readonly TerminologyCapabilityResource[] {
  const sector = input.sector.trim().toLowerCase();
  const fhirVersion = (input.fhirVersion ?? 'R4').trim().toUpperCase();
  if (fhirVersion !== 'R4') throw new Error('unsupported_fhir_version');
  const animalSector = sector.startsWith('animal-');
  const humanSector = sector.startsWith('health-');
  const educationSector = sector === 'education' || sector === 'antifraud-tech';
  if (!animalSector && !humanSector && !educationSector) throw new Error('unsupported_terminology_sector');
  const jurisdiction = (input.jurisdiction ?? '').trim().toUpperCase();
  const country = jurisdiction.split('-')[0] ?? '';
  if (country && !/^[A-Z]{2}$/.test(country)) throw new Error('invalid_terminology_jurisdiction');

  if (educationSector) {
    const claim = CrossSectorTerminologyFields.QualificationCredentialCategory;
    if (input.resourceType && input.resourceType !== 'EducationalOccupationalCredential') return Object.freeze([]);
    if (input.field && input.field !== claim) return Object.freeze([]);
    if (input.claim && input.claim !== claim) return Object.freeze([]);
    return Object.freeze([{
      type: 'terminology-capability' as const,
      id: claim,
      attributes: {
        sector,
        jurisdiction,
        fhirVersion: 'R4' as const,
        resourceType: 'EducationalOccupationalCredential' as const,
        elementPath: claim,
        flatClaims: {code: claim},
        defaultSource: EducationTerminologySourceScopes.SyntheticDemo,
        sources: [{
          id: EducationTerminologySourceScopes.SyntheticDemo,
          system: EducationTerminologySystems.SyntheticQualification,
          availability: 'catalog' as const,
          globallyUsable: false,
        }],
      },
    }]);
  }

  const clinicalCapabilities = FIELD_PROFILES
    .filter((profile) => animalSector || !profile.animalOnly)
    .filter((profile) => !input.resourceType || profile.resourceType === input.resourceType)
    .filter((profile) => !input.field || profile.field === input.field)
    .filter((profile) => !input.claim || profile.flatClaims?.code === input.claim)
    .map((profile) => {
      const policySources = (animalSector ? veterinaryCandidatePolicy : humanCandidatePolicy)(profile.resourceType, country).sources;
      const sources = profile.sources(policySources, country, sector).map((source) => ({
        id: source,
        system: SOURCE_SYSTEM[source],
        availability: source === TerminologySourceScopes.SnomedIps
          ? 'terminology-server' as const
          : source === TerminologySourceScopes.Loinc
          || source === TerminologySourceScopes.Icd10
          || source === TerminologySourceScopes.Atc
          || source === TerminologySourceScopes.SnomedVeterinary ? 'hosted' as const : 'catalog' as const,
        globallyUsable: source !== TerminologySourceScopes.SnomedVeterinary
          && source !== TerminologySourceScopes.SnomedCt,
      }));
      return {
        type: 'terminology-capability' as const,
        id: input.claim && profile.flatClaims ? profile.flatClaims.code : profile.field,
        attributes: {
          sector,
          jurisdiction,
          fhirVersion: 'R4' as const,
          resourceType: profile.resourceType,
          elementPath: profile.field,
          ...(profile.flatClaims ? { flatClaims: profile.flatClaims } : {}),
          ...(profile.creationValueSet ? { creationValueSet: profile.creationValueSet } : {}),
          defaultSource: humanSector && (
            profile.resourceType === 'Immunization' || profile.resourceType === 'MedicationStatement'
          )
            ? TerminologySourceScopes.Atc
            : profile.defaultSource,
          sources,
        },
      };
    });
  const animalSpeciesCapability = animalSector
    && (!input.resourceType || input.resourceType === 'Organization')
    && (!input.field || input.field === CrossSectorTerminologyFields.AnimalSpecies)
    && (!input.claim || input.claim === CrossSectorTerminologyFields.AnimalSpecies)
    ? [{
        type: 'terminology-capability' as const,
        id: CrossSectorTerminologyFields.AnimalSpecies,
        attributes: {
          sector,
          jurisdiction,
          fhirVersion: 'R4' as const,
          resourceType: 'Organization' as const,
          elementPath: CrossSectorTerminologyFields.AnimalSpecies,
          flatClaims: { code: CrossSectorTerminologyFields.AnimalSpecies },
          defaultSource: TerminologySourceScopes.NcbiTaxonomy,
          sources: [{
            id: TerminologySourceScopes.NcbiTaxonomy,
            system: TerminologySystems.NcbiTaxonomy,
            availability: 'hosted' as const,
            globallyUsable: true,
          }],
        },
      }]
    : [];
  return Object.freeze([...clinicalCapabilities, ...animalSpeciesCapability]);
}

function primary(
  resourceType: VeterinaryTerminologyUseCase,
  fieldName: string,
  defaultSource: TerminologySourceScope,
  flatClaims: FlatClaimProjection,
): FieldProfile {
  return field(resourceType, fieldName, defaultSource, (sources) => sources, flatClaims);
}

function field(
  resourceType: VeterinaryTerminologyUseCase,
  fieldName: string,
  defaultSource: TerminologySourceScope,
  sources: FieldProfile['sources'],
  flatClaims?: FlatClaimProjection,
  creationValueSet?: CanonicalValueSet,
  animalOnly?: boolean,
): FieldProfile {
  if (flatClaims) {
    defineFlatSearchParameter({
      claim: flatClaims.code as `${string}.${string}`,
      resourceType,
      elementPath: fieldName,
      type: 'token',
    });
  }
  return {
    resourceType, field: fieldName, defaultSource, sources,
    ...(flatClaims ? { flatClaims } : {}),
    ...(creationValueSet ? { creationValueSet } : {}),
    ...(animalOnly ? { animalOnly: true } : {}),
  };
}
