// Flow contract: the SNOMED adapter preserves official per-label designations and their edition in grouped JSON:API snapshots, while rejecting invented selection kinds or incomplete evidence before export.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTerminologySnapshotDistribution } from '../dist/snapshot-distribution.js';

function fixture() {
  return { catalogs: [{ language: 'es', data: [{
    id: 'http://snomed.info/sct', attributes: { '100': 'nombre completo (trastorno)' },
    meta: { source: 'SNOMED_GPS', versionId: '20260101', license: 'synthetic-license', provenance: 'synthetic-source',
      descriptionSource: 'SNOMED_CT', snomedVersion: '20261110', languageRefsetId: '450828004',
      designationPolicy: 'preferred-or-fsn', designations: { '100': { type: 'fsn', descriptionId: '1001', effectiveTime: '20261110', languageRefsetId: '450828004' } },
    },
  }] }], sector: 'health-care', jurisdiction: 'ES', fhirVersion: 'R4', release: 'synthetic',
  generatedAt: '2026-11-16T00:00:00.000Z', downloadUrl: 'https://example.invalid/snapshot' };
}

test('snapshot bytes preserve exact per-code official designation and distinct label edition', () => {
  const input = fixture(), result = buildTerminologySnapshotDistribution(input);
  const snapshot = JSON.parse(Buffer.from(result.bytes).toString('utf8'));
  assert.deepEqual(snapshot.data[0].meta.labelProvenance, {
    sourceId: 'SNOMED_CT', sourceVersion: '20261110', policy: 'preferred-or-fsn', designations: input.catalogs[0].data[0].meta.designations,
  });
  assert.equal(snapshot.data[0].meta.versionId, '20260101');
});

test('SNOMED selection cannot claim invented designation kinds or silently change policy', () => {
  for (const change of [
    meta => { meta.designations['100'].type = 'machine-translated'; },
    meta => { meta.designationPolicy = 'preferred-only'; },
    meta => { meta.designationPolicy = 'rank-acceptable'; },
  ]) {
    const input = fixture(); change(input.catalogs[0].data[0].meta);
    assert.throws(() => buildTerminologySnapshotDistribution(input), /designation/);
  }
});

test('SNOMED designation evidence requires exact description date, ID and language refset', () => {
  for (const change of [
    meta => { delete meta.designations['100'].descriptionId; },
    meta => { meta.designations['100'].languageRefsetId = 'foreign'; },
    meta => { meta.designations['100'].effectiveTime = '20260231'; },
  ]) {
    const input = fixture(); change(input.catalogs[0].data[0].meta);
    assert.throws(() => buildTerminologySnapshotDistribution(input), /designation/);
  }
});
