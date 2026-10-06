/**
 * session-boot.test.ts — 票 02 D2「首行恒为 meta.session」启动竞态回归
 *
 * 接缝 = **生产实现本身**：本测试驱动 capture-child 实际使用的 `SessionBoot`
 * （`emitRow` 统一出口 / 行缓冲 flush 顺序 / `ensureSessionRow` 首行门），后接**真实 `TimelineWriter`**，
 * 断言 run 目录里的外部可观察产物（`raw/timeline.ndjson` 的首行/末行/seq + `verifyArchive` 结论）。
 * 不复刻 capture-child 的私有逻辑，也不只手写 `TimelineWriter` 序列来「模拟」——
 * 走的就是浏览器进程收尾时那条代码路径。
 *
 * 每条正向断言都配「真实可 FAIL 路径 + 反向 fixture」，证明断言非恒真（禁止 N/A 逃逸 / 恒真项）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TimelineWriter, readTimelineRows, TimelineRow } from '../src/timeline/writer';
import { SessionBoot } from '../src/timeline/session-boot';
import { verifyArchive } from '../src/verify/verify-archive';
import { runOrganize } from '../src/organize/organize-cli';
import { createManifest } from '../src/manifest';
import { generateRunId } from '../src/run-id';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


function tmpRunDir(): string {
  return path.join(createTempDir('ac-boot-'), generateRunId());
}

/** 补齐 verify:archive 需要的其余产物（manifest + analysis 入口），使断言只落在时间线契约上。 */
function completeRunDir(runDir: string): void {
  createManifest(runDir, {
    startedAt: 1,
    targetUrl: 'https://example.biz/login',
    tool: { capture: 'test' },
    capture: { status: 'sealed' },
  });
  fs.mkdirSync(path.join(runDir, 'analysis'), { recursive: true });
  fs.writeFileSync(path.join(runDir, 'analysis', 'index.json'), JSON.stringify({ overview: {} }), 'utf8');
}

function rowsOf(runDir: string): TimelineRow[] {
  return readTimelineRows(path.join(runDir, 'raw')) as TimelineRow[];
}

const sessionInput = (runDir: string, clock: Record<string, unknown> | null) => ({
  kind: 'meta.session',
  ts: 1788416000000,
  page: { url: 'https://example.biz/login' },
  runId: path.basename(runDir),
  targetUrl: 'https://example.biz/login',
  startedAt: 1788416000000,
  clock,
  tool: { capture: 'test' },
});

// ============================================================ 正常路径：缓冲 → 首行 → 按序补写
test('D2 正常启动：meta.session 之前的 page-open/nav 入缓冲，首行恒为 meta.session 且 seq=1', () => {
  const runDir = tmpRunDir();
  const writer = new TimelineWriter(path.join(runDir, 'raw'));
  const boot = new SessionBoot(writer);

  boot.emitRow({ kind: 'action.page-open', ts: 1, page: { url: 'https://example.biz/login' } });
  boot.emitRow({ kind: 'action.nav', ts: 2, page: { url: 'https://example.biz/login' } });
  assert.equal(boot.bufferedCount, 2, '首行之前的两行应被缓冲（未抢在 meta.session 前面）');

  const gate = boot.ensureSessionRow(sessionInput(runDir, { timeOrigin: 1, perfNow: 1 }));
  assert.equal(gate.written, true);
  assert.equal(gate.preempted, false, '正常路径不应被判定为抢跑');
  writer.seal('float-stop');

  const kinds = rowsOf(runDir).map((r) => r.kind);
  assert.deepEqual(kinds, ['meta.session', 'action.page-open', 'action.nav', 'meta.seal'], '首行 = meta.session，缓冲行按到达顺序补写，末行 = meta.seal');

  // 正常 run 不得被误判降级（反向：降级标注非恒真）
  completeRunDir(runDir);
  const org = runOrganize(runDir);
  assert.equal(org.degraded, false, '正常收尾的 run 不得被 organize 判为降级');
});

