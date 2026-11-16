// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. The service maps canonical coding-system URIs to configured UMLS source abbreviations.
 * 2. It sends the API key only to the configured NLM endpoint.
 * 3. It requests source codes and converts the UMLS result without changing code identity.
 * 4. Upstream failures expose a stable local error and never disclose the API key.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { UmlsClient, UmlsUpstreamError } from '../src/umls-client.ts';

test('maps the governed SNOMED_CT scope to the UMLS edition matching the requested language', async () => {
  let requestedUrl = '';
  const client = new UmlsClient({
    apiKey: 'secret',
    fetch: async (input) => {
      requestedUrl = String(input);
      return Response.json({ result: { results: [
        { rootSource: 'SCTSPA', ui: '3135009', name: 'otitis externa' },
      ] } });
    },
  });

  const candidates = await client.search({
    text: 'otitis', language: 'es-ES', systems: ['http://snomed.info/sct'], sources: ['SNOMED_CT'], limit: 10,
  });

  assert.match(requestedUrl, /sabs=SCTSPA/);
  assert.deepEqual(candidates.map(({ source, code }) => ({ source, code })), [
    { source: 'SNOMED_CT', code: '3135009' },
  ]);
});

test('returns only candidates relevant to the concept when coding system and specialty context are supplied', async () => {
  let requested: URL | undefined;
  const client = new UmlsClient({
    apiKey: 'top-secret',
    fetch: async (input) => {
      requested = new URL(String(input));
      return Response.json({ result: { results: [
        // Exact standard examples are the behavior under test: a valid
        // corneal-ulcer candidate must survive and an unrelated ear disorder
        // from the same governed system must never reach human review.
        { rootSource: 'SNOMEDCT_VET', ui: '91514001', name: 'Corneal ulcer' },
        { rootSource: 'SNOMEDCT_VET', ui: '3135009', name: 'Otitis externa' },
      ] } });
    },
  });

  const candidates = await client.search({
    text: 'ULCERA CORNEAL', language: 'es-ES',
    systems: ['http://snomed.info/sct'], sources: ['SNOMEDCT_VET'],
    specialty: 'veterinary ophthalmology', semanticGroup: 'Disorders', limit: 20,
  });

  assert.equal(requested?.searchParams.get('partialSearch'), 'false');
  assert.equal(requested?.searchParams.get('semanticGroups'), 'Disorders');
  assert.deepEqual(candidates.map(({ code, display }) => ({ code, display })), [
    { code: '91514001', display: 'Corneal ulcer' },
  ]);
});

test('returns no candidate rather than an unrelated diagnosis', async () => {
  const client = new UmlsClient({
    apiKey: 'top-secret',
    fetch: async () => Response.json({ result: { results: [
      // This deliberately simulates a broken or over-broad upstream result.
      { rootSource: 'ICD10', ui: 'H60.9', name: 'Otitis externa, unspecified' },
    ] } }),
  });

  const candidates = await client.search({
    text: 'FRACTURA SESAMOIDEOS', language: 'es-ES',
    systems: ['http://hl7.org/fhir/sid/icd-10'], sources: ['ICD10'],
    specialty: 'veterinary orthopedics', semanticGroup: 'Disorders', limit: 20,
  });

  assert.deepEqual(candidates, []);
});

test('does not confuse a four-letter generic word with a longer medicine name', async () => {
  const client = new UmlsClient({
    apiKey: 'top-secret',
    fetch: async () => Response.json({ result: { results: [
      { rootSource: 'ATC', ui: 'N02BE01', name: 'Paracetamol' },
      { rootSource: 'ATC', ui: 'R05X', name: 'Otros preparados para el resfriado' },
    ] } }),
  });

  const candidates = await client.search({
    text: 'paracetamol', language: 'es', systems: ['http://www.whocc.no/atc'], sources: ['ATC'], limit: 20,
  });

  assert.deepEqual(candidates.map(({ code, display }) => ({ code, display })), [
    { code: 'N02BE01', display: 'Paracetamol' },
  ]);
});
import { TerminologySourceScopes, TerminologySystems } from '../src/veterinary-use-case-policy.ts';

