/**
 * export-bundle 契约测试（工单01 checklist ⑥ / spec §4 / ADR-0003 证据包自包含）
 *
 * 验收接缝 = run 目录产物契约：直接构造 / 断言 `bundle/` 外发包目录产物，不 mock 内部模块。
 * 重点：① 外发包自包含（manifest + analysis/ 副本）；② 进包文字不含宿主绝对路径。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { exportBundle } from '../src/export/export-bundle';
import { repoRoot } from '../src/paths';
import { generateRunId } from '../src/run-id';

function tmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ac-export-'));
}

function buildRunDir(manifest?: Record<string, unknown>): string {
  const runDir = path.join(tmpRoot(), generateRunId());
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  fs.writeFileSync(path.join(runDir, 'analysis', 'index.json'), JSON.stringify({ overview: { events: 2 } }), 'utf8');
  fs.writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify(manifest ?? { runId: path.basename(runDir), startedAt: 1, targetUrl: 'https://x', tool: { capture: 'v0.1.0-ticket01' }, capture: { status: 'sealed' } }), 'utf8');
  return runDir;
}

test('exportBundle 产出自包含 bundle/：analysis 副本 + manifest 副本', () => {
  const runDir = buildRunDir();
  const res = exportBundle(runDir);
  assert.ok(fs.existsSync(path.join(res.bundleDir, 'manifest.json')), 'bundle 含 manifest.json');
  assert.ok(fs.existsSync(path.join(res.bundleDir, 'analysis', 'index.json')), 'bundle 含 analysis/index.json');
  assert.ok(res.files.some((f) => f.replace(/\\/g, '/') === 'analysis/index.json'), 'files 列表含 analysis/index.json');
});

test('进包 manifest 文本不得携带宿主绝对路径（repoRoot 被剔除）', () => {
  // 在 manifest 里埋一个宿主绝对路径，验证出包时被清洗
  const runDir = buildRunDir({
    runId: 'r',
    startedAt: 1,
    targetUrl: 'https://x',
    tool: { capture: 'v0.1.0-ticket01' },
    capture: { status: 'sealed', profileDir: path.join(repoRoot(), 'profile', 'r') },
  });
  const res = exportBundle(runDir);
  const bundled = fs.readFileSync(path.join(res.bundleDir, 'manifest.json'), 'utf8');
  assert.ok(!bundled.includes(repoRoot()), 'bundle/manifest.json 不得包含仓库根绝对路径');
  assert.ok(!bundled.includes(path.join(repoRoot(), 'profile')), 'bundle/manifest.json 不得包含 profile 绝对路径');
});

test('缺 analysis/index.json 时 exportBundle 抛错（提示先 organize）', () => {
  const runDir = path.join(tmpRoot(), generateRunId());
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify({ runId: 'r' }), 'utf8');
  assert.throws(() => exportBundle(runDir), /analysis\/index\.json/);
});
