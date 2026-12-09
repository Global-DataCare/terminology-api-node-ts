// Flow contract: a real private SNOMED IPS service governs AllergyIntolerance reaction creation and exact read labels.
/**
 * 1. An operator-provided FHIR endpoint exposes the required versioned terminologies and IPS ValueSets.
 * 2. A UI search expands only the canonical Allergy Reaction ValueSet and reports the loaded terminology version.
 * 3. An IPS member resolves to English display; requested local text appears only when an official designation exists.
 * 4. A valid SNOMED code outside the ValueSet is neither enriched nor offered for creation.
 * 5. Omitting jurisdiction and version expands the international/default installed release for a BFF cache page.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { IpsValueSets } from '../dist/ips-value-sets.js';
import { SnomedFhirClient } from '../dist/snomed-fhir-client.js';

test('proves the real SNOMED IPS allergy reaction boundary', async () => {
  const baseUrl = process.env.SNOMED_FHIR_BASE_URL?.trim();
  assert(baseUrl, 'SNOMED_FHIR_BASE_URL is required; this live E2E never skips');
  const client = new SnomedFhirClient({ baseUrl });

  const candidates = await client.search({
    text: 'anaph', language: 'en', limit: 10, valueSet: IpsValueSets.AllergyReaction,
  });
  assert(candidates.some(({ code }) => code === '39579001'));
  assert(candidates.every(({ source }) => source === 'SNOMED_IPS'));
  assert(candidates.every(({ terminologyVersion }) => terminologyVersion
    === 'http://snomed.info/sct/999991001000101/version/20240701'));

  const page = await client.expandValueSet({
    language: 'es-ES', offset: 0, count: 50,
    resourceType: 'AllergyIntolerance', field: 'AllergyIntolerance.reaction.manifestation',
    claim: 'AllergyIntolerance.manifestation', valueSet: IpsValueSets.AllergyReaction,
  });
  assert.equal(page.total, 252);
  assert.equal(page.options.length, 50);
  assert(page.options.every(({ resolvedLanguage, fallbackUsed }) => resolvedLanguage === 'en' && fallbackUsed));
  assert.equal(
    page.terminologyVersions?.[IpsValueSets.AllergyReaction.system],
    'http://snomed.info/sct/999991001000101/version/20240701',
  );

  const member = await client.lookup({
    system: IpsValueSets.AllergyReaction.system,
    code: '39579001', language: 'es-ES', valueSet: IpsValueSets.AllergyReaction,
  });
  assert.equal(member?.valueSetMember, true);
  assert.equal(member?.display, 'Anaphylaxis');
  assert.equal(member?.displayLanguage, 'en');
  assert.equal(member?.text, undefined);

  assert.equal(await client.lookup({
    system: IpsValueSets.AllergyReaction.system,
    code: '386661006', language: 'es-ES', valueSet: IpsValueSets.AllergyReaction,
  }), undefined);
});
