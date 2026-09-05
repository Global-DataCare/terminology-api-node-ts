// Flow contract: import supplied JSON catalogs atomically and keep source preparation outside the public CLI.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runCli } from '../dist/cli.js';
import { TerminologySystems } from '../dist/veterinary-use-case-policy.js';

test('imports a prepared JSON catalog into the configured directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'terminology-cli-'));
  try {
    const catalogDirectory = join(root, 'catalogs');
    const source = join(root, 'catalog.json');
    await writeFile(source, JSON.stringify({
      language: 'en',
      data: [{
        id: TerminologySystems.Loinc,
        attributes: { '8310-5': 'Body temperature' },
      }],
    }));
    assert.equal(await runCli(['import', source], {
      TERMINOLOGY_CATALOG_DIR: catalogDirectory,
    }), 0);
    assert.equal((await readdir(catalogDirectory)).length, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects catalog preparation commands before reading any source file', async () => {
  assert.equal(await runCli(['import-gps', '/unavailable/source.tsv', '20260101'], {
    TERMINOLOGY_CATALOG_DIR: '/unavailable/catalogs',
  }), 2);
});
