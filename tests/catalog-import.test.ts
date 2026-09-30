// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. An operator mounts a JSON:API terminology document in a Kubernetes Job or API pod.
 * 2. The CLI validates every system, code and display before changing the catalog store.
 * 3. A valid document is written atomically under the configured persistent catalog directory.
 * 4. The HTTP service can load the same document after startup or reload.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { importCatalogFile, loadCatalogDirectory } from '../src/catalog-store.ts';
import { TerminologySourceScopes, TerminologySystems } from '../src/veterinary-use-case-policy.ts';

test('imports the historic primary document into the persistent catalog directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'terminology-catalog-'));
  const source = join(root, 'input.json');
  const catalogDirectory = join(root, 'catalogs');
  await writeFile(source, JSON.stringify({
    id: 'https://example.test/clinical',
    language: 'es-ES',
    meta: { versionId: '2026-09-05' },
    data: [{
      type: 'terminology-system',
      id: 'http://loinc.org',
      language: 'es-ES',
      attributes: { '8310-5': 'Temperatura corporal' },
      meta: { versionId: '2026-09-05' },
    }],
  }));

  const imported = await importCatalogFile(source, catalogDirectory);
  assert.equal(imported.fileName, 'es-ES--2026-09-05.json');
  assert.equal(imported.termCount, 1);
  const stored = JSON.parse(await readFile(join(catalogDirectory, imported.fileName), 'utf8'));
  assert.equal(stored.data[0].attributes['8310-5'], 'Temperatura corporal');
  assert.deepEqual(await loadCatalogDirectory(catalogDirectory), [stored]);
});

test('rejects unsafe attribute keys and does not create a catalog', async () => {
  const root = await mkdtemp(join(tmpdir(), 'terminology-catalog-'));
  const source = join(root, 'input.json');
  const catalogDirectory = join(root, 'catalogs');
  await writeFile(source, '{"language":"es","data":[{"id":"http://loinc.org","attributes":{"__proto__":"unsafe"}}]}');

  await assert.rejects(importCatalogFile(source, catalogDirectory), /attributes/);
  assert.deepEqual(await loadCatalogDirectory(catalogDirectory), []);
});

test('requires explicit license provenance for GPS, veterinary SNOMED and ATCvet catalogs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'terminology-catalog-'));
  const source = join(root, 'input.json');
  const catalogDirectory = join(root, 'catalogs');
  await writeFile(source, JSON.stringify({
    language: 'en',
    data: [{
      id: 'http://www.whocc.no/atcvet',
      attributes: { QI07AD: 'Live viral vaccines for dogs' },
      meta: { source: 'ATCVET' },
    }],
  }));

  await assert.rejects(importCatalogFile(source, catalogDirectory), /license provenance/);
  assert.deepEqual(await loadCatalogDirectory(catalogDirectory), []);
});

test('rejects a moving ICHI current catalog instead of presenting it as a reproducible release', async () => {
  const root = await mkdtemp(join(tmpdir(), 'terminology-catalog-'));
  const source = join(root, 'input.json');
  const catalogDirectory = join(root, 'catalogs');
  await writeFile(source, JSON.stringify({
    language: 'en',
    meta: { versionId: 'current' },
    data: [{
      id: TerminologySystems.Ichi,
      attributes: { 'example-code': 'Example intervention' },
      meta: {
        source: TerminologySourceScopes.Ichi,
        versionId: 'current',
        license: 'https://creativecommons.org/licenses/by-nd/3.0/igo/',
        provenance: 'https://icd.who.int/dev11/l-ichi/en',
      },
    }],
  }));

  await assert.rejects(importCatalogFile(source, catalogDirectory), /pinned release/);
  assert.deepEqual(await loadCatalogDirectory(catalogDirectory), []);
});
