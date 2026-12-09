# Changelog

## Unreleased

- Make prepared JSON catalogs the public import workflow. The example
  deploys from supplied catalog batches and keeps FHIR upstreams optional.

## 0.2.43 - 2026-12-04

- Prefer English for candidate display and use the available catalog label when the preferred label is absent. Return the actual language for both display and local text, including in reviewed candidates.

## 0.2.42 - 2026-12-03

- Pin the build and runtime container stages to the verified Node.js 26.14.0 LTS base image.

## 0.2.41 - 2026-11-26

- Restrict PostgreSQL animal vaccine searches to the governed ATCvet species
  branch before ranking and limiting candidates. A partial search such as
  `rab` returns bilingual rabies vaccine candidates for the selected species
  without unrelated ATCvet medications entering label resolution.

## 0.2.40 - 2026-11-16

- Keep mounted Spanish labels, canonical English displays and the matching
  official designation provenance in the actual PostgreSQL-enabled service
  composition. Database/upstream retrieval and semantic-group guards remain
  unchanged.

## 0.2.39 - 2026-11-16

- Retain qualified designation and edition provenance in prepared catalogs.
- Preserve per-label provenance in grouped catalog snapshots and filter mounted
  catalogs by governed sector and source.
- Preserve catalog labels against online cache overwrites and retain the pinned
  GPS membership version on GPS-filtered UMLS candidates.
- Move the service to Node 26.13.0 and exact public FHIR/SOS contracts without
  transitive GDC dependencies. Reserve the measured bilingual catalog footprint
  with a 2 GiB container limit.

- Prepare `0.2.38` by failing closed when the normalized PostgreSQL label cache
  receives a semantic-group-constrained search. The cache has no semantic
  membership, so `Condition.code` discovery remains with UMLS
  `semanticGroups=Disorders` and cannot leak procedures through lexical-only
  Spanish or English label matches.
- `npm run check` passes all 128 local tests. The new authenticated staging
  regression fails against the preceding deployment because a foot-fracture
  Condition search still includes procedure candidates; it must pass after
  rollout before `0.2.38` is accepted.

- Prepare `0.2.37` with synchronized package/lock/OpenAPI metadata for the
  PostgreSQL duplicate-key correction. The immutable pre-change source fails
  the duplicate-atom regression; the working correction passes that regression
  and the related candidate tests. Deployment/readback remains unverified.
- `npm run check` passes on Node `26.13.0`: typecheck, compiled runtime and
  all 127 local tests, one test-file worker, no skips. The online veterinary
  candidate failure remains a separate deployment/diagnostic gate.
- Run local test files sequentially and compile once in `npm run check`; its
  test step already owns the required build. Do not skip or weaken a test.

- Deduplicate repeated upstream concept, label, membership and release keys
  before PostgreSQL bulk upserts. UMLS may return several atoms for one
  source code; phrase searches such as `Fracture of foot` now preserve the
  first ranked candidate instead of failing the candidate endpoint.

- Release `0.2.36` with normalized PostgreSQL terminology persistence. Repeated
  GPS concepts share one `system|code` identity, source membership remains
  separate, and successful official UMLS Spanish/English labels are copied by
  exact code for local reuse. GPS Spanish search is constrained by the mounted
  GPS membership set, and `Condition.code` can no longer label Spanish text as
  canonical English display.

- Release `0.2.35` accepting Secret-backed, independently revocable static service tokens for
  staging integrators while retaining the legacy compatibility token and
  trusted OIDC providers.

- Preserve the pinned catalog version on text-search candidates so BFFs can
  persist and later localize the same qualification code without losing its
  release identity.

- Derive any governed Schema.org resource type from its canonical
  `org.schema.<Type>.*` flat claim at the HTTP boundary, including education
  qualifications rather than only organizations.

- Pin the released Schema.org flat-claim terminology contracts used by the
  Antifraud Beta catalog before constructing its immutable service image.

- Add the product-neutral education qualification capability for `education`
  and `antifraud-tech`, plus one reviewed bilingual, versioned, explicitly
  non-authoritative Demo catalog. Container runtimes can now disable the UMLS
  upstream explicitly instead of fabricating an API credential for a
  catalog-only deployment.

- Release `0.2.34` accepting RFC 9964 `ML-DSA-44`, `ML-DSA-65` and
  `ML-DSA-87` signatures for short-lived backend OIDC access tokens while
  retaining explicitly allowlisted classical algorithms for existing clients.

