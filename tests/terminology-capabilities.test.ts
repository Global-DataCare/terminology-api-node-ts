// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. A portal asks which terminology sources are available for one FHIR element/flat claim.
 * 2. Sector and jurisdiction determine the legal vocabulary scope before any text leaves the portal.
 * 3. Professionals may choose only returned sources; an individual UI may use the returned default.
 * 4. Display/text claims are outputs of the reviewed choice and are never separate code searches.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CrossSectorTerminologyFields,
  EducationTerminologySourceScopes,
  EducationTerminologySystems,
  terminologyCapabilities,
  VeterinaryTerminologyFields,
} from '../dist/terminology-capabilities.js';
import { TerminologySourceScopes } from '../dist/veterinary-use-case-policy.js';

test('returns field-level capabilities for all veterinary creation use cases', () => {
  const cases = [
    ['Condition', VeterinaryTerminologyFields.ConditionCode, TerminologySourceScopes.SnomedGps],
    ['Procedure', VeterinaryTerminologyFields.ProcedureCode, TerminologySourceScopes.Ichi],
    ['DiagnosticReport', VeterinaryTerminologyFields.DiagnosticReportCode, TerminologySourceScopes.Loinc],
    ['Observation', VeterinaryTerminologyFields.ObservationCode, TerminologySourceScopes.Loinc],
    ['AllergyIntolerance', VeterinaryTerminologyFields.AllergyIntoleranceCode, TerminologySourceScopes.SnomedGps],
    ['Immunization', VeterinaryTerminologyFields.ImmunizationVaccineCode, TerminologySourceScopes.AtcVet],
    ['MedicationStatement', VeterinaryTerminologyFields.MedicationStatementCode, TerminologySourceScopes.AtcVet],
  ] as const;

  for (const [resourceType, field, defaultSource] of cases) {
    const capability = terminologyCapabilities({
      fhirVersion: 'R4', sector: 'animal-care', jurisdiction: 'CA-BC', resourceType, field,
    })[0];
    assert(capability);
    assert.equal(capability.id, field);
    assert.equal(capability.attributes.defaultSource, defaultSource);
    assert.equal(capability.attributes.fhirVersion, 'R4');
    assert.equal(capability.attributes.flatClaims.code.startsWith(`${resourceType}.`), true);
    assert.equal(capability.attributes.flatClaims.display.endsWith('-display'), true);
  }
});

test('declares ICHI as a pinned local catalog rather than a hosted UMLS source', () => {
  const capability = terminologyCapabilities({
    sector: 'health-care', jurisdiction: 'CA-BC', claim: 'Procedure.code',
  })[0];
  assert(capability);
  assert.deepEqual(
    capability.attributes.sources.find(({ id }) => id === TerminologySourceScopes.Ichi),
    {
      id: TerminologySourceScopes.Ichi,
      system: 'http://id.who.int/ichi',
      availability: 'catalog',
      globallyUsable: true,
    },
  );
});

test('offers animal breed candidates through the FHIR animal extension only to animal sectors', () => {
  const animal = terminologyCapabilities({
    fhirVersion: 'R4', sector: 'animal-care', jurisdiction: 'CA-BC',
    resourceType: 'Patient', field: VeterinaryTerminologyFields.PatientAnimalBreed,
  })[0];
  const human = terminologyCapabilities({
    fhirVersion: 'R4', sector: 'health-care', jurisdiction: 'CA-BC',
    resourceType: 'Patient', field: VeterinaryTerminologyFields.PatientAnimalBreed,
  })[0];
  assert(animal);
  assert.equal(animal.attributes.defaultSource, TerminologySourceScopes.SnomedGps);
  assert.deepEqual(animal.attributes.sources.map(({ id }) => id), [
    TerminologySourceScopes.SnomedGps,
    TerminologySourceScopes.SnomedCt,
    TerminologySourceScopes.SnomedVeterinary,
  ]);
  assert.equal(human, undefined);
});

test('publishes medication code claims with ATCvet for animals and ATC for human care', () => {
  const animal = terminologyCapabilities({
    sector: 'animal-care', jurisdiction: 'ES', claim: 'MedicationStatement.code',
  })[0];
  const human = terminologyCapabilities({
    sector: 'health-care', jurisdiction: 'ES', claim: 'MedicationStatement.code',
  })[0];
  assert(animal && human);
  assert.equal(animal.attributes.defaultSource, TerminologySourceScopes.AtcVet);
  assert.equal(human.attributes.defaultSource, TerminologySourceScopes.Atc);
  assert.deepEqual(animal.attributes.flatClaims, {
    code: 'MedicationStatement.code',
    text: 'MedicationStatement.code-text',
    display: 'MedicationStatement.code-display',
  });
});

