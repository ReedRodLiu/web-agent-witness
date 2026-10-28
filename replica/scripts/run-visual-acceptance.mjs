import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requestedDirectory = process.env.TICKET79_RUN_DIR ?? process.env.TICKET76_RUN_DIR;
let runDirectory;

if (requestedDirectory) {
  runDirectory = path.resolve(requestedDirectory);
  if (existsSync(runDirectory) && (statSync(runDirectory).isDirectory() ? readdirSync(runDirectory).length > 0 : true)) {
    throw new Error(`Refusing to overwrite existing acceptance evidence: ${runDirectory}`);
  }
  mkdirSync(runDirectory, { recursive: true });
} else {
  const root = path.join(projectRoot, '.local', 'acceptance');
  mkdirSync(root, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  runDirectory = mkdtempSync(path.join(root, `run-${stamp}-`));
}

writeFileSync(path.join(runDirectory, 'runner-metadata.json'), JSON.stringify({
  startedAtUTC: new Date().toISOString(),
  projectRoot,
  outputDirectory: runDirectory,
  outputMode: requestedDirectory ? 'explicit-empty-directory' : 'automatic-ignored-.local/acceptance',
  forwardedPlaywrightArgs: process.argv.slice(2),
}, null, 2) + '\n');
console.log(`Browser acceptance evidence: ${runDirectory}`);
const playwrightCli = createRequire(import.meta.url).resolve('@playwright/test/cli');
const result = spawnSync(process.execPath, [playwrightCli, 'test', ...process.argv.slice(2)], {
  cwd: projectRoot,
  env: { ...process.env, TICKET76_RUN_DIR: runDirectory, TICKET79_RUN_DIR: runDirectory },
  stdio: 'inherit',
});

const launchError = result.error ? {
  name: result.error.name,
  message: result.error.message,
  code: result.error.code ?? null,
} : null;
writeFileSync(path.join(runDirectory, 'run-result.json'), JSON.stringify({
  finishedAtUTC: new Date().toISOString(),
  exitCode: result.status,
  signal: result.signal,
  launchError,
}, null, 2) + '\n');

if (result.error) throw result.error;
process.exit(result.status ?? 1);