- Release `0.2.33` adding short-lived backend OIDC access-token validation
  against explicit issuer, audience, JWKS, algorithm and client-ID allowlists,
  while retaining the static service bearer during migration.

- Release `0.2.32` applying the same five-character clinical stem floor to local catalog matching,
  preventing a medicine name from matching a short connective word in an
  otherwise unrelated ATC display.
- Release `0.2.31` rejecting UMLS candidates that share only a short generic word prefix with the
  requested clinical term, preventing `paracetamol` from matching `para`.
- Release `0.2.30` handling human ATC and veterinary ATCvet as separate governed catalogs.
- Release `0.2.29` matching every meaningful clinical query word in imported catalogs while
  ignoring connective words, so `ULCERA CORNEAL` resolves the official
  `Úlcera de la córnea` label without broad unrelated fuzzy matches.
- Release `0.2.28` preserving the separate identities and label provenance of prepared clinical catalogs.
- Release `0.2.27` with a closed NCBI Taxonomy candidate source for the ten
  exact animal species that select WHO ATCvet QI branches. It supports bounded
  scientific/common-name prefix retrieval for DataConv or model ranking while
  keeping candidate retrieval separate from confirmation.

- Release `0.2.26` preferring each official translated LOINC `SHORTNAME` for
  user-facing candidates, with linguistic display, long common name and formal
  name as ordered fallbacks. Exclude Alpha `ConsumerName` from clinical flows.

- Release `0.2.25` preserving distinct locale identities for prepared LOINC catalogs.
- Support official variants such as `es-ES`, Chinese and Italian that publish
  translated primary parts rather than long/common names by assembling the
  standard colon-delimited LOINC formal name without generated translation.

- Release `0.2.24` with streaming imports for the official source-language
  LOINC CSV and its official BCP 47 linguistic variants. Active and inactive
  labels remain separate, regional variants cannot leak into one another, and
  every artifact records the pinned release, licence and source files.
- Add WHO ICHI as the international `Procedure.code` candidate classification
  while retaining governed SNOMED sources as complementary terminology. ICHI
  remains catalog-only and requires a pinned official artifact; the changing
  WHO maintenance-browser `current` view is never treated as a release.
- Document that WHO ICD-10, ICHI, ICD-10-CM, ICD-10-PCS and CIE-10-ES are
  distinct classifications and keep machine translation disabled rather than
  presenting generated text as an official designation.

- Release `0.2.23` with a 1 GiB runtime limit and a startup probe so the full
  GPS active/inactive catalogs can be indexed without GKE OOM kills or
  premature liveness restarts.

- Release `0.2.22` with separate active and inactive SNOMED GPS language
  catalogs. Candidate creation and default offline snapshots exclude inactive
  concepts, while exact-code translation can return them with `active: false`.
- Correct GPS license provenance to the release's CC BY-ND 4.0 terms and index
  regional English labels under their base language for canonical display.

- Release `0.2.21` so international candidate searches bypass the
  jurisdiction-bound reviewed-mapping cache instead of failing on an omitted
  jurisdiction.

- Release `0.2.20` so candidate searches apply the documented English and R4
  defaults before consulting the encrypted reviewed-mapping cache.

- Release `0.2.19` updating deployment compatibility.

- Release `0.2.18` so multiline or otherwise non-reusable clinical source text
  bypasses the encrypted professional exact-match cache without blocking the
  governed candidate search. Recording such text as a shared reviewed mapping
  remains rejected.

- Add cross-sector NCBI Taxonomy capability for the canonical Schema.org animal
  species claim. Exact label lookup now uses reviewed local catalogs first and
  may fall back to official NCBI ESummary for scientific and English common
  names, while never inventing non-English translations.

- Release `0.2.17` with authenticated immutable manifest and snapshot routes
  for BFF and native-app offline caches. Each `data[]` entry remains one
  CodeSystem or ValueSet in one language; `attributes` remains a plain
  `code -> value` map and `meta.flatClaims` declares applicable editors.

- Add animal-only candidate discovery for the FHIR `Patient` animal breed
  extension. Member jurisdictions may use their configured SNOMED CT and
  veterinary-extension sources in addition to GPS; human-health sectors fail
  closed for this field.
- Release `0.2.16` with a `Recreate` deployment strategy for the single API
  replica, preventing a rolling-surge deadlock on its ReadWriteOnce catalog
  volume during immutable-image promotion.
- Release `0.2.15` with reproducible registry dependencies: consume the
  published `fhir-data-utils-ts@0.3.4` and `sos-data-utils-ts@0.3.9` artifacts
  and remove the stale lockfile graph that prevented a clean staging build.
