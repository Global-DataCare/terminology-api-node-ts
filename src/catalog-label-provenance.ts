import type { TerminologyLabelDesignation, TerminologyLabelProvenance } from 'terminology-data-utils-ts';
import type { TerminologyCatalogDocument, TerminologyCatalogResource } from './contracts.js';

/** Validates the actual SNOMED selection policy before a catalog label is displayed or exported. */
export function catalogLabelProvenance(catalog: TerminologyCatalogDocument, resource: TerminologyCatalogResource, source: string): TerminologyLabelProvenance | undefined {
  const meta = resource.meta ?? {}, documentMeta = catalog.meta ?? {};
  const designations = meta.designations ?? documentMeta.designations;
  if (designations === undefined) return undefined;
  const error = 'terminology_catalog_designation_invalid';
  const required = (value: unknown): string => {
    if (typeof value !== 'string' || !value.trim()) throw new Error(error);
    return value.trim();
  };
  const sourceId = required(meta.descriptionSource ?? documentMeta.descriptionSource);
  const sourceVersion = required(meta.snomedVersion ?? documentMeta.snomedVersion);
  const policy = meta.designationPolicy ?? documentMeta.designationPolicy;
  const refsetId = required(meta.languageRefsetId ?? documentMeta.languageRefsetId);
  if (source !== 'SNOMED_GPS' || sourceId !== 'SNOMED_CT' || !/^\d{8}$/.test(sourceVersion)
    || !/^\d+$/.test(refsetId) || (policy !== 'preferred-only' && policy !== 'preferred-or-fsn')
    || !designations || typeof designations !== 'object' || Array.isArray(designations)) throw new Error(error);
  const result: Record<string, TerminologyLabelDesignation> = {};
  const entries = Object.entries(designations);
  if (entries.length !== Object.keys(resource.attributes).length) throw new Error(error);
  for (const [code, designation] of entries) {
    if (!Object.hasOwn(resource.attributes, code) || !designation || typeof designation !== 'object' || Array.isArray(designation)) throw new Error(error);
    const item: Record<string, unknown> = Object.fromEntries(Object.entries(designation));
    if ((item.type !== 'preferred' && item.type !== 'fsn') || (policy === 'preferred-only' && item.type !== 'preferred')
      || typeof item.descriptionId !== 'string' || !/^\d+$/.test(item.descriptionId)
      || item.languageRefsetId !== refsetId || typeof item.effectiveTime !== 'string' || !/^\d{8}$/.test(item.effectiveTime)) throw new Error(error);
    const date = item.effectiveTime, iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
    if (Number.isNaN(Date.parse(iso)) || new Date(iso).toISOString().slice(0, 10) !== iso) throw new Error(error);
    result[code] = Object.freeze({ type: item.type, descriptionId: item.descriptionId, effectiveTime: date, languageRefsetId: refsetId });
  }
  return Object.freeze({ sourceId, sourceVersion, policy, designations: Object.freeze(result) });
}
