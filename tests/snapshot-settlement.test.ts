/**
 * snapshot-settlement.test.ts — 票 05 缺陷 N1 的**聚焦定向证据**（稳定化审计重开项）
 *
 * N1 = 「进入台账的挂起候选可能无痕消失」：`scheduleCandidate()` 把候选挂上 `ps.pending` 并启动
 * `settleLoop()` 之后，存在多条早退/异常路径会 `ps.pending = null` 却不 `recordDecision()`。
 * 修复后**一切候选离开 pending 的路径都经唯一结算出口** `settlePending/settleAnyPending`，
 * 于是每个候选都有**恰好一次**可审计终局（既有 `fail` + 自由文本 error，不新增 state 种类）。
 *
 * 本文件用**最小 page stub + sink stub + 临时 rawDir** 直接驱动真实导出的 `SnapshotCapture`，
 * 对 (a)~(e) 五条路径逐条断言「恰好一条 fail 终局留痕」，并断言 `flush()` 不产生重复记账。
 * 走 stub 而非真实浏览器：这五条是进程内竞态/异常路径，只有人为驱动才可确定性复现。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Page } from 'playwright';
import { FROZEN_PARAMS } from '../src/capture/params';
import { SnapshotCapture, type SnapshotSink } from '../src/capture/snapshot';

interface DecisionRec {
  decision: string;
  why: string;
  error?: string;
  skipReason?: string;
}
interface DecisionFile {
  decisions: DecisionRec[];
  summary: { kept: number; skipped: number; failed: number };
}

/** 最小 page stub：只暴露 snapshot.ts 实际使用的成员；捕获处理器以便自己派发 `close`。 */
interface PageStub {
  page: Page;
  /** 派发一个已捕获的事件（如 `close`）。 */
  fire(event: string): void;
  /** 置 `isClosed()` 为真；`fire` 决定是否同时派发 `close` 事件（区分路径 c 与 a）。 */
  markClosed(fire: boolean): void;
  /** 替换 `evaluate()` 的实现（用于路径 d 的抛错）。 */
  setEvaluate(fn: () => unknown): void;
  /** 替换 `screenshot()` 实现（keep 路径需真正在 `opts.path` 写出一个文件）。 */
  setShot(fn: (opts: { path: string }) => Promise<void>): void;
}

function makePageStub(url: string): PageStub {
  const handlers: Record<string, Array<(...a: unknown[]) => void>> = {};
  let closed = false;
  // 非静默读数：lastSig/lastAny = now → since* ≈ 0 < 冻结静默窗口，候选**不会**自行进入稳定态。
  let evalImpl: () => unknown = () => ({ lastSig: Date.now(), lastAny: Date.now(), lastLongTask: Date.now() });
  // 默认不触发截图（多数路径到不了截图）；keep 路径用 setShot() 显式写出文件。
  let shotImpl: (opts: { path: string }) => Promise<void> = async () => {
    throw new Error('stub 不应触发截图');
  };
  const page = {
    url: () => url,
    title: async () => 'STUB-TITLE',
    isClosed: () => closed,
    frames: () => [] as unknown[],
    evaluate: async () => evalImpl(),
    on: (event: string, cb: (...a: unknown[]) => void) => {
      (handlers[event] = handlers[event] ?? []).push(cb);
    },
    screenshot: async (opts: { path: string }) => shotImpl(opts),
  };
  const stub: PageStub = {
    page: page as unknown as Page,
    fire(event: string): void {
      for (const cb of handlers[event] ?? []) cb();
    },
    markClosed(fire: boolean): void {
      closed = true;
      if (fire) stub.fire('close');
    },
    setEvaluate(fn: () => unknown): void {
      evalImpl = fn;
    },
    setShot(fn: (opts: { path: string }) => Promise<void>): void {
      shotImpl = fn;
    },
  };
  return stub;
}

interface Harness {
  cap: SnapshotCapture;
  stub: PageStub;
  rawDir: string;
  url: string;
}

