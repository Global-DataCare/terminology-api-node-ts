// Flow contract: a mixed mounted catalog exports only the source/system/claim combinations governed for its requested sector; caller metadata never grants a vocabulary access and included catalogs retain license provenance.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTerminologySnapshotDistribution } from '../dist/snapshot-distribution.js';

function catalog(source: string, system: string, flatClaims?: string[]) {
  return {
    language: 'en',
    meta: { versionId: '20260101' },
    data: [{
      type: 'terminology-system' as const, id: system, language: 'en',
      attributes: { '386661006': 'Fever' },
      meta: { source, versionId: '20260101', license: 'https://creativecommons.org/licenses/by/4.0/', provenance: 'synthetic-contract-fixture', ...(flatClaims ? { flatClaims } : {}) },
    }],
  };
}

const context = {
  sector: 'health-care', jurisdiction: 'ES', fhirVersion: 'R4', release: 'contract-20260101',
  generatedAt: '2026-01-01T00:00:00.000Z', downloadUrl: 'https://example.invalid/v1/terminology/snapshot',
};

test('a health-care snapshot accepts mixed storage without exporting animal-only catalogs', () => {
  const result = buildTerminologySnapshotDistribution({ ...context, catalogs: [
    catalog('SNOMED_GPS', 'http://snomed.info/sct'),
    catalog('ATCVET', 'http://www.whocc.no/atcvet'),
  ] });
  assert.deepEqual(result.snapshot.data.map(entry => entry.id), ['http://snomed.info/sct']);
  assert.deepEqual(result.snapshot.sources.map(source => source.id), ['SNOMED_GPS']);
});

test('catalog-authored flat claims cannot override the governed human source policy', () => {
  const result = buildTerminologySnapshotDistribution({ ...context, catalogs: [
    catalog('SNOMED_GPS', 'http://snomed.info/sct'),
    catalog('ATCVET', 'http://www.whocc.no/atcvet', ['Observation.code']),
  ] });
  assert.equal(result.snapshot.data.length, 1);
  assert.ok(result.snapshot.data.every(entry => !entry.meta.sources.includes('ATCVET')));
});

test('an included catalog with missing license metadata still fails closed', () => {
  const original = catalog('SNOMED_GPS', 'http://snomed.info/sct');
  const { license: _license, ...meta } = original.data[0]!.meta;
  const invalid = { ...original, data: [{ ...original.data[0]!, meta }] };
  assert.throws(() => buildTerminologySnapshotDistribution({ ...context, catalogs: [invalid] }), /license_required/);
});
