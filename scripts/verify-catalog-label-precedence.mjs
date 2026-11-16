// Flow contract: exercise actual PostgreSQL catalog/cache upserts only against four fixed temporary tables, assert catalog precedence and refresh/new-cache controls, and always roll back.
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { PostgresTerminologyStore } from '../dist/postgres-terminology-store.js';

const connectionString = process.env.TERMINOLOGY_TEST_DATABASE_URL?.trim();
if (!connectionString) throw Error('TERMINOLOGY_TEST_DATABASE_URL is required');
const client = new Client({ connectionString });
try {
  await client.connect();
  await client.query('BEGIN');
  await client.query('SET LOCAL search_path = pg_temp');
  for (const sql of [
    'CREATE TEMP TABLE terminology_concept(system text,code text,PRIMARY KEY(system,code)) ON COMMIT DROP',
    'CREATE TEMP TABLE terminology_label(system text,code text,language text,display text,provenance text,updated_at timestamptz DEFAULT now(),PRIMARY KEY(system,code,language)) ON COMMIT DROP',
    'CREATE TEMP TABLE terminology_release(source text,language text,release text,effective_from date,effective_to date,updated_at timestamptz DEFAULT now(),PRIMARY KEY(source,language)) ON COMMIT DROP',
    'CREATE TEMP TABLE terminology_membership(source text,system text,code text,active boolean,updated_at timestamptz DEFAULT now(),PRIMARY KEY(source,system,code)) ON COMMIT DROP',
  ]) await client.query(sql);
  const store = new PostgresTerminologyStore({ query: async (text, values) => {
    assert.match(text.trim(), /^(?:INSERT INTO terminology_(?:concept|label|membership|release)\b|SELECT\s+\(SELECT count)/);
    assert.doesNotMatch(text, /;|\b(?:public|pg_catalog)\s*\./i);
    return await client.query(text, values);
  } });
  const system = 'https://example.invalid/codes';
  const catalog = display => ({ language: 'es', meta: { source: 'SYNTHETIC', versionId: '20261110' }, data: [{ id: system, attributes: { '100': display } }] });
  const label = async code => (await client.query('SELECT display FROM terminology_label WHERE system=$1 AND code=$2 AND language=$3', [system, code, 'es'])).rows[0]?.display;
  await store.syncCatalogs([catalog('official catalog label')]);
  await store.upsertCandidates([{ source: 'SYNTHETIC', system, code: '100', display: 'stale cache label', language: 'es' }], 'synthetic-upstream');
  assert.equal(await label('100'), 'official catalog label');
  await store.syncCatalogs([catalog('refreshed catalog label')]);
  assert.equal(await label('100'), 'refreshed catalog label');
  await store.upsertCandidates([{ source: 'SYNTHETIC', system, code: '200', display: 'new cache label', language: 'es' }], 'synthetic-upstream');
  assert.equal(await label('200'), 'new cache label');
  process.stdout.write(JSON.stringify({ status: 'PASS', controls: 3, temporaryTablesOnly: true, node: process.version }) + '\n');
} finally {
  try { await client.query('ROLLBACK'); } finally { await client.end(); }
}
