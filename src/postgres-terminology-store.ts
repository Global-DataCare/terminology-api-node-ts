import type {
  CandidateSearchInput,
  ExactCodeLabels,
  ExactCodeLabelSource,
  ExactCodeLookupInput,
  TerminologyCandidate,
  TerminologyCatalogDocument,
  CandidateSource,
} from './contracts.js';

type QueryResult = Readonly<{ rows: readonly Record<string, unknown>[]; rowCount?: number | null }>;
export interface SqlQueryable {
  query(text: string, values?: readonly unknown[]): Promise<QueryResult>;
}

type Concept = Readonly<{ system: string; code: string }>;
type Label = Concept & Readonly<{
  language: string;
  display: string;
  provenance: string;
}>;
type Membership = Concept & Readonly<{
  source: string;
  active: boolean;
}>;
type Release = Readonly<{
  source: string;
  language: string;
  release: string;
  effectiveFrom?: string;
}>;

function normalizedLanguage(value: string | undefined): string {
  return (value ?? '').trim().replaceAll('_', '-').toLowerCase().split('-')[0] ?? '';
}

function catalogVersion(catalog: TerminologyCatalogDocument, resource: TerminologyCatalogDocument['data'][number]): string {
  const value = resource.meta?.versionId ?? catalog.meta?.versionId ?? catalog.version;
  return typeof value === 'string' && value.trim() ? value.trim() : 'unversioned';
}

/** PostgreSQL normalized terminology store; concepts are never duplicated by release or language. */
export class PostgresTerminologyStore implements CandidateSource, ExactCodeLabelSource {
  readonly #database: SqlQueryable;

  public constructor(database: SqlQueryable) {
    this.#database = database;
  }

