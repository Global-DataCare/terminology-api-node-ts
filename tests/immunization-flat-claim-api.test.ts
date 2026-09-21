// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
/**
 * 1. A veterinary channel submits local text against an official Immunization SearchParameter flat claim.
 * 2. The terminology API derives the FHIR projection path and governed source without accepting it from the channel.
 * 3. Exact NCBI Taxonomy selects the applicable ATCvet QI species branch.
 * 4. Each candidate keeps international English display and requested-language text separate.
 * 5. Target disease remains an independent SearchParameter and terminology search.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { createTerminologyServer } from '../dist/http-api.js'
import { CandidateService } from '../dist/candidate-service.js'
import { CatalogCandidateSource } from '../dist/catalog-candidate-source.js'
import { atcVetImmunologicalCodePrefixes } from '../dist/atcvet-species.js'
import { CLINICAL_TERMINOLOGY_TEST_DATA } from 'sos-data-utils-ts/clinical-terminology'

const atcVet = 'http://www.whocc.no/atcvet'

test('searches human influenza through WHO ATC without animal species or product lookup', async (t) => {
  const fixture = CLINICAL_TERMINOLOGY_TEST_DATA.humanInactivatedInfluenzaVaccine
  const catalogs = [{ language: 'es', data: [{ id: fixture.system, attributes: {
    [fixture.code]: fixture.text,
  }, meta: { source: fixture.scope, license: 'reviewed-test-catalog' } }] }, {
    language: 'en', data: [{ id: fixture.system, attributes: {
      [fixture.code]: fixture.display,
    }, meta: { source: fixture.scope, license: 'reviewed-test-catalog' } }],
  }]
  const source = new CatalogCandidateSource(catalogs)
  const server = createTerminologyServer({
    serviceToken: 'portal-secret', candidateService: new CandidateService(source, catalogs),
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert(address && typeof address === 'object')
  const query = new URLSearchParams({
    text: 'gripe', language: 'es', fhirVersion: 'R4', sector: 'health-care',
    jurisdiction: 'CA-BC', claim: 'Immunization.vaccine-code',
  })
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  })
  assert.equal(response.status, 200)
  const body = await response.json() as any
  assert.deepEqual(body.data[0].meta.labels[fixture.code], {
    text: fixture.text, display: fixture.display, textLanguage: 'es', displayLanguage: 'en',
  })
  assert.equal(body.meta.ncbiTaxonomyId, undefined)
})

test('searches canine ATCvet by flat claim and returns local text plus international display', async (t) => {
  let captured: Record<string, unknown> | undefined
  const catalogs = [{
    language: 'es',
    data: [{ id: atcVet, attributes: {
      QI07AA02: 'virus de la rabia', QI06AA02: 'virus de la rabia felina',
    }, meta: { source: 'ATCVET', license: 'reviewed-test-catalog' } }],
  }, {
    language: 'en',
    data: [{ id: atcVet, attributes: {
      QI07AA02: 'rabies virus', QI06AA02: 'feline rabies virus',
    }, meta: { source: 'ATCVET', license: 'reviewed-test-catalog' } }],
  }]
  const source = new CatalogCandidateSource(catalogs)
  const candidateService = new CandidateService({
    search: async (input) => {
      captured = input as Record<string, unknown>
      return source.search(input)
    },
  }, catalogs)
  const server = createTerminologyServer({ serviceToken: 'portal-secret', candidateService })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert(address && typeof address === 'object')
  const query = new URLSearchParams({
    text: 'rabia', language: 'es', fhirVersion: 'R4', sector: 'animal-care',
    jurisdiction: 'CA-BC', claim: 'Immunization.vaccine-code', ncbiTaxonomyId: '9615',
  })
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  })
  assert.equal(response.status, 200)
  assert.deepEqual(captured?.codePrefixes, ['QI07A'])
  const body = await response.json() as any
  assert.deepEqual(body.data[0].attributes, { QI07AA02: 'virus de la rabia' })
  assert.deepEqual(body.data[0].meta.labels.QI07AA02, {
    text: 'virus de la rabia', display: 'rabies virus',
    textLanguage: 'es', displayLanguage: 'en',
  })
  assert.equal(body.meta.claim, 'Immunization.vaccine-code')
  assert.equal(body.meta.ncbiTaxonomyId, '9615')
})

test('requires exact species only for animal vaccine-code and exposes target-disease separately', async (t) => {
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    candidateService: { search: async (input) => ({ jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language } }) },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert(address && typeof address === 'object')
  const base = `http://127.0.0.1:${address.port}/v1/terminology/candidates`
  const common = 'text=rabia&language=es&fhirVersion=R4&sector=animal-care&jurisdiction=CA-BC'
  const missingSpecies = await fetch(`${base}?${common}&claim=Immunization.vaccine-code`, { headers: { authorization: 'Bearer portal-secret' } })
  assert.equal(missingSpecies.status, 400)
  const targetDisease = await fetch(`${base}?${common}&claim=Immunization.target-disease`, { headers: { authorization: 'Bearer portal-secret' } })
  assert.equal(targetDisease.status, 200)
})

test('maps every supported exact animal species to its ATCvet immunological branch', () => {
  const expectedBranches = new Map([
    ['9031', 'QI01A'], // chicken
    ['9103', 'QI01C'], // turkey
    ['9913', 'QI02A'], // cattle
    ['9925', 'QI03A'], // goat
    ['9940', 'QI04A'], // sheep
    ['9796', 'QI05A'], // horse
    ['9685', 'QI06A'], // cat
    ['9615', 'QI07A'], // dog
    ['9986', 'QI08A'], // rabbit
    ['9823', 'QI09A'], // pig
  ])
  for (const [taxonomyId, branch] of expectedBranches) {
    assert.deepEqual(atcVetImmunologicalCodePrefixes(taxonomyId), [branch])
  }
  assert.throws(
    () => atcVetImmunologicalCodePrefixes('9606'),
    /no governed ATCvet immunological branch/,
  )
})

test('derives reviewed-mapping coordinates from the canonical flat claim', async (t) => {
  let reviewedContext: Record<string, unknown> | undefined
  const server = createTerminologyServer({
    serviceToken: 'portal-secret',
    reviewedMappings: {
      findApproved: async (input) => {
        reviewedContext = input as unknown as Record<string, unknown>
        return undefined
      },
      record: async () => { throw new Error('must not record') },
    },
    candidateService: {
      search: async (input) => ({
        jsonapi: { version: '1.1' }, data: [], meta: { count: 0, language: input.language },
      }),
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert(address && typeof address === 'object')
  const query = new URLSearchParams({
    text: 'body temperature', language: 'en', fhirVersion: 'R4', sector: 'animal-care',
    jurisdiction: 'CA', claim: 'Observation.code', source: 'LNC',
  })
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/terminology/candidates?${query}`, {
    headers: { authorization: 'Bearer portal-secret' },
  })
  assert.equal(response.status, 200)
  assert.deepEqual(reviewedContext, {
    text: 'body temperature', language: 'en', fhirVersion: 'R4', sector: 'animal-care',
    jurisdiction: 'CA', resourceType: 'Observation', field: 'Observation.code',
  })
})
