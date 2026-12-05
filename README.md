# Terminology Candidate API

Small product-neutral terminology policy API. It uses hosted NLM UMLS for
unconstrained candidate discovery and a private FHIR terminology server for
versioned ValueSet expansion and validation. Portals call it through their
authenticated BFF; browsers never receive upstream credentials or backend
bearer tokens.

Repository rules and executable contracts are indexed in
[`docs/RULES_INDEX.md`](docs/RULES_INDEX.md).

The `0.2.38` correction prevents the normalized PostgreSQL label cache from
answering a semantic-group-constrained candidate request because that schema
does not store UMLS semantic membership. `Condition.code` discovery therefore
stays with the hosted adapter that enforces `semanticGroups=Disorders`, rather
than mixing procedure labels into diagnosis candidates through a broad local
text match.

The `0.2.37` correction deduplicates upstream concept, label, source-membership
and release keys before PostgreSQL bulk upserts, retaining the first ranked
candidate. Repeated UMLS atoms must not make one SQL statement target the same
unique key twice. This does not change code identities, source policy or the
HTTP response shape. Local evidence and deployed verification are separate;
see CHANGELOG. `npm run check` typechecks, builds once and runs the local tests
with one test-file worker; live suites remain explicit.

The disposable Antifraud Beta profile is catalog-only and sets
`TERMINOLOGY_UPSTREAM_UMLS_ENABLED=false`. Its packaged English and Spanish
qualification catalog is synthetic, versioned, non-authoritative and bound to
`org.schema.EducationalOccupationalCredential.credentialCategory`. It proves
language-stable code selection without claiming to be an official ISCED,
ISCED-F, EQF, ESCO or ISCO release. Production and other upstream-backed
profiles keep UMLS enabled and must supply a real credential.

Production authentication accepts short-lived OIDC backend access tokens from
the explicit `TERMINOLOGY_TRUSTED_OIDC_PROVIDERS_JSON` allowlist. Every provider
declares its exact `iss`, terminology `aud`, HTTPS `jwksUri`, allowed backend
`clientIds` and optional signing `algorithms`. Tokens must be `at+jwt`, carry
matching `client_id` and `azp`, and expire within five minutes. The legacy
`TERMINOLOGY_SERVICE_TOKEN` remains a static compatibility credential.
`TERMINOLOGY_STATIC_SERVICE_TOKENS_JSON` can hold a Secret-backed JSON object
whose lowercase keys identify independently revocable staging consumers and
whose values are random tokens of at least 32 characters. When multiple modes
are configured, any valid credential is accepted during migration. Never put
the JSON or its token values in Git. Production refuses to start when no
authentication mode is configured.

NLM states that UMLS itself has no licensing charge, usage fee or royalty.
Self-hosting a downloaded release is therefore a future latency, resilience,
version-control and privacy decision rather than an API-fee optimization. Each
included source vocabulary still has its own territorial and redistribution
terms.

The service reuses the catalog contract originally implemented in
`translate-cli-node`: one document per language, one `data[]` resource per
coding system, and `attributes` as a `code: display` map. The API response adds
the mandatory JSON:API resource `type` and keeps language and UMLS source
information in `meta`.

For offline-first BFFs and native applications, authenticated
`GET /v1/terminology/manifest` and `GET /v1/terminology/snapshot` expose the
same grouped model as immutable verified bytes. One entry is one CodeSystem or
ValueSet in one language and version. `meta.flatClaims` tells a component which
entry applies to fields such as `Observation.category` or `Condition.code`;
`attributes` remains only `{ "<code>": "<value>" }`. Configure the four
`TERMINOLOGY_PUBLIC_BASE_URL`, `TERMINOLOGY_SNAPSHOT_SECTOR`,
`TERMINOLOGY_SNAPSHOT_JURISDICTION` and `TERMINOLOGY_SNAPSHOT_RELEASE` values
together. The API refuses to distribute entries without explicit licence
metadata.

```json
{
  "jsonapi": { "version": "1.1" },
  "data": [{
    "type": "terminology-system",
    "id": "http://loinc.org",
    "attributes": { "8310-5": "Temperatura corporal" },
    "meta": { "language": "es", "sources": ["LNC"] }
  }],
  "meta": { "count": 1, "language": "es-ES" }
}
```

## Capability and candidate contracts

`GET /v1/terminology/capabilities` requires `sector` and accepts optional
`fhirVersion`, `jurisdiction`, canonical SearchParameter `claim`, and the legacy
FHIR projection selectors `resourceType` and `field`. Omitted FHIR version
defaults to R4; omitted jurisdiction selects globally usable/international
terminology. The current
implemented profile is explicitly `R4`; unsupported versions fail closed. It
returns the allowed source scopes, default source,
FHIR element path and known flat-claim projection for each supported field.
The distinction between source and coding system is deliberate: GPS, full
SNOMED CT and the veterinary extension share `http://snomed.info/sct`, but have
different content and territorial rights. A portal must never infer permission
from that URI alone.

