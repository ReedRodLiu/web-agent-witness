import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

const scriptPath = fileURLToPath(new URL('../scripts/provision-map-data.mjs', import.meta.url));
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'replica-map-gate-'));
  tempDirs.push(dir);
  return dir;
}

describe('authorized map provisioning gate', () => {
  it('blocks when the authorized archive is missing', async () => {
    const dir = await setup();
    const result = spawnSync(process.execPath, [scriptPath, '--check'], {
      encoding: 'utf8',
      env: { ...process.env, JCYB_MAP_ZIP: path.join(dir, 'missing.zip'), JCYB_MAP_OUTPUT_DIR: path.join(dir, 'map') },
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr + result.stdout).toContain('BLOCK: Authorized map archive is missing');
  });

  it('blocks a synthetic wrong-hash archive and does not create generated resources', async () => {
    const dir = await setup();
    const syntheticArchive = path.join(dir, 'synthetic-wrong-hash.zip');
    const output = path.join(dir, 'map');
    await writeFile(syntheticArchive, Buffer.alloc(8_375_273, 0x61)); // Synthetic bytes only; no geography.
    const result = spawnSync(process.execPath, [scriptPath], {
      encoding: 'utf8',
      env: { ...process.env, JCYB_MAP_ZIP: syntheticArchive, JCYB_MAP_OUTPUT_DIR: output },
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr + result.stdout).toContain('BLOCK: Archive SHA-256 mismatch');
    await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
