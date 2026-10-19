type Environment = Readonly<Record<string, string | undefined>>;

export type TerminologyRuntimeConfig = Readonly<{
  umlsEnabled: boolean;
  umlsApiKey?: string;
}>;

export function parseTerminologyRuntimeConfig(environment: Environment): TerminologyRuntimeConfig {
  const rawEnabled = environment.TERMINOLOGY_UPSTREAM_UMLS_ENABLED?.trim().toLowerCase();
  if (rawEnabled && rawEnabled !== 'true' && rawEnabled !== 'false') {
    throw new Error('TERMINOLOGY_UPSTREAM_UMLS_ENABLED must be true or false');
  }
  const umlsEnabled = rawEnabled !== 'false';
  const umlsApiKey = environment.UMLS_API_KEY?.trim();
  if (umlsEnabled && !umlsApiKey) throw new Error('UMLS_API_KEY is required when the UMLS upstream is enabled');
  return Object.freeze({
    umlsEnabled,
    ...(umlsEnabled ? {umlsApiKey: umlsApiKey!} : {}),
  });
}
