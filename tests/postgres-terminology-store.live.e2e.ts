// Flow contract: prove normalized terminology persistence against a real PostgreSQL engine before any deployment uses it.
/**
 * 1. A dedicated disposable PostgreSQL database starts empty.
 * 2. Two releases repeat one GPS concept while a Spanish edition contributes its local label.
 * 3. Synchronization retains one concept and one current label per language.
 * 4. A Spanish GPS search reuses the Spanish edition label through GPS membership.
 * 5. An authenticated vaccine search for each exact animal species returns only its bilingual
 *    ATCvet candidates, even when unrelated Spanish-only matches would rank first.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { Pool } from 'pg';
import { createCandidateService } from '../dist/create-candidate-service.js';
import { createTerminologyServer } from '../dist/http-api.js';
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

test('live: Spanish rab vaccine autocomplete excludes unrelated ATCvet codes before the result limit', async (t) => {
  const connectionString = process.env.TERMINOLOGY_TEST_DATABASE_URL?.trim();
  assert(connectionString, 'TERMINOLOGY_TEST_DATABASE_URL is required; the real PostgreSQL boundary never skips');
  const pool = new Pool({ connectionString });
  t.after(() => pool.end());
  const store = new PostgresTerminologyStore(pool);
  await store.migrate();
  const system = 'http://www.whocc.no/atcvet';
  const meta = { source: 'ATCVET', versionId: '2026' };
  const dog = { taxon: '9615', code: 'QI07AA02', text: 'Virus de la rabia', display: 'Rabies virus' };
  const cat = { taxon: '9685', code: 'QI06AA02', text: 'Virus de la rabia felina', display: 'Feline rabies virus' };
  const catalogs = [{
    language: 'es',
    data: [{ id: system, meta, attributes: { QA02BC04: 'Rabeprazol', [dog.code]: dog.text, [cat.code]: cat.text } }],
  }, {
    language: 'en',
    data: [{ id: system, meta, attributes: { [dog.code]: dog.display, [cat.code]: cat.display } }],
  }];
  await store.syncCatalogs(catalogs);
  const candidateService = createCandidateService({ candidateSource: store, catalogs, postgresStore: store });
  const server = createTerminologyServer({ serviceToken: 'vaccine-regression-test', candidateService });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');

  for (const { taxon, code, text, display } of [dog, cat]) {
    const query = new URLSearchParams({
      text: 'rab', language: 'es', fhirVersion: 'R4', sector: 'animal-care', jurisdiction: 'ES',
      claim: 'Immunization.vaccine-code', ncbiTaxonomyId: taxon, limit: '1',
    });
    const url = `http://127.0.0.1:${address.port}/v1/terminology/candidates?${query}`;
    const response = await fetch(url, { headers: { authorization: 'Bearer vaccine-regression-test' } });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.data[0].attributes, { [code]: text });
    assert.deepEqual(body.data[0].meta.labels[code], {
      text, display, textLanguage: 'es', displayLanguage: 'en',
    });
  }
});
