// Flow contract:
// 1. Species inference searches only the closed exact NCBI TaxIds supported by ATCvet QI branches.
// 2. Prefix retrieval may recover candidates from noisy/local source labels but never invents a TaxId.
// 3. DataConv or a reviewer selects from these candidates; this source does not perform semantic classification.

import assert from 'node:assert/strict';
import test from 'node:test';

import { AtcVetSpeciesCandidateSource } from '../dist/atcvet-species-candidate-source.js';
import { TerminologySourceScopes, TerminologySystems } from '../dist/veterinary-use-case-policy.js';

const source = new AtcVetSpeciesCandidateSource();

async function search(text: string) {
  return source.search({
    text,
    language: 'es',
    systems: [TerminologySystems.NcbiTaxonomy],
    sources: [TerminologySourceScopes.NcbiTaxonomy],
    limit: 20,
  });
}

test('retrieves dog and cat TaxIds from a meaningful scientific-name prefix', async () => {
  assert.deepEqual((await search('cani')).map(({ code, display }) => ({ code, display })), [{
    code: '9615',
    display: 'Canis lupus familiaris',
  }]);
  assert.deepEqual((await search('feli')).map(({ code, display }) => ({ code, display })), [{
    code: '9685',
    display: 'Felis catus',
  }]);
});

test('returns candidates rather than claiming that an ambiguous prefix is confirmed', async () => {
  assert.deepEqual((await search('equ')).map(({ code }) => code), ['9796']);
  assert.deepEqual(await search('chinchilla'), []);
});
