# Terminology synchronization

The terminology service is product-neutral. It consumes FHIR-neutral contracts
and shared SOS clinical data; it never depends on Vet, UHC or frozen `gdc-*`.

```text
fhir-data-utils-ts  (SearchParameters + flat resource graph)
        ↓
sos-data-utils-ts   (shared catalogs, sources, candidates, fixtures)
        ↓
terminology-api-node-ts
        ↑
sector + jurisdiction + exact species context supplied by each BFF
```

For veterinary immunization, spoken or typed text is searched inside the WHO
ATCvet QI branch selected from the animal's exact NCBI taxonomy. The result
keeps international `system|code`, canonical English `display` and local
language `text` separate. `Immunization.vaccine-code` and
`Immunization.target-disease` are distinct canonical flat claims backed by FHIR
search contracts.

The administered product is free text in the MVP. EMA UPD, USDA CVB, CFIA CCVB
and barcode lookup are deferred regional product adapters. They cannot replace
ATCvet classification or target-disease coding.

```text
"rabia" + dog (NCBI 9615)
        ├─ vaccine-code    -> WHO ATCvet QI dog branch
        ├─ target-disease  -> governed disease terminology
        └─ product         -> free text, e.g. "Imrab 3 TF"
```

Public callers send the canonical `claim`. The service derives compatibility
`resourceType` and FHIR element-path coordinates from its governed capability;
independently supplied coordinates must match or are rejected.

Release order is local tarballs, complete local tests, merge and push all
validated branches to `main`, publish dependencies bottom-up, install exact
registry versions and commit lockfiles, then staging. Never commit `file:`, Git,
workspace or vendored dependencies.
