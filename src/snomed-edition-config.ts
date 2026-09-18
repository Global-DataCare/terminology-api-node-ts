const JURISDICTION = /^[A-Z]{2}(?:-[A-Z0-9]{1,8})?$/;
const SNOMED_VERSION_URI = /^http:\/\/snomed\.info\/sct\/[^/]+\/version\/[^/]+$/;

/** Parses deployment-owned mappings to SNOMED editions already installed upstream. */
export function parseSnomedEditionVersions(
  raw: string | undefined,
): Readonly<Record<string, string>> {
  if (!raw?.trim()) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('SNOMED_EDITION_VERSIONS_JSON must be a valid JSON object');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('SNOMED_EDITION_VERSIONS_JSON must be a valid JSON object');
  }
  const result: Record<string, string> = {};
  for (const [rawJurisdiction, rawVersion] of Object.entries(value)) {
    const jurisdiction = rawJurisdiction.trim().toUpperCase();
    if (!JURISDICTION.test(jurisdiction)) {
      throw new Error(`Invalid SNOMED edition jurisdiction: ${rawJurisdiction}`);
    }
    if (typeof rawVersion !== 'string' || !SNOMED_VERSION_URI.test(rawVersion.trim())) {
      throw new Error(`Invalid SNOMED version URI for ${jurisdiction}`);
    }
    result[jurisdiction] = rawVersion.trim();
  }
  return result;
}
