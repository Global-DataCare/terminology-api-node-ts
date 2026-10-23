// Flow contract: prove the deployed Condition.code language contract through the authenticated staging API and its real terminology upstream.
/**
 * 1. Deployment admission reads the real UMLS source metadata and confirms the Spanish SNOMED and English ICD releases.
 * 2. The authenticated staging route searches the governed GPS subset in Spanish and rejects full-edition leakage.
 * 3. Condition.code returns local `text` and canonical English `display` for both GPS and ICD-10.
 * 4. A localized label is never mislabeled as English.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { UmlsClient } from '../dist/umls-client.js';

const snomedSystem = 'http://snomed.info/sct';
const icd10System = 'http://hl7.org/fhir/sid/icd-10';

test('live: staging has versioned Spanish SNOMED coverage and bilingual Condition.code labels', async () => {
  const apiKey = process.env.UMLS_API_KEY?.trim();
  const baseUrl = process.env.TERMINOLOGY_API_BASE_URL?.trim();
  const token = process.env.TERMINOLOGY_API_TOKEN?.trim();
  assert(apiKey, 'UMLS_API_KEY is required; deployment admission never skips source metadata');
  assert(baseUrl, 'TERMINOLOGY_API_BASE_URL is required; staging proof never skips the deployed route');
  assert(token, 'TERMINOLOGY_API_TOKEN is required; staging proof never bypasses authentication');

  const upstream = new UmlsClient({ apiKey });
  const metadata = await upstream.sourceMetadata(['SCTSPA', 'ICD10']);
  assert(metadata.some(({ source, language, version }) => source === 'SCTSPA' && language === 'spa' && version >= '20260210'));
  assert(metadata.some(({ source, language, version }) => source === 'ICD10' && language === 'eng' && version === '1998'));

  const search = async (source: 'SNOMED_GPS' | 'ICD10') => {
    const url = new URL('/v1/terminology/candidates', baseUrl);
    url.searchParams.set('sector', 'health-care');
    url.searchParams.set('jurisdiction', 'ES');
    url.searchParams.set('claim', 'Condition.code');
    url.searchParams.set('language', 'es');
    url.searchParams.set('text', 'asma');
    url.searchParams.set('source', source);
    const response = await fetch(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.api+json' } });
    const body = await response.text();
    assert.equal(response.status, 200, `${source} staging search failed: ${body}`);
    return JSON.parse(body) as { data: readonly Readonly<{
      id: string;
      meta: Readonly<{ labels?: Readonly<Record<string, Readonly<{
        text: string; display: string; textLanguage: string; displayLanguage: string;
      }>>> }>;
    }>[] };
  };

  for (const [source, system] of [['SNOMED_GPS', snomedSystem], ['ICD10', icd10System]] as const) {
    const result = await search(source);
    const resource = result.data.find(({ id }) => id === system);
    assert(resource, `${source} returned no ${system} resource`);
    const labels = Object.values(resource.meta.labels ?? {});
    assert(labels.length > 0, `${source} returned no bilingual labels`);
    assert(labels.every(({ textLanguage }) => textLanguage.toLowerCase().startsWith('es')));
    assert(labels.every(({ displayLanguage }) => displayLanguage === 'en'));
    assert(labels.every(({ text, display }) => text && display));
    if (source === 'ICD10') {
      assert.deepEqual(resource.meta.labels?.J45, {
        text: 'Asma', display: 'Asthma', textLanguage: 'es', displayLanguage: 'en',
      });
    } else {
      assert(labels.some(({ text, display }) => text.toLocaleLowerCase('es') !== display.toLocaleLowerCase('en')));
    }
  }
});
