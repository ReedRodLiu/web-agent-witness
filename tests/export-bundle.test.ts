/**
 * export-bundle 契约测试（工单01 checklist ⑥ / spec §4 / ADR-0003 证据包自包含）
 *
 * 验收接缝 = run 目录产物契约：直接构造 / 断言 `bundle/` 外发包目录产物，不 mock 内部模块。
 * 重点：① 外发包自包含（manifest + analysis/ 副本）；② 进包文字不含宿主绝对路径。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { exportBundle } from '../src/export/export-bundle';
import { repoRoot } from '../src/paths';
import { generateRunId } from '../src/run-id';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpRoot(): string {
  return createTempDir('ac-export-');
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

// ---- 票 18 新增验收契约 ----

test('verify-report.json 诚实占位：status=not-produced 且 reservedFor 票 19', () => {
  const runDir = buildRunDir();
  const res = exportBundle(runDir);
  const stubPath = path.join(res.bundleDir, 'verify-report.json');
  assert.ok(fs.existsSync(stubPath), 'bundle 须含 verify-report.json 占位（四件套之一）');
  const stub = JSON.parse(fs.readFileSync(stubPath, 'utf8'));
  assert.strictEqual(stub.status, 'not-produced', '不得伪造核验报告');
  assert.strictEqual(stub.reservedFor, 'ticket-19-verify-v1', '明确归属票 19 产出');
});

test('manifest.export 回写体积/降级/洁净/耗时字段', () => {
  const runDir = buildRunDir();
  exportBundle(runDir);
  const m = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8'));
  const ex = m.export as Record<string, unknown>;
  assert.ok(typeof ex.bundleBytes === 'number', 'export.bundleBytes 应为数字');
  assert.ok(typeof ex.zipBytes === 'number', 'export.zipBytes 应为数字');
  assert.ok(typeof ex.zipEntryCount === 'number', 'export.zipEntryCount 应为数字');
  assert.ok(ex.cleanliness && (ex.cleanliness as Record<string, unknown>).passed === true, '洁净扫描应 passed=true');
  assert.ok(ex.timingsMs && (ex.timingsMs as Record<string, unknown>).zip !== undefined, 'timingsMs 应含 zip 耗时');
});

test('降级 run 照常出包并如实标记 degraded', () => {
  const runDir = buildRunDir();
  // 模拟中途崩过/被强杀：analysis/index.json 标记 degraded
  fs.writeFileSync(
    path.join(runDir, 'analysis', 'index.json'),
    JSON.stringify({ overview: { events: 1, degraded: true } }),
    'utf8',
  );
  const res = exportBundle(runDir);
  assert.strictEqual(res.degraded, true, '应如实读出降级标记');
  assert.ok(fs.existsSync(path.join(res.bundleDir, 'manifest.json')), '降级 run 仍应产出 bundle');
  const m = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8'));
  assert.strictEqual((m.export as Record<string, unknown>).degraded, true, 'manifest.export.degraded 应= true');
});

test('全局洁净扫描：干净 bundle 命中 0', () => {
  const runDir = buildRunDir();
  const res = exportBundle(runDir);
  assert.strictEqual(res.scan.total, 0, '干净 bundle 不应有泄漏命中');
  assert.strictEqual(res.scan.hostAbsolutePath, 0);
  assert.strictEqual(res.scan.rawPathLiteral, 0);
});

test('三重保险反向用例①：analysis 内已知根被清洗（不进包）', () => {
  const runDir = buildRunDir();
  // 注入仓库根绝对路径到 analysis 文本文件中（模拟遗留绝对路径）
  fs.writeFileSync(
    path.join(runDir, 'analysis', 'note.md'),
    '缓存位置在 ' + repoRoot() + '/cache 与 ' + path.join(repoRoot(), 'tmp') + '。',
    'utf8',
  );
  const res = exportBundle(runDir);
  const bundled = fs.readFileSync(path.join(res.bundleDir, 'analysis', 'note.md'), 'utf8');
  assert.ok(!bundled.includes(repoRoot()), 'bundle 内 note.md 不应再含仓库根绝对路径');
  assert.strictEqual(res.scan.total, 0, '清洗后全局扫描应 0 命中');
});

test('三重保险反向用例②：未知宿主绝对路径被全局扫描捕获（不阻断出包）', () => {
  const runDir = buildRunDir();
  // 注入一个非已知根的宿主绝对路径（清洗逻辑无法剔除，应由扫描层发现）
  fs.writeFileSync(
    path.join(runDir, 'analysis', 'note.md'),
    '用户目录遗留在 C:\\Users\\victim\\secret 处。',
    'utf8',
  );
  const res = exportBundle(runDir);
  // 出包照常完成（scan 不阻断），但如实捕获命中
  assert.ok(fs.existsSync(res.zipPath), '含泄漏的包仍应照常生成');
  assert.ok(res.scan.hostAbsolutePath >= 1, '全局扫描应捕获未知宿主绝对路径');
  assert.ok(res.scan.samples.length > 0, '应提供命中样本供中文告警');
});

test('出包确定性：同 run 两次产出的 bundle.zip 字节一致', () => {
  const runDir = buildRunDir();
  const r1 = exportBundle(runDir);
  const bytes1 = fs.readFileSync(r1.zipPath);
  // 重新出包（exportBundle 会先 rm 旧的 bundle 再重建）
  const r2 = exportBundle(runDir);
  const bytes2 = fs.readFileSync(r2.zipPath);
  assert.deepStrictEqual(bytes1, bytes2, '同 run 两次出包 zip 字节应一致（确定性 transport）');
});
