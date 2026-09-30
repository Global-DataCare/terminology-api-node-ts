// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. A veterinary portal supplies one supported FHIR R4 resource family and ISO jurisdiction.
 * 2. The service always permits the globally usable GPS/IPS fragment where it covers the field.
 * 3. Only a SNOMED member jurisdiction may add the licensed veterinary extension.
 * 4. ICHI, LOINC, ICD-10 and ATCvet remain distinct systems and no result is persisted automatically.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TerminologySourceScopes,
  VeterinaryTerminologyUseCases,
  veterinaryCandidatePolicy,
} from '../src/veterinary-use-case-policy.ts';

const memberCountry = 'CA';
const nonMemberCountry = 'MX';

test('governs every veterinary coded resource in a SNOMED member country', () => {
  const expected = {
    Patient: ['SNOMED_GPS', 'SNOMED_CT', 'SNOMEDCT_VET'],
    Condition: ['SNOMED_GPS', 'SNOMED_CT', 'SNOMEDCT_VET', 'ICD10'],
    Procedure: ['ICHI', 'SNOMED_GPS', 'SNOMED_CT', 'SNOMEDCT_VET'],
    DiagnosticReport: ['LNC'],
    Observation: ['LNC'],
    AllergyIntolerance: ['SNOMED_GPS', 'SNOMED_CT', 'SNOMEDCT_VET', 'ATCVET'],
    Immunization: ['ATCVET', 'SNOMED_GPS', 'SNOMED_CT', 'SNOMEDCT_VET'],
    MedicationStatement: ['ATCVET', 'SNOMED_GPS', 'SNOMED_CT', 'SNOMEDCT_VET'],
  } as const;

  for (const useCase of VeterinaryTerminologyUseCases) {
    assert.deepEqual(veterinaryCandidatePolicy(useCase, memberCountry).sources, expected[useCase]);
  }
});

test('never exposes the veterinary extension in a non-member country', () => {
  const expected = {
    Patient: ['SNOMED_GPS'],
    Condition: ['SNOMED_GPS', 'ICD10'],
    Procedure: ['ICHI', 'SNOMED_GPS'],
    DiagnosticReport: ['LNC'],
    Observation: ['LNC'],
    AllergyIntolerance: ['SNOMED_GPS', 'ATCVET'],
    Immunization: ['ATCVET', 'SNOMED_GPS'],
    MedicationStatement: ['ATCVET', 'SNOMED_GPS'],
  } as const;

  for (const useCase of VeterinaryTerminologyUseCases) {
    const policy = veterinaryCandidatePolicy(useCase, nonMemberCountry);
    assert.deepEqual(policy.sources, expected[useCase]);
    assert.equal(policy.sources.includes(TerminologySourceScopes.SnomedVeterinary), false);
  }
});
