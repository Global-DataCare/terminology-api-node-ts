// Flow contract: a catalog-only Demo starts without an upstream credential only when UMLS is explicitly disabled; every enabled upstream still fails closed without its secret.
import assert from 'node:assert/strict';
import test from 'node:test';

import { parseTerminologyRuntimeConfig } from '../dist/runtime-config.js';

test('allows an explicit catalog-only Demo without fabricating a UMLS credential', () => {
  assert.deepEqual(parseTerminologyRuntimeConfig({
    TERMINOLOGY_UPSTREAM_UMLS_ENABLED: 'false',
  }), {umlsEnabled: false});
});

test('requires a real UMLS credential when the upstream is enabled or unspecified', () => {
  assert.throws(() => parseTerminologyRuntimeConfig({}), /UMLS_API_KEY is required/);
  assert.throws(() => parseTerminologyRuntimeConfig({
    TERMINOLOGY_UPSTREAM_UMLS_ENABLED: 'true',
  }), /UMLS_API_KEY is required/);
  assert.deepEqual(parseTerminologyRuntimeConfig({
    TERMINOLOGY_UPSTREAM_UMLS_ENABLED: 'true',
    UMLS_API_KEY: 'opaque-upstream-secret',
  }), {umlsEnabled: true, umlsApiKey: 'opaque-upstream-secret'});
});

test('rejects ambiguous upstream switches', () => {
  assert.throws(() => parseTerminologyRuntimeConfig({
    TERMINOLOGY_UPSTREAM_UMLS_ENABLED: 'demo',
  }), /must be true or false/);
});
