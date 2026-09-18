// Flow contract: SNOMED edition selection is optional, explicit and jurisdiction-scoped; other terminologies never consume it.
/**
 * 1. Deployment configuration may map a country or subdivision to an installed SNOMED version URI.
 * 2. Empty configuration means the international/default edition selected by the terminology server.
 * 3. Invalid JSON, jurisdiction keys or non-SNOMED version URIs fail during bootstrap.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSnomedEditionVersions } from '../dist/snomed-edition-config.js';

test('parses optional normalized SNOMED edition versions', () => {
  assert.deepEqual(parseSnomedEditionVersions(undefined), {});
  assert.deepEqual(parseSnomedEditionVersions(JSON.stringify({
    es: 'http://snomed.info/sct/900000000000207008/version/20240701',
    'ca-bc': 'http://snomed.info/sct/20611000087101/version/20240930',
  })), {
    ES: 'http://snomed.info/sct/900000000000207008/version/20240701',
    'CA-BC': 'http://snomed.info/sct/20611000087101/version/20240930',
  });
});

test('rejects malformed or non-SNOMED edition configuration', () => {
  assert.throws(() => parseSnomedEditionVersions('{'), /valid JSON object/);
  assert.throws(() => parseSnomedEditionVersions('{"CAN":"http://snomed.info/sct/1/version/2"}'), /jurisdiction/);
  assert.throws(() => parseSnomedEditionVersions('{"CA":"https://example.test/version/2"}'), /SNOMED version URI/);
});
