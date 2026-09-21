// Flow contract: the product-neutral terminology service must not depend on Vet, UHC or GDC product packages.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('keeps product packages outside the terminology dependency graph', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.dependencies?.['vet-data-utils-ts'], undefined)
  assert.equal(manifest.dependencies?.['gdc-common-utils-ts'], undefined)
  assert.equal(manifest.dependencies?.['uhc-data-utils-ts'], undefined)
  assert.equal(manifest.dependencies?.['fhir-data-utils-ts'], '0.1.0')
  assert.equal(manifest.dependencies?.['sos-data-utils-ts'], '0.3.5')
})