  public async migrate(): Promise<void> {
    await this.#database.query(`
      CREATE EXTENSION IF NOT EXISTS pg_trgm;
      CREATE TABLE IF NOT EXISTS terminology_concept (
        system text NOT NULL,
        code text NOT NULL,
        PRIMARY KEY (system, code)
      );
      CREATE TABLE IF NOT EXISTS terminology_release (
        source text NOT NULL,
        language text NOT NULL,
        release text NOT NULL,
        effective_from date,
        effective_to date,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (source, language)
      );
      CREATE TABLE IF NOT EXISTS terminology_label (
        system text NOT NULL,
        code text NOT NULL,
        language text NOT NULL,
        display text NOT NULL,
        provenance text NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (system, code, language),
        FOREIGN KEY (system, code) REFERENCES terminology_concept(system, code) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS terminology_membership (
        source text NOT NULL,
        system text NOT NULL,
        code text NOT NULL,
        active boolean NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (source, system, code),
        FOREIGN KEY (system, code) REFERENCES terminology_concept(system, code) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS terminology_label_display_trgm
        ON terminology_label USING gin (lower(display) gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS terminology_membership_active_source
        ON terminology_membership (source, system) WHERE active;
    `);
  }

  public async syncCatalogs(catalogs: readonly TerminologyCatalogDocument[]): Promise<Readonly<{
    concepts: number;
    labels: number;
    memberships: number;
  }>> {
    const ordered = [...catalogs].sort((left, right) => {
      const leftVersion = typeof left.meta?.versionId === 'string' ? left.meta.versionId : left.version ?? '';
      const rightVersion = typeof right.meta?.versionId === 'string' ? right.meta.versionId : right.version ?? '';
      return leftVersion.localeCompare(rightVersion);
    });
    for (const catalog of ordered) {
      const documentLanguage = normalizedLanguage(catalog.language);
      for (const resource of catalog.data) {
        const language = normalizedLanguage(resource.language) || documentLanguage;
        const rawSource = resource.meta?.source ?? catalog.meta?.source;
        const source = typeof rawSource === 'string' ? rawSource : '';
        const version = catalogVersion(catalog, resource);
        const lifecycle = resource.meta?.lifecycleStatus ?? catalog.meta?.lifecycleStatus;
        const active = lifecycle !== 'inactive';
        if (!language || !source) continue;
        await this.#upsertReleases([{
          source, language, release: version,
          ...(/^\d{8}$/.test(version)
            ? { effectiveFrom: `${version.slice(0, 4)}-${version.slice(4, 6)}-${version.slice(6, 8)}` }
            : {}),
        }]);
        const entries = Object.entries(resource.attributes);
        for (let start = 0; start < entries.length; start += 5000) {
          const chunk = entries.slice(start, start + 5000);
          const concepts = chunk.map(([code]) => ({ system: resource.id, code }));
          await this.#upsertConcepts(concepts);
          await this.#upsertLabels(chunk.map(([code, display]) => ({
            system: resource.id, code, language, display, provenance: `catalog:${source}`,
          })));
          await this.#upsertMemberships(chunk.map(([code]) => ({
            system: resource.id, code, source, active,
          })));
        }
      }
    }
    const counts = await this.#database.query(`SELECT
      (SELECT count(*)::int FROM terminology_concept) AS concepts,
      (SELECT count(*)::int FROM terminology_label) AS labels,
      (SELECT count(*)::int FROM terminology_membership) AS memberships`);
    const row = counts.rows[0];
    return {
      concepts: Number(row?.concepts ?? 0),
      labels: Number(row?.labels ?? 0),
      memberships: Number(row?.memberships ?? 0),
    };
  }

  public async upsertCandidates(candidates: readonly TerminologyCandidate[], provenance: string): Promise<void> {
    const usable = candidates.flatMap((candidate): Label[] => {
      const language = normalizedLanguage(candidate.language);
      return language ? [{
        system: candidate.system,
        code: candidate.code,
        language,
        display: candidate.display,
        provenance,
      }] : [];
    });
    await this.#upsertConcepts(usable.map(({ system, code }) => ({ system, code })));
    await this.#upsertLabels(usable);
    await this.#upsertReleases(candidates.flatMap((candidate): Release[] => {
      const language = normalizedLanguage(candidate.language);
      return language && candidate.terminologyVersion
        ? [{ source: candidate.source, language, release: candidate.terminologyVersion }]
        : [];
    }));
  }

  public async upsertExactLabels(labels: ExactCodeLabels, provenance: string): Promise<void> {
    const values: Label[] = [];
    if (labels.text && labels.textLanguage) values.push({
      system: labels.system, code: labels.code, language: normalizedLanguage(labels.textLanguage),
      display: labels.text, provenance,
    });
    if (labels.display) values.push({
      system: labels.system, code: labels.code, language: 'en', display: labels.display,
      provenance,
    });
    await this.#upsertConcepts([{ system: labels.system, code: labels.code }]);
    await this.#upsertLabels(values);
  }

  public async search(input: CandidateSearchInput): Promise<readonly TerminologyCandidate[]> {
    // This normalized cache currently stores source membership and labels, not
    // UMLS semantic types/groups. A broad lexical match cannot prove that a
    // SNOMED procedure is a Condition, so constrained searches stay with an
    // adapter that can enforce the requested semantic group.
    if (input.semanticGroup) return [];
    const values: unknown[] = [`%${input.text.trim()}%`, normalizedLanguage(input.language)];
    const where = ['m.active', 'lower(l.display) LIKE lower($1)', 'l.language = $2'];
    if (input.systems?.length) {
      values.push(input.systems);
      where.push(`m.system = ANY($${values.length}::text[])`);
    }
    if (input.sources?.length) {
      values.push(input.sources);
      where.push(`m.source = ANY($${values.length}::text[])`);
    }
    if (input.codePrefixes?.length) {
      values.push(input.codePrefixes);
      where.push(`EXISTS (
        SELECT 1 FROM unnest($${values.length}::text[]) AS allowed(prefix)
        WHERE starts_with(m.code, allowed.prefix)
      )`);
    }
    values.push(Math.max(1, Math.min(50, Math.trunc(input.limit ?? 20))));
    const result = await this.#database.query(`
      SELECT m.source, m.system, m.code, l.display, l.language, r.release AS terminology_version
      FROM terminology_membership m
      JOIN terminology_label l USING (system, code)
      LEFT JOIN LATERAL (
        SELECT release FROM terminology_release
        WHERE source = m.source
        ORDER BY CASE WHEN language = 'en' THEN 0 ELSE 1 END
        LIMIT 1
      ) r ON true
      WHERE ${where.join(' AND ')}
      ORDER BY CASE WHEN lower(l.display) LIKE lower(replace($1, '%', '') || '%') THEN 0 ELSE 1 END,
        length(l.display), l.display
      LIMIT $${values.length}
    `, values);
    return result.rows.map((row) => ({
      source: String(row.source),
      system: String(row.system),
      code: String(row.code),
      display: String(row.display),
      language: String(row.language),
      ...(row.terminology_version ? { terminologyVersion: String(row.terminology_version) } : {}),
    }));
  }

  public async lookup(input: ExactCodeLookupInput): Promise<ExactCodeLabels | undefined> {
    const values: unknown[] = [input.system, input.code, [normalizedLanguage(input.language), 'en']];
    const membership = input.sources?.length
      ? `AND EXISTS (SELECT 1 FROM terminology_membership m WHERE m.system = l.system AND m.code = l.code AND m.source = ANY($4::text[]))`
      : '';
    if (input.sources?.length) values.push(input.sources);
    const result = await this.#database.query(`
      SELECT language, display FROM terminology_label l
      WHERE l.system = $1 AND l.code = $2 AND l.language = ANY($3::text[]) ${membership}
    `, values);
    const requested = normalizedLanguage(input.language);
    const text = result.rows.find((row) => row.language === requested);
    const display = result.rows.find((row) => row.language === 'en');
    if (!text && !display) return undefined;
    return {
      system: input.system,
      code: input.code,
      ...(input.version ? { version: input.version } : {}),
      ...(text ? { text: String(text.display), textLanguage: requested } : {}),
      ...(display ? { display: String(display.display), displayLanguage: 'en' as const } : {}),
    };
  }

  async #upsertConcepts(concepts: readonly Concept[]): Promise<void> {
    const unique = deduplicate(concepts, ({ system, code }) => `${system}\u0000${code}`);
    await this.#batch(unique, 2, (offset) => `($${offset + 1}, $${offset + 2})`, `
      INSERT INTO terminology_concept (system, code) VALUES %VALUES%
      ON CONFLICT (system, code) DO NOTHING
    `, ({ system, code }) => [system, code]);
  }

  async #upsertLabels(labels: readonly Label[]): Promise<void> {
    const unique = deduplicate(labels, ({ system, code, language }) => `${system}\u0000${code}\u0000${language}`);
    await this.#batch(unique, 5, (offset) => `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5})`, `
      INSERT INTO terminology_label (system, code, language, display, provenance) VALUES %VALUES%
      ON CONFLICT (system, code, language) DO UPDATE SET
        display = EXCLUDED.display, provenance = EXCLUDED.provenance, updated_at = now()
      WHERE EXCLUDED.provenance LIKE 'catalog:%'
        OR terminology_label.provenance NOT LIKE 'catalog:%'
    `, ({ system, code, language, display, provenance }) => [system, code, language, display, provenance]);
  }

  async #upsertMemberships(memberships: readonly Membership[]): Promise<void> {
    const unique = deduplicate(memberships, ({ source, system, code }) => `${source}\u0000${system}\u0000${code}`);
    await this.#batch(unique, 4, (offset) => `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4})`, `
      INSERT INTO terminology_membership (source, system, code, active) VALUES %VALUES%
      ON CONFLICT (source, system, code) DO UPDATE SET
        active = EXCLUDED.active, updated_at = now()
    `, ({ source, system, code, active }) => [source, system, code, active]);
  }

  async #upsertReleases(releases: readonly Release[]): Promise<void> {
    const unique = deduplicate(releases, ({ source, language }) => `${source}\u0000${language}`);
    await this.#batch(unique, 4, (offset) => `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4})`, `
      INSERT INTO terminology_release (source, language, release, effective_from) VALUES %VALUES%
      ON CONFLICT (source, language) DO UPDATE SET
        release = EXCLUDED.release, effective_from = EXCLUDED.effective_from,
        effective_to = NULL, updated_at = now()
    `, ({ source, language, release, effectiveFrom }) => [source, language, release, effectiveFrom ?? null]);
  }

  async #batch<T>(
    items: readonly T[], width: number, tuple: (offset: number) => string,
    sql: string, parameters: (item: T) => readonly unknown[],
  ): Promise<void> {
    const size = Math.max(1, Math.floor(30000 / width));
    for (let start = 0; start < items.length; start += size) {
      const chunk = items.slice(start, start + size);
      const values = chunk.flatMap((item) => [...parameters(item)]);
      const tuples = chunk.map((_, index) => tuple(index * width)).join(', ');
      await this.#database.query(sql.replace('%VALUES%', tuples), values);
    }
  }
}

function deduplicate<T>(items: readonly T[], identity: (item: T) => string): T[] {
  const identities = new Set<string>();
  return items.filter((item) => {
    const key = identity(item);
    if (identities.has(key)) return false;
    identities.add(key);
    return true;
  });
}
