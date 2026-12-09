import type {
  CandidateSearchInput,
  ExactCodeLabels,
  ExactCodeLookupInput,
  TerminologyCandidate,
  ValueSetCandidateSource,
  ValueSetExpansionInput,
  ValueSetExpansionPage,
} from './contracts.js';

type FhirParameter = Readonly<{
  name?: string;
  valueBoolean?: boolean;
  valueString?: string;
  valueUri?: string;
  valueCode?: string;
  part?: readonly FhirParameter[];
}>;

type FhirParameters = Readonly<{
  resourceType?: string;
  parameter?: readonly FhirParameter[];
}>;

type FhirValueSet = Readonly<{
  resourceType?: string;
  url?: string;
  version?: string;
  expansion?: Readonly<{
    total?: number;
    offset?: number;
    parameter?: readonly FhirParameter[];
    contains?: readonly Readonly<{ system?: string; code?: string; display?: string }>[];
  }>;
}>;

export class SnomedFhirUpstreamError extends Error {
  public override readonly name = 'SnomedFhirUpstreamError';
}

/** Read-only FHIR R4 adapter for an operator-configured SNOMED FHIR endpoint. */
export class SnomedFhirClient implements ValueSetCandidateSource {
  readonly #baseUrl: string;
  readonly #authorization: string | undefined;
  readonly #fetch: typeof fetch;
  readonly #editionVersions: Readonly<Record<string, string>>;

