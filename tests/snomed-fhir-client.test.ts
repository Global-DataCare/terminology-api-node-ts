// Flow contract: the SNOMED FHIR adapter expands and validates the IPS ValueSet without guessing codes or labels.
/**
 * 1. The API sends a bounded UI phrase to ValueSet/$expand with the canonical URL, version and requested language.
 * 2. Only active expansion members become candidates, and the response records the SNOMED version used.
 * 3. Exact lookup first validates membership in that same ValueSet.
 * 4. A member may receive reviewed local text plus English display; a non-member returns undefined without $lookup.
 * 5. Full ValueSet pages use a configured SNOMED edition for jurisdiction while preserving English fallback.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { IpsValueSets } from '../dist/ips-value-sets.js';
import { SnomedFhirClient } from '../dist/snomed-fhir-client.js';

test('expands the versioned IPS ValueSet for UI candidates in the requested language', async (t) => {
  let requestUrl = '';
  const upstream = createServer((request, response) => {
    requestUrl = request.url ?? '';
    response.writeHead(200, { 'content-type': 'application/fhir+json' });
    response.end(JSON.stringify({
      resourceType: 'ValueSet',
      url: IpsValueSets.AllergyReaction.url,
      version: IpsValueSets.AllergyReaction.version,
      expansion: {
        total: 1,
        parameter: [{ name: 'version', valueUri: 'http://snomed.info/sct|http://snomed.info/sct/999991001000101/version/20240701' }],
        contains: [{ system: IpsValueSets.AllergyReaction.system, code: '39579001', display: 'Anafilaxia' }],
      },
    }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => upstream.close());
  const address = upstream.address();
  assert(address && typeof address === 'object');

  const client = new SnomedFhirClient({ baseUrl: `http://127.0.0.1:${address.port}/fhir` });
  const result = await client.search({
    text: 'anafil', language: 'es-ES', limit: 10,
    valueSet: IpsValueSets.AllergyReaction,
  });

  const query = new URL(requestUrl, 'http://upstream.local');
  assert.equal(query.pathname, '/fhir/ValueSet/allergy-reaction-uv-ips/$expand');
  assert.equal(query.searchParams.has('url'), false);
  assert.equal(query.searchParams.has('valueSetVersion'), false);
  assert.equal(query.searchParams.get('filter'), 'anafil');
  assert.equal(query.searchParams.get('displayLanguage'), 'es-ES');
  assert.equal(query.searchParams.get('activeOnly'), 'true');
  assert.deepEqual(result, [{
    source: 'SNOMED_IPS', system: IpsValueSets.AllergyReaction.system,
    code: '39579001', display: 'Anafilaxia', language: 'es-ES',
    terminologyVersion: 'http://snomed.info/sct/999991001000101/version/20240701',
  }]);
});

test('returns local text and English display only for an IPS ValueSet member', async (t) => {
  const calls: string[] = [];
  const upstream = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://upstream.local');
    calls.push(`${url.pathname}?${url.searchParams}`);
    response.writeHead(200, { 'content-type': 'application/fhir+json' });
    if (url.pathname.endsWith('/ValueSet/allergy-reaction-uv-ips/$validate-code')) {
      const member = url.searchParams.get('code') === '39579001';
      response.end(JSON.stringify({
        resourceType: 'Parameters',
        parameter: [{ name: 'result', valueBoolean: member }],
      }));
      return;
    }
    const language = url.searchParams.get('displayLanguage');
    response.end(JSON.stringify({
      resourceType: 'Parameters',
      parameter: [
        { name: 'display', valueString: language === 'en' ? 'Anaphylaxis' : 'Anafilaxia' },
        { name: 'version', valueString: 'http://snomed.info/sct/999991001000101/version/20240701' },
        { name: 'designation', part: [
          { name: 'language', valueCode: language },
          { name: 'value', valueString: language === 'en' ? 'Anaphylaxis' : 'Anafilaxia' },
        ] },
      ],
    }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => upstream.close());
  const address = upstream.address();
  assert(address && typeof address === 'object');
  const client = new SnomedFhirClient({ baseUrl: `http://127.0.0.1:${address.port}/fhir` });

  assert.deepEqual(await client.lookup({
    system: IpsValueSets.AllergyReaction.system,
    code: '39579001', language: 'es-ES', valueSet: IpsValueSets.AllergyReaction,
  }), {
    system: IpsValueSets.AllergyReaction.system,
    code: '39579001', text: 'Anafilaxia', display: 'Anaphylaxis',
    textLanguage: 'es-ES', displayLanguage: 'en', valueSetMember: true,
    terminologyVersion: 'http://snomed.info/sct/999991001000101/version/20240701',
  });

  const callsBeforeNonMember = calls.length;
  assert.equal(await client.lookup({
    system: IpsValueSets.AllergyReaction.system,
    code: '386661006', language: 'es-ES', valueSet: IpsValueSets.AllergyReaction,
  }), undefined);
  assert.equal(calls.length, callsBeforeNonMember + 1);
});

test('expands one UI page with canonical English and a configured jurisdictional SNOMED edition', async (t) => {
  const requests: URL[] = [];
  const upstream = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://upstream.local');
    requests.push(url);
    const language = url.searchParams.get('displayLanguage');
    response.writeHead(200, { 'content-type': 'application/fhir+json' });
    response.end(JSON.stringify({
      resourceType: 'ValueSet', url: IpsValueSets.AllergyReaction.url,
      version: IpsValueSets.AllergyReaction.version,
      expansion: {
        total: 252,
        parameter: [{ name: 'version', valueUri: 'http://snomed.info/sct|http://snomed.info/sct/900000000000207008/version/20240701' }],
        contains: [{
          system: IpsValueSets.AllergyReaction.system, code: '39579001',
          display: language === 'es-ES' ? 'Anafilaxia' : 'Anaphylaxis',
        }],
      },
    }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => upstream.close());
  const address = upstream.address();
  assert(address && typeof address === 'object');
  const client = new SnomedFhirClient({
    baseUrl: `http://127.0.0.1:${address.port}/fhir`,
    editionVersions: {
      ES: 'http://snomed.info/sct/900000000000207008/version/20240701',
    },
  });

  const page = await client.expandValueSet({
    language: 'es-ES', jurisdiction: 'ES', offset: 0, count: 50,
    resourceType: 'AllergyIntolerance', field: 'AllergyIntolerance.reaction.manifestation',
    claim: 'AllergyIntolerance.manifestation', valueSet: IpsValueSets.AllergyReaction,
  });

  assert.equal(requests.length, 2);
  assert.deepEqual(requests.map((url) => url.searchParams.get('displayLanguage')), ['en', 'es-ES']);
  assert(requests.every((url) => url.searchParams.get('system-version') === `http://snomed.info/sct|http://snomed.info/sct/900000000000207008/version/20240701`));
  assert.deepEqual(page, {
    total: 252, offset: 0,
    options: [{
      system: 'http://snomed.info/sct', code: '39579001', display: 'Anaphylaxis',
      localizedDisplay: 'Anafilaxia', resolvedLanguage: 'es-ES', fallbackUsed: false,
    }],
    terminologyVersions: { 'http://snomed.info/sct': 'http://snomed.info/sct/900000000000207008/version/20240701' },
  });
});

test('omits system-version when no jurisdictional SNOMED edition was requested', async (t) => {
  let requestUrl: URL | undefined;
  const upstream = createServer((request, response) => {
    requestUrl = new URL(request.url ?? '/', 'http://upstream.local');
    response.writeHead(200, { 'content-type': 'application/fhir+json' });
    response.end(JSON.stringify({
      resourceType: 'ValueSet', url: IpsValueSets.AllergyReaction.url,
      version: IpsValueSets.AllergyReaction.version,
      expansion: { total: 0, contains: [] },
    }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => upstream.close());
  const address = upstream.address();
  assert(address && typeof address === 'object');
  const client = new SnomedFhirClient({ baseUrl: `http://127.0.0.1:${address.port}/fhir` });

  await client.expandValueSet({
    language: 'en', offset: 0, count: 50,
    resourceType: 'AllergyIntolerance', field: 'AllergyIntolerance.reaction.manifestation',
    claim: 'AllergyIntolerance.manifestation', valueSet: IpsValueSets.AllergyReaction,
  });

  assert.equal(requestUrl?.searchParams.has('system-version'), false);
});