- Add governed `MedicationStatement.code` exact-label and candidate capability:
  veterinary sectors use WHO ATCvet by default and human-health sectors use
  WHO ATC, while preserving the jurisdiction-allowed SNOMED sources.

- Constrain hosted UMLS candidate discovery by governed coding system, FHIR
  resource semantic group and complete concept words, then fail closed when a
  candidate has no lexical relation to the requested concept.
- Accept optional non-identifying specialty context without allowing it to
  broaden terminology policy, and add deterministic plus live regression
  evidence that `FRACTURA SESAMOIDEOS` can never yield `Otitis externa`.
- Prove that the same flat-claim candidate endpoint resolves human WHO ATC
  influenza terminology without animal species context or product lookup.
- Remove the premature regional veterinary product endpoint and the direct
  `vet-data-utils-ts` dependency. The MVP resolves international terminology
  while the administered commercial product remains free text.
- Document the neutral `fhir-data-utils-ts` -> `sos-data-utils-ts` ->
  terminology dependency direction in SYNC, JSDoc and a validated repo skill.
- Derive the legacy reviewed-mapping resource and element coordinates from the
  canonical flat claim, so enabling encrypted professional mappings does not
  break claim-first candidate searches.
- Make canonical FHIR SearchParameter flat claims the public terminology
  selectors for immunization: `Immunization.vaccine-code` and
  `Immunization.target-disease`, retaining FHIR element paths only as
  projection metadata.
- Require exact NCBI Taxonomy context for animal vaccine candidate searches,
  constrain WHO ATCvet results to the governed `QI` species branch, and return
  requested-language text separately from international English display.
- Let catalog-only systems such as ATCvet bypass the UMLS adapter without
  failing the composite search, so the governed local candidate remains usable.
- Preserve the governed terminology source scope in UMLS candidate responses,
  so a professional review can be validated and stored against the same
  jurisdiction policy that authorized the search.
- Derive the FHIR resource type for ValueSet expansion from the canonical claim
  or field, while rejecting a conflicting legacy `resourceType` query value.
- Add the authenticated, paginated `value-set-options` route so BFFs can
  resolve a governed ValueSet from its canonical flat claim and receive
  canonical English plus explicit localized/fallback labels.
- Default omitted language, FHIR version and jurisdiction to English, R4 and
  international terminology; an omitted terminology version uses the latest
  installed/default release.
- Select SNOMED national editions only from deployment-configured jurisdiction
  mappings; LOINC and WHO ATC identities remain jurisdiction-independent.
- Bind `AllergyIntolerance.reaction.manifestation` creation to the canonical
  IPS Allergy Reaction ValueSet and fail closed instead of falling back to
  unconstrained UMLS candidates.
- Add an optional FHIR R4 upstream for ValueSet operations with versioned labels.

## 0.2.5 - 2026-09-15

- Add a low-cost, append-only reviewed mapping dataset shared by every channel.
- Encrypt normalized terms with AES-256-GCM and index them with keyed HMACs;
  never persist reviewer identity or approval evidence in plaintext.
- Let professionally approved exact matches bypass catalog, UMLS and model
  inference while controller/member corrections remain pending.
- Reject invented selections, out-of-policy terminology sources, contact-like
  input and professional approval without an opaque attestation reference.

## 0.2.4 - 2026-09-08

- Add authenticated exact `system` + `code` label lookup for read-side Bundle
  presentation, returning requested-language text and international English
  display only from jurisdiction-authorized reviewed catalogs.
- Keep exact lookup separate from fuzzy candidate discovery so verified SHC
  payloads can be localized without changing their signed bytes or code identity.
- Declare the official Node image's numeric non-root UID and GID in the
  Kubernetes pod security context so GKE can verify `runAsNonRoot` before
  starting the container.
- Keep the OpenAPI info version synchronized with the deployed application
  release.
- Search every terminology source allowed for the requested FHIR field when a
  caller does not narrow the source list explicitly.
- Resolve the governed `SNOMED_CT` scope to the UMLS English or Spanish hosted
  edition while keeping GPS and ATCvet as separately imported catalog scopes.
- Add de-identified workbook-derived candidate fixtures and deterministic plus
  live UMLS tests for unambiguous and ambiguous clinical phrases.
- Make the credential-file runner execute every live E2E test while keeping the
  UMLS API key out of command arguments and test output.

## 0.2.1 - 2026-09-05

