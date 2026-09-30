---
name: preserve-product-neutral-terminology
description: Preserve product-neutral terminology boundaries and canonical FHIR flat-claim selectors. Use when changing terminology capabilities, candidate lookup, ATC or ATCvet filtering, SNOMED/LOINC/ICD catalogs, local labels, immunization coding, package dependencies, OpenAPI, tests, JSDoc, SYNC or release contracts.
---

# Preserve product-neutral terminology

Read `SYNC.md` before changing terminology policy, dependencies or public API.

## Keep dependency direction

```text
fhir-data-utils-ts  -> SearchParameters and flat-claim graph contracts
        ↓
sos-data-utils-ts   -> shared human + animal catalog contracts and fixtures
        ↓
terminology-api-node-ts

vet-* / uhc-* / gdc-* must not be terminology dependencies
```

Put exact animal taxonomy and veterinary workflow policy in Vet, and
human-only workflow policy in UHC. The caller supplies governed context such
as sector, jurisdiction and exact NCBI taxonomy; terminology returns candidates
under shared contracts without importing a product package.

## Preserve immunization meaning

## Change safely

1. Start with the smallest failing contract test and a `Flow contract:` comment.
2. Reuse a FHIR-neutral contract from `fhir-data-utils-ts` or add it there first.
3. Reuse a cross-sector catalog/fixture contract from `sos-data-utils-ts` or add
   it there first.
4. Keep HTTP, credentials, cache and upstream adapters in this service; keep
   deterministic data contracts out of it.
5. Synchronize OpenAPI, README, `SYNC.md`, JSDoc and changelog with tested
   behavior.
6. Run typecheck, all unit/integration tests and affected live E2E without skip.
7. Follow local-first promotion: local tarballs, full local matrix, merge/push
   `main`, publish bottom-up, exact registry pins, then staging.

GW CORE and `gdc-*` are frozen except narrowly reviewed fixes.
