/**
 * verify-archive 契约测试（工单01 checklist ⑨ / spec §3 / 票19 增强）
 *
 * 验收接缝 = run 目录产物契约：直接构造 / 断言 `out/<runId>` 下的外部产物，不 mock 内部模块。
 * 票 19 增强后 verifyArchive 共 10 项检查（6 基础 + ref 可达 + params + degrade + 无 settled 键）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { verifyArchive } from '../src/verify/verify-archive';
import { generateRunId } from '../src/run-id';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpRoot(): string {
  return createTempDir('ac-verify-');
}

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  [k: string]: unknown;
}

function buildRunDir(opts: {
  rows?: Row[];
  manifest?: Record<string, unknown>;
  analysis?: unknown;
  omitAnalysis?: boolean;
  withBlobs?: boolean;
}): string {
  const runDir = path.join(tmpRoot(), generateRunId());
  fs.mkdirSync(path.join(runDir, 'raw'), { recursive: true });
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  const withBlobs = opts.withBlobs ?? true;
  const rows = opts.rows ?? [
    { v: 1, seq: 1, kind: 'meta.session', ts: 1, page: { url: 'https://x/login' }, runId: path.basename(runDir), targetUrl: 'https://x/login', startedAt: 1, tool: { capture: 'v0.1.0-ticket01' } },
    { v: 1, seq: 2, kind: 'snap.mark', ts: 2, page: { url: 'https://x/login' }, shot: { file: 'raw/blobs/shot/snap-00002-v.png' }, struct: { file: 'raw/blobs/struct/snap-00002.json' } },
    { v: 1, seq: 3, kind: 'action.click', ts: 3, page: { url: 'https://x/login' } },
    { v: 1, seq: 4, kind: 'meta.seal', ts: 4, reason: 'float-stop', count: 4 },
  ];
  fs.writeFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  if (withBlobs) {
    fs.mkdirSync(path.join(runDir, 'raw', 'blobs', 'shot'), { recursive: true });
    fs.mkdirSync(path.join(runDir, 'raw', 'blobs', 'struct'), { recursive: true });
    fs.writeFileSync(path.join(runDir, 'raw', 'blobs', 'shot', 'snap-00002-v.png'), 'PNG-BYTES', 'utf8');
    fs.writeFileSync(path.join(runDir, 'raw', 'blobs', 'struct', 'snap-00002.json'), '{"v":1}', 'utf8');
  }
  fs.writeFileSync(
    path.join(runDir, 'manifest.json'),
    JSON.stringify(
      opts.manifest ?? {
        runId: path.basename(runDir),
        startedAt: 1,
        targetUrl: 'https://x/login',
        tool: { capture: 'v0.1.0-ticket01' },
        capture: { status: 'sealed' },
        params: { snapshot: { maxNodes: 1200 }, schemaVersion: 'v1' },
        degrade: [],
      },
    ),
    'utf8',
  );
  if (!opts.omitAnalysis) {
    fs.writeFileSync(path.join(runDir, 'analysis', 'index.json'), JSON.stringify(opts.analysis ?? { overview: { events: 2 } }), 'utf8');
  }
  return runDir;
}

test('完整 run 目录：verifyArchive 十项全过、pass=true', () => {
  const runDir = buildRunDir({});
  const res = verifyArchive(runDir);
  assert.equal(res.pass, true, '完整目录应判 PASS');
  assert.equal(res.checks.length, 10, '应有 10 项检查（6 基础 + ref 可达 + params + degrade + 无 settled 键）');
  assert.ok(res.checks.every((c) => c.ok), '每项检查都应 ok：' + res.checks.map((c) => c.name + '=' + c.ok).join(','));
});

test('缺 analysis/index.json：目录结构检查失败 → pass=false', () => {
  const runDir = buildRunDir({ omitAnalysis: true });
  const res = verifyArchive(runDir);
  assert.equal(res.pass, false);
  const struct = res.checks.find((c) => c.name === '目录结构');
  assert.ok(struct && !struct.ok, '目录结构应判失败');
  assert.match(struct!.detail, /analysis\/index\.json/, '应指出缺失 analysis/index.json');
});

test('首行不是 meta.session：首行检查失败', () => {
  const rows: Row[] = [
    { v: 1, seq: 1, kind: 'action.click', ts: 1, page: { url: 'x' } },
    { v: 1, seq: 2, kind: 'meta.session', ts: 2 },
    { v: 1, seq: 3, kind: 'meta.seal', ts: 3, reason: 'x', count: 3 },
  ];
  const runDir = buildRunDir({ rows });
  const res = verifyArchive(runDir);
  const first = res.checks.find((c) => c.name.startsWith('首行'));
  assert.ok(first && !first.ok, '首行应为 meta.session 失败');
});

test('seq 非全局单调连续：seq 检查失败', () => {
  const rows: Row[] = [
    { v: 1, seq: 1, kind: 'meta.session', ts: 1, page: { url: 'x' }, runId: 'r', targetUrl: 'x', startedAt: 1, tool: {} },
    { v: 1, seq: 3, kind: 'action.click', ts: 2, page: { url: 'x' } }, // 跳号
    { v: 1, seq: 4, kind: 'meta.seal', ts: 3, reason: 'x', count: 3 },
  ];
  const runDir = buildRunDir({ rows });
  const res = verifyArchive(runDir);
  const seq = res.checks.find((c) => c.name.startsWith('seq'));
  assert.ok(seq && !seq.ok, 'seq 应判失败');
});

test('manifest 缺 capture.status：manifest 检查失败', () => {
  const runDir = buildRunDir({ manifest: { runId: 'r', startedAt: 1, targetUrl: 'x', tool: {}, params: { snapshot: {} }, degrade: [] } });
  const res = verifyArchive(runDir);
  const m = res.checks.find((c) => c.name.startsWith('manifest'));
  assert.ok(m && !m.ok, 'manifest 应判失败');
});

// ============================================================ 票02 加固：坏行 / 未封口必须 FAIL
test('票02 加固：撕裂尾行未隔离（存在无法解析的行）→ 全行可解析检查 FAIL，pass=false', () => {
  const runDir = buildRunDir({});
  fs.appendFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), '{"v":1,"seq":4,"kind":"action.cli', 'utf8');
  const res = verifyArchive(runDir);
  const bad = res.checks.find((c) => c.name === '全行可解析');
  assert.ok(bad && !bad.ok, '存在坏行必须判 FAIL（修复前此处静默跳过、仍报 PASS）');
  assert.match(bad!.detail, /无法解析/, 'detail 指明坏行');
  assert.equal(res.pass, false, '整体结论 = FAIL');
});

test('票02 加固：末行非 meta.seal（未封口）→ 末行检查 FAIL，pass=false', () => {
  const runDir = buildRunDir({
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: 1, page: { url: 'https://x/login' }, runId: 'r', targetUrl: 'https://x/login', startedAt: 1, tool: {} },
      { v: 1, seq: 2, kind: 'action.click', ts: 2, page: { url: 'https://x/login' } },
    ],
  });
  const res = verifyArchive(runDir);
  const last = res.checks.find((c) => c.name === '末行 meta.seal');
  assert.ok(last && !last.ok, '未封口必须判 FAIL（修复前无此检查，坏档可蒙混过关）');
  assert.equal(res.pass, false, '整体结论 = FAIL');
});

test('票02 加固：崩溃安全网补封口的 run 仍 PASS，并在 detail 点名「非采集进程原笔」', () => {
  const runDir = buildRunDir({
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: 1, page: { url: 'https://x/login' }, runId: 'r', targetUrl: 'https://x/login', startedAt: 1, tool: {} },
      { v: 1, seq: 2, kind: 'meta.seal', ts: 2, page: { url: '' }, reason: 'seal-repaired-crash', count: 2, repaired: true, note: '补写，非采集进程原笔（崩溃恢复）' },
    ],
  });
  const res = verifyArchive(runDir);
  const last = res.checks.find((c) => c.name === '末行 meta.seal');
  assert.ok(last && last.ok, '补封口的 run 末行仍是 meta.seal，应 PASS：' + last?.detail);
  assert.match(last!.detail, /崩溃安全网补写/, 'detail 如实点名补写来源');
  assert.equal(res.pass, true, '补封口的 run 整体 PASS');
});

// ============================================================ 票19 增强：ref 可达 / params / degrade[] / 无 settled 键 / --out
test('票19 增强（P1#3）：analysis/ 产物出现 "settled" 键 → 负断言 FAIL', () => {
  const runDir = buildRunDir({});
  fs.writeFileSync(path.join(runDir, 'analysis', 'index.json'), JSON.stringify({ overview: { events: 2 }, settled: true }), 'utf8');
  const res = verifyArchive(runDir);
  const c = res.checks.find((x) => x.name === 'B 类产物无 settled 键');
  assert.ok(c && !c.ok, '产物含 settled 键必须判 FAIL（采集态混入产物回归）');
  assert.equal(res.pass, false);
});

test('票19 增强：struct blob 文件缺失 → ref 可达检查 FAIL（真实 FAIL 路径）', () => {
  const runDir = buildRunDir({});
  fs.rmSync(path.join(runDir, 'raw', 'blobs', 'struct', 'snap-00002.json'));
  const res = verifyArchive(runDir);
  const ref = res.checks.find((c) => c.name.startsWith('ref'));
  assert.ok(ref && !ref.ok, 'struct ref 断链必须判 FAIL：' + ref?.detail);
  assert.match(ref!.detail, /struct:/, 'detail 指出断链介质与文件');
  assert.equal(res.pass, false);
});

test('票19 增强：shot blob 文件缺失 → ref 可达检查 FAIL', () => {
  const runDir = buildRunDir({});
  fs.rmSync(path.join(runDir, 'raw', 'blobs', 'shot', 'snap-00002-v.png'));
  const res = verifyArchive(runDir);
  const ref = res.checks.find((c) => c.name.startsWith('ref'));
  assert.ok(ref && !ref.ok, 'shot ref 断链必须判 FAIL');
});

test('票19 增强：net.body ref 断链 → ref 可达检查 FAIL', () => {
  const rows: Row[] = [
    { v: 1, seq: 1, kind: 'meta.session', ts: 1, page: { url: 'x' }, runId: 'r', targetUrl: 'x', startedAt: 1, tool: {} },
    { v: 1, seq: 2, kind: 'net.body', ts: 2, page: { url: 'x' }, ref: { file: 'raw/blobs/body/body-00002.json' } },
    { v: 1, seq: 3, kind: 'meta.seal', ts: 3, reason: 'x', count: 3 },
  ];
  // withBlobs=false：不创建 body 文件 → 断链
  const runDir = buildRunDir({ rows, withBlobs: false });
  const res = verifyArchive(runDir);
  const ref = res.checks.find((c) => c.name.startsWith('ref'));
  assert.ok(ref && !ref.ok, 'net.body ref 断链必须判 FAIL');
});

test('票19 增强：manifest 缺 params → manifest.params 检查 FAIL', () => {
  const runDir = buildRunDir({ manifest: { runId: 'r', startedAt: 1, targetUrl: 'x', tool: {}, capture: { status: 'sealed' }, degrade: [] } });
  const res = verifyArchive(runDir);
  const p = res.checks.find((c) => c.name === 'manifest.params 存在');
  assert.ok(p && !p.ok, 'manifest.params 缺失必须判 FAIL');
});

test('票19 增强：manifest 缺 degrade[] → manifest.degrade[] 检查 FAIL', () => {
  const runDir = buildRunDir({ manifest: { runId: 'r', startedAt: 1, targetUrl: 'x', tool: {}, capture: { status: 'sealed' }, params: { snapshot: {} } } });
  const res = verifyArchive(runDir);
  const d = res.checks.find((c) => c.name === 'manifest.degrade[] 存在');
  assert.ok(d && !d.ok, 'manifest.degrade 缺失必须判 FAIL');
});

test('票19 增强（P1#1）：--out 把事实汇总写到指定路径，不再静默忽略', () => {
  const runDir = buildRunDir({});
  const outFile = path.join(runDir, 'my-verify-archive.json');
  const cli = path.join(process.cwd(), 'dist', 'src', 'verify', 'verify-archive.js');
  const { execFileSync } = require('node:child_process');
  execFileSync(process.execPath, [cli, runDir, '--out', outFile], { stdio: 'pipe' });
  assert.ok(fs.existsSync(outFile), '--out 指定的文件必须被写出（修复前此参数被静默忽略）');
  const summary = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  assert.equal(summary.runId, path.basename(runDir), '汇总含 runId');
  assert.equal(summary.pass, true, '完整 run 汇总应为 PASS');
  assert.equal(summary.checks.length, 10, '汇总含全部 10 项检查');
});
