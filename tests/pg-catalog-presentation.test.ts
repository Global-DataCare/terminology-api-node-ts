// Flow contract: the actual PG-enabled service composition retrieves through its database/upstream ports while retaining mounted Spanish text, canonical English display and the matching official designation; database label fallback cannot detach that evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCandidateService } from '../dist/create-candidate-service.js';
import { PostgresTerminologyStore } from '../dist/postgres-terminology-store.js';

function fixture() {
  const system = 'https://example.invalid/codes';
  const catalogs = [{ language: 'es', data: [{ id: system, attributes: { '100': 'nombre completo (trastorno)' }, meta: {
    source: 'SNOMED_GPS', versionId: '20260101', descriptionSource: 'SNOMED_CT', snomedVersion: '20261110',
    designationPolicy: 'preferred-or-fsn', languageRefsetId: '450828004',
    designations: { '100': { type: 'fsn', descriptionId: '1001', effectiveTime: '20261110', languageRefsetId: '450828004' } },
  } }] }, { language: 'en-US', data: [{ id: system, attributes: { '100': 'Canonical English name' }, meta: { source: 'SNOMED_GPS', versionId: '20260101' } }] }];
  const postgresStore = new PostgresTerminologyStore({ query: async () => ({ rows: [{ language: 'es', display: 'older database label' }, { language: 'en', display: 'older database English' }] }) });
  const service = createCandidateService({ postgresStore, catalogs, candidateSource: { search: async () => [{ source: 'SNOMED_GPS', system, code: '100', display: 'older upstream label', language: 'es', terminologyVersion: '20260101' }] } });
  return { service, system };
}

test('PG-enabled candidate presentation uses the mounted Spanish FSN with its exact evidence', async () => {
  const f = fixture(), result = await f.service.search({ text: 'nombre', language: 'es', claim: 'Condition.code' });
  const label = result.data[0].meta.labels['100'];
  assert.equal(label.text, 'nombre completo (trastorno)'); assert.equal(label.display, 'Canonical English name');
  assert.equal(label.textProvenance.sourceVersion, '20261110'); assert.equal(label.textProvenance.designation.type, 'fsn');
});

test('PG-enabled exact lookup retains the same mounted text and designation rather than old stored text', async () => {
  const f = fixture(), result = await f.service.lookup({ system: f.system, code: '100', language: 'es', sources: ['SNOMED_GPS'] });
  assert.equal(result.text, 'nombre completo (trastorno)'); assert.equal(result.display, 'Canonical English name');
  assert.equal(result.textProvenance.designation.descriptionId, '1001'); assert.equal(result.terminologyVersion, '20260101');
});
