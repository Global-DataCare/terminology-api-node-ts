# AGENTS.md - terminology-api-node-ts

## Rules entry point

Read [`docs/RULES_INDEX.md`](docs/RULES_INDEX.md) before changing this
repository. It links the complete repository-owned terminology, API, trust,
deployment-contract and test rules. If linked rules conflict, reconcile their
owners instead of selecting an unverified fallback.

## Terminology and authority boundaries

- Keep the service product-neutral. Product packages and browser clients do not
  belong in its dependency graph; browsers access it only through an
  authenticated BFF.
- Use only pinned, licensed and provenance-recorded official sources or the
  explicitly synthetic Demo catalog. Never present Demo, inferred or partial
  content as an official release.
- Preserve requested-language local `text` separately from the preferred English
  `display`. Candidate fallback uses the catalog designation for the same code
  and records its language. Exact-code lookup retains the typed English display.
- Keep human and veterinary source policies separate. Animal vocabulary must
  not leak into human care, and a source or sector reference grants no clinical
  authority.
- Keep upstream credentials, static tokens, private catalog configuration and
  operational evidence out of Git. Authentication requires an exact configured
  issuer, audience, client and algorithm contract.
- Document and ship only prepared JSON ingestion in the public catalog
  tooling. Keep source acquisition, translation, regional preparation, and
  upstream terminology provisioning with the infrastructure operator.

## Required gates

- Use red-green-refactor and keep the complete `Flow contract:` comment as the
  first line of every new or modified test.
- Run `npm run check` before commit, merge or push. Run the applicable live E2E
  only when its real upstream/deployment boundary changes; never count a skipped
  or unavailable live suite as passing evidence.
- Synchronize implementation, OpenAPI, package version, README, `SYNC.md` and
  affected tests in the same behavior change.
- Work on a branch, merge explicitly into `main`, push `main`, verify matching
  refs and finish with a clean worktree. Deploy only when explicitly requested.

