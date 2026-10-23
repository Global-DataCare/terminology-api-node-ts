// Flow contract: reuse shared test fixtures and canonical types; do not introduce duplicated literals.
// The immutable image runs as the numeric UID/GID used by the official Node image, so
// Kubernetes can enforce runAsNonRoot before the container starts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('declares a numeric non-root identity for the terminology container', async () => {
  const deployment = await readFile(new URL('../deploy/kubernetes.yaml', import.meta.url), 'utf8');

  assert.match(deployment, /runAsNonRoot:\s*true/);
  assert.match(deployment, /runAsUser:\s*1000/);
  assert.match(deployment, /runAsGroup:\s*1000/);
  assert.match(deployment, /REVIEWED_MAPPING_ENCRYPTION_KEY_BASE64/);
  assert.match(deployment, /reviewed-mapping-encryption-key-base64/);
  assert.match(deployment, /name:\s*terminology-reviewed-mappings/);
  assert.match(deployment, /REVIEWED_MAPPING_FILE/);
  assert.match(deployment, /SNOMED_FHIR_BASE_URL/);
  assert.match(deployment, /TERMINOLOGY_PUBLIC_BASE_URL/);
  assert.match(deployment, /TERMINOLOGY_SNAPSHOT_SECTOR/);
  assert.match(deployment, /TERMINOLOGY_SNAPSHOT_JURISDICTION/);
  assert.match(deployment, /TERMINOLOGY_SNAPSHOT_RELEASE/);
  assert.match(deployment, /name:\s*terminology-api-snapshot-profile/);
  assert.match(deployment, /TERMINOLOGY_TRUSTED_OIDC_PROVIDERS_JSON/);
  assert.match(deployment, /TERMINOLOGY_STATIC_SERVICE_TOKENS_JSON/);
  assert.match(deployment, /TERMINOLOGY_DATABASE_URL/);
  assert.match(deployment, /static-service-tokens-json/);
  assert.match(deployment, /name:\s*terminology-api-auth/);
  assert.match(deployment, /trusted-oidc-providers-json/);
});

test('recreates the single terminology pod because its catalog PVC is ReadWriteOnce', async () => {
  const deployment = await readFile(new URL('../deploy/kubernetes.yaml', import.meta.url), 'utf8');

  assert.match(deployment, /strategy:\s*\n\s*type:\s*Recreate/);
  assert.doesNotMatch(deployment, /rollingUpdate:/);
  assert.match(deployment, /accessModes:\s*\[ReadWriteOnce\]/);
});

test('allows the full GPS catalogs to initialize before health probes enforce availability', async () => {
  const deployment = await readFile(new URL('../deploy/kubernetes.yaml', import.meta.url), 'utf8');

  assert.match(deployment, /startupProbe:\s*\n\s*httpGet:\s*\{ path: \/health, port: http \}/);
  assert.match(deployment, /failureThreshold:\s*120/);
  assert.match(deployment, /requests:\s*\{ cpu: 100m, memory: 512Mi \}/);
  assert.match(deployment, /limits:\s*\{ cpu: 1, memory: 1Gi \}/);
});

test('pins a private normalized PostgreSQL terminology store', async () => {
  const deployment = await readFile(new URL('../deploy/postgres-kubernetes.yaml', import.meta.url), 'utf8');

  assert.match(deployment, /kind:\s*StatefulSet/);
  assert.match(deployment, /name:\s*terminology-postgres/);
  assert.match(deployment, /postgres@sha256:ef257d85f76e48da1c64832459b59fcaba1a4dac97bf5d7450c77753542eee94/);
  assert.match(deployment, /runAsNonRoot:\s*true/);
  assert.match(deployment, /storage:\s*5Gi/);
  assert.doesNotMatch(deployment, /kind:\s*(?:Ingress|HTTPRoute)/);
});


