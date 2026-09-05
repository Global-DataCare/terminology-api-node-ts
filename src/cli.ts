#!/usr/bin/env node
import { importCatalogFile } from './catalog-store.js';

export async function runCli(args: readonly string[], environment: NodeJS.ProcessEnv = process.env): Promise<number> {
  const [command, sourceFile] = args;
  if (command !== 'import' || !sourceFile || args.length !== 2) {
    process.stderr.write('Usage: terminology-cli import <catalog.json>\n');
    return 2;
  }
  const directory = environment.TERMINOLOGY_CATALOG_DIR?.trim();
  if (!directory) {
    process.stderr.write('TERMINOLOGY_CATALOG_DIR is required\n');
    return 2;
  }
  const result = await importCatalogFile(sourceFile, directory);
  process.stdout.write(JSON.stringify(result) + '\n');
  return 0;
}

if (import.meta.url === new URL(process.argv[1]!, 'file:').href) {
  process.exitCode = await runCli(process.argv.slice(2));
}
