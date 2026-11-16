import { createHash } from 'node:crypto';
import {
  buildTerminologySnapshotKey,
  parseTerminologyManifest,
  parseTerminologySnapshot,
  type TerminologyManifest,
  type TerminologySnapshot,
} from 'terminology-data-utils-ts';
import type { TerminologyCatalogDocument, TerminologyCatalogResource } from './contracts.js';
import { terminologyCapabilities } from './terminology-capabilities.js';
import { catalogLabelProvenance } from './catalog-label-provenance.js';

export type TerminologySnapshotDistribution = Readonly<{
  snapshot: TerminologySnapshot;
  manifest: TerminologyManifest;
  bytes: Uint8Array;
}>;

type CatalogMetadata = Readonly<{
  source: string;
  versionId: string;
  license: string;
  provenance: string;
  system: string;
  flatClaims: readonly string[];
}>;

/** Builds immutable download bytes from the service's existing grouped catalog entries. */
export function buildTerminologySnapshotDistribution(input: Readonly<{
  catalogs: readonly TerminologyCatalogDocument[];
  sector: string;
  jurisdiction: string;
  fhirVersion: string;
  release: string;
  generatedAt: string;
  downloadUrl: string;
}>): TerminologySnapshotDistribution {
  const identity = {
    sector: input.sector,
    jurisdiction: input.jurisdiction,
    fhirVersion: input.fhirVersion,
    release: input.release,
  };
  const capabilities = terminologyCapabilities({
    sector: input.sector,
    jurisdiction: input.jurisdiction,
    fhirVersion: input.fhirVersion,
  });
  const sourceRecords = new Map<string, Readonly<{
    id: string; system: string; version: string; license: string; provenance: string;
  }>>();
  const terminologyVersions: Record<string, string> = {};
  const data = input.catalogs.flatMap((catalog) => catalog.data.flatMap((resource) => {
    const lifecycleStatus = resource.meta?.lifecycleStatus ?? catalog.meta?.lifecycleStatus;
    if (lifecycleStatus === 'inactive') return [];
    const metadata = catalogMetadata(catalog, resource, capabilities);
    if (!metadata) return [];
    const sourceKey = [metadata.source, metadata.system, metadata.versionId].join('\u0000');
    sourceRecords.set(sourceKey, Object.freeze({
      id: metadata.source,
      system: metadata.system,
      version: metadata.versionId,
      license: metadata.license,
      provenance: metadata.provenance,
    }));
    const descriptionSource = resource.meta?.descriptionSource ?? catalog.meta?.descriptionSource;
    const descriptionVersion = resource.meta?.snomedVersion ?? catalog.meta?.snomedVersion;
    const sources = [metadata.source];
    const labelProvenance = catalogLabelProvenance(catalog, resource, metadata.source)
      ?? resource.meta?.labelProvenance ?? catalog.meta?.labelProvenance;
    if (descriptionSource !== undefined || descriptionVersion !== undefined) {
      const id = requiredString(descriptionSource, 'terminology_catalog_description_source_required');
      const version = requiredString(descriptionVersion, 'terminology_catalog_description_version_required');
      sourceRecords.set([id, metadata.system, version].join('\u0000'), Object.freeze({
        id, system: metadata.system, version, license: metadata.license, provenance: metadata.provenance,
      }));
      sources.push(id);
    }
    terminologyVersions[metadata.system] = metadata.versionId;
    return [{
      type: resource.type === 'terminology-value-set'
        ? 'terminology-value-set' as const
        : 'terminology-system' as const,
      id: resource.id,
      language: resource.language ?? catalog.language,
      attributes: resource.attributes,
      meta: {
        versionId: metadata.versionId,
        system: metadata.system,
        sources,
        flatClaims: metadata.flatClaims,
        ...(labelProvenance === undefined ? {} : { labelProvenance }),
      },
    }];
  }));
  const snapshot = parseTerminologySnapshot({
    jsonapi: { version: '1.1' },
    schemaVersion: '2',
    id: buildTerminologySnapshotKey(identity),
    generatedAt: input.generatedAt,
    identity,
    terminologyVersions,
    sources: [...sourceRecords.values()],
    data,
  });
  const bytes = Buffer.from(JSON.stringify(snapshot));
  const manifest = parseTerminologyManifest({
    schemaVersion: '2',
    generatedAt: input.generatedAt,
    snapshots: [{
      id: snapshot.id,
      identity: snapshot.identity,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      byteLength: bytes.byteLength,
      downloadUrl: input.downloadUrl,
    }],
  });
  return Object.freeze({ snapshot, manifest, bytes });
}

function catalogMetadata(
  catalog: TerminologyCatalogDocument,
  resource: TerminologyCatalogResource,
  capabilities: ReturnType<typeof terminologyCapabilities>,
): CatalogMetadata | undefined {
  const resourceMeta = resource.meta ?? {};
  const catalogMeta = catalog.meta ?? {};
  const source = requiredString(resourceMeta.source ?? catalogMeta.source, 'terminology_catalog_source_required');
  const system = requiredString(resourceMeta.system ?? resource.id, 'terminology_catalog_system_required');
  const derivedClaims = capabilities
    .filter((capability) => capability.attributes.sources.some((candidate) => (
      candidate.id === source && candidate.system === system
    )))
    .flatMap((capability) => capability.attributes.flatClaims?.code ?? []);
  // A shared mounted directory can contain catalogs for other sectors. Their
  // metadata cannot grant access to a source absent from the requested policy.
  if (!derivedClaims.length) return undefined;
  const versionId = requiredString(
    resourceMeta.versionId ?? catalogMeta.versionId ?? catalog.version,
    'terminology_catalog_version_required',
  );
  const license = requiredString(resourceMeta.license ?? catalogMeta.license, 'terminology_catalog_license_required');
  const provenance = requiredString(
    resourceMeta.provenance ?? catalogMeta.provenance ?? catalog.id ?? resource.id,
    'terminology_catalog_provenance_required',
  );
  const explicitClaims = Array.isArray(resourceMeta.flatClaims)
    ? resourceMeta.flatClaims.filter((value): value is string => typeof value === 'string' && value.length > 0)
    : [];
  if (explicitClaims.some((claim) => !derivedClaims.includes(claim))) {
    throw new Error('terminology_catalog_flat_claims_forbidden');
  }
  const flatClaims = [...new Set(explicitClaims.length ? explicitClaims : derivedClaims)].sort();
  if (!flatClaims.length) throw new Error('terminology_catalog_flat_claims_required');
  return { source, versionId, license, provenance, system, flatClaims };
}

function requiredString(value: unknown, code: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(code);
  return value.trim();
}
