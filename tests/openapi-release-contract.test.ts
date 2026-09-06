// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
// The published OpenAPI document identifies the same immutable application release as package.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('keeps the OpenAPI info version synchronized with the package release', async () => {
  const packageDocument = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  const openapi = await readFile(new URL('../openapi.yaml', import.meta.url), 'utf8');

  assert.match(openapi, new RegExp(`^  version: ${packageDocument.version.replaceAll('.', '\\.')}$`, 'm'));
});
