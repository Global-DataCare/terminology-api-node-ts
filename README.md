# Terminology Candidate API

Small product-neutral server adapter for the hosted NLM UMLS REST API. Portals
call it through their authenticated BFF; browsers never receive `UMLS_API_KEY`
or the service bearer token.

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

`GET /v1/terminology/capabilities` requires `fhirVersion`, `sector` and
`jurisdiction`, and accepts optional `resourceType` and `field`. The current
implemented profile is explicitly `R4`; unsupported versions fail closed. It
returns the allowed source scopes, default source,
FHIR element path and known flat-claim projection for each supported field.
The distinction between source and coding system is deliberate: GPS, full
SNOMED CT and the veterinary extension share `http://snomed.info/sct`, but have
different content and territorial rights. A portal must never infer permission
from that URI alone.

`GET /v1/terminology/candidates` accepts `text`, `language`, `fhirVersion`, `sector`,
`jurisdiction`, `resourceType`, `field`, repeated `source` and `limit` (1 to
50). The server derives systems from the field capability and rejects source
escalation. If `source` is omitted it applies the field default. Professional
UIs may offer only the returned sources; individual UIs may silently use the
default. UMLS discovers hosted source codes; reviewed local catalogs provide
catalog-scoped results. The service never translates or guesses a code.
`meta.language` is `und` when a UMLS label has no reviewed local language
assertion, and `mul` when one resource mixes label languages.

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

Current defaults use LOINC for report and observation codes, GPS for globally
usable clinical concepts, ICD-10 as an additional condition classification,
WHO ATC for human vaccines/allergy products and WHO ATCvet for veterinary
vaccines/allergy products. Full SNOMED CT and its veterinary extension are
returned only where jurisdiction policy permits them. The GPS is globally
available but intentionally omits relationships and hierarchies; its official
content and limitations are documented by [SNOMED International](https://www.snomed.org/gps).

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

Node 24.15.0 is the validated runtime.

```sh
npm ci
npm run check
UMLS_API_KEY=... TERMINOLOGY_SERVICE_TOKEN=... npm start
```

The checked-in `.env.example` documents all runtime variables. Secrets must be
provided by the runtime secret manager, not stored in catalog files or images.

The live IPS evidence is fail-closed: it requires the canonical fixture and a
real UMLS key and never reports a missing credential as a skipped test:

```sh
UMLS_CREDENTIAL_FILE=/secure/umls.txt \
IPS_ALL_SECTIONS_FIXTURE=/workspace/gdc-common-utils-ts/fixtures/fhir-ips-bundle-all-sections.json \
npm run test:e2e:live:file
```

## Catalog import CLI

Build once, then import a historic primary document atomically:

```sh
npm run build
TERMINOLOGY_CATALOG_DIR=/var/lib/terminology/catalogs \
  node dist/cli.js import /imports/primary-document.json
```

GPS alone is not a translation source. Additional languages must come from an
official, reviewed language edition or another licensed source with provenance;
machine-translated terminology must not be presented as an official term.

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

`deploy/kubernetes.yaml` deliberately contains an image placeholder and secret
references, never credentials. Replace `TERMINOLOGY_IMAGE_BY_DIGEST`, create the
`terminology-api` Secret, apply the resources, and expose the Service only to
portal BFFs. The NLM API remains hosted by NLM; this pod is the policy, response
shape and reviewed-label adapter, not a self-hosted copy of UMLS.

## Future local UMLS index

