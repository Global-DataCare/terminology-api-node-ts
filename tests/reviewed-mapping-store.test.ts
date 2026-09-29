// Flow contract: reviewed terminology learning is encrypted, channel-neutral and reusable only after professional approval.
/**
 * Teaching goal
 * 1. A channel submits only a short de-identified term and the closed candidate set shown to the user.
 * 2. The store proves the chosen code came from that set and encrypts the term at rest.
 * 3. Controller/member feedback remains pending; only professional approval becomes a shared exact match.
 * 4. Reloading the append-only dataset preserves the approved result without retaining reviewer identity.
 * 5. A legitimate multiline clinical input bypasses exact reuse without blocking ordinary candidate search.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { EncryptedFileReviewedMappingStore } from '../dist/reviewed-mapping-store.js';

const context = {
  language: 'es-ES', fhirVersion: 'R4', sector: 'animal-care', jurisdiction: 'CA-BC',
  resourceType: 'Condition', field: 'Condition.code',
} as const;
const candidates = [
  { source: 'SNOMED_GPS', system: 'http://snomed.info/sct', code: '123', display: 'Otitis' },
  { source: 'ICD10', system: 'http://hl7.org/fhir/sid/icd-10', code: 'H66', display: 'Otitis media' },
] as const;

test('persists an approved mapping encrypted and restores its exact match', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'reviewed-terminology-'));
  const file = join(directory, 'mappings.jsonl');
  const key = Buffer.alloc(32, 7);
  const store = await EncryptedFileReviewedMappingStore.open({ file, encryptionKey: key });

  await store.record({
    ...context, text: 'otitis recurrente', candidates,
    chosen: { system: candidates[0].system, code: candidates[0].code },
    reviewerKind: 'professional', reviewState: 'approved', terminologyVersion: '2026-09',
    approvalEvidence: 'audit-event:01HZZZZZZZZZZZZZ',
  });

  const raw = await readFile(file, 'utf8');
  assert.equal(raw.includes('otitis recurrente'), false);
  assert.equal(raw.includes('reviewerId'), false);
  assert.equal(raw.includes('audit-event:01HZZZZZZZZZZZZZ'), false);
  const restored = await EncryptedFileReviewedMappingStore.open({ file, encryptionKey: key });
  assert.deepEqual(await restored.findApproved({ ...context, text: '  OTÍTIS recurrente. ' }), {
    source: 'SNOMED_GPS', system: 'http://snomed.info/sct', code: '123', display: 'Otitis',
  });
});

test('keeps controller feedback pending and rejects invented selections or identifying text', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'reviewed-terminology-'));
  const store = await EncryptedFileReviewedMappingStore.open({
    file: join(directory, 'mappings.jsonl'), encryptionKey: Buffer.alloc(32, 9),
  });
  await store.record({
    ...context, text: 'otitis', candidates,
    chosen: { system: candidates[0].system, code: candidates[0].code },
    reviewerKind: 'controller', reviewState: 'pending', terminologyVersion: '2026-09',
  });
  assert.equal(await store.findApproved({ ...context, text: 'otitis' }), undefined);
  await assert.rejects(store.record({
    ...context, text: 'otitis', candidates, chosen: { system: candidates[0].system, code: 'invented' },
    reviewerKind: 'professional', reviewState: 'approved', terminologyVersion: '2026-09',
    approvalEvidence: 'audit-event:01HZZZZZZZZZZZZZ',
  }), /chosen code must belong/);
  await assert.rejects(store.record({
    ...context, text: 'contact me at person@example.com', candidates,
    chosen: { system: candidates[0].system, code: candidates[0].code },
    reviewerKind: 'professional', reviewState: 'approved', terminologyVersion: '2026-09',
    approvalEvidence: 'audit-event:01HZZZZZZZZZZZZZ',
  }), /de-identified short term/);
});

test('treats a non-reusable multiline clinical input as an exact-match cache miss', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'reviewed-terminology-'));
  const store = await EncryptedFileReviewedMappingStore.open({
    file: join(directory, 'mappings.jsonl'), encryptionKey: Buffer.alloc(32, 11),
  });

  assert.equal(await store.findApproved({
    ...context,
    text: 'CURA DE LAS HERIDAS\nLIMPIEZA Y POMADA DE OMNIMATRIX',
  }), undefined);
});
