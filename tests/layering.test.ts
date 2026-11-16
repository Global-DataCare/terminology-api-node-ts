// Flow contract: the product-neutral terminology service must not depend on Vet, UHC or GDC product packages.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('keeps product packages outside the terminology dependency graph', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.dependencies?.['vet-data-utils-ts'], undefined)
  assert.equal(manifest.dependencies?.['gdc-common-utils-ts'], undefined)
  assert.equal(manifest.dependencies?.['uhc-data-utils-ts'], undefined)
  assert.equal(manifest.dependencies?.['fhir-data-utils-ts'], '0.7.0')
  assert.equal(manifest.dependencies?.['sos-data-utils-ts'], '0.8.2')
  assert.equal(manifest.dependencies?.['terminology-data-utils-ts'], '0.2.2')
})

test('the resolved dependency graph also excludes frozen GDC packages', () => {
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'))
  assert.deepEqual(Object.keys(lock.packages).filter(path => /(?:^|node_modules\/)gdc-/u.test(path)), [])
})