test('offers GPS globally but the veterinary extension only in a member jurisdiction', () => {
  const member = terminologyCapabilities({
    sector: 'animal-care', jurisdiction: 'CA-BC',
    resourceType: 'AllergyIntolerance', field: VeterinaryTerminologyFields.AllergyIntoleranceCode,
  })[0];
  const nonMember = terminologyCapabilities({
    sector: 'animal-care', jurisdiction: 'MX',
    resourceType: 'AllergyIntolerance', field: VeterinaryTerminologyFields.AllergyIntoleranceCode,
  })[0];
  assert(member && nonMember);
  assert.equal(member.attributes.sources.some(({ id }) => id === TerminologySourceScopes.SnomedVeterinary), true);
  assert.equal(nonMember.attributes.sources.some(({ id }) => id === TerminologySourceScopes.SnomedGps), true);
  assert.equal(nonMember.attributes.sources.some(({ id }) => id === TerminologySourceScopes.SnomedVeterinary), false);
});

test('exposes terminology-bearing component and reaction fields without treating display as a query field', () => {
  const capabilities = terminologyCapabilities({ sector: 'animal-lab', jurisdiction: 'MX' });
  assert.equal(capabilities.some(({ id }) => id === VeterinaryTerminologyFields.ObservationComponentCode), true);
  assert.equal(capabilities.some(({ id }) => id === VeterinaryTerminologyFields.AllergyReactionManifestation), true);
  assert.equal(capabilities.some(({ id }) => id.endsWith('-display')), false);
});

test('uses WHO ATC rather than ATCvet for human allergy and immunization fields', () => {
  const allergy = terminologyCapabilities({
    sector: 'health-care', jurisdiction: 'CA-BC',
    resourceType: 'AllergyIntolerance', field: VeterinaryTerminologyFields.AllergyIntoleranceCode,
  })[0];
  const immunization = terminologyCapabilities({
    sector: 'health-care', jurisdiction: 'MX',
    resourceType: 'Immunization', field: VeterinaryTerminologyFields.ImmunizationVaccineCode,
  })[0];
  assert(allergy && immunization);
  assert.deepEqual(allergy.attributes.sources.map(({ id }) => id), ['SNOMED_GPS', 'SNOMED_CT', 'ATC']);
  assert.deepEqual(immunization.attributes.sources.map(({ id }) => id), ['ATC', 'SNOMED_GPS']);
  assert.equal(immunization.attributes.defaultSource, 'ATC');
  assert.equal(immunization.attributes.sources.some(({ id }) => id === 'ATCVET'), false);
});

test('publishes official Immunization SearchParameter claims and keeps FHIR paths as projection metadata', () => {
  const vaccine = terminologyCapabilities({
    sector: 'animal-care', jurisdiction: 'CA-BC', claim: 'Immunization.vaccine-code',
  })[0]
  const disease = terminologyCapabilities({
    sector: 'animal-care', jurisdiction: 'CA-BC', claim: 'Immunization.target-disease',
  })[0]
  assert.equal(vaccine?.id, 'Immunization.vaccine-code')
  assert.equal(vaccine?.attributes.elementPath, 'Immunization.vaccineCode')
  assert.deepEqual(vaccine?.attributes.flatClaims, {
    code: 'Immunization.vaccine-code',
    text: 'Immunization.vaccine-code-text',
    display: 'Immunization.vaccine-code-display',
  })
  assert.equal(disease?.id, 'Immunization.target-disease')
  assert.equal(disease?.attributes.elementPath, 'Immunization.protocolApplied.targetDisease')
  assert.deepEqual(disease?.attributes.flatClaims, {
    code: 'Immunization.target-disease',
    text: 'Immunization.target-disease-text',
    display: 'Immunization.target-disease-display',
  })
})

test('binds Demo education qualification selection to one canonical Schema.org claim', () => {
  for (const sector of ['education', 'antifraud-tech']) {
    const capability = terminologyCapabilities({
      sector,
      jurisdiction: 'ES',
      claim: CrossSectorTerminologyFields.QualificationCredentialCategory,
    })[0];

    assert(capability);
    assert.equal(capability.attributes.resourceType, 'EducationalOccupationalCredential');
    assert.equal(capability.attributes.defaultSource, EducationTerminologySourceScopes.SyntheticDemo);
    assert.deepEqual(capability.attributes.sources, [{
      id: EducationTerminologySourceScopes.SyntheticDemo,
      system: EducationTerminologySystems.SyntheticQualification,
      availability: 'catalog',
      globallyUsable: false,
    }]);
    assert.deepEqual(capability.attributes.flatClaims, {
      code: 'org.schema.EducationalOccupationalCredential.credentialCategory',
    });
  }
});
