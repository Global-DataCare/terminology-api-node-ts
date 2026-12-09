# Terminology synchronization

The terminology service is product-neutral. It consumes FHIR-neutral contracts
and shared SOS clinical data; it never depends on Vet, UHC or frozen `gdc-*`.

The `0.2.40` service pins FHIR `0.7.0` and SOS Data `0.8.2` to remove the
previous transitive GDC dependency. Optional per-label snapshot provenance is
owned by the neutral Terminology Data contract; source-specific preferred/FSN
selection is preserved when the service reads a prepared catalog.
PostgreSQL remains the retrieval/cache backend; the composed presentation
service keeps mounted catalogs so the actual selected Spanish text and its
designation provenance stay paired with the preferred English display. When
English or the requested language lacks a label, candidate search reuses the
available designation and reports its actual language without changing the
source or code.
For the animal vaccine claim, both candidate stores apply the species branch
derived from the same NCBI Taxonomy policy before applying the result limit.

```text
fhir-data-utils-ts  (SearchParameters + flat resource graph)
        ↓
sos-data-utils-ts   (shared catalogs, sources, candidates, fixtures)
        ↓
terminology-api-node-ts
        ↑
sector + jurisdiction + exact species context supplied by each BFF
```

International clinical coding is governed by resource meaning, not by one
catch-all code list:

```text
Condition.code          -> WHO ICD-10 + governed SNOMED sources
Procedure.code          -> WHO ICHI + governed SNOMED sources
Observation.code        -> LOINC
DiagnosticReport.code   -> LOINC
Immunization.vaccine-code
  animal                -> WHO ATCvet QI
  human                 -> WHO ATC
```

ICD-10-CM, ICD-10-PCS and CIE-10-ES are jurisdictional classifications and
must keep distinct identities when added later. They are not international
fallbacks and must never be stored under WHO ICD-10 or ICHI identifiers.

Prepared catalogs preserve their source release and exact BCP 47 locale.
Candidate creation reads active content only; exact historical label lookup
may consult inactive content.
PostgreSQL is the deployment store for normalized concepts, labels and governed
source memberships. A repeated code in GPS, a full SNOMED edition or another
release keeps one `system|code` identity; official online labels are upserted by
code and language with provenance rather than duplicated by search occurrence.
Release is stored once per source/language with optional effective dates; it is
not copied into every label or used in the label key.
The `0.2.37` import/upsert correction removes repeated keys within each
upstream batch before SQL is constructed, preserving the first candidate's
ranked label and each distinct source membership. It does not infer a code,
change provenance or broaden human/veterinary source capabilities. Local
regression evidence does not prove that a deployed candidate API is corrected.
The `0.2.38` search correction also keeps semantic-group-constrained discovery
out of that normalized cache because its schema has no semantic membership.
`Condition.code` remains a `Disorders` search through the hosted adapter; a
local label match alone cannot classify a procedure as a diagnosis.
ICHI is catalog-only until a pinned WHO artifact has been normalized and
mounted. The changing WHO maintenance-browser `current` view is not a release
identifier and cannot be promoted to staging as reproducible terminology.

For veterinary immunization, spoken or typed text is searched inside the WHO
ATCvet QI branch selected from the animal's exact NCBI taxonomy. The result
keeps international `system|code`, canonical English `display` and local
language `text` separate. `Immunization.vaccine-code` and
`Immunization.target-disease` are distinct canonical flat claims backed by FHIR
search contracts.

Source species labels are candidate input, not exact taxonomy. DataConv first
searches the sheet's BCP 47 language and then English, shortening a failed
query from the complete normalized value to a minimum three-character prefix.
The service returns only the closed ATCvet-supported NCBI candidate set. A
model ranks ambiguous candidates using the row context; without a model, only
one unique candidate found with at least four characters may scope the ATCvet
lookup. A three-character-only, ambiguous or unsupported result stays
unresolved for review and never becomes a TaxId by substring inference.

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
