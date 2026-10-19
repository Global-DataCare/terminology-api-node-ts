// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. Imported GPS and veterinary-extension catalogs may share the SNOMED system URI.
 * 2. A query searches only the explicitly governed source scopes and requested language.
 * 3. A non-member policy can therefore return GPS without leaking veterinary-extension terms.
 * 4. Matching returns candidates only; human review remains mandatory outside the service.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CatalogCandidateSource } from '../src/catalog-candidate-source.ts';
import { TerminologySourceScopes, TerminologySystems } from '../src/veterinary-use-case-policy.ts';

test('separates GPS from the veterinary extension even though both use the SNOMED URI', async () => {
  const source = new CatalogCandidateSource([{
    language: 'en',
    data: [{
      id: TerminologySystems.SnomedCt,
      attributes: { '386661006': 'Fever' },
      meta: { source: TerminologySourceScopes.SnomedGps, license: 'https://creativecommons.org/licenses/by/4.0/' },
    }, {
      id: TerminologySystems.SnomedCt,
      attributes: { '1084391000119109': 'Veterinary allergy finding' },
      meta: { source: TerminologySourceScopes.SnomedVeterinary, license: 'licensed' },
    }],
  }]);

  const global = await source.search({
    text: 'fever', language: 'en', systems: [TerminologySystems.SnomedCt],
    sources: [TerminologySourceScopes.SnomedGps], limit: 10,
  });
  assert.deepEqual(global.map(({ source: candidateSource, code }) => [candidateSource, code]), [
    [TerminologySourceScopes.SnomedGps, '386661006'],
  ]);
  assert.deepEqual(await source.search({
    text: 'veterinary allergy', language: 'en', systems: [TerminologySystems.SnomedCt],
    sources: [TerminologySourceScopes.SnomedGps], limit: 10,
  }), []);
});

test('searches an imported reviewed language label without changing code identity', async () => {
  const source = new CatalogCandidateSource([{
    language: 'es',
    data: [{
      id: TerminologySystems.SnomedCt,
      attributes: { '386661006': 'Fiebre' },
      meta: { source: TerminologySourceScopes.SnomedGps, license: 'reviewed-language-package' },
    }],
  }]);
  assert.deepEqual(await source.search({
    text: 'fiebre', language: 'es-ES', sources: [TerminologySourceScopes.SnomedGps], limit: 10,
  }), [{
    source: TerminologySourceScopes.SnomedGps,
    system: TerminologySystems.SnomedCt,
    code: '386661006',
    display: 'Fiebre',
    language: 'es',
  }]);
});

test('preserves the pinned catalog version on every qualification candidate', async () => {
  const source = new CatalogCandidateSource([{
    language: 'en',
    meta: { versionId: 'demo-2026-10' },
    data: [{
      id: 'urn:antifraud:terminology:synthetic:education-qualification',
      attributes: { 'synthetic-bachelor-001': 'Bachelor-level synthetic qualification' },
      meta: { source: 'SYNTHETIC_EDUCATION_DEMO', license: 'Apache-2.0 synthetic test fixture' },
    }],
  }]);

  assert.deepEqual(await source.search({
    text: 'synthetic qualification', language: 'en',
    sources: ['SYNTHETIC_EDUCATION_DEMO'], limit: 10,
  }), [{
    source: 'SYNTHETIC_EDUCATION_DEMO',
    system: 'urn:antifraud:terminology:synthetic:education-qualification',
    code: 'synthetic-bachelor-001',
    display: 'Bachelor-level synthetic qualification',
    language: 'en',
    terminologyVersion: 'demo-2026-10',
  }]);
});

test('does not mix official regional linguistic variants for an explicit BCP 47 request', async () => {
  const source = new CatalogCandidateSource([{
    language: 'es-ES',
    data: [{
      id: TerminologySystems.Loinc,
      attributes: { '18785-6': 'Informe radiológico de España' },
      meta: { source: TerminologySourceScopes.Loinc, license: 'https://loinc.org/license/' },
    }],
  }, {
    language: 'es-MX',
    data: [{
      id: TerminologySystems.Loinc,
      attributes: { '18785-6': 'Informe radiológico de México' },
      meta: { source: TerminologySourceScopes.Loinc, license: 'https://loinc.org/license/' },
    }],
  }]);

  assert.deepEqual(await source.search({
    text: 'informe radiológico', language: 'es-ES',
    sources: [TerminologySourceScopes.Loinc], limit: 10,
  }), [{
    source: TerminologySourceScopes.Loinc,
    system: TerminologySystems.Loinc,
    code: '18785-6',
    display: 'Informe radiológico de España',
    language: 'es',
  }]);
});

test('does not match a medicine to a short generic word inside a catalog display', async () => {
  const source = new CatalogCandidateSource([{
    language: 'es',
    data: [{
      id: TerminologySystems.Atc,
      attributes: {
        N02BE01: 'Paracetamol',
        R05X: 'Otros preparados para el resfriado',
      },
      meta: { source: TerminologySourceScopes.Atc, license: 'AEMPS test fixture' },
    }],
  }]);

  const candidates = await source.search({
    text: 'paracetamol', language: 'es', sources: [TerminologySourceScopes.Atc], limit: 20,
  });

  assert.deepEqual(candidates.map(({ code, display }) => ({ code, display })), [
    { code: 'N02BE01', display: 'Paracetamol' },
  ]);
});