  public constructor(options: Readonly<{
    baseUrl: string;
    authorization?: string;
    fetchImplementation?: typeof fetch;
    editionVersions?: Readonly<Record<string, string>>;
  }>) {
    this.#baseUrl = options.baseUrl.replace(/\/$/, '');
    this.#authorization = options.authorization;
    this.#fetch = options.fetchImplementation ?? fetch;
    this.#editionVersions = Object.fromEntries(
      Object.entries(options.editionVersions ?? {}).map(([jurisdiction, version]) => [
        jurisdiction.trim().toUpperCase(), version.trim(),
      ]).filter(([, version]) => Boolean(version)),
    );
  }

  /** Expands one governed ValueSet page; no caller-provided ValueSet URL is accepted. */
  public async expandValueSet(input: ValueSetExpansionInput): Promise<ValueSetExpansionPage> {
    const english = await this.#expandPage(input, 'en');
    const requestedLanguage = input.language.trim().replaceAll('_', '-') || 'en';
    const requestedBase = requestedLanguage.toLowerCase().split('-')[0];
    const localized = requestedBase === 'en'
      ? english
      : await this.#expandPage(input, requestedLanguage);
    const localizedByIdentity = new Map(
      localized.options.map((option) => [`${option.system}\u0000${option.code}`, option.display]),
    );
    return {
      total: english.total,
      offset: english.offset,
      options: english.options.map((option) => {
        const local = localizedByIdentity.get(`${option.system}\u0000${option.code}`);
        const translated = Boolean(local && local !== option.display);
        return {
          system: option.system,
          code: option.code,
          display: option.display,
          localizedDisplay: translated ? local! : option.display,
          resolvedLanguage: translated ? requestedLanguage : 'en',
          fallbackUsed: requestedBase !== 'en' && !translated,
        };
      }),
      ...(english.terminologyVersions ? { terminologyVersions: english.terminologyVersions } : {}),
    };
  }

  public async search(input: CandidateSearchInput): Promise<readonly TerminologyCandidate[]> {
    if (!input.valueSet) throw new Error('value_set_required');
    const url = new URL(`${this.#baseUrl}/ValueSet/${encodeURIComponent(input.valueSet.id)}/$expand`);
    url.searchParams.set('filter', input.text);
    url.searchParams.set('displayLanguage', input.language);
    url.searchParams.set('activeOnly', 'true');
    url.searchParams.set('count', String(input.limit ?? 20));
    const valueSet = await this.#get<FhirValueSet>(url, input.language);
    if (valueSet.resourceType !== 'ValueSet') throw new SnomedFhirUpstreamError('invalid_expand_response');
    if (valueSet.url !== input.valueSet.url || valueSet.version !== input.valueSet.version) {
      throw new SnomedFhirUpstreamError('value_set_version_mismatch');
    }
    const rawTerminologyVersion = valueSet.expansion?.parameter
      ?.find(({ name, valueUri }) => name === 'version' && valueUri)?.valueUri;
    const terminologyVersion = rawTerminologyVersion?.split('|').at(-1);
    return (valueSet.expansion?.contains ?? []).flatMap((contains) => {
      if (!contains.system || !contains.code || !contains.display) return [];
      if (contains.system !== input.valueSet!.system) return [];
      return [{
        source: 'SNOMED_IPS',
        system: contains.system,
        code: contains.code,
        display: contains.display,
        language: input.language,
        ...(terminologyVersion ? { terminologyVersion } : {}),
      }];
    });
  }

  public async lookup(input: ExactCodeLookupInput): Promise<ExactCodeLabels | undefined> {
    if (!input.valueSet || input.system !== input.valueSet.system) return undefined;
    if (!await this.#isMember(input)) return undefined;
    const [text, display] = await Promise.all([
      this.#lookupLabel(input, input.language),
      this.#lookupLabel(input, 'en'),
    ]);
    if (!text && !display) return undefined;
    return {
      system: input.system,
      code: input.code,
      ...(input.version ? { version: input.version } : {}),
      ...(text ? { text: text.value, textLanguage: text.language } : {}),
      ...(display ? { display: display.value, displayLanguage: 'en' as const } : {}),
      ...(display?.terminologyVersion || text?.terminologyVersion
        ? { terminologyVersion: display?.terminologyVersion ?? text!.terminologyVersion }
        : {}),
      valueSetMember: true,
    };
  }

  async #isMember(input: ExactCodeLookupInput): Promise<boolean> {
    const url = new URL(`${this.#baseUrl}/ValueSet/${encodeURIComponent(input.valueSet!.id)}/$validate-code`);
    url.searchParams.set('system', input.system);
    url.searchParams.set('code', input.code);
    const response = await this.#get<FhirParameters>(url, input.language);
    return response.parameter?.find(({ name }) => name === 'result')?.valueBoolean === true;
  }

  async #expandPage(input: ValueSetExpansionInput, language: string): Promise<ValueSetExpansionPage> {
    const url = new URL(`${this.#baseUrl}/ValueSet/${encodeURIComponent(input.valueSet.id)}/$expand`);
    url.searchParams.set('displayLanguage', language);
    url.searchParams.set('activeOnly', 'true');
    url.searchParams.set('offset', String(input.offset));
    url.searchParams.set('count', String(input.count));
    const editionVersion = input.version ?? this.#editionVersion(input.jurisdiction);
    if (editionVersion) url.searchParams.set('system-version', `${input.valueSet.system}|${editionVersion}`);
    const valueSet = await this.#get<FhirValueSet>(url, language);
    if (valueSet.resourceType !== 'ValueSet') throw new SnomedFhirUpstreamError('invalid_expand_response');
    if (valueSet.url !== input.valueSet.url || valueSet.version !== input.valueSet.version) {
      throw new SnomedFhirUpstreamError('value_set_version_mismatch');
    }
    const rawTerminologyVersion = valueSet.expansion?.parameter
      ?.find(({ name, valueUri }) => name === 'version' && valueUri)?.valueUri;
    const terminologyVersion = rawTerminologyVersion?.split('|').at(-1);
    const options = (valueSet.expansion?.contains ?? []).flatMap((contains) => {
      if (!contains.system || !contains.code || !contains.display) return [];
      if (contains.system !== input.valueSet.system) return [];
      return [{
        system: contains.system,
        code: contains.code,
        display: contains.display,
        localizedDisplay: contains.display,
        resolvedLanguage: language,
        fallbackUsed: false,
      }];
    });
    return {
      options,
      total: valueSet.expansion?.total ?? options.length,
      offset: valueSet.expansion?.offset ?? input.offset,
      ...(terminologyVersion
        ? { terminologyVersions: { [input.valueSet.system]: terminologyVersion } }
        : {}),
    };
  }

  #editionVersion(jurisdiction: string | undefined): string | undefined {
    const normalized = jurisdiction?.trim().toUpperCase();
    if (!normalized) return undefined;
    return this.#editionVersions[normalized]
      ?? this.#editionVersions[normalized.split('-')[0] ?? ''];
  }

  async #lookupLabel(input: ExactCodeLookupInput, language: string): Promise<Readonly<{
    value: string;
    language: string;
    terminologyVersion?: string;
  }> | undefined> {
    const url = new URL(`${this.#baseUrl}/CodeSystem/$lookup`);
    url.searchParams.set('system', input.system);
    url.searchParams.set('code', input.code);
    if (input.version) url.searchParams.set('version', input.version);
    url.searchParams.set('displayLanguage', language);
    const response = await this.#get<FhirParameters>(url, language);
    const parameters = response.parameter ?? [];
    const terminologyVersion = parameters.find(({ name, valueString }) => name === 'version' && valueString)?.valueString;
    const requested = language.toLowerCase();
    const requestedBase = requested.split('-')[0];
    const designation = parameters.filter(({ name }) => name === 'designation').find(({ part }) => {
      const designationLanguage = part?.find(({ name }) => name === 'language')?.valueCode?.toLowerCase();
      return designationLanguage === requested || designationLanguage?.split('-')[0] === requestedBase;
    });
    const designationLanguage = designation?.part?.find(({ name }) => name === 'language')?.valueCode;
    const designationValue = designation?.part?.find(({ name }) => name === 'value')?.valueString;
    if (designationLanguage && designationValue) {
      return { value: designationValue, language: designationLanguage, ...(terminologyVersion ? { terminologyVersion } : {}) };
    }
    if (requestedBase !== 'en') return undefined;
    const display = parameters.find(({ name, valueString }) => name === 'display' && valueString)?.valueString;
    return display ? { value: display, language: 'en', ...(terminologyVersion ? { terminologyVersion } : {}) } : undefined;
  }

  async #get<T>(url: URL, language: string): Promise<T> {
    let response: Response;
    try {
      response = await this.#fetch(url, {
        headers: {
          accept: 'application/fhir+json',
          'accept-language': language,
          ...(this.#authorization ? { authorization: this.#authorization } : {}),
        },
      });
    } catch {
      throw new SnomedFhirUpstreamError('snomed_fhir_unreachable');
    }
    if (!response.ok) throw new SnomedFhirUpstreamError(`snomed_fhir_${response.status}`);
    return await response.json() as T;
  }
}
