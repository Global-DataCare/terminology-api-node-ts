// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. A BFF requests the versioned offline catalog for its sector and jurisdiction.
 * 2. Every JSON:API data entry remains one terminology or ValueSet in one language.
 * 3. Entry attributes remain exactly code-to-value and entry metadata declares applicable flat claims.
 * 4. The manifest digest and byte length verify the exact downloadable snapshot bytes.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { buildTerminologySnapshotDistribution } from '../dist/snapshot-distribution.js';
import { TerminologySourceScopes } from '../dist/veterinary-use-case-policy.js';

const LOINC = 'http://loinc.org';

test('builds grouped language entries and binds them to their governed flat claims', () => {
  const distribution = buildTerminologySnapshotDistribution({
    sector: 'health-care', jurisdiction: 'ES', fhirVersion: 'R4', release: '2026-09',
    generatedAt: '2026-09-28T12:00:00.000Z',
    downloadUrl: 'https://terminology.example/v1/terminology/snapshot?sector=health-care&jurisdiction=ES',
    catalogs: [
      catalog('en', { '8310-5': 'Body temperature' }),
      catalog('es', { '8310-5': 'Temperatura corporal' }),
    ],
  });

  assert.equal(distribution.snapshot.data.length, 2);
  assert.deepEqual(distribution.snapshot.data[1].attributes, { '8310-5': 'Temperatura corporal' });
  assert.equal(distribution.snapshot.data[1].language, 'es');
  assert.deepEqual([...distribution.snapshot.data[1].meta.flatClaims].sort(), [
    'DiagnosticReport.code',
    'Observation.code',
  ]);
  assert.equal('options' in distribution.snapshot, false);
  assert.equal(distribution.manifest.snapshots[0].byteLength, distribution.bytes.byteLength);
  assert.equal(
    distribution.manifest.snapshots[0].sha256,
    createHash('sha256').update(distribution.bytes).digest('hex'),
  );
});

test('refuses to distribute a catalog whose licence provenance is absent', () => {
  const invalid = catalog('en', { '8310-5': 'Body temperature' });
  delete invalid.data[0].meta.license;
  assert.throws(() => buildTerminologySnapshotDistribution({
    sector: 'health-care', jurisdiction: 'ES', fhirVersion: 'R4', release: '2026-09',
    generatedAt: '2026-09-28T12:00:00.000Z',
    downloadUrl: 'https://terminology.example/v1/terminology/snapshot', catalogs: [invalid],
  }), /terminology_catalog_license_required/);
});

test('keeps the optional inactive terminology out of the default creation snapshot', () => {
  const active = catalog('en', { '8310-5': 'Body temperature' }, 'active');
  const inactive = catalog('en', { '9999-9': 'Historic measurement' }, 'inactive');

  const distribution = buildTerminologySnapshotDistribution({
    sector: 'health-care', jurisdiction: 'ES', fhirVersion: 'R4', release: '2026-09',
    generatedAt: '2026-09-28T12:00:00.000Z',
    downloadUrl: 'https://terminology.example/v1/terminology/snapshot',
    catalogs: [active, inactive],
  });

  assert.deepEqual(distribution.snapshot.data.map((entry) => Object.keys(entry.attributes)), [['8310-5']]);
});

function catalog(language: string, attributes: Record<string, string>, lifecycleStatus?: 'active' | 'inactive') {
  return {
    id: 'urn:org.loinc', language, meta: { versionId: '2.78', ...(lifecycleStatus ? { lifecycleStatus } : {}) },
    data: [{
      type: 'terminology-system', id: LOINC, language, attributes,
      meta: {
        source: TerminologySourceScopes.Loinc, versionId: '2.78',
        license: 'https://loinc.org/license/', provenance: 'official-release',
        ...(lifecycleStatus ? { lifecycleStatus } : {}),
      },
    }],
  };
}
