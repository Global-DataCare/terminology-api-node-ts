import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  ReviewedMappingContext,
  ReviewedMappingRecordInput,
  ReviewedMappingStore,
  TerminologyCandidate,
} from './contracts.js';

type StoredEvent = Readonly<{
  version: 1;
  id: string;
  context: Omit<ReviewedMappingContext, 'text'>;
  encryptedText: Readonly<{ iv: string; ciphertext: string; tag: string }>;
  candidates: readonly TerminologyCandidate[];
  chosen: TerminologyCandidate;
  reviewerKind: ReviewedMappingRecordInput['reviewerKind'];
  reviewState: ReviewedMappingRecordInput['reviewState'];
  terminologyVersion: string;
  approvalEvidenceDigest?: string;
  createdAt: string;
}>;

function normalizeText(value: string, locale: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase(locale || 'en').replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
}

function isReusableText(value: string): boolean {
  const text = String(value || '').trim();
  return text.length >= 2 && text.length <= 160
    && !/@|https?:\/\/|\b\d{7,}\b|[\r\n]/i.test(text);
}

function validateContext<T extends ReviewedMappingContext>(input: T): T {
  const text = String(input.text || '').trim();
  if (!isReusableText(text)) {
    throw new TypeError('reviewed mapping text must be a de-identified short term');
  }
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(input.language)) throw new TypeError('invalid reviewed mapping language');
  for (const key of ['fhirVersion', 'sector', 'jurisdiction', 'resourceType', 'field'] as const) {
    if (!String(input[key] || '').trim()) throw new TypeError(`reviewed mapping ${key} is required`);
  }
  return { ...input, text };
}

function orderedContext(input: ReviewedMappingContext): Omit<ReviewedMappingContext, 'text'> {
  return {
    language: input.language.trim().toLowerCase(),
    fhirVersion: input.fhirVersion.trim(),
    sector: input.sector.trim().toLowerCase(),
    jurisdiction: input.jurisdiction.trim().toUpperCase(),
    resourceType: input.resourceType.trim(),
    field: input.field.trim(),
  };
}

/** Low-cost append-only reviewed terminology storage with encrypted terms and HMAC lookup keys. */
export class EncryptedFileReviewedMappingStore implements ReviewedMappingStore {
  readonly #file: string;
  readonly #encryptionKey: Buffer;
  readonly #lookupKey: Buffer;
  readonly #approved = new Map<string, StoredEvent>();

  private constructor(options: Readonly<{ file: string; encryptionKey: Buffer }>) {
    if (options.encryptionKey.length !== 32) throw new TypeError('reviewed mapping encryption key must contain exactly 32 bytes');
    this.#file = options.file;
    this.#encryptionKey = createHmac('sha256', options.encryptionKey).update('terminology-encryption-v1').digest();
    this.#lookupKey = createHmac('sha256', options.encryptionKey).update('terminology-lookup-v1').digest();
  }

  public static async open(options: Readonly<{ file: string; encryptionKey: Buffer }>): Promise<EncryptedFileReviewedMappingStore> {
    const store = new EncryptedFileReviewedMappingStore(options);
    await mkdir(dirname(options.file), { recursive: true, mode: 0o750 });
    const raw = await readFile(options.file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    for (const line of raw.split('\n').filter(Boolean)) {
      const event = JSON.parse(line) as StoredEvent;
      if (event.version !== 1 || !event.id || !event.encryptedText) throw new Error('invalid reviewed terminology dataset event');
      if (event.reviewState === 'approved') store.#approved.set(event.id, event);
    }
    return store;
  }

  public async record(inputValue: ReviewedMappingRecordInput): Promise<Readonly<{ id: string; reviewState: 'pending' | 'approved' }>> {
    const input = validateContext(inputValue);
    if (input.reviewState === 'approved' && input.reviewerKind !== 'professional') {
      throw new TypeError('only a professional review may approve a shared mapping');
    }
    if (input.reviewState === 'approved' && !/^[A-Za-z0-9:._-]{16,200}$/.test(input.approvalEvidence ?? '')) {
      throw new TypeError('approved mapping requires an opaque professional approval evidence reference');
    }
    if (!input.terminologyVersion.trim() || input.candidates.length < 1 || input.candidates.length > 50) {
      throw new TypeError('reviewed mapping requires a terminology version and one to fifty candidates');
    }
    const chosen = input.candidates.find((candidate) =>
      candidate.system === input.chosen.system && candidate.code === input.chosen.code);
    if (!chosen) throw new TypeError('chosen code must belong to the supplied candidate set');
    const normalized = normalizeText(input.text, input.language);
    if (!normalized) throw new TypeError('reviewed mapping text must be a de-identified short term');
    const context = orderedContext(input);
    const id = this.#id(context, normalized);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.#encryptionKey, iv);
    cipher.setAAD(Buffer.from(id));
    const ciphertext = Buffer.concat([cipher.update(normalized, 'utf8'), cipher.final()]);
    const event: StoredEvent = {
      version: 1, id, context,
      encryptedText: { iv: iv.toString('base64url'), ciphertext: ciphertext.toString('base64url'), tag: cipher.getAuthTag().toString('base64url') },
      candidates: input.candidates.map((candidate) => ({ ...candidate })), chosen: { ...chosen },
      reviewerKind: input.reviewerKind, reviewState: input.reviewState,
      terminologyVersion: input.terminologyVersion.trim(), createdAt: new Date().toISOString(),
      ...(input.approvalEvidence ? {
        approvalEvidenceDigest: createHmac('sha256', this.#lookupKey).update('approval-evidence\0').update(input.approvalEvidence).digest('base64url'),
      } : {}),
    };
    await appendFile(this.#file, `${JSON.stringify(event)}\n`, { encoding: 'utf8', mode: 0o640 });
    if (event.reviewState === 'approved') this.#approved.set(id, event);
    return { id, reviewState: event.reviewState };
  }

  public async findApproved(inputValue: ReviewedMappingContext): Promise<TerminologyCandidate | undefined> {
    // Free-text clinical input may legitimately contain line breaks or other
    // context that is unsuitable for the reusable exact-match dataset. It is
    // still valid terminology-search input, so treat it as a cache miss.
    if (!isReusableText(inputValue.text)) return undefined;
    const input = validateContext(inputValue);
    const normalized = normalizeText(input.text, input.language);
    const id = this.#id(orderedContext(input), normalized);
    const event = this.#approved.get(id);
    if (!event || this.#decrypt(event) !== normalized) return undefined;
    return { ...event.chosen };
  }

  #id(context: Omit<ReviewedMappingContext, 'text'>, normalized: string): string {
    return createHmac('sha256', this.#lookupKey).update(JSON.stringify(context)).update('\0').update(normalized).digest('base64url');
  }

  #decrypt(event: StoredEvent): string {
    const decipher = createDecipheriv('aes-256-gcm', this.#encryptionKey, Buffer.from(event.encryptedText.iv, 'base64url'));
    decipher.setAAD(Buffer.from(event.id));
    decipher.setAuthTag(Buffer.from(event.encryptedText.tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(event.encryptedText.ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }
}
