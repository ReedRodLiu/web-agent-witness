/**
 * crash-safety.test.ts — 票 02《统一时间线与崩溃安全网》验收断言（接缝 = run 目录产物契约）
 *
 * 每条正向断言都配有「真实可 FAIL 路径 + 反向 fixture」：反向用例构造缺陷，断言对应校验器返回 false /
 * 抛错，证明校验不是恒真（spec Testing Decisions：禁止 N/A 逃逸、禁止恒真项）。
 *
 * 覆盖 checklist ①–⑧ 与 ⑩；⑨ A10 硬化中「现在可做的部分」（全行可解析 / 撕裂尾行隔离 / 启动补封口 /
 * analysis 非空档）在此确定性闭环内复现；「快照与结构文件在中后段已存在」子条件依赖票 05/06，已在
 * 报告中如实标注待复核（坑 1）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import {
  TimelineWriter,
  TimelineRow,
  readTimelineRows,
  readTimelineRowsWithBad,
  listTimelineShards,
  isRunSealed,
  ClockSample,
  ROLL_THRESHOLD_BYTES_DEFAULT,
} from '../src/timeline/writer';
import { repairRun, scanAndRepairAll, writeLock } from '../src/timeline/repair';
import { runOrganize } from '../src/organize/organize-cli';
import { generateRunId } from '../src/run-id';
import { createManifest, readManifest } from '../src/manifest';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpRunDir(): string {
  return path.join(createTempDir('ac-crash-'), generateRunId());
}

function validRow(seq: number, kind = 'action.click'): string {
  return JSON.stringify({ v: 1, seq, kind, ts: 1000 + seq, recv: 1000 + seq, page: { url: 'https://example.biz/x' } }) + '\n';
}

// ---- 校验器（模拟 verify 层逻辑，断言其具备真实 FAIL 路径）----
function seqContinuous(rows: Array<Record<string, unknown>>): boolean {
  return rows.length > 0 && rows.every((r, i) => typeof r.seq === 'number' && r.seq === i + 1);
}
function envelopeOk(row: Record<string, unknown>): boolean {
  return (
    row.v === 1 &&
    typeof row.seq === 'number' &&
    typeof row.kind === 'string' &&
    typeof row.ts === 'number' && // ts 必须是裸数字（非对象）
    typeof row.recv === 'number' &&
    !!row.page && typeof (row.page as Record<string, unknown>).url === 'string'
  );
}
function tsIsBareNumber(row: Record<string, unknown>): boolean {
  return typeof row.ts === 'number' && row.ts !== null && typeof row.ts !== 'object';
}
function noMbRows(rawDir: string, maxBytes = 1024 * 1024): boolean {
  for (const shard of listTimelineShards(rawDir)) {
    const lines = fs.readFileSync(shard, 'utf8').split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      if (Buffer.byteLength(line, 'utf8') > maxBytes) return false;
    }
  }
  return true;
}
function clockCalibrationPresent(runDir: string): boolean {
  const session = readTimelineRows(path.join(runDir, 'raw')).find((r) => r.kind === 'meta.session');
  const clockFile = path.join(runDir, 'raw', 'meta', 'clock.json');
  return !!session?.clock || fs.existsSync(clockFile);
}
function tornTailIsolated(runDir: string): boolean {
  const integrityFile = path.join(runDir, 'raw', 'meta', 'integrity.json');
  if (!fs.existsSync(integrityFile)) return false;
  const integ = JSON.parse(fs.readFileSync(integrityFile, 'utf8'));
  if (!integ.tornTail) return false;
  const binAbs = path.join(runDir, 'raw', integ.tornTail.fileRel);
  return fs.existsSync(binAbs) && integ.badJsonRows === 0;
}
function lastSealRepaired(runDir: string): boolean {
  const rows = readTimelineRows(path.join(runDir, 'raw'));
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].kind === 'meta.seal') return rows[i].reason === 'seal-repaired-crash' && rows[i].repaired === true;
    if (rows[i].kind) return false;
  }
  return false;
}

// ============================================================ ① 滚动分片 + seq 跨片连续
test('① 滚动分片：超阈值滚动续号，seq 跨片连续不重置（冻结值 128MB，阈值可注入）', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  // 注入极小阈值触发滚动（冻结默认值 128MB 不变，仅测试注入）
  assert.equal(ROLL_THRESHOLD_BYTES_DEFAULT, 128 * 1024 * 1024, '冻结阈值 128MB 未被擅自改动');
  const writer = new TimelineWriter(rawDir, { maxFileBytes: 300 });
  const N = 60;
  for (let i = 1; i <= N; i++) {
    writer.write({ kind: 'action.click', ts: 1000 + i, page: { url: 'https://x/' + i }, target: { name: 'b' + i } });
  }
  const shards = writer.shardFiles;
  assert.ok(shards.length > 1, '应触发多分片，实际 ' + shards.length);
  const rows = readTimelineRows(rawDir) as TimelineRow[];
  assert.equal(rows.length, N, '总行数');
  assert.ok(seqContinuous(rows), 'seq 必须自 1 连续至 N 跨片不重置');
  assert.equal(rows[rows.length - 1].seq, N, '末行 seq == N（跨片连续）');
});

test('① 反向：seq 跳号的 run 必须被判失败（校验器非恒真）', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(
    path.join(rawDir, 'timeline-000001.ndjson'),
    [validRow(1), validRow(3), validRow(4)].join(''), // 跳号 2
  );
  const rows = readTimelineRows(rawDir);
  assert.equal(seqContinuous(rows), false, 'seq 跳号应判失败');
});

// ============================================================ ② 大负载 blobs 外置，行内只 ref
test('② 大负载外置 blobs/，行内只留 ref（file/sha256/size），时间线不出现 MB 级行', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  const writer = new TimelineWriter(rawDir);
  const big = 'x'.repeat(2 * 1024 * 1024); // 2MB
  const ref = writer.writeBlob(big, { prefix: 'body', ext: 'json' });
  assert.equal(ref.size, big.length);
  assert.ok(ref.file.startsWith('blobs/'), 'ref.file 相对 raw/ 以 blobs/ 开头');
  assert.equal(ref.sha256.length, 64);
  // 行内只放 ref，不放 2MB 原文
  writer.write({ kind: 'net.body', ts: 1, page: { url: 'https://x' }, ref });
  const row = readTimelineRows(rawDir).find((r) => r.kind === 'net.body')!;
  assert.ok(row.ref && (row.ref as Record<string, unknown>).file === ref.file, '行内 ref 指向 blobs');
  assert.ok(!('body' in row), '行内不得内联大负载');
  assert.ok(noMbRows(rawDir), '时间线任一行的字节数不得超过 1MB');
});

test('② 反向：内联 2MB 负载的行必须被判「出现 MB 级行」失败', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  const big = 'x'.repeat(2 * 1024 * 1024);
  const line = JSON.stringify({ v: 1, seq: 1, kind: 'net.body', ts: 1, recv: 1, page: { url: 'x' }, body: big });
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), line + '\n');
  assert.equal(noMbRows(rawDir), false, '内联 2MB 应判失败');
});

// ============================================================ ③ 信封齐备 + ts 裸数字 + 原始刻度平铺
test('③ 信封 v/seq/kind/ts/recv/page 齐备；ts 裸 epoch 毫秒；tCDP/tPerf 平铺不塞进 ts', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  const writer = new TimelineWriter(rawDir);
  const row = writer.write({
    kind: 'net.request',
    ts: 1788416124100,
    page: { url: 'https://x', title: 't' },
    tCDP: { mono: 1234567.89, wall: 1788416124.1 },
    tPerf: 1234567.8,
  })!;
  assert.ok(envelopeOk(row as Record<string, unknown>), '信封齐备');
  assert.ok(tsIsBareNumber(row as Record<string, unknown>), 'ts 是裸数字');
  assert.ok((row as Record<string, unknown>).tCDP && (row as Record<string, unknown>).tPerf, '原始刻度 tCDP/tPerf 平铺独立字段');
  assert.equal(typeof (row as Record<string, unknown>).ts, 'number');
});

test('③ 反向：ts 为对象 {epochMs} 而非裸数字必须被判失败（违反 F3/F6）', () => {
  const bad = { v: 1, seq: 1, kind: 'net.request', ts: { epochMs: 1788416124100 }, recv: 1, page: { url: 'x' } };
  assert.equal(tsIsBareNumber(bad), false, 'ts 为对象应判失败');
  assert.equal(envelopeOk(bad), false, '信封校验应失败');
});

test('③ 首行必须是 meta.session 且 seq=1（F2 冻结）——启动窗口内的 page-open/nav 不得抢在它前面', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  const writer = new TimelineWriter(rawDir);
  // 模拟 capture-child 的启动顺序：先缓冲 page-open/nav，再写 meta.session，最后按序补写。
  const buffered = [
    { kind: 'action.page-open', ts: 1000, page: { url: 'https://x' } },
    { kind: 'action.nav', ts: 1001, page: { url: 'https://x' } },
  ];
  writer.write({ kind: 'meta.session', ts: 999, page: { url: 'https://x' }, runId: 'r', targetUrl: 'https://x', startedAt: 999, tool: {} });
  for (const r of buffered) writer.write(r);

  const rows = readTimelineRows(rawDir);
  assert.equal(rows[0].kind, 'meta.session', '首行必须是 meta.session');
  assert.equal(rows[0].seq, 1, '首行 seq 必须为 1');
  assert.ok(seqContinuous(rows), 'seq 仍自 1 连续');
  assert.deepEqual(rows.map((r) => r.kind), ['meta.session', 'action.page-open', 'action.nav'], '缓冲行按到达顺序补写');
});

test('③ 反向：首行为 action.page-open 的 run 必须被判失败（首行契约非恒真）', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  // 缺陷：启动窗口内的操作行抢在 meta.session 之前落盘
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), validRow(1, 'action.page-open') + validRow(2, 'meta.session'));
  const rows = readTimelineRows(rawDir);
  assert.equal(rows[0].kind === 'meta.session', false, '首行非 meta.session 应判失败');
});

// ============================================================ ④ 时钟校准：meta.session 内嵌 + clock.json
test('④ 页面 timeOrigin 校准：meta.session 内嵌精简快照 + raw/meta/clock.json 落盘', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  const writer = new TimelineWriter(rawDir);
  const sample: ClockSample = {
    pageId: 'https://example.biz/login',
    timeOrigin: 1788416000000,
    syncedAt: 1788416000500,
    nodeNow: 1788416000503,
    perfNow: 500,
    offsetSamples: [3],
  };
  writer.addClockSample(sample);
  writer.write({
    kind: 'meta.session',
    ts: 1788416000000,
    page: { url: 'https://example.biz/login' },
    runId: path.basename(runDir),
    targetUrl: 'https://example.biz/login',
    startedAt: 1788416000000,
    clock: { timeOrigin: 1788416000000, syncedAt: 1788416000500, nodeNow: 1788416000503, perfNow: 500 },
  });
  const session = readTimelineRows(rawDir).find((r) => r.kind === 'meta.session')!;
  assert.ok(session.clock, 'meta.session 内嵌精简校准快照');
  assert.ok(fs.existsSync(path.join(rawDir, 'meta', 'clock.json')), 'clock.json 落盘');
  const clock = JSON.parse(fs.readFileSync(path.join(rawDir, 'meta', 'clock.json'), 'utf8'));
  assert.equal(clock.pages.length, 1, 'clock.json 含 1 条 page 样本');
  assert.ok(clockCalibrationPresent(runDir), '校准可被校验器识别');
});

test('④ 反向：meta.session 无 clock 且 clock.json 缺失必须被判失败', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(
    path.join(rawDir, 'timeline-000001.ndjson'),
    validRow(1, 'meta.session').replace('"kind":"meta.session"', '"kind":"meta.session","runId":"r"'),
  );
  assert.equal(clockCalibrationPresent(runDir), false, '无校准信息应判失败');
});

// ============================================================ ⑤ 禁止 recv 替代精确时钟
test('⑤ 纪律：writer 强制 ts 为必填数字，缺 ts（只用 recv）的行被拒绝——recv 不得替代事件时钟', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  const writer = new TimelineWriter(rawDir);
  const rejected = writer.write({ kind: 'net.request', page: { url: 'x' }, recv: Date.now() } as never); // 无 ts
  assert.equal(rejected, null, '缺 ts 的行被拒（recv 不能替代 ts）');
});

test('⑤ 反向：构造「只有 recv、无 ts」的关联判据必须失败', () => {
  const ev = { v: 1, seq: 1, kind: 'net.request', recv: 1788416124101, page: { url: 'x' } };
  assert.equal(tsIsBareNumber(ev), false, '用 recv 当时钟应判失败');
});

// ============================================================ ⑥ 撕裂尾行隔离 + badJsonRows=0
test('⑥ 强杀后：完整行全部可解析（badJsonRows=0），撕裂尾行原样隔离至独立字节文件', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  // 模拟崩溃：4 条完整行 + 第 5 行写到一半被强杀（无换行、截断）
  const partial = '{"v":1,"seq":5,"kind":"action.cli'; // 撕裂尾行
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), validRow(1) + validRow(2) + validRow(3) + validRow(4) + partial);

  // 反向前：修复前应能检出坏行（FAIL 路径存在）
  const before = readTimelineRowsWithBad(rawDir);
  assert.ok(before.badJsonRows > 0, '修复前撕裂尾行应被判为坏行（FAIL 路径）');
  assert.equal(before.rows.length, 4, '仅 4 条完整行可解析');

  const report = repairRun(runDir, { now: 1788417000000 });
  assert.equal(report.badJsonRows, 0, '修复后完整行全部可解析');
  assert.ok(report.tornTail, '应记录撕裂尾行');
  const binAbs = path.join(rawDir, report.tornTail!.fileRel);
  assert.ok(fs.existsSync(binAbs), '撕裂尾行字节文件存在');
  const binBytes = fs.readFileSync(binAbs);
  assert.equal(binBytes.length, Buffer.byteLength(partial, 'utf8'), '字节零丢失，长度一致');
  assert.equal(binBytes.toString('utf8'), partial, '内容原样保留');
  // 原分片已截断，不再含部分行
  const afterText = fs.readFileSync(path.join(rawDir, 'timeline-000001.ndjson'), 'utf8');
  assert.ok(!afterText.includes(partial), '原分片不再含撕裂尾行');
  assert.ok(tornTailIsolated(runDir), 'integrity 如实标注撕裂尾行隔离');
});

test('⑥ 反向：撕裂尾行未被隔离（无 integrity / bin）必须判失败', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), validRow(1) + '{"v":1,"seq":2,"kind":"action.cli');
  assert.equal(tornTailIsolated(runDir), false, '未隔离应判失败');
});

// ============================================================ ⑦ 启动补封口 + manifest 纠正 + 不矛盾
test('⑦ 补写 reason=seal-repaired-crash 且标注「非采集进程原笔」；manifest 纠正不与降级矛盾', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, {
    startedAt: 1788416000000,
    targetUrl: 'https://x',
    tool: { capture: 'v0.1.0-ticket01' },
    capture: { status: 'running', mode: 'human' }, // 崩溃残留：仍 running
  });
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), validRow(1) + validRow(2) + validRow(3));

  const report = repairRun(runDir, { now: 1788417000000 });
  assert.equal(report.repairedSeal, true, '应补写 seal');
  assert.ok(lastSealRepaired(runDir), '末行 seal reason=seal-repaired-crash 且 repaired=true');

  const m = readManifest(runDir)!;
  assert.equal((m.capture as Record<string, unknown>).status, 'crash-recovered', 'capture.status 纠正为 crash-recovered（21 定案口径，不与正常封存混淆）');
  assert.equal((m.capture as Record<string, unknown>).sealReason, 'seal-repaired-crash', 'sealReason 纠正');
  assert.equal((m.capture as Record<string, unknown>).sealRepaired, true, '标注 sealRepaired');
  const codes = ((m.degrade as Array<Record<string, unknown>>) ?? []).map((d) => d.code);
  assert.ok(codes.includes('session.seal-repaired'), 'degrade[] 记录 session.seal-repaired（透明、不矛盾）');
  // 不含宿主绝对路径
  assert.ok(!JSON.stringify(m).includes(path.resolve(runDir)), 'manifest 不含宿主绝对路径');
});

test('⑦ 反向/幂等：已正常封口的 run 不得二次补写「repaired」seal', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(
    path.join(rawDir, 'timeline-000001.ndjson'),
    validRow(1) + validRow(2) + JSON.stringify({ v: 1, seq: 3, kind: 'meta.seal', ts: 1, recv: 1, page: { url: '' }, reason: 'float-stop', count: 3 }) + '\n',
  );
  createManifest(runDir, { capture: { status: 'sealed', sealReason: 'float-stop' } });

  const r1 = repairRun(runDir, { now: 1 });
  assert.equal(r1.repairedSeal, false, '已封口不应补写 repaired seal');
  // 二次调用仍幂等
  const r2 = repairRun(runDir, { now: 2 });
  assert.equal(r2.repairedSeal, false);
  const rows = readTimelineRows(rawDir);
  const seals = rows.filter((r) => r.kind === 'meta.seal');
  assert.equal(seals.length, 1, 'seal 行唯一，不重复补写');
  assert.equal(seals[0].reason, 'float-stop', '保留原始 seal reason');
  const m = readManifest(runDir)!;
  const codes = ((m.degrade as Array<Record<string, unknown>>) ?? []).map((d) => d.code);
  assert.ok(!codes.includes('session.seal-repaired'), '正常 run 不记 seal-repaired degrade');
  assert.equal((m.capture as Record<string, unknown>).sealReason, 'float-stop', '正常 run 的 sealReason 不得被补封口 reason 覆盖');
  assert.equal((m.capture as Record<string, unknown>).status, 'sealed', '正常 run 的 capture.status 保持不变');
});

test('⑦ 反向：健康 run 经 repairRun 后 manifest 被改写必须判 FAIL（守住「不碰别人写的封口字段」）', () => {
  // 校验器：健康 run 的原笔封口信息必须逐字段保留（真实可 FAIL 路径）
  const healthyCaptureFieldsPreserved = (dir: string, expectReason: string): boolean => {
    const m = readManifest(dir);
    const c = (m?.capture ?? {}) as Record<string, unknown>;
    return c.sealReason === expectReason && c.sealedAt === 1788416000000 && c.sealRepaired === undefined;
  };

  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(
    path.join(rawDir, 'timeline-000001.ndjson'),
    validRow(1) + JSON.stringify({ v: 1, seq: 2, kind: 'meta.seal', ts: 1, recv: 1, page: { url: '' }, reason: 'context-close', count: 2 }) + '\n',
  );
  createManifest(runDir, { capture: { status: 'sealed', sealReason: 'context-close', sealedAt: 1788416000000 } });
  repairRun(runDir, { now: 1788417000000 });
  assert.equal(healthyCaptureFieldsPreserved(runDir, 'context-close'), true, '正常 run 的 capture 段必须原样保留');

  // 反向 fixture：构造「补封口 reason 覆盖了原笔 reason」的缺陷 manifest → 校验器必须判 FAIL
  const defectDir = tmpRunDir();
  fs.mkdirSync(defectDir, { recursive: true });
  createManifest(defectDir, { capture: { status: 'sealed', sealReason: 'seal-repaired-crash', sealRepaired: false } });
  assert.equal(healthyCaptureFieldsPreserved(defectDir, 'context-close'), false, '缺陷 manifest 应判 FAIL');
});

test('⑦ 补写 seal 的 count 与总行数自洽；integrity.json 不携带宿主绝对路径', () => {
  // 校验器：末行 seal.count（含自身）必须等于落盘总行数；seal 必须标注「非采集进程原笔」
  const sealSelfConsistent = (rawDir: string): boolean => {
    const rows = readTimelineRows(rawDir);
    const last = rows[rows.length - 1];
    return (
      rows.length > 0 &&
      last.kind === 'meta.seal' &&
      last.count === rows.length &&
      last.repaired === true &&
      typeof last.note === 'string' &&
      String(last.note).includes('非采集进程原笔')
    );
  };

  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), validRow(1) + validRow(2) + validRow(3) + '{"v":1,"seq":4,"kind":"action.cli');
  repairRun(runDir, { now: 1788417000000 });
  assert.equal(sealSelfConsistent(rawDir), true, '补写 seal 的 count/标注必须自洽');

  const integText = fs.readFileSync(path.join(rawDir, 'meta', 'integrity.json'), 'utf8');
  const integ = JSON.parse(integText);
  assert.equal(integ.badJsonRows, 0);
  assert.ok(integ.tornTail && typeof integ.tornTail.fileRel === 'string', 'integrity 记撕裂尾行相对路径');
  assert.ok(!integ.tornTail.fileRel.includes(':\\') && !integ.tornTail.fileRel.includes(':/'), '撕裂尾行用相对 raw/ 的路径');
  // 反斜杠/盘符不得出现（integrity 会被复制进外发包）
  assert.ok(!integText.includes(path.resolve(runDir)), 'integrity.json 不含宿主绝对路径');
  assert.ok(!/[A-Za-z]:[\\/]/.test(integText), 'integrity.json 不含 Windows 盘符路径');

  // 时间线内留痕：meta.integrity 行（21 定案），且必须在补写 seal 之前（seal = 末行契约）
  const rowsWithInteg = readTimelineRows(rawDir);
  const integRow = rowsWithInteg.find((r) => r.kind === 'meta.integrity');
  assert.ok(integRow, '时间线内应有 meta.integrity 留痕行（只读 timeline 也能看到尾行被截断）');
  assert.equal(integRow!.issue, 'torn-tail-line');
  assert.equal(integRow!.quarantine, integ.tornTail.fileRel, 'meta.integrity 指向同一隔离文件（相对 raw/ 路径）');
  assert.equal(integRow!.tornBytes, integ.tornTail.bytes);
  assert.ok(!String(integRow!.quarantine).includes(':\\'), 'meta.integrity.quarantine 不得是宿主绝对路径');
  assert.equal(rowsWithInteg[rowsWithInteg.length - 1].kind, 'meta.seal', 'meta.integrity 之后才是 seal（seal = 末行）');
  assert.ok(seqContinuous(rowsWithInteg), '补写两行后 seq 仍自 1 连续');

  // 反向 fixture：count 与总行数不符的 seal → 校验器必须判 FAIL
  const defectDir = tmpRunDir();
  const defectRaw = path.join(defectDir, 'raw');
  fs.mkdirSync(defectRaw, { recursive: true });
  fs.writeFileSync(
    path.join(defectRaw, 'timeline-000001.ndjson'),
    validRow(1) +
      JSON.stringify({ v: 1, seq: 2, kind: 'meta.seal', ts: 1, recv: 1, page: { url: '' }, reason: 'seal-repaired-crash', count: 99, repaired: true, note: '补写，非采集进程原笔' }) +
      '\n',
  );
  assert.equal(sealSelfConsistent(defectRaw), false, 'count 不自洽应判 FAIL');
});

// ============================================================ ⑦b 启动扫描（编排进程第三道网的入口）
test('⑦b 启动扫描：只对「本工具中断」的未封口 run 补封口；不碰未监管历史 run / 活锁中的 run', () => {
  const hashFile = (p: string) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  const outRoot = createTempDir('ac-scan-');

  // (a) 本工具中断的 run：manifest capture.status=running（采集启动即写）+ 撕裂尾行
  const crashed = path.join(outRoot, generateRunId());
  fs.mkdirSync(path.join(crashed, 'raw'), { recursive: true });
  createManifest(crashed, { capture: { status: 'running', mode: 'human' } });
  fs.writeFileSync(path.join(crashed, 'raw', 'timeline-000001.ndjson'), validRow(1) + validRow(2) + '{"v":1,"seq":3,"kind":"action.cli');

  // (b) 未监管的遗留 run：legacy timeline.ndjson、manifest 无 capture 段 → 不得被改写
  const legacy = path.join(outRoot, 'run-legacy-' + Date.now());
  fs.mkdirSync(path.join(legacy, 'raw'), { recursive: true });
  createManifest(legacy, { startedAt: 1 });
  const legacyTimeline = path.join(legacy, 'raw', 'timeline.ndjson');
  fs.writeFileSync(legacyTimeline, validRow(1) + validRow(2) + '{"v":1,"seq":3,"kind":"act');
  const legacyTimelineBefore = hashFile(legacyTimeline);
  const legacyManifestBefore = hashFile(path.join(legacy, 'manifest.json'));

  // (c) 活锁中的 run（锁内 pid = 当前测试进程，确定存活）→ 不得被改写
  const live = path.join(outRoot, generateRunId());
  fs.mkdirSync(path.join(live, 'raw'), { recursive: true });
  createManifest(live, { capture: { status: 'running' } });
  fs.writeFileSync(path.join(live, 'raw', 'timeline-000001.ndjson'), validRow(1));
  writeLock(live);

  const repaired = scanAndRepairAll(outRoot);
  assert.deepEqual(repaired.map((r) => r.runId), [path.basename(crashed)], '只补封口被本工具中断的 run');

  const crashedRows = readTimelineRows(path.join(crashed, 'raw'));
  assert.equal(crashedRows[crashedRows.length - 1].kind, 'meta.seal', '被中断 run 已补封口');
  assert.equal(crashedRows[crashedRows.length - 1].reason, 'seal-repaired-crash');

  assert.equal(hashFile(legacyTimeline), legacyTimelineBefore, '未监管历史 run 的时间线不得被改写');
  assert.equal(hashFile(path.join(legacy, 'manifest.json')), legacyManifestBefore, '未监管历史 run 的 manifest 不得被改写');
  assert.ok(!fs.existsSync(path.join(legacy, 'raw', 'meta', 'integrity.json')), '未监管历史 run 不得被写入 integrity');
  assert.ok(!fs.existsSync(path.join(live, 'raw', 'meta', 'integrity.json')), '活锁中的 run 不得被补封口');
  assert.equal(isRunSealed(path.join(live, 'raw')), false, '活锁中的 run 仍处未封口状态（未被越权封口）');

  // 反向 fixture：把「补封口误伤未监管 run」当缺陷 → 校验器必须判 FAIL
  const onlySupervisedRepaired = (ids: string[], supervised: string, unsupervised: string): boolean =>
    ids.includes(supervised) && !ids.includes(unsupervised);
  assert.equal(
    onlySupervisedRepaired([path.basename(crashed), path.basename(legacy)], path.basename(crashed), path.basename(legacy)),
    false,
    '误伤未监管 run 应判 FAIL',
  );
});

// ============================================================ ⑦c 启动扫描收窄的两个副作用（票02 3c）
test('⑦c 无时间线的不可恢复 run：清理残留死锁 + 不虚报补封口数 + manifest 纠偏；活锁 run 一律不碰', () => {
  const outRoot = createTempDir('ac-scan-');
  const lockOf = (runDir: string) => path.join(runDir, 'raw', 'meta', '.capture.lock');

  // (a) 崩溃 run：写了锁 + manifest（capture.status=running），但一个时间线行都没写出
  const crashed = path.join(outRoot, generateRunId());
  fs.mkdirSync(path.join(crashed, 'raw', 'meta'), { recursive: true });
  createManifest(crashed, { capture: { status: 'running', mode: 'human' } });
  const deadPid = spawnSync(process.execPath, ['-e', '0']).pid ?? 1; // 来自一个已退出的子进程 → 确定已死
  fs.writeFileSync(lockOf(crashed), String(deadPid), 'utf8');

  // (b) 活锁 run（锁中 pid = 当前测试进程，确定存活）→ 不得被处理
  const live = path.join(outRoot, generateRunId());
  fs.mkdirSync(path.join(live, 'raw'), { recursive: true });
  createManifest(live, { capture: { status: 'running' } });
  writeLock(live);
  const liveManifestBefore = crypto.createHash('sha256').update(fs.readFileSync(path.join(live, 'manifest.json'))).digest('hex');

  const repaired = scanAndRepairAll(outRoot);
  assert.deepEqual(repaired.map((r) => r.runId), [], '不可恢复 run 不得计入「已补写崩溃封口」数（修复前日志与事实不符）');
  assert.equal(fs.existsSync(lockOf(crashed)), false, '残留 .capture.lock 必须被清理（否则永久残留、每次启动重扫）');
  assert.equal(
    ((readManifest(crashed)!.capture as Record<string, unknown>).status as string),
    'crash-recovered',
    'manifest 纠偏为 crash-recovered，后续启动不再重复命中',
  );
  // 幂等：再扫一次不再命中、不再改写
  const crashedManifestAfter = crypto.createHash('sha256').update(fs.readFileSync(path.join(crashed, 'manifest.json'))).digest('hex');
  assert.deepEqual(scanAndRepairAll(outRoot).map((r) => r.runId), [], '二次扫描不再命中');
  assert.equal(
    crypto.createHash('sha256').update(fs.readFileSync(path.join(crashed, 'manifest.json'))).digest('hex'),
    crashedManifestAfter,
    '二次扫描不再改写 manifest',
  );

  // 活锁 run 完好无损
  assert.ok(fs.existsSync(lockOf(live)), '活锁 run 的锁不得被删（采集可能正在进行）');
  assert.equal(
    crypto.createHash('sha256').update(fs.readFileSync(path.join(live, 'manifest.json'))).digest('hex'),
    liveManifestBefore,
    '活锁 run 的 manifest 不得被改写',
  );

  // 反向 fixture：把「虚报补封口数」当缺陷 → 判据必须判 FAIL
  const countMatchesDisk = (reported: number, actuallySealed: number): boolean => reported === actuallySealed;
  assert.equal(countMatchesDisk(1, 0), false, '返回值把「什么都没写」的 run 计入应判 FAIL');
});

// ============================================================ ⑦d quarantine 路径基准（票02 3d）
test('⑦d quarantine / tornTail.fileRel 显式声明基准 = raw（时间线内行 + integrity.json 双落点）', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), validRow(1) + validRow(2) + '{"v":1,"seq":3,"kind":"action.cli');

  const report = repairRun(runDir, { now: 1788417000000 });
  assert.ok(report.tornTail, '应隔离撕裂尾行');

  const integ = JSON.parse(fs.readFileSync(path.join(rawDir, 'meta', 'integrity.json'), 'utf8'));
  assert.equal(integ.tornTail.quarantineBase, 'raw', 'integrity.json 必须显式声明基准 raw');
  assert.equal(integ.tornTail.fileRel, `meta/torn-tail-${String(1).padStart(6, '0')}.bin`, '隔离文件相对 raw/');

  const integRow = readTimelineRows(rawDir).find((r) => r.kind === 'meta.integrity')!;
  assert.equal(integRow.quarantineBase, 'raw', 'meta.integrity 行必须显式声明基准 raw');
  assert.equal(integRow.quarantine, integ.tornTail.fileRel, '行与 json 指向同一隔离文件、同一基准');

  // 反向 fixture：基准缺失 / 基准写错都必须判失败（非恒真）
  const baseDeclared = (doc: Record<string, unknown> | undefined): boolean => !!doc && doc.quarantineBase === 'raw';
  assert.equal(baseDeclared({ fileRel: 'meta/torn-tail-000001.bin' }), false, '未声明基准应判失败');
  assert.equal(baseDeclared({ fileRel: 'meta/torn-tail-000001.bin', quarantineBase: 'run' }), false, '基准写成 run 应判失败');
});

// ============================================================ ⑧ organize 只读 raw + analysis 非空档 + 降级如实
test('⑧ repair→organize：产出非空 analysis，如实标注降级；且对 raw 保持只读', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, { startedAt: 1, targetUrl: 'https://x', tool: { capture: 'v0.1.0-ticket01' }, capture: { status: 'running' } });
  const partial = '{"v":1,"seq":5,"kind":"action.cli';
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), validRow(1) + validRow(2) + validRow(3) + validRow(4) + partial);

  repairRun(runDir, { now: 1788417000000 }); // 崩溃安全网（修改 raw 是其职责）先跑

  // raw 只读快照：在 organize 之前采集，用于验证「organize 对 raw 保持只读」
  const rawBefore = crypto.createHash('sha256').update(fs.readFileSync(path.join(rawDir, 'timeline-000001.ndjson'))).digest('hex');
  const manifestBefore = crypto.createHash('sha256').update(fs.readFileSync(path.join(runDir, 'manifest.json'))).digest('hex');

  runOrganize(runDir);

  const index = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'index.json'), 'utf8'));
  assert.ok(index.overview, 'analysis 非空档');
  assert.equal(index.overview.seal.repaired, true, 'organize 识别补写封口');
  assert.equal(index.overview.degraded, true, '崩溃修复产物如实标注降级');
  assert.ok(index.overview.integrity, 'analysis 暴露 raw/meta/integrity 摘要');
  assert.ok(index.overview.integrity.tornTail, 'analysis 暴露撕裂尾行隔离信息');

  // raw 不被改写
  const rawAfter = crypto.createHash('sha256').update(fs.readFileSync(path.join(rawDir, 'timeline-000001.ndjson'))).digest('hex');
  const manifestAfter = crypto.createHash('sha256').update(fs.readFileSync(path.join(runDir, 'manifest.json'))).digest('hex');
  assert.equal(rawAfter, rawBefore, 'organize 对 raw 时间线保持只读');
  assert.equal(manifestAfter, manifestBefore, 'organize 不改 manifest（整理只读 raw，manifest 由 repair 阶段写）');
});

test('⑧ 反向：未修复的崩溃 run（有撕裂尾行、无 seal）经 organize 仍产出 analysis 但如实 degraded', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, { capture: { status: 'running' } });
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), validRow(1) + validRow(2) + '{"v":1,"seq":3,"kind":"action.cli');
  // 不调用 repairRun —— 直接整理
  runOrganize(runDir);
  const index = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'index.json'), 'utf8'));
  assert.equal(index.overview.seal.sealed, false, '未封口 run 如实标注无 seal');
  assert.equal(index.overview.degraded, true, '未封口 run 如实降级');
  assert.ok(index.overview.seal.note, '降级原因可见');
});

test('⑧ 反向：integrity.json 自身被写坏时，organize 不得整链失败，且必须如实标注不可读', () => {
  // 校验器：integrity 摘要缺失时，必须给出 integrityUnreadable 标记（真实可 FAIL 路径）
  const honestlyFlagsUnreadable = (index: Record<string, unknown>): boolean => {
    const ov = index.overview as Record<string, unknown>;
    return ov.integrity === null && ov.integrityUnreadable === true && ov.degraded === true;
  };

  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'meta'), { recursive: true });
  createManifest(runDir, { capture: { status: 'running' } });
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), validRow(1, 'meta.session') + validRow(2));
  fs.writeFileSync(path.join(rawDir, 'meta', 'integrity.json'), '{"runId":"x","tornTail":', 'utf8'); // 半截 JSON（模拟写 integrity 时又被强杀）

  runOrganize(runDir); // 不得抛异常
  const index = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'index.json'), 'utf8'));
  assert.equal(honestlyFlagsUnreadable(index), true, '不可读时必须如实标注 integrityUnreadable + degraded');

  // 反向 fixture：把「隐瞒不可读」当缺陷 → 校验器必须判 FAIL
  assert.equal(
    honestlyFlagsUnreadable({ overview: { integrity: null, integrityUnreadable: undefined, degraded: true } }),
    false,
    '隐瞒不可读应判 FAIL',
  );
});

// ============================================================ ⑨ A10（现在可做部分）：崩溃 run 复现 PASS
test('⑨ A10（现状可做部分）：崩溃→repair→organize 一次核验内复现 PASS，analysis 非空档', () => {
  // 「快照与结构文件在中后段已存在」子条件依赖票 05/06，此处如实无法构造（见报告坑 1），
  // 故仅断言现在可做的部分：全行可解析 + 撕裂尾行隔离 + 启动补封口 + analysis 非空档。
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, { capture: { status: 'running' } });
  // 模拟「中后段」已产生多张结构/快照类行（此处用 action 行占位；真正 snap.mark/struct 归票 05/06）
  let content = '';
  for (let i = 1; i <= 12; i++) content += validRow(i);
  content += '{"v":1,"seq":13,"kind":"action.cli'; // 撕裂尾行
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), content);

  const report = repairRun(runDir, { now: 1788417000000 });
  assert.equal(report.badJsonRows, 0, 'A10：全行可解析');
  assert.ok(report.tornTail, 'A10：撕裂尾行隔离');
  assert.ok(report.repairedSeal, 'A10：启动补封口');

  runOrganize(runDir);
  const index = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'index.json'), 'utf8'));
  assert.ok(index.overview, 'A10：analysis 非空档');
  assert.equal(index.summary.timelineRows, 14, 'A10：统计反映已落盘 12 事件 + 1 条 meta.integrity 留痕 + 1 补写 seal');
  assert.equal(index.summary.byKind['meta.integrity'], 1, 'A10：meta.integrity 留痕可被整理侧统计');
});