test('searches UMLS source codes for the requested canonical systems', async () => {
  let requested: URL | undefined;
  const client = new UmlsClient({
    apiKey: 'top-secret',
    fetch: async (input) => {
      requested = new URL(String(input));
      return new Response(JSON.stringify({
        result: { results: [{ ui: '8310-5', rootSource: 'LNC', name: 'Body temperature' }] },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });

  const result = await client.search({
    text: 'temperature',
    language: 'en',
    systems: ['http://loinc.org'],
    limit: 7,
  });

  assert.equal(requested?.origin, 'https://uts-ws.nlm.nih.gov');
  assert.equal(requested?.pathname, '/rest/search/current');
  assert.equal(requested?.searchParams.get('sabs'), 'LNC');
  assert.equal(requested?.searchParams.get('returnIdType'), 'code');
  assert.equal(requested?.searchParams.get('apiKey'), 'top-secret');
  assert.deepEqual(result, [{
    source: 'LNC',
    system: 'http://loinc.org',
    code: '8310-5',
    display: 'Body temperature',
    language: 'en',
  }]);
});

test('uses the matching official SNOMED language edition for GPS only after enforcing GPS membership', async () => {
  const requested: URL[] = [];
  const client = new UmlsClient({
    apiKey: 'top-secret',
    sourceScopeCodeFilters: {
      [TerminologySourceScopes.SnomedGps]: new Set(['195967001']),
    },
    fetch: async (input) => {
      requested.push(new URL(String(input)));
      return Response.json({ result: { results: [
        { rootSource: 'SCTSPA', ui: '195967001', name: 'asma' },
        { rootSource: 'SCTSPA', ui: '3135009', name: 'otitis externa' },
      ] } });
    },
  });

  assert.deepEqual(await client.search({
    text: 'asma', language: 'es', systems: [TerminologySystems.SnomedCt],
    sources: [TerminologySourceScopes.SnomedGps],
  }), [{
    source: TerminologySourceScopes.SnomedGps,
    system: TerminologySystems.SnomedCt,
    code: '195967001',
    display: 'asma',
    language: 'es',
  }]);
  assert.equal(requested[0]?.searchParams.get('sabs'), 'SCTSPA');

  await client.search({
    text: 'allergy', language: 'en', systems: [TerminologySystems.SnomedCt],
    sources: [TerminologySourceScopes.SnomedVeterinary],
  });
  assert.equal(requested[1]?.searchParams.get('sabs'), TerminologySourceScopes.SnomedVeterinary);
});

test('GPS-filtered online candidates retain the verified membership release without relabeling the upstream edition', async () => {
  const client = new UmlsClient({
    apiKey: 'synthetic-test-key',
    sourceScopeCodeFilters: { SNOMED_GPS: new Set(['22253000']) },
    sourceScopeVersions: { SNOMED_GPS: '20260101' },
    fetch: async () => Response.json({ result: { results: [
      { rootSource: 'SCTSPA', ui: '22253000', name: 'dolor' },
      { rootSource: 'SCTSPA', ui: '99999', name: 'dolor fuera de GPS' },
    ] } }),
  });
  const results = await client.search({ text: 'dolor', language: 'es', systems: [TerminologySystems.SnomedCt], sources: ['SNOMED_GPS'] });
  assert.equal(results.length, 1);
  assert.equal(results[0].terminologyVersion, '20260101');
  assert.equal(results[0].language, 'es');
});

test('resolves exact local text and canonical English display from governed UMLS editions', async () => {
  const client = new UmlsClient({
    apiKey: 'top-secret',
    sourceScopeCodeFilters: {
      [TerminologySourceScopes.SnomedGps]: new Set(['195967001']),
    },
    fetch: async (input) => {
      const url = new URL(String(input));
      const source = url.searchParams.get('sabs');
      assert.equal(url.searchParams.get('inputType'), 'sourceUi');
      assert.equal(url.searchParams.get('searchType'), 'exact');
      return Response.json({ result: { results: source === 'SCTSPA'
        ? [{ rootSource: source, ui: '195967001', name: 'asma' }]
        : [{ rootSource: source, ui: '195967001', name: 'Asthma' }] } });
    },
  });

  assert.deepEqual(await client.lookup({
    system: TerminologySystems.SnomedCt,
    code: '195967001',
    language: 'es',
    sources: [TerminologySourceScopes.SnomedGps],
  }), {
    system: TerminologySystems.SnomedCt,
    code: '195967001',
    text: 'asma',
    textLanguage: 'es',
    display: 'Asthma',
    displayLanguage: 'en',
  });
});

test('reports authoritative UMLS source languages and versions for deployment admission', async () => {
  const client = new UmlsClient({
    apiKey: 'top-secret',
    fetch: async () => Response.json({ result: [{
      abbreviation: 'SCTSPA',
      preferredName: 'SNOMED Clinical Terms, Spanish Language Edition, 2026_02_10',
      language: { abbreviation: 'SPA', expandedForm: 'Spanish' },
    }, {
      abbreviation: 'ICD10',
      preferredName: 'ICD10, 1998',
      language: { abbreviation: 'ENG', expandedForm: 'English' },
    }, {
      abbreviation: 'UNUSED', preferredName: 'Unused 2026', language: { abbreviation: 'ENG' },
    }] }),
  });

  assert.deepEqual(await client.sourceMetadata(['SCTSPA', 'ICD10']), [{
    source: 'SCTSPA', language: 'spa', version: '20260210',
    name: 'SNOMED Clinical Terms, Spanish Language Edition, 2026_02_10',
  }, {
    source: 'ICD10', language: 'eng', version: '1998', name: 'ICD10, 1998',
  }]);
});

test('does not mislabel the English UMLS ICD10 source as requested Spanish text', async () => {
  const client = new UmlsClient({
    apiKey: 'top-secret',
    fetch: async (input) => {
      const url = new URL(String(input));
      assert.equal(url.searchParams.get('sabs'), 'ICD10');
      return Response.json({ result: { results: [
        { rootSource: 'ICD10', ui: 'J45', name: 'Asthma' },
      ] } });
    },
  });

  assert.deepEqual(await client.lookup({
    system: 'http://hl7.org/fhir/sid/icd-10', code: 'J45', language: 'es', sources: ['ICD10'],
  }), {
    system: 'http://hl7.org/fhir/sid/icd-10', code: 'J45',
    display: 'Asthma', displayLanguage: 'en',
  });
});

test('leaves a local-only ATCvet request to the catalog adapter without failing the composite search', async () => {
  let requested = false;
  const client = new UmlsClient({
    apiKey: 'top-secret',
    fetch: async () => {
      requested = true;
      return Response.json({ result: { results: [] } });
    },
  });

  assert.deepEqual(await client.search({
    text: 'rabies', language: 'en', systems: [TerminologySystems.AtcVet],
    sources: [TerminologySourceScopes.AtcVet],
  }), []);
  assert.equal(requested, false);
});

test('leaves ICHI to the pinned official catalog rather than inventing a UMLS source', async () => {
  let requested = false;
  const client = new UmlsClient({
    apiKey: 'top-secret',
    fetch: async () => {
      requested = true;
      return Response.json({ result: { results: [] } });
    },
  });

  assert.deepEqual(await client.search({
    text: 'biopsy', language: 'en', systems: [TerminologySystems.Ichi],
    sources: [TerminologySourceScopes.Ichi],
  }), []);
  assert.equal(requested, false);
});

test('does not disclose the UMLS API key when the upstream rejects a request', async () => {
  const client = new UmlsClient({
    apiKey: 'top-secret',
    fetch: async () => new Response('key top-secret rejected', { status: 401 }),
  });

  await assert.rejects(
    client.search({ text: 'fever', language: 'en' }),
    (error: unknown) => error instanceof UmlsUpstreamError
      && error.message === 'UMLS request failed with status 401'
      && !JSON.stringify(error).includes('top-secret'),
  );
});

test('omits LOINC parts, answer lists and Metathesaurus helper identifiers', async () => {
  const client = new UmlsClient({
    apiKey: 'top-secret',
    fetch: async () => Response.json({ result: { results: [
      { ui: 'MTHU001885', rootSource: 'LNC', name: 'Body weight' },
      { ui: 'LP65139-5', rootSource: 'LNC', name: 'Body weight' },
      { ui: 'LA18971-4', rootSource: 'LNC', name: 'Not gaining weight' },
      { ui: '29463-7', rootSource: 'LNC', name: 'Body weight:Mass:Pt:^Patient:Qn' },
    ] } }),
  });

  assert.deepEqual(await client.search({
    text: 'Body weight', language: 'en', systems: ['http://loinc.org'], limit: 20,
  }), [{
    source: 'LNC', system: 'http://loinc.org', code: '29463-7',
    display: 'Body weight:Mass:Pt:^Patient:Qn', language: 'en',
  }]);
});