`AllergyIntolerance.reaction.manifestation` additionally returns
`creationValueSet` for
`http://hl7.org/fhir/uv/ips/ValueSet/allergy-reaction-uv-ips|2.0.1`. Candidate
creation is restricted to that expansion in both human and animal products.
The animal reuse is an IPS-compatible baseline, not a claim that IPS is a
veterinary profile. A veterinary extension must use a separate explicit
ValueSet rather than broadening the IPS set silently.
Against the checked local SNOMED IPS `20240701` release, that ECL definition
expands to 252 active concepts. This count is evidence for that release, not a
permanent constant; a terminology update must regenerate and revalidate it.

`GET /v1/terminology/candidates` accepts `text`, `language`, `fhirVersion`, `sector`,
`jurisdiction`, canonical SearchParameter `claim`, optional canonical `system`,
optional non-identifying `specialty`, repeated `source` and `limit` (1 to 50).
The server derives the FHIR resource and projection element from the claim and
rejects source escalation. `system` narrows the already-governed source scopes;
it cannot enable another code system. If `source` is omitted it applies the
field default. Professional
UIs may offer only the returned sources; individual UIs may silently use the
default. UMLS discovers hosted source codes; reviewed local catalogs provide
catalog-scoped results. Condition searches are constrained to the UMLS
`Disorders` semantic group. Because the normalized PostgreSQL cache does not
store semantic membership, it fails closed for those constrained searches
instead of treating a lexical label match as proof that a code is a disorder.
Hosted UMLS searches require every concept word and
the adapter rejects candidates with no lexical relation to the requested
concept. Returning no candidate is valid and preferred to presenting an
unrelated code. `specialty` is optional context and does not weaken these
constraints. The service never translates or guesses a code.
Animal demographics use the same candidate boundary without pretending that a
breed is an NCBI species. `Patient.extension:animal.extension:breed` follows the
FHIR animal extension and returns reviewable SNOMED candidates only for an
`animal-*` sector. The portal may retain entered text when no governed candidate
is available, but a selected candidate must preserve its coding system, code
and display separately. SNOMED CT and its veterinary extension remain subject
to deployment jurisdiction and licensing policy; this service never embeds a
private dog-breed list in an application.
Animal `Immunization.vaccine-code` additionally requires the exact subject
`ncbiTaxonomyId`; the server maps it to the applicable ATCvet `QI` species
branch. The response keeps requested-language `text` and international English
`display` separately under each candidate's `meta.labels` entry. The legacy
`resourceType` plus `field` query remains temporarily accepted for existing
clients but does not activate species filtering. Both the file catalog and
PostgreSQL restrict matches to the applicable branch before ranking and
limiting results, including for partial searches such as `rab`.
`MedicationStatement.code` uses the same canonical token contract. Animal
sectors default to WHO ATCvet and human-health sectors default to WHO ATC;
exact-label responses keep requested-language `text` separate from the English
`display` used by normalized research projections.
`meta.language` is `und` when a UMLS label has no reviewed local language
assertion, and `mul` when one resource mixes label languages.
ValueSet-backed responses also expose `meta.terminologyVersions`, keyed by
canonical code-system URI. The canonical ValueSet version and the SNOMED
release version are deliberately separate facts.

When the encrypted reviewed-mapping dataset contains a professionally approved
exact match for the same normalized text, locale, sector, jurisdiction, FHIR
resource and field, this endpoint returns it immediately with
`meta.reviewedExact: true`. It does not call a catalog search, UMLS or an LLM.

`POST /v1/terminology/reviews` appends the closed candidate set and selected
code. Controller/member feedback remains `pending`; only a `professional`
review carrying an opaque approval evidence reference may be `approved` and
reused across channels. The selected code must be one of the supplied,
jurisdiction-authorized candidates. `GET /v1/terminology/reviewed-match` exposes
the same exact-match read without invoking broader candidate discovery.

The normalized term is encrypted at rest with AES-256-GCM and its lookup key is
a keyed HMAC. Reviewer identity and raw approval references are never stored;
only reviewer kind and a keyed approval-evidence digest are retained. This is
a terminology dataset, not companion memory, a clinical record or online model
training. It has small disk/query/backup cost but requires no GPU.

