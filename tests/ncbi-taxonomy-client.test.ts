// Flow contract: an exact NCBI TaxId miss reaches only the official taxonomy endpoint and returns source-asserted names without invented translations.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'

import {
  NCBI_TAXONOMY_SYSTEM,
  NcbiTaxonomyClient,
} from '../src/ncbi-taxonomy-client.ts'

test('resolves a TaxId to its scientific display and English common text', async (t) => {
  let requestedUrl: URL | undefined
  const upstream = createServer((request, response) => {
    requestedUrl = new URL(request.url ?? '/', 'http://example.invalid')
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({
      header: { type: 'esummary', version: '0.3' },
      result: {
        uids: ['9615'],
        9615: {
          uid: '9615', taxid: 9615, status: 'active', rank: 'subspecies',
          scientificname: 'Canis lupus familiaris', commonname: 'dog',
        },
      },
    }))
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  t.after(() => upstream.close())
  const address = upstream.address()
  assert(address && typeof address === 'object')

  const client = new NcbiTaxonomyClient({
    baseUrl: `http://127.0.0.1:${address.port}/entrez/eutils/esummary.fcgi`,
    tool: 'terminology-test',
    email: 'developer@example.invalid',
  })
  assert.deepEqual(await client.lookup({
    system: NCBI_TAXONOMY_SYSTEM,
    code: '9615',
    language: 'en-CA',
  }), {
    system: NCBI_TAXONOMY_SYSTEM,
    code: '9615',
    text: 'dog',
    display: 'Canis lupus familiaris',
    textLanguage: 'en',
    displayLanguage: 'en',
  })
  assert.equal(requestedUrl?.searchParams.get('db'), 'taxonomy')
  assert.equal(requestedUrl?.searchParams.get('id'), '9615')
  assert.equal(requestedUrl?.searchParams.get('retmode'), 'json')
  assert.equal(requestedUrl?.searchParams.get('tool'), 'terminology-test')
  assert.equal(requestedUrl?.searchParams.get('email'), 'developer@example.invalid')
})

test('returns no translated text for a non-English request and ignores other code systems', async () => {
  let calls = 0
  const client = new NcbiTaxonomyClient({
    baseUrl: 'https://example.invalid/esummary.fcgi',
    tool: 'terminology-test',
    email: 'developer@example.invalid',
    fetchImpl: async () => {
      calls += 1
      return new Response(JSON.stringify({
        result: { uids: ['9615'], 9615: { uid: '9615', taxid: 9615, status: 'active', scientificname: 'Canis lupus familiaris' } },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  })
  assert.deepEqual(await client.lookup({
    system: NCBI_TAXONOMY_SYSTEM, code: '9615', language: 'es',
  }), {
    system: NCBI_TAXONOMY_SYSTEM,
    code: '9615',
    display: 'Canis lupus familiaris',
    displayLanguage: 'en',
  })
  assert.equal(await client.lookup({
    system: 'http://snomed.info/sct', code: '9615', language: 'en',
  }), undefined)
  assert.equal(calls, 1)
})
