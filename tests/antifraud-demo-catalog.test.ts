// Flow contract: one reviewed synthetic qualification keeps the same canonical code across English and Spanish; labels are presentation only and the catalog is explicitly Demo-bound.
/**
 * 1. The Beta BFF requests the governed qualification capability.
 * 2. English search selects the synthetic qualification by canonical system and code.
 * 3. Spanish search resolves a translated label from the same pinned catalog release.
 * 4. Neither language changes the canonical identity or promotes the fixture to official evidence.
 */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { CatalogCandidateSource } from '../dist/catalog-candidate-source.js';
import { loadCatalogDirectory } from '../dist/catalog-store.js';
import {buildTerminologySnapshotDistribution} from '../dist/snapshot-distribution.js';
import {
  EducationTerminologySourceScopes,
  EducationTerminologySystems,
} from '../dist/terminology-capabilities.js';

test('loads the pinned bilingual Demo qualification without changing code identity', async () => {
  const directory = fileURLToPath(new URL('../catalogs/antifraud-demo', import.meta.url));
  const catalogs = await loadCatalogDirectory(directory);
  const source = new CatalogCandidateSource(catalogs);
  const common = {
    sources: [EducationTerminologySourceScopes.SyntheticDemo],
    systems: [EducationTerminologySystems.SyntheticQualification],
    limit: 10,
  };

  const english = await source.search({...common, text: 'synthetic qualification', language: 'en'});
  const spanish = await source.search({...common, text: 'cualificación sintética', language: 'es'});

  assert.equal(english.length, 1);
  assert.equal(spanish.length, 1);
  assert.equal(english[0]?.code, 'synthetic-bachelor-001');
  assert.equal(spanish[0]?.code, english[0]?.code);
  assert.equal(spanish[0]?.system, english[0]?.system);
  assert.equal(english[0]?.display, 'Bachelor-level synthetic qualification');
  assert.equal(spanish[0]?.display, 'Cualificación sintética de nivel de grado');
  assert.equal(catalogs.every((catalog) => catalog.meta?.environment === 'demo'), true);
  assert.equal(catalogs.every((catalog) => catalog.meta?.authoritative === false), true);
});

test('builds one versioned JSON:API snapshot bound to the canonical qualification claim', async () => {
  const directory = fileURLToPath(new URL('../catalogs/antifraud-demo', import.meta.url));
  const catalogs = await loadCatalogDirectory(directory);

  const distribution = buildTerminologySnapshotDistribution({
    catalogs,
    sector: 'antifraud-tech',
    jurisdiction: 'ES',
    fhirVersion: 'R4',
    release: 'demo-2026-10',
    generatedAt: '2026-10-18T00:00:00.000Z',
    downloadUrl: 'https://terminology-beta.example.invalid/v1/terminology/snapshot',
  });

  assert.equal(distribution.snapshot.data.length, 2);
  assert.equal(distribution.snapshot.data.every((entry) => (
    entry.meta.flatClaims.includes('org.schema.EducationalOccupationalCredential.credentialCategory')
  )), true);
  assert.equal(distribution.manifest.snapshots[0]?.identity.release, 'demo-2026-10');
});
