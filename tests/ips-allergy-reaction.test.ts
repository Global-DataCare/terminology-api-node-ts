// Flow contract: IPS allergy-reaction creation uses the canonical ValueSet; non-members are never offered or enriched.
/**
 * 1. A UHC, UNID, VET or SOSChain BFF requests the capability for AllergyIntolerance.reaction.manifestation.
 * 2. The capability identifies the versioned IPS ValueSet, while the SNOMED release version remains an upstream fact.
 * 3. Candidate searches carry that binding to the terminology adapter and therefore fail closed outside the ValueSet.
 * 4. Existing out-of-set codings retain any supplied display in the clinical resource; this API returns no invented label.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { terminologyCapabilities, VeterinaryTerminologyFields } from '../dist/terminology-capabilities.js';
import { IpsValueSets } from '../dist/ips-value-sets.js';

test('binds allergy reaction manifestation creation to the canonical IPS ValueSet in human and animal sectors', () => {
  for (const sector of ['health-care', 'animal-care']) {
    const capability = terminologyCapabilities({
      sector,
      jurisdiction: 'CA-BC',
      resourceType: 'AllergyIntolerance',
      field: VeterinaryTerminologyFields.AllergyReactionManifestation,
    })[0];

    assert(capability);
    assert.deepEqual(capability.attributes.creationValueSet, IpsValueSets.AllergyReaction);
    assert.equal(capability.attributes.defaultSource, 'SNOMED_IPS');
    assert.deepEqual(capability.attributes.sources, [{
      id: 'SNOMED_IPS', system: 'http://snomed.info/sct', availability: 'terminology-server', globallyUsable: true,
    }]);
  }
});
