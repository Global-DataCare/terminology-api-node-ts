// Flow contract: the immutable Beta image contains only the reviewed synthetic bilingual catalog and starts in explicit catalog-only mode without embedding runtime secrets.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

test('packages the reviewed synthetic catalog into the non-root runtime image', async () => {
  const dockerfile = await readFile(new URL('../Dockerfile', import.meta.url), 'utf8');
  const environment = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
  const dockerignore = await readFile(new URL('../.dockerignore', import.meta.url), 'utf8');
  const gitignore = await readFile(new URL('../.gitignore', import.meta.url), 'utf8');

  assert.match(dockerfile, /COPY catalogs\/antifraud-demo \/app\/catalogs\/antifraud-demo/);
  assert.match(dockerignore, /!catalogs\/antifraud-demo\/\*\.json/);
  assert.match(gitignore, /!catalogs\/antifraud-demo\/\*\.json/);
  assert.match(environment, /TERMINOLOGY_UPSTREAM_UMLS_ENABLED=true/);
  assert.doesNotMatch(dockerfile, /UMLS_API_KEY=/);
  assert.match(dockerfile, /USER node/);
});
