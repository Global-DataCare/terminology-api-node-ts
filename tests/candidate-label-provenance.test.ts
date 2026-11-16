// Flow contract: online candidate and exact-label responses retain the selected Spanish label's official designation and edition separately from GPS code membership, without changing label text or implying a preferred synonym.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CandidateService } from '../dist/candidate-service.js';

function fixture() {
  const system = 'http://snomed.info/sct';
  const designation = { type: 'fsn', descriptionId: '1001', effectiveTime: '20261110', languageRefsetId: '450828004' };
  const provenance = { sourceId: 'SNOMED_CT', sourceVersion: '20261110', policy: 'preferred-or-fsn', designation };
  const catalogs = [{ language: 'es', data: [{ id: system, attributes: { '100': 'nombre completo (trastorno)' }, meta: {
    source: 'SNOMED_GPS', versionId: '20260101', descriptionSource: 'SNOMED_CT', snomedVersion: '20261110',
    designationPolicy: 'preferred-or-fsn', languageRefsetId: '450828004', designations: { '100': designation },
  } }] }, { language: 'en-US', data: [{ id: system, attributes: { '100': 'Official name' }, meta: { source: 'SNOMED_GPS', versionId: '20260101' } }] }];
  const service = new CandidateService({ search: async () => [{ source: 'SNOMED_GPS', system, code: '100', display: 'upstream label', language: 'es', terminologyVersion: '20260101' }] }, catalogs);
  return { service, system, provenance };
}

test('candidate metadata follows the actual local FSN selected for display', async () => {
  const f = fixture();
  const result = await f.service.search({ text: 'nombre', language: 'es', claim: 'Condition.code' });
  assert.equal(result.data[0].attributes['100'], 'nombre completo (trastorno)');
  assert.deepEqual(result.data[0].meta.labels['100'].textProvenance, f.provenance);
  assert.equal(result.meta.terminologyVersions[f.system], '20260101');
});

test('exact-label responses retain the same FSN evidence and actual membership version', async () => {
  const f = fixture();
  const result = await f.service.lookup({ system: f.system, code: '100', language: 'es', sources: ['SNOMED_GPS'] });
  assert.equal(result.text, 'nombre completo (trastorno)');
  assert.deepEqual(result.textProvenance, f.provenance);
  assert.equal(result.terminologyVersion, '20260101');
});