// ============================================================ 启动抢跑：结束信号在首行落盘前到达
test('D2 启动窗口内结束（finalize 抢跑）：首行仍为 meta.session，且该 run 被如实标注为启动期截断', () => {
  const runDir = tmpRunDir();
  const writer = new TimelineWriter(path.join(runDir, 'raw'));
  const warn: string[] = [];
  const boot = new SessionBoot(writer, { onWarn: (m) => warn.push(m) });

  // 启动窗口：浏览器已派发 page-open（缓冲），goto 尚在进行 → 用户关窗/回车，finalize 抢先。
  boot.emitRow({ kind: 'action.page-open', ts: 1, page: { url: 'https://example.biz/login' } });
  assert.equal(boot.sessionRowWritten, false, '前提：meta.session 尚未落盘');

  // requestFinalize 在 seal 之前先过「首行门」：此处 fromFinalize=true（校准快照未生成 → clock=null）
  const gate = boot.ensureSessionRow(sessionInput(runDir, null), { fromFinalize: true });
  assert.equal(gate.written, true, '门必须补落 meta.session（不得让 seal 抢在首行之前）');
  assert.equal(gate.preempted, true, '应被如实判定为「启动期被结束信号抢占」');
  assert.ok(warn.some((m) => m.includes('启动期')), '抢跑分支必须告警，不得静默：' + JSON.stringify(warn));

  const sealRow = writer.seal('stdin-enter', {
    degraded: true,
    note: '启动窗口内收到结束信号：meta.session 于校准快照生成前落盘（clock=null），本 run 为启动期截断产物。',
  })!;
  assert.ok(sealRow, 'seal 应写入（writer 未被抢跑封口）');

  const rows = rowsOf(runDir);
  assert.equal(rows[0].kind, 'meta.session', 'D2 核心：首行仍是 meta.session（修复前此处是 meta.seal）');
  assert.equal(rows[0].seq, 1, '首行 seq=1');
  assert.equal(rows[0].clock, null, '启动期截断：校准快照缺失如实为 null');
  assert.equal(rows[1].kind, 'action.page-open', '缓冲行在首行之后补写');
  const last = rows[rows.length - 1];
  assert.equal(last.kind, 'meta.seal', '末行 = meta.seal');
  assert.equal(last.degraded, true, '该 run 必须带降级标注（不得出现「无标注」的坏档）');
  assert.ok(String(last.note).includes('启动期'), '标注写明启动期截断');
  assert.deepEqual(rows.map((r) => r.seq), [1, 2, 3], 'seq 自 1 连续');

  // 端到端：该抢跑 run 必须通过 verify:archive 的「首行 meta.session」与「末行 meta.seal」两项契约
  completeRunDir(runDir);
  const res = verifyArchive(runDir);
  const first = res.checks.find((c) => c.name.startsWith('首行'));
  const lastCheck = res.checks.find((c) => c.name === '末行 meta.seal');
  assert.ok(first && first.ok, '抢跑 run 的首行检查必须通过：' + first?.detail);
  assert.ok(lastCheck && lastCheck.ok, '抢跑 run 的末行检查必须通过：' + lastCheck?.detail);

  // 降级标注必须有效传导到 B 类入口（不得只躺在时间线里、整理侧却报「正常」）
  const org = runOrganize(runDir);
  assert.equal(org.degraded, true, '启动期截断产物必须被 organize 如实标注降级');
  const idx = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'index.json'), 'utf8'));
  assert.equal(idx.overview.degraded, true, 'analysis 如实降级');
  assert.equal(idx.overview.seal.degraded, true, 'analysis 暴露 seal.degraded');
  assert.match(String(idx.overview.seal.note), /启动期/, 'analysis 写明截断原因');
});

test('D2 反向 fixture：修复前的坏档（首行 = meta.seal、无标注）必须被同一套断言判 FAIL', () => {
  const runDir = tmpRunDir();
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  // 复现审核所报缺陷产物：seal 抢在 meta.session 之前，meta.session 被静默丢弃 → 首行 = meta.seal
  fs.writeFileSync(
    path.join(rawDir, 'timeline.ndjson'),
    JSON.stringify({ v: 1, seq: 1, kind: 'meta.seal', ts: 3, recv: 3, page: { url: '' }, reason: 'context-close', count: 1 }) + '\n',
    'utf8',
  );
  completeRunDir(runDir);

  const rows = rowsOf(runDir);
  assert.equal(rows[0].kind, 'meta.seal', '缺陷产物：首行确实是 meta.seal');
  const res = verifyArchive(runDir);
  const first = res.checks.find((c) => c.name.startsWith('首行'));
  assert.ok(first && !first.ok, '坏档必须被判 FAIL（反向 fixture 真的会 FAIL，非恒真）');
  assert.equal(res.pass, false, '坏档整体结论 = FAIL');
});

// ============================================================ 窄分支：writer 已被抢先封口 → 不静默丢弃
test('D2 writer 已被抢先封口：ensureSessionRow 不静默、emitRow 计数告警而非无声丢行', () => {
  const runDir = tmpRunDir();
  const writer = new TimelineWriter(path.join(runDir, 'raw'));
  const warn: string[] = [];
  const boot = new SessionBoot(writer, { onWarn: (m) => warn.push(m) });

  boot.emitRow({ kind: 'action.page-open', ts: 1, page: { url: 'x' } }); // 缓冲 1 行
  assert.equal(writer.seal('context-close') !== null, true, '极端前置：writer 先被封口');

  const gate = boot.ensureSessionRow(sessionInput(runDir, null), { fromFinalize: true });
  assert.equal(gate.written, false, 'writer 已封口 → 首行无法落盘');
  assert.equal(gate.preempted, true, '必须如实判定为异常档（不静默）');
  assert.ok(warn.some((m) => m.includes('首行契约被打破')), '必须告警：' + JSON.stringify(warn));
  assert.equal(boot.droppedAfterSealCount, 1, '被封口时缓冲行计入丢弃（不无声消失）');

  const ok = boot.emitRow({ kind: 'action.click', ts: 2, page: { url: 'x' } });
  assert.equal(ok, false, 'seal 之后 emitRow 返回 false（调用方可感知）');
  assert.equal(boot.droppedAfterSealCount, 2, '丢弃行数被计数');
  assert.ok(warn.some((m) => m.includes('累计丢弃')), '丢弃必须进告警日志');
  assert.equal(writer.count, 1, 'writer 未再写入任何行（seal = 末行契约）');
});
