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

## Candidate contract

`GET /v1/terminology/candidates` accepts `text`, `language`, repeated `system`
and `limit` (1 to 50). A concrete portal field must send only the systems it
accepts. UMLS discovers source codes; a reviewed local catalog can replace only
the label for the exact same `system|code`. The service never translates or
guesses a code. `meta.language` is `und` when a UMLS label has no reviewed local
language assertion, and `mul` when one resource mixes label languages.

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

The same command works through `kubectl exec`, but the repeatable Kubernetes
path is `deploy/import-job.example.yaml`: run a short-lived Job with the same
immutable image and PVC. Restart the API Deployment after an import so every
replica loads the same catalog snapshot. Do not bake licensed terminology data
into the public image.

## Kubernetes

`deploy/kubernetes.yaml` deliberately contains an image placeholder and secret
references, never credentials. Replace `TERMINOLOGY_IMAGE_BY_DIGEST`, create the
`terminology-api` Secret, apply the resources, and expose the Service only to
portal BFFs. The NLM API remains hosted by NLM; this pod is the policy, response
shape and reviewed-label adapter, not a self-hosted copy of UMLS.

## Future local UMLS index

