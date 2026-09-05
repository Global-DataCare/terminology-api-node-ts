import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';

const credentialFile = process.env.UMLS_CREDENTIAL_FILE?.trim();
if (!credentialFile) throw new Error('UMLS_CREDENTIAL_FILE is required');
const contents = await readFile(credentialFile, 'utf8');
const apiKey = contents
  .split(/\r?\n/)
  .find((line) => /^API KEY\s*[:=]/i.test(line))
  ?.replace(/^API KEY\s*[:=]\s*/i, '')
  .trim();
if (!apiKey) throw new Error('The credential file does not contain an API KEY entry');

const child = spawn(process.execPath, ['--test', 'tests/ips-candidates.live.e2e.ts'], {
  cwd: process.cwd(),
  env: { ...process.env, UMLS_API_KEY: apiKey },
  stdio: 'inherit',
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
