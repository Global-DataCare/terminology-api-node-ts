import type { ExactCodeLabelSource, ExactCodeLabels, ExactCodeLookupInput } from './contracts.js'

export const NCBI_TAXONOMY_SYSTEM = 'https://www.ncbi.nlm.nih.gov/taxonomy' as const

type TaxonomySummary = Readonly<{
  uid?: string
  taxid?: number
  status?: string
  scientificname?: string
  commonname?: string
}>

export class NcbiTaxonomyUpstreamError extends Error {
  public override readonly name = 'NcbiTaxonomyUpstreamError'
}

export type NcbiTaxonomyClientOptions = Readonly<{
  baseUrl?: string
  tool: string
  email: string
  apiKey?: string
  fetchImpl?: typeof fetch
}>

/** Exact TaxId lookup against the official NCBI ESummary taxonomy database. */
export class NcbiTaxonomyClient implements ExactCodeLabelSource {
  readonly #baseUrl: string
  readonly #tool: string
  readonly #email: string
  readonly #apiKey: string | undefined
  readonly #fetch: typeof fetch

  public constructor(options: NcbiTaxonomyClientOptions) {
    this.#baseUrl = options.baseUrl?.trim()
      || 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi'
    if (!URL.canParse(this.#baseUrl)) throw new TypeError('ncbi_taxonomy_base_url_invalid')
    this.#tool = required(options.tool, 'ncbi_taxonomy_tool_required')
    this.#email = required(options.email, 'ncbi_taxonomy_email_required')
    this.#apiKey = options.apiKey?.trim() || undefined
    this.#fetch = options.fetchImpl ?? fetch
  }

  public async lookup(input: ExactCodeLookupInput): Promise<ExactCodeLabels | undefined> {
    if (input.system !== NCBI_TAXONOMY_SYSTEM) return undefined
    const code = String(input.code || '').trim()
    if (!/^[1-9]\d{0,9}$/.test(code)) throw new TypeError('ncbi_taxonomy_code_invalid')
    const url = new URL(this.#baseUrl)
    url.searchParams.set('db', 'taxonomy')
    url.searchParams.set('id', code)
    url.searchParams.set('retmode', 'json')
    url.searchParams.set('tool', this.#tool)
    url.searchParams.set('email', this.#email)
    if (this.#apiKey) url.searchParams.set('api_key', this.#apiKey)

    let response: Response
    try {
      response = await this.#fetch(url, { headers: { accept: 'application/json' } })
    } catch {
      throw new NcbiTaxonomyUpstreamError('ncbi_taxonomy_unreachable')
    }
    if (!response.ok) throw new NcbiTaxonomyUpstreamError(`ncbi_taxonomy_${response.status}`)
    const body = await response.json() as { result?: Record<string, unknown> }
    const summary = body.result?.[code] as TaxonomySummary | undefined
    if (!summary || String(summary.taxid ?? summary.uid ?? '') !== code || summary.status === 'dead') return undefined
    const display = summary.scientificname?.trim()
    if (!display) return undefined
    const requestedBaseLanguage = input.language.trim().toLowerCase().split('-')[0]
    const commonName = summary.commonname?.trim()
    return Object.freeze({
      system: NCBI_TAXONOMY_SYSTEM,
      code,
      ...(requestedBaseLanguage === 'en' && commonName
        ? { text: commonName, textLanguage: 'en' as const }
        : {}),
      display,
      displayLanguage: 'en' as const,
    })
  }
}

function required(value: string, error: string): string {
  const normalized = String(value || '').trim()
  if (!normalized) throw new TypeError(error)
  return normalized
}
