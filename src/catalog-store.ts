import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { TerminologyCatalogDocument } from './contracts.js';

const FORBIDDEN_ATTRIBUTE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PROVENANCE_REQUIRED_SOURCES = new Set(['SNOMED_GPS', 'SNOMED_CT', 'SNOMEDCT_VET', 'ATCVET', 'ATC', 'LNC', 'ICHI']);
const SOURCE_FILE_PROVENANCE_REQUIRED_SOURCES = new Set(['LNC', 'ICHI']);

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateCatalog(value: unknown): TerminologyCatalogDocument {
  if (!value || typeof value !== 'object') throw new Error('Catalog must be an object');
  const document = value as Record<string, unknown>;
  const documentMetadata = document.meta && typeof document.meta === 'object'
    ? document.meta as Record<string, unknown>
    : undefined;
  if (!nonEmptyString(document.language) || !Array.isArray(document.data)) {
    throw new Error('Catalog language and data are required');
  }
  for (const resourceValue of document.data) {
    if (!resourceValue || typeof resourceValue !== 'object') throw new Error('Catalog resource is invalid');
    const resource = resourceValue as Record<string, unknown>;
    if (!nonEmptyString(resource.id) || !resource.attributes || typeof resource.attributes !== 'object' || Array.isArray(resource.attributes)) {
      throw new Error('Catalog resource id and attributes are required');
    }
    for (const [code, display] of Object.entries(resource.attributes)) {
      if (FORBIDDEN_ATTRIBUTE_KEYS.has(code) || !nonEmptyString(code) || !nonEmptyString(display)) {
        throw new Error('Catalog attributes must contain safe code-to-display strings');
      }
    }
    const metadata = resource.meta && typeof resource.meta === 'object'
      ? resource.meta as Record<string, unknown>
      : undefined;
    if (typeof metadata?.source === 'string' && PROVENANCE_REQUIRED_SOURCES.has(metadata.source)
      && !nonEmptyString(metadata.license)) {
      throw new Error(`Catalog source ${metadata.source} requires license provenance`);
    }
    if (typeof metadata?.source === 'string' && SOURCE_FILE_PROVENANCE_REQUIRED_SOURCES.has(metadata.source)
      && !nonEmptyString(metadata.provenance)) {
      throw new Error(`Catalog source ${metadata.source} requires source-file provenance`);
    }
    if (metadata?.source === 'ICHI') {
      const version = metadata.versionId ?? documentMetadata?.versionId ?? document.version;
      if (!nonEmptyString(version) || /^(?:current|latest)$/i.test(version.trim())) {
        throw new Error('Catalog source ICHI requires a pinned release; current/latest is forbidden');
      }
    }
  }
  return value as TerminologyCatalogDocument;
}

function safeFilePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
}

export async function importCatalogFile(
  sourceFile: string,
  catalogDirectory: string,
): Promise<Readonly<{ fileName: string; termCount: number }>> {
  const raw = await readFile(sourceFile, 'utf8');
  return storeCatalog(JSON.parse(raw), catalogDirectory);
}

export async function storeCatalog(
  catalogValue: unknown,
  catalogDirectory: string,
): Promise<Readonly<{ fileName: string; termCount: number }>> {
  const catalog = validateCatalog(catalogValue);
  const version = typeof catalog.meta?.versionId === 'string'
    ? catalog.meta.versionId
    : catalog.version ?? 'current';
  const source = catalog.data.length === 1 && typeof catalog.data[0]?.meta?.source === 'string'
    ? `--${safeFilePart(catalog.data[0].meta.source)}`
    : '';
  const lifecycleStatus = typeof catalog.meta?.lifecycleStatus === 'string'
    ? `--${safeFilePart(catalog.meta.lifecycleStatus)}`
    : '';
  const fileName = `${safeFilePart(catalog.language!)}${source}${lifecycleStatus}--${safeFilePart(version)}.json`;
  await mkdir(catalogDirectory, { recursive: true });
  const temporary = join(catalogDirectory, `.${fileName}.${process.pid}.tmp`);
  const target = join(catalogDirectory, fileName);
  try {
    await writeFile(temporary, JSON.stringify(catalog, null, 2), { encoding: 'utf8', mode: 0o640 });
    await rename(temporary, target);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
  const termCount = catalog.data.reduce((total, resource) => total + Object.keys(resource.attributes).length, 0);
  return { fileName: basename(target), termCount };
}

export async function loadCatalogDirectory(directory: string): Promise<readonly TerminologyCatalogDocument[]> {
  const names = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const catalogs: TerminologyCatalogDocument[] = [];
  for (const name of names.filter((value) => value.endsWith('.json')).sort()) {
    const raw = await readFile(join(directory, name), 'utf8');
    catalogs.push(validateCatalog(JSON.parse(raw)));
  }
  return catalogs;
}