`GET /v1/terminology/labels` resolves only an exact `system` + `code` pair for
an already selected coding. It applies the same `sector`, `jurisdiction`,
`resourceType` and `field` policy, returns requested-language `text` and English
`display` when reviewed catalogs contain them, and returns `data: null` when
neither label exists. It never invokes fuzzy candidate search, translates a
label, or invents a code. This is the read-side endpoint used after SHC proof
verification; enrichment must not alter the signed FHIR Bundle.

Animal-card species uses the cross-sector claim
`org.schema.Organization.member.additionalType` and system
`https://www.ncbi.nlm.nih.gov/taxonomy`. Reviewed local snapshot entries are
consulted first. On a miss, an explicitly configured NCBI ESummary adapter
returns the current scientific name and, for an English request, the NCBI
common name when present. NCBI is not treated as a multilingual translation
service: non-English text must come from a reviewed local catalog with source
provenance, otherwise only the scientific/English display is returned.

Candidate search for that claim also exposes the closed ten-species NCBI set
that can select an ATCvet QI branch. DataConv may query the complete source
label and progressively shorter prefixes in the sheet's BCP 47 language and
then English. The service returns candidates only; it does not declare that a
prefix confirms species. DataConv ranks ambiguity with its configured model
and permits a unique four-character-or-longer no-model routing fallback. A
three-character-only, ambiguous or unsupported result remains unresolved and
cannot be sent as `ncbiTaxonomyId` to the vaccine search.

For a ValueSet-bound field this route first validates membership. An incoming
out-of-set code may still be rendered with the `Coding.display` supplied by the
source resource, but this service returns no generated label and the code is
never offered as a creation candidate.

Candidate search returns the requested-language label as `text` and prefers
English for `display`. If one of those languages is unavailable, it uses the
available catalog label for the same code and reports its language in
`textLanguage` and `displayLanguage`. For a governed claim with no local
matches, the same query is also tried against English labels. Exact-code lookup retains its separately
typed English designation. A fallback never translates the input or changes
the code, system, or source scope.

`GET /v1/terminology/value-set-options` is the UI/BFF expansion boundary. The
caller supplies a canonical flat `claim` (or its governed FHIR `field`) and the
service resolves the ValueSet; callers cannot inject an arbitrary ValueSet URL.
The service derives `resourceType` from the prefix of that canonical claim or
field. A legacy caller may still send `resourceType`, but it must match the
derived value and is otherwise rejected.
`language`, `jurisdiction`, `fhirVersion`, terminology `version`, `offset` and
`count` are optional. Their defaults are English, international/default
terminology, R4, the latest installed terminology version, zero and 50.

The response keeps canonical English `display` separate from
`localizedDisplay`, and reports `resolvedLanguage` plus `fallbackUsed`. A
missing local designation therefore produces an explicit English fallback,
never invented translated text. `jurisdiction` is consumed by the SNOMED
adapter to select a configured national edition. LOINC, WHO ATC and WHO ATCvet
do not use jurisdiction as part of terminology identity.

