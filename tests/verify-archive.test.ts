/**
 * verify-archive 契约测试（工单01 checklist ⑨ / spec §3）
 *
 * 验收接缝 = run 目录产物契约：直接构造 / 断言 `out/<runId>` 下的外部产物，不 mock 内部模块。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { verifyArchive } from '../src/verify/verify-archive';
import { generateRunId } from '../src/run-id';

function tmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ac-verify-'));
}

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  [k: string]: unknown;
}

function buildRunDir(opts: { rows?: Row[]; manifest?: Record<string, unknown>; analysis?: unknown; omitAnalysis?: boolean }): string {
  const runDir = path.join(tmpRoot(), generateRunId());
  fs.mkdirSync(path.join(runDir, 'raw'), { recursive: true });
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  const rows = opts.rows ?? [
    { v: 1, seq: 1, kind: 'meta.session', ts: 1, page: { url: 'https://x/login' }, runId: path.basename(runDir), targetUrl: 'https://x/login', startedAt: 1, tool: { capture: 'v0.1.0-ticket01' } },
    { v: 1, seq: 2, kind: 'action.click', ts: 2, page: { url: 'https://x/login' } },
    { v: 1, seq: 3, kind: 'meta.seal', ts: 3, reason: 'float-stop', count: 3 },
  ];
  fs.writeFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  fs.writeFileSync(
    path.join(runDir, 'manifest.json'),
    JSON.stringify(opts.manifest ?? { runId: path.basename(runDir), startedAt: 1, targetUrl: 'https://x/login', tool: { capture: 'v0.1.0-ticket01' }, capture: { status: 'sealed' } }),
    'utf8',
  );
  if (!opts.omitAnalysis) {
    fs.writeFileSync(path.join(runDir, 'analysis', 'index.json'), JSON.stringify(opts.analysis ?? { overview: { events: 2 } }), 'utf8');
  }
  return runDir;
}

test('完整 run 目录：verifyArchive 六项全过、pass=true', () => {
  const runDir = buildRunDir({});
  const res = verifyArchive(runDir);
  assert.equal(res.pass, true, '完整目录应判 PASS');
  assert.equal(res.checks.length, 6, '应有 6 项检查');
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
  const runDir = buildRunDir({ manifest: { runId: 'r', startedAt: 1, targetUrl: 'x', tool: {} } });
  const res = verifyArchive(runDir);
  const m = res.checks.find((c) => c.name.startsWith('manifest'));
  assert.ok(m && !m.ok, 'manifest 应判失败');
});

// ============================================================ 票02 加固：坏行 / 未封口必须 FAIL
test('票02 加固：撕裂尾行未隔离（存在无法解析的行）→ 全行可解析检查 FAIL，pass=false', () => {
  const runDir = buildRunDir({});
  // 在时间线末尾追加一条被强杀打断的半截行（无换行、JSON 未闭合）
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
