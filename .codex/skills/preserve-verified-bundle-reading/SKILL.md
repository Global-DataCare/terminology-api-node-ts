---
name: preserve-verified-bundle-reading
description: Preserve exact terminology lookup and version-neutral FHIR Bundle presentation after SHC verification. Use for terminology labels, system-plus-code lookup, local text, English display, IPS Bundle readers, SMART Health Cards, or flat resource.meta.claims.
---

# Preserve Verified Bundle Reading

## Keep lookup exact

- Use `/v1/terminology/labels` only after a coding is already known.
- Resolve exact `system` + `code` and optional version within the governed sector, jurisdiction, resource and field capability.
- Return requested-language `text` and international English `display` only from reviewed, authorized catalogs.
- Return no labels when unresolved. Never invoke fuzzy candidate search, translate a label, guess a code or cross a licensed source scope.

## Preserve signed evidence

- Verify the standard SHC signature and every required detached PQC companion before parsing or enriching its Bundle.
- Never add terminology to the signed Bundle, payload bytes, SHA3-384 multihash or CID. Enrich a presentation-only copy.
- Keep SHC compact: omit `Coding.display` and `CodeableConcept.text` from the signed transport.

## Feed the existing IPS reader

- Project native FHIR R4/R5 or canonical `resource.meta.claims` to the same flat-claims view model.
- Populate governed `*-text` with the requested local label and `*-display` with English.
- Render non-English as `text (display)`, English as `display`, then fall back to the available label or `system|code`.
- Reuse the Composition-section IPS Bundle reader. Do not create an SHC-only viewer.

## Verify changes

Use red-green-refactor tests for exact resolution, source-scope rejection, missing labels, proof-before-enrichment ordering, input immutability and both FHIR/claims input shapes. Keep GW CORE and `gdc-*` unchanged unless separately authorized.