Current defaults use LOINC for report and observation codes, GPS for globally
usable clinical concepts, ICD-10 as an additional condition classification,
ICHI as the international intervention classification for `Procedure.code`,
WHO ATC for human vaccines/allergy products and WHO ATCvet for veterinary
vaccines/allergy products. Full SNOMED CT and its veterinary extension are
returned only where jurisdiction policy permits them. The GPS is globally
available but intentionally omits relationships and hierarchies; its official
content and limitations are documented by [SNOMED International](https://www.snomed.org/gps).

These code systems are not interchangeable. WHO ICD-10 classifies diagnoses;
ICHI classifies interventions. ICD-10-CM and ICD-10-PCS are United States
clinical modifications, and CIE-10-ES Diagnósticos/Procedimientos are Spanish
jurisdictional adaptations. They may be added later under distinct source and
system identities, but are never aliases for WHO ICD-10 or ICHI. ICHI is loaded
only from an explicitly pinned WHO artifact normalized into a licensed local
catalog. The WHO maintenance browser is a changing work-in-progress source, so
the service never downloads or labels its `current` view as a stable release.

Commercial vaccine products are deliberately outside this service for the MVP.
The caller stores the administered product as free text. The terminology
service resolves only international coding: WHO ATCvet QI for veterinary
immunological classes and a separate governed disease/antigen coding for
`Immunization.target-disease`. A future barcode or regional authorization
lookup will be a separate adapter and cannot turn a product identifier into an
ATCvet or target-disease code.

UMLS contains concept names in many languages, but coverage is source-specific:
it is not a general-purpose machine translator. A local label is used only when
the imported catalog asserts the exact code in the requested language.

Keep queries to short clinical terms. Do not send narratives, names, contact
details or other patient/animal identifiers to UMLS.

The upstream behavior follows the official [UMLS search API](https://documentation.uts.nlm.nih.gov/rest/search/index.html)
and [API-key authentication](https://documentation.uts.nlm.nih.gov/rest/authentication.html).
Use and redistribution remain subject to the UMLS license and each source
vocabulary's terms.

## Local run

Use Node 26.13.0 for local checks and the service image.

```sh
npm ci
npm run check
UMLS_API_KEY=... TERMINOLOGY_TRUSTED_OIDC_PROVIDERS_JSON='[...]' npm start
```

### Local SNOMED IPS service

The ValueSet definition remains native FHIR (`url`, `version`, `compose`). A
JSON:API persistence/cache projection may identify an expansion by canonical
URL, ValueSet version, FHIR version and a `terminologyVersions` map. Do not use
separate nullable fields such as `snomedGpsVersion`, `loincVersion` or
`whoAtcVersion`, and do not assign a random UUID to a versioned expansion whose
identity can be derived deterministically from those inputs.

The live IPS evidence is fail-closed: it requires the canonical fixture and a
real UMLS key and never reports a missing credential as a skipped test:

```sh
UMLS_CREDENTIAL_FILE=/secure/umls.txt \
IPS_ALL_SECTIONS_FIXTURE=/workspace/gdc-common-utils-ts/fixtures/fhir-ips-bundle-all-sections.json \
npm run test:e2e:live:file
```

The same live gate includes workbook-derived veterinary Condition terms. It
requires a relevant result for `sesamoid fracture` and explicitly rejects
`Otitis externa`; mocked UMLS responses are unit-test fixtures only and are not
accepted as live integration evidence.

## Catalog import CLI

Build once, then import a historic primary document atomically:

```sh
npm run build
TERMINOLOGY_CATALOG_DIR=/var/lib/terminology/catalogs \
  node dist/cli.js import /imports/primary-document.json
```

This produces `es--ICD10--2008.json`; it does not ingest the more specific
CIE-10-ES diagnosis or procedure codes under the WHO ICD-10 URI.

AEMPS publishes separate Spanish master dictionaries for human ATC (CIMA) and
veterinary ATCvet (CIMA Vet). Import each dated API snapshot under its own WHO
coding-system identity; neither dictionary is a translation fallback for the
other:

The importer reads every paginated master row, rejects incomplete snapshots and
stores only syntactically canonical ATC/ATCvet codes. AEMPS-local placeholders
such as codes containing underscores are counted in provenance but are not
misrepresented as WHO codes. The date is mandatory because AEMPS updates these
operational masters independently of a named WHO release.

Import the official source-language LOINC release and then any official
linguistic variants included in that exact distribution. LOINC downloads
require acceptance of the LOINC licence; the release files remain outside Git
and container images.

The importer writes separate `active` and `inactive` catalog artifacts for the
same system, language and release. Candidate search and the default offline
creation snapshot read only `active`; exact-code label lookup tries active
labels first and may return an inactive historic label with `active: false`.
This keeps inactive terminology available for translation without offering it
when users create new data. Language packs follow the same split.

The same command works through `kubectl exec`, but the repeatable Kubernetes
path is `deploy/import-job.example.yaml`: run a short-lived Job with the same
immutable image and PVC. Restart the API Deployment after an import so every
replica loads the same catalog snapshot. Do not bake licensed terminology data
into the public image.

Configure `REVIEWED_MAPPING_ENCRYPTION_KEY_BASE64` from exactly 32 random bytes
held in the runtime secret manager and keep `REVIEWED_MAPPING_FILE` on the same
persistent volume. Rotating this key requires an explicit decrypt/re-encrypt
migration; replacing it directly makes historic mappings unreadable.

## Kubernetes

The Helm delivery guide covers DNS and TLS, catalog import, and portal
authorisation. [English](docs/KUBERNETES_DELIVERY.md) ·
[Español](docs/KUBERNETES_DELIVERY.es.md).

`deploy/kubernetes.yaml` deliberately contains an image placeholder and secret
references, never credentials. Replace `TERMINOLOGY_IMAGE_BY_DIGEST`, create the
`terminology-api` Secret, apply the resources, and expose the Service only to
portal BFFs. The NLM API remains hosted by NLM; this pod is the policy, response
shape and reviewed-label adapter, not a self-hosted copy of UMLS.

`deploy/postgres-kubernetes.yaml` runs the private normalized terminology store.
Create `terminology-postgres` with separate `password` and `database-url` keys
before applying it. PostgreSQL stores code identity, current multilingual labels
and source membership separately; it is not exposed outside the namespace.

## PostgreSQL terminology cache

