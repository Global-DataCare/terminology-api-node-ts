// Flow contract: prove normalized terminology persistence against a real PostgreSQL engine before any deployment uses it.
/**
 * 1. A dedicated disposable PostgreSQL database starts empty.
 * 2. Two releases repeat one GPS concept while a Spanish edition contributes its local label.
 * 3. Synchronization retains one concept and one current label per language.
 * 4. A Spanish GPS search reuses the Spanish edition label through GPS membership.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool } from 'pg';
import { PostgresTerminologyStore } from '../dist/postgres-terminology-store.js';

test('live: PostgreSQL deduplicates release copies and serves cross-edition GPS labels', async () => {
  const connectionString = process.env.TERMINOLOGY_TEST_DATABASE_URL?.trim();
  assert(connectionString, 'TERMINOLOGY_TEST_DATABASE_URL is required; the real PostgreSQL boundary never skips');
  const pool = new Pool({ connectionString });
  try {
    const store = new PostgresTerminologyStore(pool);
    await store.migrate();
    await store.syncCatalogs([{
      language: 'en', meta: { source: 'SNOMED_GPS', versionId: '20250101' },
      data: [{ id: 'http://snomed.info/sct', attributes: { '195967001': 'Old asthma' }, meta: { source: 'SNOMED_GPS' } }],
    }, {
      language: 'en', meta: { source: 'SNOMED_GPS', versionId: '20260101' },
      data: [{ id: 'http://snomed.info/sct', attributes: { '195967001': 'Asthma' }, meta: { source: 'SNOMED_GPS' } }],
    }, {
      language: 'es', meta: { source: 'SNOMED_CT', versionId: '20260210' },
      data: [{ id: 'http://snomed.info/sct', attributes: { '195967001': 'asma' }, meta: { source: 'SNOMED_CT' } }],
    }]);
    const counts = await pool.query(`SELECT
      (SELECT count(*)::int FROM terminology_concept) AS concepts,
      (SELECT count(*)::int FROM terminology_label) AS labels,
      (SELECT count(*)::int FROM terminology_membership) AS memberships`);
    assert.deepEqual(counts.rows[0], { concepts: 1, labels: 2, memberships: 2 });
    assert.deepEqual(await store.search({
      text: 'asma', language: 'es', systems: ['http://snomed.info/sct'], sources: ['SNOMED_GPS'],
    }), [{
      source: 'SNOMED_GPS', system: 'http://snomed.info/sct', code: '195967001', display: 'asma',
      language: 'es', terminologyVersion: '20260101',
    }]);
  } finally {
    await pool.end();
  }
});
