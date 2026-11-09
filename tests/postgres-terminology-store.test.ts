// Flow contract: normalize repeated terminology concepts once, retain governed source membership, and reuse official online labels across GPS and local editions.
/**
 * 1. Imported releases may repeat the same system/code in several files and versions.
 * 2. PostgreSQL keeps one concept, one current label per language and one current membership per governed source.
 * 3. A Spanish SNOMED edition label can serve a code whose creation scope is GPS without changing code identity.
 * 4. Online UMLS results are copied with provenance through parameterized upserts and become reusable local labels.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { PostgresTerminologyStore } from '../src/postgres-terminology-store.ts';

test('normalizes repeated concepts, labels and source memberships before PostgreSQL upsert', async () => {
  const calls: Array<{ text: string; values?: readonly unknown[] }> = [];
  const store = new PostgresTerminologyStore({
    query: async (text, values) => {
      calls.push({ text, values });
      if (text.includes('SELECT count(*)::int')) {
        return { rows: [{ concepts: 2, labels: 3, memberships: 3 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  });
  await store.migrate();
  const result = await store.syncCatalogs([{
    language: 'en-US', meta: { versionId: '20250101', source: 'SNOMED_GPS' },
    data: [{ id: 'http://snomed.info/sct', attributes: { '1': 'Old asthma' }, meta: { source: 'SNOMED_GPS' } }],
  }, {
    language: 'en-US', meta: { versionId: '20260101', source: 'SNOMED_GPS' },
    data: [{ id: 'http://snomed.info/sct', attributes: { '1': 'Asthma', '2': 'Fever' }, meta: { source: 'SNOMED_GPS' } }],
  }, {
    language: 'es', meta: { versionId: '20260210', source: 'SNOMED_CT' },
    data: [{ id: 'http://snomed.info/sct', attributes: { '1': 'Asma' }, meta: { source: 'SNOMED_CT' } }],
  }]);

  assert.deepEqual(result, { concepts: 2, labels: 3, memberships: 3 });
  assert(calls.some(({ text }) => text.includes('CREATE TABLE IF NOT EXISTS terminology_concept')));
  assert(calls.every(({ text }) => !text.includes('Old asthma')));
  assert(calls.some(({ values }) => values?.includes('Asthma')));
  assert(calls.some(({ values }) => values?.includes('Asma')));
});

test('search joins governed GPS membership to the requested normalized language label', async () => {
  const store = new PostgresTerminologyStore({
    query: async (text, values) => {
      assert.match(text, /JOIN terminology_label/);
      assert(values?.some((value) => Array.isArray(value) && value.includes('SNOMED_GPS')));
      assert(values?.includes('es'));
      return { rows: [{
        source: 'SNOMED_GPS', system: 'http://snomed.info/sct', code: '195967001',
        display: 'asma', language: 'es', terminology_version: '20260101',
      }], rowCount: 1 };
    },
  });

  assert.deepEqual(await store.search({
    text: 'asma', language: 'es-ES', systems: ['http://snomed.info/sct'], sources: ['SNOMED_GPS'], limit: 20,
  }), [{
    source: 'SNOMED_GPS', system: 'http://snomed.info/sct', code: '195967001',
    display: 'asma', language: 'es', terminologyVersion: '20260101',
  }]);
});

test('fails closed when a semantic-group search cannot be proven by the normalized catalog', async () => {
  let queried = false;
  const store = new PostgresTerminologyStore({
    query: async () => {
      queried = true;
      return { rows: [], rowCount: 0 };
    },
  });

  assert.deepEqual(await store.search({
    text: 'fractura de pie', language: 'es', systems: ['http://snomed.info/sct'],
    sources: ['SNOMED_GPS'], semanticGroup: 'Disorders', limit: 20,
  }), []);
  assert.equal(queried, false);
});

test('copies online labels with explicit upstream provenance', async () => {
  const calls: Array<{ text: string; values?: readonly unknown[] }> = [];
  const store = new PostgresTerminologyStore({
    query: async (text, values) => {
      calls.push({ text, values });
      return { rows: [], rowCount: 0 };
    },
  });
  await store.upsertCandidates([{
    source: 'SNOMED_GPS', system: 'http://snomed.info/sct', code: '195967001',
    display: 'asma', language: 'es', terminologyVersion: '20260210',
  }], 'UMLS:SCTSPA');

  assert(calls.some(({ values }) => values?.includes('UMLS:SCTSPA')));
  assert(calls.some(({ values }) => values?.includes('asma')));
});

test('deduplicates repeated upstream candidates before a PostgreSQL upsert', async () => {
  const calls: Array<{ text: string; values?: readonly unknown[] }> = [];
  const store = new PostgresTerminologyStore({
    query: async (text, values) => {
      calls.push({ text, values });
      return { rows: [], rowCount: 0 };
    },
  });

  await store.upsertCandidates([{
    source: 'SNOMEDCT_US', system: 'http://snomed.info/sct', code: '15574005',
    display: 'Fracture of foot', language: 'en',
  }, {
    // UMLS may return more than one atom for the same source code. PostgreSQL
    // rejects duplicate conflict keys in one INSERT even with ON CONFLICT.
    source: 'SNOMEDCT_US', system: 'http://snomed.info/sct', code: '15574005',
    display: 'Foot fracture (duplicate atom)', language: 'en',
  }], 'UMLS');

  const conceptInsert = calls.find(({ text }) => text.includes('INSERT INTO terminology_concept'));
  const labelInsert = calls.find(({ text }) => text.includes('INSERT INTO terminology_label'));
  assert.equal(conceptInsert?.values?.length, 2);
  assert.equal(labelInsert?.values?.length, 5);
  assert(labelInsert?.values?.includes('Fracture of foot'));
  assert.equal(labelInsert?.values?.includes('Foot fracture (duplicate atom)'), false);
});
