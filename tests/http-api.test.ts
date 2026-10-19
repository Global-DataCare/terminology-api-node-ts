// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. A portal BFF calls GET /v1/terminology/candidates with its bearer credential.
 * 2. The API validates the bounded text, locale, systems and result limit.
 * 3. Successful responses use the JSON:API media type and the historic code-to-label attributes shape.
 * 4. Invalid or unauthorized calls fail before any UMLS request is made.
 * 5. A BFF can expand the ValueSet bound to a canonical flat claim without exposing arbitrary ValueSet URLs.
 * 6. A BFF downloads an authenticated immutable grouped snapshot after verifying its manifest.
 */
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import test from 'node:test';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTerminologyServer } from '../dist/http-api.js';
import { EncryptedFileReviewedMappingStore } from '../dist/reviewed-mapping-store.js';
import { TerminologySourceScopes } from '../dist/veterinary-use-case-policy.js';
import { IpsValueSets } from '../dist/ips-value-sets.js';
import { CrossSectorTerminologyFields, VeterinaryTerminologyFields } from '../dist/terminology-capabilities.js';
import { buildTerminologySnapshotDistribution } from '../dist/snapshot-distribution.js';

test('serves the verified manifest and exact grouped snapshot bytes', async (t) => {
  const snapshotDistribution = buildTerminologySnapshotDistribution({
    sector: 'health-care', jurisdiction: 'ES', fhirVersion: 'R4', release: '2026-09',
    generatedAt: '2026-09-28T12:00:00.000Z',
    downloadUrl: 'https://example.invalid/v1/terminology/snapshot',
    catalogs: [{
      id: 'urn:org.loinc', language: 'es', meta: { versionId: '2.78' },
      data: [{
        type: 'terminology-system', id: 'http://loinc.org', language: 'es',
        attributes: { '8310-5': 'Temperatura corporal' },
        meta: {
          source: TerminologySourceScopes.Loinc, versionId: '2.78',
          license: 'https://loinc.org/license/', provenance: 'official-release',
        },
      }],
    }],
  });
  const server = createTerminologyServer({
    serviceToken: 'portal-secret', snapshotDistribution,
    candidateService: {
      search: async (input) => ({
        jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language },
      }),
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const headers = { authorization: 'Bearer portal-secret' };

  const manifest = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/manifest`, { headers });
  const snapshot = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/snapshot`, { headers });

  assert.equal(manifest.status, 200);
  assert.deepEqual(await manifest.json(), snapshotDistribution.manifest);
  assert.equal(snapshot.status, 200);
  assert.equal(
    Buffer.from(await snapshot.arrayBuffer()).equals(Buffer.from(snapshotDistribution.bytes)),
    true,
  );
});

test('serves an authenticated JSON:API candidate response', async (t) => {
  let calls = 0;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async () => {
        calls += 1;
        return {
          jsonapi: { version: '1.1' as const },
          data: [{
            type: 'terminology-system' as const,
            id: 'http://loinc.org',
            attributes: { '8310-5': 'Temperatura corporal' },
            meta: { language: 'es', sources: ['LNC'] },
          }],
          meta: { count: 1, language: 'es-ES' },
        };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');

  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?text=fiebre&language=es-ES&fhirVersion=R4&sector=animal-care&jurisdiction=CA-BC&resourceType=Observation&field=Observation.code&limit=10`, {
    headers: { authorization: 'Bearer portal-secret' },
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/vnd.api+json');
  assert.deepEqual(await response.json(), {
    jsonapi: { version: '1.1' },
    data: [{
      type: 'terminology-system',
      id: 'http://loinc.org',
      attributes: { '8310-5': 'Temperatura corporal' },
      meta: { language: 'es', sources: ['LNC'] },
    }],
    meta: { count: 1, language: 'es-ES' },
  });
  assert.equal(calls, 1);
});

test('searches multiline clinical input when it is ineligible for reviewed exact reuse', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'reviewed-terminology-http-'));
  const reviewedMappings = await EncryptedFileReviewedMappingStore.open({
    file: join(directory, 'mappings.jsonl'), encryptionKey: Buffer.alloc(32, 12),
  });
  let searchedText = '';
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    reviewedMappings,
    candidateService: {
      search: async (input) => {
        searchedText = input.text;
        return { jsonapi: { version: '1.1' as const }, data: [], meta: { count: 0, language: input.language } };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const text = 'CURA DE LAS HERIDAS\nLIMPIEZA Y POMADA DE OMNIMATRIX';
  const query = new URLSearchParams({
    text, language: 'es', fhirVersion: 'R4', sector: 'animal-care', jurisdiction: 'CA-BC',
    resourceType: 'Condition', field: 'Condition.code',
  });

  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  });

  assert.equal(response.status, 200);
  assert.equal(searchedText, text);
});

test('searches an animal breed without exposing that demographic vocabulary to human care', async (t) => {
  let searchInput: Record<string, unknown> | undefined;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async (input) => {
        searchInput = input as Record<string, unknown>;
        return { jsonapi: { version: '1.1' as const }, data: [], meta: { count: 0, language: input.language } };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const breedQuery = new URLSearchParams({
    text: 'labrador retriever', language: 'en', fhirVersion: 'R4', sector: 'animal-care',
    jurisdiction: 'CA-BC', resourceType: 'Patient', field: VeterinaryTerminologyFields.PatientAnimalBreed,
  });
  const headers = { authorization: 'Bearer portal-secret' };
  const animal = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${breedQuery}`, { headers });
  assert.equal(animal.status, 200);
  assert.deepEqual(searchInput?.sources, ['SNOMED_GPS', 'SNOMED_CT', 'SNOMEDCT_VET']);
  breedQuery.set('sector', 'health-care');
  const human = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${breedQuery}`, { headers });
  assert.equal(human.status, 400);
});

test('serves exact local and English labels through the governed code lookup route', async (t) => {
  let lookupInput: Record<string, unknown> | undefined;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async () => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: 'es' } }),
      lookup: (input) => {
        lookupInput = input as Record<string, unknown>;
        return {
          system: input.system, code: input.code,
          text: 'Vacuna antirrabica', display: 'Rabies vaccine',
          textLanguage: 'es', displayLanguage: 'en',
        };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const query = new URLSearchParams({
    system: 'http://www.whocc.no/atcvet', code: 'QI07AA90', language: 'es-ES',
    fhirVersion: 'R4', sector: 'animal-care', jurisdiction: 'CA-BC',
    resourceType: 'Immunization', field: 'Immunization.vaccineCode',
  });
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/labels?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(lookupInput, {
    system: 'http://www.whocc.no/atcvet', code: 'QI07AA90', language: 'es-ES', sources: ['ATCVET'],
  });
  const body = await response.json() as { data: { attributes: Record<string, unknown> } };
  assert.equal(body.data.attributes.text, 'Vacuna antirrabica');
  assert.equal(body.data.attributes.display, 'Rabies vaccine');
});

test('governs exact NCBI species labels through the Schema.org animal-card claim', async (t) => {
  let lookupInput: Record<string, unknown> | undefined;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async () => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: 'en' } }),
      lookup: (input) => {
        lookupInput = input as Record<string, unknown>;
        return { system: input.system, code: input.code, display: 'Canis lupus familiaris', displayLanguage: 'en' };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const query = new URLSearchParams({
    system: 'https://www.ncbi.nlm.nih.gov/taxonomy', code: '9615', language: 'es',
    fhirVersion: 'R4', sector: 'animal-care', jurisdiction: 'CA-BC',
    claim: CrossSectorTerminologyFields.AnimalSpecies,
  });
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/labels?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(lookupInput, {
    system: 'https://www.ncbi.nlm.nih.gov/taxonomy', code: '9615', language: 'es', sources: ['NCBI_TAXONOMY'],
  });
  const body = await response.json() as { data: { attributes: Record<string, unknown> } };
  assert.equal(body.data.attributes.display, 'Canis lupus familiaris');
  assert.equal(body.data.attributes.text, undefined);
});

test('publishes field capabilities and rejects a source outside the jurisdiction policy', async (t) => {
  let searchInput: Record<string, unknown> | undefined;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async (input) => {
        searchInput = input as Record<string, unknown>;
        return { jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/v1/terminology`;
  const headers = { authorization: 'Bearer portal-secret' };

  const capabilities = await fetch(`${base}/capabilities?fhirVersion=R4&sector=animal-care&jurisdiction=MX&resourceType=AllergyIntolerance&field=AllergyIntolerance.code`, { headers });
  assert.equal(capabilities.status, 200);
  const capabilityDocument = await capabilities.json() as { data: Array<{ attributes: { sources: Array<{ id: string }> } }> };
  assert.deepEqual(capabilityDocument.data[0]?.attributes.sources.map(({ id }) => id), [
    TerminologySourceScopes.SnomedGps, TerminologySourceScopes.AtcVet,
  ]);

  const forbidden = await fetch(`${base}/candidates?text=allergy&language=en&fhirVersion=R4&sector=animal-care&jurisdiction=MX&resourceType=AllergyIntolerance&field=AllergyIntolerance.code&source=${TerminologySourceScopes.SnomedVeterinary}`, { headers });
  assert.equal(forbidden.status, 400);

  const allowed = await fetch(`${base}/candidates?text=allergy&language=en&fhirVersion=R4&sector=animal-care&jurisdiction=MX&resourceType=AllergyIntolerance&field=AllergyIntolerance.code&source=${TerminologySourceScopes.SnomedGps}`, { headers });
  assert.equal(allowed.status, 200);
  assert.deepEqual(searchInput?.sources, [TerminologySourceScopes.SnomedGps]);
  assert.deepEqual(searchInput?.systems, ['http://snomed.info/sct']);
});

test('derives a Schema.org qualification resource type from its canonical flat claim', async (t) => {
  let searchInput: Record<string, unknown> | undefined;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async (input) => {
        searchInput = input as Record<string, unknown>;
        return { jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const query = new URLSearchParams({
    text: 'synthetic qualification',
    language: 'en',
    sector: 'antifraud-tech',
    jurisdiction: 'ES',
    claim: CrossSectorTerminologyFields.QualificationCredentialCategory,
  });

  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(searchInput?.sources, ['SYNTHETIC_EDUCATION_DEMO']);
});

test('searches every available source when the caller does not narrow the source list', async (t) => {
  let searchInput: Record<string, unknown> | undefined;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async (input) => {
        searchInput = input as Record<string, unknown>;
        return { jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');

  const query = new URLSearchParams({
    text: 'otitis', language: 'es-ES', fhirVersion: 'R4', sector: 'animal-care',
    jurisdiction: 'CA-BC', resourceType: 'Condition', field: 'Condition.code', limit: '20',
  });
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(searchInput?.sources, ['SNOMED_GPS', 'SNOMED_CT', 'SNOMEDCT_VET', 'ICD10']);
});

test('narrows candidate discovery by optional coding system and carries optional specialty context', async (t) => {
  let searchInput: Record<string, unknown> | undefined;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async (input) => {
        searchInput = input as Record<string, unknown>;
        return { jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const query = new URLSearchParams({
    text: 'ULCERA CORNEAL', language: 'es-ES', fhirVersion: 'R4', sector: 'animal-care',
    jurisdiction: 'CA-BC', resourceType: 'Condition', field: 'Condition.code',
    system: 'http://snomed.info/sct', specialty: 'veterinary ophthalmology', limit: '20',
  });

  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(searchInput?.systems, ['http://snomed.info/sct']);
  assert.deepEqual(searchInput?.sources, ['SNOMED_GPS', 'SNOMED_CT', 'SNOMEDCT_VET']);
  assert.equal(searchInput?.specialty, 'veterinary ophthalmology');
  assert.equal(searchInput?.semanticGroup, 'Disorders');
});

test('rejects unauthorized and overlong clinical text before UMLS', async (t) => {
  let calls = 0;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: { search: async () => { calls += 1; throw new Error('unexpected'); } },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/v1/terminology/candidates`;

  const context = '&fhirVersion=R4&sector=animal-care&jurisdiction=CA-BC&resourceType=Condition&field=Condition.code';
  const unauthorized = await fetch(`${base}?text=fever&language=en${context}`);
  assert.equal(unauthorized.status, 401);

  const invalid = await fetch(`${base}?text=${'a'.repeat(161)}&language=en${context}`, {
    headers: { authorization: 'Bearer portal-secret' },
  });
  assert.equal(invalid.status, 400);
  assert.equal(calls, 0);
});

test('passes the IPS ValueSet binding to candidate and exact-label lookups for allergy reactions', async (t) => {
  const inputs: Record<string, unknown>[] = [];
  const server = createTerminologyServer({
    candidateService: {
      search: async (input) => {
        inputs.push(input as Record<string, unknown>);
        return { jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } };
      },
      lookup: async (input) => {
        inputs.push(input as Record<string, unknown>);
        return undefined;
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');
  const context = new URLSearchParams({
    language: 'es-ES', fhirVersion: 'R4', sector: 'health-care', jurisdiction: 'ES',
    resourceType: 'AllergyIntolerance', field: 'AllergyIntolerance.reaction.manifestation',
  });

  const candidateQuery = new URLSearchParams(context);
  candidateQuery.set('text', 'anafil');
  assert.equal((await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${candidateQuery}`)).status, 200);
  const labelQuery = new URLSearchParams(context);
  labelQuery.set('system', IpsValueSets.AllergyReaction.system);
  labelQuery.set('code', '39579001');
  assert.equal((await fetch(`http://127.0.0.1:${address.port}/v1/terminology/labels?${labelQuery}`)).status, 200);

  assert.deepEqual(inputs.map(({ valueSet }) => valueSet), [
    IpsValueSets.AllergyReaction,
    IpsValueSets.AllergyReaction,
  ]);
});

test('expands the IPS ValueSet selected by canonical claim with localized fallback metadata', async (t) => {
  let expansionInput: Record<string, unknown> | undefined;
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: {
      search: async (input) => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } }),
      expandValueSet: async (input) => {
        expansionInput = input as Record<string, unknown>;
        return {
          jsonapi: { version: '1.1' as const },
          data: [{
            type: 'terminology-option' as const,
            id: 'http://snomed.info/sct|39579001',
            attributes: {
              system: 'http://snomed.info/sct', code: '39579001',
              display: 'Anaphylaxis', localizedDisplay: 'Anafilaxia',
              resolvedLanguage: 'es', fallbackUsed: false,
            },
          }],
          meta: {
            count: 1, total: 252, offset: 0, language: 'es-ES',
            resourceType: 'AllergyIntolerance',
            field: 'AllergyIntolerance.reaction.manifestation',
            claim: 'AllergyIntolerance.manifestation',
            valueSet: IpsValueSets.AllergyReaction,
            terminologyVersions: { 'http://snomed.info/sct': '20240701' },
          },
        };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');

  const query = new URLSearchParams({
    language: 'es-ES', fhirVersion: 'R4', sector: 'health-care', jurisdiction: 'ES',
    claim: 'AllergyIntolerance.manifestation',
    offset: '0', count: '50',
  });
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/value-set-options?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  });

  assert.equal(response.status, 200);
  const body = await response.json() as { meta: { claim: string; valueSet: unknown } };
  assert.equal(body.meta.claim, 'AllergyIntolerance.manifestation');
  assert.deepEqual(body.meta.valueSet, IpsValueSets.AllergyReaction);
  assert.deepEqual(expansionInput, {
    language: 'es-ES', jurisdiction: 'ES', offset: 0, count: 50,
    resourceType: 'AllergyIntolerance', field: 'AllergyIntolerance.reaction.manifestation',
    claim: 'AllergyIntolerance.manifestation', valueSet: IpsValueSets.AllergyReaction,
  });
});

test('defaults omitted language, FHIR version and jurisdiction to English R4 international terminology', async (t) => {
  let expansionInput: Record<string, unknown> | undefined;
  const server = createTerminologyServer({
    candidateService: {
      search: async (input) => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } }),
      expandValueSet: async (input) => {
        expansionInput = input as Record<string, unknown>;
        return {
          jsonapi: { version: '1.1' as const }, data: [],
          meta: {
            count: 0, total: 0, offset: 0, language: 'en',
            resourceType: input.resourceType, field: input.field, claim: input.claim,
            valueSet: input.valueSet,
          },
        };
      },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');

  const query = new URLSearchParams({
    sector: 'health-care', claim: 'AllergyIntolerance.manifestation',
  });
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/value-set-options?${query}`);

  assert.equal(response.status, 200);
  assert.deepEqual(expansionInput, {
    language: 'en', offset: 0, count: 50,
    resourceType: 'AllergyIntolerance', field: 'AllergyIntolerance.reaction.manifestation',
    claim: 'AllergyIntolerance.manifestation', valueSet: IpsValueSets.AllergyReaction,
  });
});

test('uses query defaults and skips the jurisdiction-bound reviewed cache for international searches', async (t) => {
  let reviewedCacheCalled = false;
  const server = createTerminologyServer({
    reviewedMappings: {
      findApproved: async (input) => {
        reviewedCacheCalled = true;
        throw new Error(`must not query jurisdiction-bound cache: ${input.jurisdiction}`);
      },
      record: async () => { throw new Error('must not record'); },
    },
    candidateService: {
      search: async (input) => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } }),
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');

  const query = new URLSearchParams({
    text: 'otitis externa', sector: 'animal-care', claim: 'Condition.code',
  });
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${query}`);

  assert.equal(response.status, 200);
  assert.equal(reviewedCacheCalled, false);
});

test('derives resource type from the canonical claim and rejects a conflicting legacy value', async (t) => {
  const server = createTerminologyServer({
    candidateService: {
      search: async (input) => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } }),
      expandValueSet: async () => { throw new Error('must not expand'); },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === 'object');

  const query = new URLSearchParams({
    sector: 'health-care', resourceType: 'Observation',
    claim: 'AllergyIntolerance.manifestation',
  });
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/value-set-options?${query}`);

  assert.equal(response.status, 400);
  const errorDocument = await response.json() as { errors: Array<{ detail: string }> };
  assert.match(errorDocument.errors[0]?.detail ?? '', /resourceType conflicts with claim/);
});
