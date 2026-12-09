# Repository rules index

This index is the navigation entry point for rules owned by the neutral
Terminology API. It does not grant product, clinical or deployment authority.

## Repository authority

- [`AGENTS.md`](../AGENTS.md) defines neutrality, source, language, trust and
  release gates.
- [`README.md`](../README.md) defines supported service behavior, terminology
  provenance, authentication and deployment profiles.
- [`SYNC.md`](../SYNC.md) records the selective synchronization boundary.
- [`openapi.yaml`](../openapi.yaml) is the generated public HTTP contract.
- [`package.json`](../package.json) owns the release version and local gates.
- [Terminology licences and attribution](TERMINOLOGY_NOTICES.md) records source
  notices for deployment, imports and distribution.

## Executable contracts

- [`tests/terminology-capabilities.test.ts`](../tests/terminology-capabilities.test.ts)
  protects field, source, sector and version capabilities.
- [`tests/oidc-bff-auth.test.ts`](../tests/oidc-bff-auth.test.ts) protects exact
  trusted backend identity validation.
- [`tests/layering.test.ts`](../tests/layering.test.ts) protects product-neutral
  dependency ownership.
- [`tests/openapi-release-contract.test.ts`](../tests/openapi-release-contract.test.ts)
  keeps OpenAPI and package release metadata synchronized.
- [`tests/rules-links.test.ts`](../tests/rules-links.test.ts) protects this rules
  graph.

Live E2E files prove only the named external boundary when their real
prerequisites are present and the suite runs without skips. They are not a
substitute for the local `npm run check` gate.

