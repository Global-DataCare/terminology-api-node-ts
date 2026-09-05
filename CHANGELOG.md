# Changelog

## Unreleased

- Add the authenticated UMLS candidate endpoint with canonical coding-system filtering.
- Return JSON:API 1.1 resource objects whose `attributes` preserve the historic `code: display` catalog shape.
- Overlay reviewed, language-specific labels imported from local terminology primary documents.
- Add an atomic catalog-import CLI and Kubernetes Deployment, Service, PVC and Job examples.
- Filter UMLS LOINC helper, part and answer identifiers so form candidates are usable LOINC codes.
- Add fail-closed live IPS evidence for text-to-LOINC and SNOMED-text-to-ICD-10 candidate discovery.