function makeCapture(
  url: string,
  opts: {
    pollMs?: number;
    isFinalizing?: () => boolean;
    inflight?: () => number;
    wire?: boolean;
    onLog?: () => void;
    structEnabled?: boolean;
  } = {},
): Harness {
  const rawDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-settle-'));
  const stub = makePageStub(url);
  const rows: unknown[] = [];
  const sink: SnapshotSink = {
    emit: (input) => {
      rows.push(input);
      return rows.length;
    },
  };
  const cap = new SnapshotCapture(sink, {
    params: FROZEN_PARAMS.snapshot,
    rawDir,
    pollMs: opts.pollMs ?? 200,
    isFinalizing: opts.isFinalizing,
    inflight: opts.inflight,
    onLog: opts.onLog,
    structEnabled: opts.structEnabled,
  });
  if (opts.wire !== false) cap.wire(stub.page);
  return { cap, stub, rawDir, url };
}

function readDecisions(rawDir: string): DecisionFile {
  const f = path.join(rawDir, 'meta', 'snapshots.json');
  assert.ok(fs.existsSync(f), '决策留痕 raw/meta/snapshots.json 必须存在');
  return JSON.parse(fs.readFileSync(f, 'utf8')) as DecisionFile;
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 轮询直到条件成立（或超时）——避免重载下用单次固定等待误判（确定性用例的稳健化）。 */
async function waitUntil(pred: () => boolean, timeoutMs = 3000, stepMs = 25): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (pred()) return true;
    if (Date.now() >= deadline) return false;
    await wait(stepMs);
  }
}

/** 通用断言：该候选恰好一条 fail 终局留痕，且台账对账。 */
function assertSingleFail(h: Harness, why: string, errorMatch: RegExp, label: string): void {
  const d = readDecisions(h.rawDir);
  assert.equal(d.decisions.length, 1, label + '：应恰好一条终局留痕，实际 ' + JSON.stringify(d.decisions));
  const rec = d.decisions[0];
  assert.equal(rec.decision, 'fail', label + '：终局应为 fail（既有词汇，不新增 state）');
  assert.equal(rec.why, why, label + '：why 应为挂起候选的 why');
  assert.ok(typeof rec.error === 'string' && rec.error.length > 0, label + '：fail 必须带非空 error');
  assert.match(rec.error ?? '', errorMatch, label + '：error 应如实说明原因');
  assert.equal(d.summary.failed, 1, label + '：summary.failed 应计 1');
  assert.equal(
    d.summary.kept + d.summary.skipped + d.summary.failed,
    d.decisions.length,
    label + '：台账必须对账',
  );
}

// ---------------------------------------------------------------- (a) 页面关闭处理器

test('N1(a)：页面 close 事件结算挂起候选——恰好一条 fail，flush 不重复', async () => {
  const h = makeCapture('https://stub.internal/a', { pollMs: 1000 });
  try {
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.equal(readDecisions(h.rawDir).decisions.length, 0, '关闭前候选仍挂起，不应有终局留痕');
    h.stub.markClosed(true); // 触发 wire() 捕获的 close 处理器
    assertSingleFail(h, 'dom-change', /页面已关闭/, 'N1(a)');
    // 随后 flush() 不得补记第二条（同一候选只能结算一次）
    h.cap.flush();
    const after = readDecisions(h.rawDir);
    assert.equal(after.decisions.length, 1, 'flush() 不得对已结算候选重复记账');
    assert.equal(after.summary.failed, 1, 'summary.failed 不得重复计数');
    await wait(1100); // 等 settleLoop 下一次 wake 后经尾部出口无痕退出（幂等 no-op）
    assert.equal(readDecisions(h.rawDir).decisions.length, 1, 'settleLoop 尾部退出不得再补一条');
  } finally {
    fs.rmSync(h.rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- (b) settleLoop 异常退出

test('N1(b)：settleLoop 异常退出经唯一出口结算（不裸置 pending=null）', async () => {
  const h = makeCapture('https://stub.internal/b', {
    pollMs: 120,
    inflight: () => {
      throw new Error('boom');
    },
  });
  try {
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    await wait(400);
    assertSingleFail(h, 'dom-change', /异常退出/, 'N1(b)');
    h.cap.flush();
    assert.equal(readDecisions(h.rawDir).decisions.length, 1, 'flush() 不得重复');
  } finally {
    fs.rmSync(h.rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- (c) page.isClosed() 为真

test('N1(c)：settleLoop 发现 page.isClosed() 经唯一出口结算', async () => {
  const h = makeCapture('https://stub.internal/c', { pollMs: 120 });
  try {
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    h.stub.markClosed(false); // 只让 isClosed() 为真，不派发 close 事件（区别于路径 a）
    await wait(400);
    assertSingleFail(h, 'dom-change', /页面已关闭/, 'N1(c)');
    h.cap.flush();
    assert.equal(readDecisions(h.rawDir).decisions.length, 1, 'flush() 不得重复');
  } finally {
    fs.rmSync(h.rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- (d) 稳定判据求值抛错

test('N1(d)：稳定判据 evaluate 抛错经唯一出口结算', async () => {
  const h = makeCapture('https://stub.internal/d', { pollMs: 120 });
  try {
    h.stub.setEvaluate(() => {
      throw new Error('eval boom');
    });
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    await wait(400);
    assertSingleFail(h, 'dom-change', /求值失败/, 'N1(d)');
    h.cap.flush();
    assert.equal(readDecisions(h.rawDir).decisions.length, 1, 'flush() 不得重复');
  } finally {
    fs.rmSync(h.rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- (e) settleLoop 尾部（收尾信号）

test('N1(e)：收尾信号令 settleLoop 尾部退出时经唯一出口结算', async () => {
  let finalizing = false;
  const h = makeCapture('https://stub.internal/e', { pollMs: 120, isFinalizing: () => finalizing });
  try {
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.equal(readDecisions(h.rawDir).decisions.length, 0, '置位收尾信号前候选仍挂起');
    finalizing = true; // settleLoop 下一次 wake 后 while 条件不成立 → 尾部出口结算
    await wait(400);
    assertSingleFail(h, 'dom-change', /收尾\/结束信号中止/, 'N1(e)');
    h.cap.flush();
    assert.equal(readDecisions(h.rawDir).decisions.length, 1, 'flush() 不得重复');
  } finally {
    fs.rmSync(h.rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- (f) about:blank（本次新闭合的缺口）

test('N1(f)：about:blank 页面的挂起候选——恰好一条 fail，error 直指无有效 URL，且不伪装成已拍', async () => {
  const h = makeCapture('about:blank', { pollMs: 100, structEnabled: false });
  try {
    // 让静默判据立刻成立 → settleLoop 一轮后正常进入 fireSnapshot（确定性，非竞态等待）。
    h.stub.setEvaluate(() => ({ lastSig: 0, lastAny: 0, lastLongTask: 0 }));
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1, 3000);
    await wait(200); // 让其它可能的结算路径跑完，再断言「恰好一条」
    // 此前该候选会在 about: 早退处被**无痕丢弃**（零终局）；现在必须恰好一条 fail。
    assertSingleFail(h, 'dom-change', /about:blank/, 'N1(f)');
    const d = readDecisions(h.rawDir);
    assert.equal(d.summary.kept, 0, 'N1(f)：不得伪装成已拍（kept 必须为 0）');
    assert.equal(d.summary.skipped, 0, 'N1(f)：也不应被记成 skip');
    // 再走 flush() / close 不得追加
    h.cap.flush();
    h.stub.markClosed(true);
    await wait(150);
    assert.equal(readDecisions(h.rawDir).decisions.length, 1, 'N1(f)：后续结算必须幂等');
  } finally {
    fs.rmSync(h.rawDir, { recursive: true, force: true });
  }
});

test('N1(f2)：空 URL 页面（手动保存）——同一缺口，同样恰好一条 fail', async () => {
  const h = makeCapture('', { pollMs: 100, structEnabled: false });
  try {
    h.stub.setEvaluate(() => ({ lastSig: 0, lastAny: 0, lastLongTask: 0 }));
    // 空 URL 无法经 resolvePage 命中 → 走单页兜底 fireNow(manual-save) → fireSnapshot 的 `!url` 早退。
    h.cap.handleManualSave({ page: { url: 'https://nowhere.internal/empty' } });
    await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1, 3000);
    await wait(100);
    assertSingleFail(h, 'manual-save', /about:blank/, 'N1(f2)');
  } finally {
    fs.rmSync(h.rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- (g) keep 成功终局不追加 fail

test('N1(g)：真实 keep 的成功路径标记 settled——keep 之后的结算不得追加 fail', async () => {
  // onLog 在 keep **落账之后**抛错 → settleLoop 触发 scheduleCandidate 的 .catch 结算出口。
  // 若 keep 未标记 settled，该出口会追加一条伪 fail；标记了则幂等 no-op。以此确定性检验守卫。
  const h = makeCapture('https://stub.internal/keep', {
    pollMs: 100,
    structEnabled: false,
    onLog: () => {
      throw new Error('onLog boom（keep 之后）');
    },
  });
  try {
    h.stub.setEvaluate(() => ({ lastSig: 0, lastAny: 0, lastLongTask: 0 }));
    h.stub.setShot(async (opts) => {
      fs.writeFileSync(opts.path, Buffer.from('STUB-PNG-BYTES'));
    });
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1, 3000);
    await wait(300); // 让 keep 之后的 .catch 结算出口跑完（应为幂等 no-op）
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions.length, 1, 'N1(g)：恰好一条终局（keep），keep 之后不得被追加 fail');
    assert.equal(d.decisions[0].decision, 'keep', 'N1(g)：终局应为 keep');
    assert.equal(d.summary.kept, 1, 'N1(g)：summary.kept 应为 1');
    assert.equal(d.summary.failed, 0, 'N1(g)：不得出现任何 fail');
    assert.equal(d.summary.kept + d.summary.skipped + d.summary.failed, d.decisions.length, 'N1(g)：台账对账');
    // 再次结算（flush + close）亦不追加
    h.cap.flush();
    h.stub.markClosed(true);
    await wait(150);
    assert.equal(readDecisions(h.rawDir).decisions.length, 1, 'N1(g)：keep 后重复结算必须幂等');
  } finally {
    fs.rmSync(h.rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- (h) 终局后重复结算幂等

test('N1(h)：about:blank 终局后，重复结算（flush / close / settleLoop）不追加', async () => {
  const h = makeCapture('about:blank', { pollMs: 100, structEnabled: false });
  try {
    h.stub.setEvaluate(() => ({ lastSig: 0, lastAny: 0, lastLongTask: 0 }));
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1, 3000);
    await wait(200);
    assertSingleFail(h, 'dom-change', /about:blank/, 'N1(h)'); // 终局：新闭合缺口的 fail
    h.cap.flush(); // 重复结算尝试 1
    h.stub.markClosed(true); // 重复结算尝试 2
    await wait(200);
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions.length, 1, 'N1(h)：重复结算必须恰好一条');
    assert.equal(d.summary.failed, 1, 'N1(h)：failed 计数不得重复');
    assert.equal(d.summary.kept + d.summary.skipped + d.summary.failed, d.decisions.length, 'N1(h)：台账对账');
  } finally {
    fs.rmSync(h.rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- N2：计数结构性派生

test('N2：recordDecision 是唯一计数出口——手动保存找不到页面也计入 failed', async () => {
  // 未 wire 任何页面 → states.size=0，绕过单页兜底，走「找不到对应页面」fail 分支
  const h = makeCapture('https://stub.internal/n2', { pollMs: 200, wire: false });
  try {
    h.cap.handleManualSave({ page: { url: 'https://nowhere.internal/x' } });
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions.length, 1, '找不到页面应留一条 fail 终局');
    assert.equal(d.decisions[0].decision, 'fail');
    assert.equal(d.summary.failed, 1, 'N2：该 fail 必须计入 summary.failed（此前漏计）');
    assert.equal(d.summary.kept + d.summary.skipped + d.summary.failed, d.decisions.length, '台账对账');
  } finally {
    fs.rmSync(h.rawDir, { recursive: true, force: true });
  }
});
