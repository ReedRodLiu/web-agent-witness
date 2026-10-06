/**
 * snapshot-result-protection.test.ts — 票 08「结果态快照保护」的**端到端证据 + 聚焦定向证据**
 *
 * 机制（工单 19 定案，全部 additive；实现见 `src/capture/snapshot.ts` 文件头「结果态快照保护」节）：
 *  - 触发（B 路径）：白名单（xhr/fetch/document）响应结束点挂 `why:'after-response'` 待观察候选，
 *    页面稳定后经 **no-change 前置门**才建快照（无变化的轮询响应不拍）；
 *  - 触发（C 机制）：`submit-before` 后 `SUBMIT_GRACE_MS=5000` 宽限内免 min-interval（修 F4 快返回被吞）；
 *  - 去重（D1）：值指纹 `valueFp` 任何值变化即 bypass 06 的 dup 判定（修 F5 值变化 sim 0.92–0.96 被判重）；
 *  - 限流兜底三件套（`ADD.*`，06 kept 决策之后的二次压缩，不作用 important）：
 *    `same-value` / `result-merge`（RESULT_MIN_GAP_MS=1000）/ `result-cap`（RESULT_CAP_PER_MIN=15）；
 *  - 结果态行携带 `bySubmitSeq`（submit 到达序标注，供 09 M3 / 23 反证消费）。
 *
 * 两层证据（与既有套件同风格）：
 *  ① **stub 聚焦证据**（`SnapshotCapture` 真实导出 + 最小 page/sink stub + 临时 rawDir）：
 *     residual 收口（fireNow rejection / 手动保存静默丢弃）、no-change 门、D1 旁路、宽限、
 *     兜底三件套、bySubmitSeq——这些是时序敏感的进程内路径，只有人为驱动才可确定性复现；
 *  ② **集成证据**（真实 capture-child 子进程 + 真实 headful Chromium + 本地靶场）：
 *     document 型提交整页刷新、无变化轮询、**连续刷新型页面实测**（固定节奏 + 固定服务端延迟 +
 *     注入小静默窗口，禁止墙钟竞态），断言：结果态不丢、同一分钟内 kept 结果态 ≤ RESULT_CAP_PER_MIN、
 *     `snapshotId` 与 shot/struct 文件编号严格同源、06 冻结值零改动（additive）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import type { Page } from 'playwright';
import { FROZEN_PARAMS } from '../src/capture/params';
import { SnapshotCapture, type SnapshotSink } from '../src/capture/snapshot';
import { RESULT_TRIGGER_RESOURCE_TYPES } from '../src/capture/network';
import { valueFingerprintHex, valueSimilarity, valueChangedCount } from '../src/capture/snap-fingerprint';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


// ==================================================================== 公共（stub 侧）

interface DecisionRec {
  ts: number;
  page: string;
  why: string;
  important: number;
  decision: string;
  skipReason?: string;
  sim?: number | null;
  threshold?: number;
  seq?: number;
  waited?: number;
  error?: string;
  valueFp?: string | null;
  valueChanged?: boolean | null;
  vSim?: number | null;
}
interface DecisionFile {
  decisions: DecisionRec[];
  summary: { kept: number; skipped: number; failed: number; skipReasons: Record<string, number>; why: Record<string, number> };
  params: Record<string, number>;
}

interface StubHarness {
  cap: SnapshotCapture;
  rawDir: string;
  url: string;
  page: Page;
  rows: Array<Record<string, unknown>>;
  unhandled: unknown[];
  /** 切换页内值指纹读数（结构指纹恒定不变——D1 场景：结构不变、值变化）。 */
  setValue(items: string[]): void;
  markClosed(fire: boolean): void;
  setEmitThrow(b: boolean): void;
  /** close：注销 unhandledRejection 监听并清理临时目录。 */
  close(): void;
}

/**
 * 构造 stub 捕获器：page.evaluate 按**函数名**分发（tsc 产物不压缩，函数名保留）——
 * `pageStructuralFingerprint` / `pageValueFingerprint` / `pageReadyState` 各回各的读数，
 * 匿名函数（settleLoop 的 `__acSnapState` 读取）返回「恒静默」状态（0 = 从未发生 → 立即稳定）。
 */
function makeStub(
  url: string,
  opts: {
    params?: Record<string, number>;
    pollMs?: number;
    structEnabled?: boolean;
    emitThrow?: boolean;
    wire?: boolean;
  } = {},
): StubHarness {
  const rawDir = createTempDir('ac-result-');
  const SIG = { tokens: ['0/div', '1/table'], nodes: 2, total: 2, truncated: false };
  let valueImpl: () => unknown = () => ({ items: [], nodes: 0, total: 0, truncated: false });
  const handlers: Record<string, Array<(...a: unknown[]) => void>> = {};
  let closed = false;
  let emitThrow = opts.emitThrow === true;
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);

  const page = {
    url: () => url,
    title: async () => 'STUB-TITLE',
    isClosed: () => closed,
    frames: () => [] as unknown[],
    evaluate: async (fn?: unknown) => {
      const name = (fn as { name?: string } | undefined)?.name ?? '';
      if (name === 'pageReadyState') return 'complete';
      if (name === 'pageStructuralFingerprint') return SIG; // 结构恒定（D1 场景：结构不变、值变化）
      if (name === 'pageValueFingerprint') return valueImpl();
      // settleLoop 的静默状态（匿名页内函数）：0 = 「从未发生」→ 按无穷静默处理 → 立即稳定
      return { lastSig: 0, lastAny: 0, lastLongTask: 0 };
    },
    on: (event: string, cb: (...a: unknown[]) => void) => {
      (handlers[event] = handlers[event] ?? []).push(cb);
    },
    screenshot: async (o: { path: string }) => {
      fs.writeFileSync(o.path, Buffer.from('STUB-PNG-BYTES'));
    },
  } as unknown as Page;

  const rows: Array<Record<string, unknown>> = [];
  const sink: SnapshotSink = {
    emit: (input) => {
      if (emitThrow) throw new Error('STUB-EMIT-IO-FAILURE（时间线写盘失败注入）');
      rows.push(input as unknown as Record<string, unknown>);
      // 票 20 P-1 / RC-KL-1：三态契约。本stub 模拟「writer 立即接受并定序」= `written`。
      return { state: 'written', seq: rows.length };
    },
  };
  const cap = new SnapshotCapture(sink, {
    params: {
      ...FROZEN_PARAMS.snapshot,
      QUIET_SIG_MS: 20,
      QUIET_ANY_MS: 10,
      MIN_INTERVAL_MS: 1,
      ...(opts.params ?? {}),
    } as unknown as typeof FROZEN_PARAMS.snapshot,
    rawDir,
    pollMs: opts.pollMs ?? 20,
    structEnabled: opts.structEnabled ?? false,
  });
  if (opts.wire !== false) cap.wire(page);
  return {
    cap,
    rawDir,
    url,
    page,
    rows,
    unhandled,
    setValue: (items) => {
      valueImpl = () => ({ items, nodes: items.length, total: items.length, truncated: false });
    },
    markClosed: (fire: boolean) => {
      closed = true;
      if (fire) for (const cb of handlers['close'] ?? []) cb();
    },
    setEmitThrow: (b: boolean) => {
      emitThrow = b;
    },
    close: () => {
      process.off('unhandledRejection', onUnhandled);
      fs.rmSync(rawDir, { recursive: true, force: true });
    },
  };
}

function readDecisions(rawDir: string): DecisionFile {
  const f = path.join(rawDir, 'meta', 'snapshots.json');
  assert.ok(fs.existsSync(f), '决策留痕 raw/meta/snapshots.json 必须存在');
  return JSON.parse(fs.readFileSync(f, 'utf8')) as DecisionFile;
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitUntil(pred: () => boolean, timeoutMs = 3000, stepMs = 20): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (pred()) return true;
    if (Date.now() >= deadline) return false;
    await wait(stepMs);
  }
}

/** 台账对账断言（票 05 语义不得回退）：decisions = kept+skipped+failed；fail 带 error、skip 带 skipReason。 */
function assertLedgerBalanced(doc: DecisionFile, label: string): void {
  const LEGAL = new Set(['keep', 'keep-important', 'skip', 'fail']);
  for (const d of doc.decisions) {
    assert.ok(LEGAL.has(d.decision), label + '：决策值必须合法：' + JSON.stringify(d));
    if (d.decision === 'fail') assert.ok(d.error && d.error.length > 0, label + '：fail 必须带非空 error');
    if (d.decision === 'skip') assert.ok(d.skipReason && d.skipReason.length > 0, label + '：skip 必须带 skipReason');
  }
  assert.equal(
    doc.decisions.length,
    doc.summary.kept + doc.summary.skipped + doc.summary.failed,
    label + '：台账必须对账（decisions = kept+skipped+failed）',
  );
}

// ==================================================================== ① 冻结值与白名单（additive 只增不改）

test('票08 冻结值零改动：结果态三参数精确入表，既有四参数原值不变', () => {
  const s = FROZEN_PARAMS.snapshot;
  // 既有 06/20 冻结值：零改动
  assert.equal(s.QUIET_SIG_MS, 800);
  assert.equal(s.QUIET_ANY_MS, 300);
  assert.equal(s.MIN_INTERVAL_MS, 2000);
  assert.equal(s.MAX_WAIT_MS, 8000);
  // 19 定案结果态三参数（spec §7「结果态」行）：精确值
  assert.equal(s.SUBMIT_GRACE_MS, 5000);
  assert.equal(s.RESULT_MIN_GAP_MS, 1000);
  assert.equal(s.RESULT_CAP_PER_MIN, 15);
});

test('票08 结果态触发白名单：xhr/fetch/document 三型（document 型提交纳入；eventsource 不在触发面）', () => {
  assert.deepEqual([...RESULT_TRIGGER_RESOURCE_TYPES], ['xhr', 'fetch', 'document']);
});

test('票08 值指纹纯函数：同值同指纹、任何值变化即指纹变化、vSim 与 changedCount 可观察', () => {
  const v1 = { items: ['R1-a', 'R1-b', 'R1-c'], nodes: 3, total: 3, truncated: false };
  const v2 = { items: ['R2-a', 'R2-b', 'R2-c'], nodes: 3, total: 3, truncated: false };
  const v3 = { items: ['R1-a', 'R1-b', 'R1-c'], nodes: 3, total: 3, truncated: false };
  assert.equal(valueFingerprintHex(v1), valueFingerprintHex(v3), '同值同指纹');
  assert.notEqual(valueFingerprintHex(v1), valueFingerprintHex(v2), '任何值变化即指纹变化');
  assert.equal(valueSimilarity(v1, v3), 1, '同值 vSim=1');
  assert.equal(valueSimilarity(v1, v2), 0, '全变 vSim=0');
  assert.equal(valueChangedCount(v1, v2), 6, '3 个值全换 → 对称差 6');
  assert.equal(valueChangedCount(v1, { items: ['R1-a', 'R1-b'], nodes: 2, total: 2, truncated: false }), 1, '少一行 → 变化 1');
  assert.equal(valueSimilarity(null, v1), null, '缺一侧 → null（不可比，不伪造）');
  assert.equal(valueChangedCount(null, v1), null, '缺一侧 → null（不可比，不伪造）');
});

// ==================================================================== ② residual 收口（PROGRESS §3.1 两条 owner=08）

test('残留①：sink.emit 抛错（写盘 I/O 失败）→ manual-save 恰好一条 fail 终局，无 unhandledRejection', async () => {
  const h = makeStub('https://stub.internal/r1', { emitThrow: true });
  try {
    h.cap.handleManualSave({ page: { url: h.url } });
    await wait(120);
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions.length, 1, '应恰好一条终局留痕：' + JSON.stringify(d.decisions));
    assert.equal(d.decisions[0].decision, 'fail');
    assert.equal(d.decisions[0].why, 'manual-save');
    assert.match(d.decisions[0].error ?? '', /写盘异常/, 'error 应如实指认写盘异常：' + d.decisions[0].error);
    assert.equal(d.summary.failed, 1);
    assert.equal(d.summary.kept, 0);
    assertLedgerBalanced(d, '残留①');
    h.cap.flush();
    assert.equal(readDecisions(h.rawDir).decisions.length, 1, 'flush 不得重复记账');
    assert.equal(h.unhandled.length, 0, '不得产生 unhandledRejection（05 复核实测此前 = 1）：' + JSON.stringify(h.unhandled));
  } finally {
    h.close();
  }
});

test('残留①b：sink.emit 抛错 → submit-before 同样恰好一条 fail 终局', async () => {
  const h = makeStub('https://stub.internal/r1b', { emitThrow: true });
  try {
    h.cap.submitBefore({ page: { url: h.url } });
    await wait(120);
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions.length, 1, '应恰好一条终局留痕');
    assert.equal(d.decisions[0].decision, 'fail');
    assert.equal(d.decisions[0].why, 'submit-before');
    assertLedgerBalanced(d, '残留①b');
    assert.equal(h.unhandled.length, 0, '不得产生 unhandledRejection');
  } finally {
    h.close();
  }
});

test('残留②：页面已关闭时手动保存 → fail 决策留痕（不再静默丢弃）', async () => {
  // 路径 A：resolvePage 命中已关闭页 → fireNow 的 ps.closed 早期返回
  const h = makeStub('https://stub.internal/r2');
  try {
    h.markClosed(true);
    h.cap.handleManualSave({ page: { url: h.url } });
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions.length, 1, '应有恰好一条 fail 终局：' + JSON.stringify(d.decisions));
    assert.equal(d.decisions[0].decision, 'fail');
    assert.equal(d.decisions[0].why, 'manual-save');
    assert.match(d.decisions[0].error ?? '', /页面已关闭/);
    assertLedgerBalanced(d, '残留②A');
  } finally {
    h.close();
  }
});

test('残留②b：单页兜底遇到「唯一页面已关闭」→ fail 决策留痕（原 :433-440 静默 return）', async () => {
  const h = makeStub('https://stub.internal/r2b');
  try {
    h.markClosed(true);
    // URL 与 page.url 不同 → resolvePage 不命中 → 走单页兜底分支；唯一页面已关闭 → 原本静默 return
    h.cap.handleManualSave({ page: { url: 'https://nowhere.internal/other' } });
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions.length, 1, '应有恰好一条 fail 终局：' + JSON.stringify(d.decisions));
    assert.equal(d.decisions[0].decision, 'fail');
    assert.match(d.decisions[0].error ?? '', /已关闭/);
    assertLedgerBalanced(d, '残留②b');
  } finally {
    h.close();
  }
});

test('残留②c：submit-before 遇页面已关闭 → fail 决策留痕（同一 fireNow 早期返回）', async () => {
  const h = makeStub('https://stub.internal/r2c');
  try {
    h.markClosed(true);
    h.cap.submitBefore({ page: { url: h.url } });
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions.length, 1);
    assert.equal(d.decisions[0].decision, 'fail');
    assert.equal(d.decisions[0].why, 'submit-before');
    assertLedgerBalanced(d, '残留②c');
  } finally {
    h.close();
  }
});

// ==================================================================== ③ C 机制：SUBMIT_GRACE_MS 宽限免 min-interval

test('票08 C机制：submit 宽限内的 generic 候选不被 min-interval 压制（对照组：无 submit → 被压制）', async () => {
  // 对照组：上一次 kept 之后 ~50ms 的 generic 候选（值已变化）→ min-interval skip（06 冻结行为）
  const c = makeStub('https://stub.internal/ctl', { params: { MIN_INTERVAL_MS: 10000 } });
  try {
    c.setValue(['V0']);
    c.cap.handleSuggest({ why: 'dom-change', page: { url: c.url } });
    assert.ok(await waitUntil(() => readDecisions(c.rawDir).decisions.length >= 1), '首张应结算');
    c.setValue(['V1']); // 值已变——若非 min-interval 挡住本应 bypass keep
    c.cap.handleSuggest({ why: 'dom-change', page: { url: c.url } });
    assert.ok(await waitUntil(() => readDecisions(c.rawDir).decisions.length >= 2));
    const d = readDecisions(c.rawDir);
    assert.equal(d.decisions[1].decision, 'skip', '对照组：应被 min-interval 压制');
    assert.equal(d.decisions[1].skipReason, 'min-interval');
    assertLedgerBalanced(d, 'C机制对照组');
  } finally {
    c.close();
  }

  // 实验组：同节奏，但 100ms 前有 action.submit 落盘 → SUBMIT_GRACE_MS 内免除 → keep（bySubmitSeq 在行上）
  const g = makeStub('https://stub.internal/grace', { params: { MIN_INTERVAL_MS: 10000 } });
  try {
    g.setValue(['V0']);
    g.cap.handleSuggest({ why: 'dom-change', page: { url: g.url } });
    assert.ok(await waitUntil(() => readDecisions(g.rawDir).decisions.length >= 1), '首张应结算');
    g.cap.noteSubmitSeq(77, Date.now() - 100); // submit 到达序锚点（宽限窗口开启）
    g.setValue(['V1']);
    g.cap.handleSuggest({ why: 'dom-change', page: { url: g.url } });
    assert.ok(await waitUntil(() => readDecisions(g.rawDir).decisions.length >= 2));
    const d = readDecisions(g.rawDir);
    assert.equal(d.decisions[1].decision, 'keep', '宽限内应免除 min-interval 并 keep：' + JSON.stringify(d.decisions[1]));
    assert.equal(d.decisions[1].valueChanged, true, '该 keep 由值指纹旁路救回（D1）');
    // 结果态行携带 bySubmitSeq（结果态判定：候选建立在宽限窗口内）
    const row = g.rows.find((r) => r['bySubmitSeq'] !== undefined);
    assert.ok(row, '结果态快照行应携带 bySubmitSeq');
    assert.equal(row['bySubmitSeq'], 77);
    assertLedgerBalanced(d, 'C机制实验组');
  } finally {
    g.close();
  }
});

// ==================================================================== ④ D1 值指纹旁路 + 决策留痕

test('票08 D1：结构 sim=1.0 但值变化 → bypass dup 照常 keep；值未变 → 照常 dup skip；决策留痕带 valueFp/valueChanged/vSim', async () => {
  const h = makeStub('https://stub.internal/d1', { params: { MIN_INTERVAL_MS: 1 } });
  try {
    // #1 首拍（value=['V1']）→ keep（无可比对象）
    h.setValue(['V1']);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1));

    // #2 结构不变、值变 → sim=1.0 ≥ 0.92 但 valueChanged=true → bypass → keep（19 F5 难例）
    h.setValue(['V2']);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 2));

    // #3 结构不变、值未变 → dup skip（06 纯结构去重原样保留；值未变 → 不旁路）
    h.setValue(['V2']);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 3));
    await wait(80);

    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions[0].decision, 'keep');
    assert.equal(d.decisions[0].valueChanged, null, '首拍无可比对象 → valueChanged=null（不伪造）');
    assert.equal(d.decisions[1].decision, 'keep', '值变化必须 bypass dup：' + JSON.stringify(d.decisions[1]));
    assert.equal(d.decisions[1].valueChanged, true);
    assert.equal(d.decisions[1].vSim, 0, '全变 → vSim=0');
    assert.equal(typeof d.decisions[1].valueFp, 'string', 'keep 决策留痕必须带 valueFp');
    assert.equal(d.decisions[2].decision, 'skip');
    assert.equal(d.decisions[2].skipReason, 'dup', '值未变 → 06 结构去重照常生效');
    assert.equal(d.decisions[2].valueChanged, false, 'dup skip 也必须留 valueChanged');
    assert.equal(d.decisions[2].vSim, 1, '同值 → vSim=1');
    assertLedgerBalanced(d, 'D1');
    // 行内 valueFp 形态（23 反证辅证据读 valueFp.changed > 0；首拍无前值 → changed=null 如实缺省）
    const keptRows = h.rows.filter((r) => r['kind'] === 'snap.mark');
    assert.equal(keptRows.length, 2, '应恰好两张 kept（值变被救回，同值被去重）');
    assert.equal((keptRows[0]['valueFp'] as Record<string, unknown>).changed, null, '首拍 changed=null');
    assert.equal((keptRows[1]['valueFp'] as Record<string, unknown>).changed, 2, 'V1→V2 单值全换 → 对称差 2');
  } finally {
    h.close();
  }
});

// ==================================================================== ⑤ B 路径：after-response + no-change 前置门

test('票08 B路径：after-response 无变化 → skip no-change（不拍）；有变化 → 照常建快照', async () => {
  const h = makeStub('https://stub.internal/bpath', { params: { MIN_INTERVAL_MS: 1 } });
  try {
    // 基线：先 keep 一张（prevSig / prevValue 就位）
    h.setValue(['V1']);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1));

    // 无变化轮询：结构、值都与上次 kept 一致 → no-change 门拦下（不拍）
    h.cap.afterResponse(h.page, 'fetch');
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 2));
    await wait(60);
    let d = readDecisions(h.rawDir);
    assert.equal(d.decisions[1].decision, 'skip', '无变化轮询不应拍：' + JSON.stringify(d.decisions[1]));
    assert.equal(d.decisions[1].skipReason, 'no-change');
    assert.equal(d.decisions[1].why, 'after-response');
    assert.equal(d.summary.kept, 1, '无变化轮询不得产生新快照');

    // 有变化轮询：值变了 → 门开 → D1 bypass → keep（真实结果态）
    h.setValue(['V2']);
    h.cap.afterResponse(h.page, 'fetch');
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 3));
    await wait(60);
    d = readDecisions(h.rawDir);
    assert.equal(d.decisions[2].decision, 'keep', '有变化的结果态必须拍到：' + JSON.stringify(d.decisions[2]));
    assert.equal(d.decisions[2].why, 'after-response');
    assert.equal(d.decisions[2].valueChanged, true);
    assert.equal(h.rows.filter((r) => r['why'] === 'after-response').length, 1, 'after-response kept 行恰一张');
    assertLedgerBalanced(d, 'B路径');
  } finally {
    h.close();
  }
});

// ==================================================================== ⑥ 兜底三件套（ADD.*，仅结果态、不作用 important）

test('票08 same-value：与上一次 kept 结果态同值 → 合并（值与上次 kept 不同 → 06/旁路放行后由三件套压制）', async () => {
  const h = makeStub('https://stub.internal/sv', { params: { MIN_INTERVAL_MS: 1, RESULT_MIN_GAP_MS: 1 } });
  try {
    // #1 after-response 结果态 keep（value=V1 → lastResultValueFp=fp(V1)）
    h.setValue(['V1']);
    h.cap.afterResponse(h.page, 'fetch');
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1));
    // #2 dom-change（非结果态）值变 V2 → keep（prevValue=V2）
    h.setValue(['V2']);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 2));
    // #3 after-response 值回到 V1：门开（V2→V1 变了）、旁路放行（值变了）→ 三件套 same-value 压制
    h.setValue(['V1']);
    h.cap.afterResponse(h.page, 'fetch');
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 3));
    await wait(60);
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions[2].decision, 'skip');
    assert.equal(d.decisions[2].skipReason, 'same-value', '应被 same-value 合并：' + JSON.stringify(d.decisions[2]));
    assert.equal(d.summary.kept, 2);
    assertLedgerBalanced(d, 'same-value');
  } finally {
    h.close();
  }
});

test('票08 result-merge：与上一次 kept 结果态间隔 < RESULT_MIN_GAP_MS → 合并', async () => {
  const h = makeStub('https://stub.internal/rm', { params: { MIN_INTERVAL_MS: 1, RESULT_MIN_GAP_MS: 60000 } });
  try {
    h.setValue(['V1']);
    h.cap.afterResponse(h.page, 'fetch');
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1));
    h.setValue(['V2']); // 值变了（same-value 不触发）→ 只剩 result-merge 能压（间隔极小）
    h.cap.afterResponse(h.page, 'fetch');
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 2));
    await wait(60);
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions[1].decision, 'skip');
    assert.equal(d.decisions[1].skipReason, 'result-merge', '应被 result-merge 合并：' + JSON.stringify(d.decisions[1]));
    assertLedgerBalanced(d, 'result-merge');
  } finally {
    h.close();
  }
});

test('票08 result-cap：60s 内 kept 结果态达上限 → 其后结果态被压制；非结果态与 important 不受影响', async () => {
  const h = makeStub('https://stub.internal/cap', {
    params: { MIN_INTERVAL_MS: 1, RESULT_MIN_GAP_MS: 1, RESULT_CAP_PER_MIN: 3 },
    pollMs: 15,
  });
  try {
    // 4 个值各不相同的结果态候选：前 3 kept，第 4 被 result-cap 压制
    for (let i = 1; i <= 4; i++) {
      h.setValue(['V' + i]);
      h.cap.afterResponse(h.page, 'fetch');
      assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= i), '第 ' + i + ' 个候选应结算');
    }
    await wait(60);
    let d = readDecisions(h.rawDir);
    assert.equal(d.summary.kept, 3, 'cap=3 → 恰 3 张 kept 结果态：' + JSON.stringify(d.summary));
    assert.equal(d.decisions[3].decision, 'skip');
    assert.equal(d.decisions[3].skipReason, 'result-cap', '第 4 个应被 result-cap 压制：' + JSON.stringify(d.decisions[3]));

    // 非结果态（dom-change、无 submit 锚点）不受 cap 约束 → keep
    h.setValue(['V5']);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 5));
    d = readDecisions(h.rawDir);
    assert.equal(d.decisions[4].decision, 'keep', '非结果态不得被 cap 压制：' + JSON.stringify(d.decisions[4]));

    // important（manual-save）不受 cap 约束 → keep-important（票面 checkbox：与 05 important 旁路互不冲突）
    h.cap.handleManualSave({ page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 6));
    d = readDecisions(h.rawDir);
    assert.equal(d.decisions[5].decision, 'keep-important', 'important 不得被 cap 压制：' + JSON.stringify(d.decisions[5]));
    assertLedgerBalanced(d, 'result-cap');
  } finally {
    h.close();
  }
});

// ==================================================================== ⑦ bySubmitSeq 到达序标注

test('票08 bySubmitSeq：结果态行携带最近 submit 的 seq；submit-before/宽限外行不带', async () => {
  const h = makeStub('https://stub.internal/anchor', { params: { MIN_INTERVAL_MS: 1 } });
  try {
    h.setValue(['V1']);
    // submit-before（important，前置态）→ 行不得带 bySubmitSeq
    h.cap.submitBefore({ page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1));
    // submit 到达（锚点=101，刚落盘）→ 宽限内的 dom-change 是结果态 → 行带 bySubmitSeq=101
    h.cap.noteSubmitSeq(101, Date.now());
    h.setValue(['V2']); // 值变化 → D1 旁路放行（结构不变），keep
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 2));
    // 宽限过期的 submit 锚点（注入 6s 前的落盘时刻，避免真实等待）→ 非结果态 → 行不带
    h.setValue(['V3']);
    h.cap.noteSubmitSeq(101, Date.now() - 6000);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 3));
    await wait(80);
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions[0].why, 'submit-before');
    assert.equal(d.decisions[0].decision, 'keep-important');
    const rows = h.rows.filter((r) => r['kind'] === 'snap.mark');
    assert.equal(rows.length, 3, '应恰好三张 kept：' + JSON.stringify(d.decisions.map((x) => [x.why, x.decision, x.skipReason])));
    assert.equal(rows[0]['bySubmitSeq'], undefined, 'submit-before 是前置态，不得带 bySubmitSeq（23 定案显式排除）');
    assert.equal(rows[1]['bySubmitSeq'], 101, '宽限内的结果态行应带 bySubmitSeq');
    assert.equal(rows[2]['bySubmitSeq'], undefined, '宽限过期后的普通 dom-change 不带 bySubmitSeq');
    assertLedgerBalanced(d, 'bySubmitSeq');
  } finally {
    h.close();
  }
});

// ==================================================================== ⑧ snapshotId 与落盘文件编号同源（stub 侧）

test('票08 snapshotId 口径：行内 id 与 shot 文件名严格同源；fail 路径消耗的编号不复用、无 ±1 错位', async () => {
  const h = makeStub('https://stub.internal/id', { params: { MIN_INTERVAL_MS: 1, RESULT_MIN_GAP_MS: 1 }, structEnabled: false });
  try {
    h.setValue(['V1']);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1));
    const d = readDecisions(h.rawDir);
    assertLedgerBalanced(d, 'snapshotId');
    const row = h.rows[0];
    const shot = row['shot'] as { ref: { file: string } };
    assert.equal(shot.ref.file, 'blobs/shot/' + row['snapshotId'] + '-v.png', 'shot 文件名与行内 snapshotId 严格同源');
    assert.ok(fs.existsSync(path.join(h.rawDir, 'blobs', 'shot', String(row['snapshotId']) + '-v.png')), 'shot 文件真实存在');
  } finally {
    h.close();
  }
});

test('票08 snapshotId 口径：行未落盘（写盘异常 fail）→ 编号被消耗但不复用，后续 kept 严格递增', async () => {
  const h = makeStub('https://stub.internal/id2', { params: { MIN_INTERVAL_MS: 1, RESULT_MIN_GAP_MS: 1 }, structEnabled: false });
  try {
    h.setValue(['V1']);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 1));
    // emit 抛错 → fail 终局（该编号被消耗、无行、无孤儿文件）
    h.setEmitThrow(true);
    h.setValue(['V2']);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 2));
    // 恢复 → 新 kept 的编号必须跳过 fail 消耗的编号（不复用、不错位）
    h.setEmitThrow(false);
    h.setValue(['V3']);
    h.cap.handleSuggest({ why: 'dom-change', page: { url: h.url } });
    assert.ok(await waitUntil(() => readDecisions(h.rawDir).decisions.length >= 3));
    await wait(80);
    const d = readDecisions(h.rawDir);
    assert.equal(d.decisions[1].decision, 'fail');
    assert.match(d.decisions[1].error ?? '', /写盘异常/);
    const ids = h.rows.map((r) => String(r['snapshotId']));
    assert.equal(ids.length, 2, '两张 kept 行');
    assert.notEqual(ids[1], ids[0], 'fail 消耗的编号不得被复用');
    assert.ok(ids[1] > ids[0], '编号严格递增');
    for (const r of h.rows) {
      const shot = r['shot'] as { ref: { file: string } };
      assert.equal(shot.ref.file, 'blobs/shot/' + r['snapshotId'] + '-v.png', 'shot 文件名与行内 snapshotId 严格同源');
    }
    assertLedgerBalanced(d, 'snapshotId-fail');
  } finally {
    h.close();
  }
});

// ==================================================================== ⑨ 集成证据：真实 capture-child + 真实 Chromium

const REPO_ROOT = path.resolve(__dirname, '..', '..');

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  recv: number;
  page: { url: string; title?: string };
  [k: string]: unknown;
}

function startFixture(): Promise<Record<string, string> & { close: () => void }> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as {
    startFixture: () => Promise<Record<string, string> & { close: () => void }>;
  };
  return mod.startFixture();
}

function runCapture(runDir: string, url: string, driver: string, env: Record<string, string>): Promise<{ code: number; out: string }> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  return new Promise((resolve, reject) => {
    // `--profile light`（轻量档：视频/长图关）：本票判据不涉及视频，关掉 screencast 可显著降低
    // 全量套件并行 headful run 的 CPU 争用（判据 flaky 防护，07-D7 教训）。
    const child = spawn(process.execPath, [script, '--run-dir', runDir, '--url', url, '--demo', driver, '--demo-stop', 'float', '--profile', 'light'], {
      cwd: REPO_ROOT,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (b: Buffer) => (out += b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => (out += b.toString('utf8')));
    const killer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }, 300000);
    child.on('error', (e) => {
      clearTimeout(killer);
      reject(e);
    });
    child.on('exit', (code) => {
      clearTimeout(killer);
      if (process.env.AC_RESULT_VERBOSE) console.log(out);
      resolve({ code: typeof code === 'number' ? code : 1, out });
    });
  });
}

function readRows(runDir: string): Row[] {
  const timeline = path.join(runDir, 'raw', 'timeline.ndjson');
  assert.ok(fs.existsSync(timeline), '应产出 raw/timeline.ndjson');
  return fs
    .readFileSync(timeline, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
}

/** 断言一张 snap.mark 行的 struct 文件存在、sha256 自洽、且内容含指定哨兵文本（结果内容可复核）。 */
function assertStructHasMarker(row: Row, runDir: string, label: string): void {
  const st = row['struct'] as { ref?: { file: string; sha256: string } } | undefined;
  assert.ok(st && st.ref, label + '应有 struct 引用');
  const structPath = path.join(runDir, 'raw', st!.ref!.file);
  assert.ok(fs.existsSync(structPath), label + ' struct 文件存在：' + st!.ref!.file);
  const buf = fs.readFileSync(structPath);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  assert.equal(st!.ref!.sha256, sha, label + ' struct sha256 自洽');
  assert.ok(buf.toString('utf8').includes('RESULT-MARKER-DEMO_Q_123'), label + ' struct 内容含结果哨兵（整页刷新结果被拍到）');
}

test('票08 集成：document 型提交 / 无变化轮询 / 连续刷新风暴——结果态不丢且被 cap 有效压制', async (t) => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-result-e2e-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  try {
    // 判据确定性（无墙钟竞态）：固定点击节奏 + 固定服务端延迟（driver/fixture 内）+ 注入小静默窗口
    // 与小合并间隔；MIN_INTERVAL_MS / RESULT_CAP_PER_MIN 保持冻结默认（2000 / 15）——
    // 结果态不被 min-interval 吞掉只能靠 submit 宽限；cap 上限必须由冻结值自身约束。
    const { code, out } = await runCapture(
      runDir,
      fixture['submitRefreshUrl'],
      'fixture/demo-driver-result.js',
      { AC_PARAMS_JSON: JSON.stringify({ snapshot: { QUIET_SIG_MS: 200, QUIET_ANY_MS: 100, RESULT_MIN_GAP_MS: 500 } }) },
    );
    assert.equal(code, 0, '采集子进程应正常退出（exit=' + code + '）\n' + out.slice(-2000));
    const rows = readRows(runDir);
    const snaps = rows.filter((r) => r.kind === 'snap.mark');
    const doc = JSON.parse(fs.readFileSync(path.join(runDir, 'raw', 'meta', 'snapshots.json'), 'utf8')) as DecisionFile;
    console.log('[票08] snap 决策汇总：' + JSON.stringify(doc.summary));
    console.log('[票08] after-response 行数：' + snaps.filter((r) => r.why === 'after-response').length);

    await t.test('⑨-0 时间线基线不回退（首行/末行/seq 单调）+ 台账对账（05 语义不回退）', () => {
      assert.equal(rows[0].kind, 'meta.session');
      assert.equal(rows[rows.length - 1].kind, 'meta.seal');
      for (let i = 1; i < rows.length; i++) assert.ok(rows[i].seq > rows[i - 1].seq, 'seq 全局单调');
      assertLedgerBalanced(doc, '集成台账');
    });

    await t.test('⑨-1 document 型提交：结果态被拍到且可复核（bySubmitSeq 锚点 / submit-before 承载，22 carry-over 收口）', () => {
      const submitRow = rows.find((r) => r.kind === 'action.submit' && String(r.page?.url || '').includes('/submit-refresh'));
      assert.ok(submitRow, '应有 action.submit 行');
      // document 型响应确实进入了结果态触发面（白名单含 document）：net.response(document) 行必须存在。
      const docResp = rows.find(
        (r) => r.kind === 'net.response' && (r as Record<string, unknown>).resourceType === 'document' &&
          String(r.page?.url || '').includes('/submit-refresh/result'),
      );
      assert.ok(docResp, 'document 型响应应有 net.response 行（触发白名单纳入 document 的前提事实）');
      // 宽限过期后的后续导航不得携带旧 submit 锚点（goto result-lab 的 nav 行不带 bySubmitSeq）
      const labNav = snaps.find((r) => String(r.page?.url || '').includes('/result-lab') && r.why === 'nav');
      if (labNav) assert.equal(labNav['bySubmitSeq'], undefined, '宽限过期后的导航快照不得携带旧 submit 锚点');

      const resultSnap = snaps.find(
        (r) => r['bySubmitSeq'] === submitRow!.seq && String(r.page?.url || '').includes('/submit-refresh/result'),
      );
      // 结果页 struct 哨兵（结果内容被拍到的可复核事实）：
      //  - 首选 = bySubmitSeq 锚定的结果态行（主证据 = bySubmitSeq === submit.seq，23 消费）；
      //  - 如实边界：submit-before 与 GET 导航的提交竞态**无法从 Node 侧消除**（原型 19 已登记「api 秒回时
      //    net.response 先于 submit-before 截图落地」；实测 Playwright evaluate 会跨导航 commit——
      //    结构/值指纹可能一落旧文档、一落新文档）。若 submit-before 完整捕获了结果页状态，结果态行会被
      //    06 dup 判定如实判重（sim ≥ 阈值且值未变）——此时结果内容由紧邻的 submit-before 快照承载，
      //    struct 哨兵必须可在该行复核。两条路径都等价于「整页刷新的结果态在档案里」。
      if (resultSnap) {
        assert.equal(resultSnap['important'], 0, 'document 型结果态行照常按 generic 参与 06 判定（非 important）');
        const vf = resultSnap['valueFp'] as Record<string, unknown> | undefined;
        assert.ok(vf && typeof vf.fp === 'string', '结果态行应带 valueFp 维度：' + JSON.stringify(vf));
        const sbDecision = doc.decisions.find((d) => d.why === 'submit-before' && String(d.page).endsWith('/submit-refresh'));
        const capturedResult =
          (typeof vf!.changed === 'number' && vf!.changed > 0) ||
          (sbDecision != null && sbDecision.valueFp === vf!.fp);
        assert.ok(capturedResult, '结果态必须在档案中（结果态行首捕或 submit-before 已捕获同值）：' +
          JSON.stringify({ resultRow: vf, submitBefore: sbDecision && sbDecision.valueFp }));
        assertStructHasMarker(resultSnap, runDir, '结果态行');
        console.log('  [⑨-1] 路径 A：结果态行携带 bySubmitSeq=' + resultSnap['bySubmitSeq'] + '，valueFp.changed=' + (vf as Record<string, unknown>).changed);
      } else {
        const dupDecision = doc.decisions.find(
          (d) => d.decision === 'skip' && String(d.page).includes('/submit-refresh/result'),
        );
        assert.ok(dupDecision, '结果态行若被去重，决策留痕必须可查（不静默）：' + JSON.stringify(doc.decisions.map((d) => [d.why, d.decision, d.skipReason])));
        const sbSnap = [...snaps].reverse().find(
          (r) => r.why === 'submit-before' && String(r.page?.url || '').endsWith('/submit-refresh'),
        );
        assert.ok(sbSnap, 'submit-before 快照应存在');
        assertStructHasMarker(sbSnap!, runDir, 'submit-before 行');
        console.log('  [⑨-1] 路径 B：结果态被 submit-before 快照承载（结果态行被 06 dup 如实判重：' + dupDecision!.skipReason + '）');
      }
    });

    await t.test('⑨-2 无变化轮询：after-response 候选被 no-change 前置门拦下（不拍、留痕）', () => {
      const noChange = doc.decisions.filter((d) => d.skipReason === 'no-change');
      assert.ok(noChange.length >= 1, '应有 no-change skip 留痕（两次轮询）：' + JSON.stringify(doc.summary.skipReasons));
      for (const d of noChange) {
        assert.equal(d.why, 'after-response', 'no-change 门只作用于 after-response 候选');
        assert.equal(d.valueChanged, false, 'no-change 判定必须基于「值未变」的可观察读数');
        assert.equal(typeof d.valueFp, 'string', 'no-change 决策留痕带 valueFp');
        assert.ok((d.sim as number) >= 0.92, 'no-change 判定必须基于「结构 sim ≥ 阈值」的读数');
      }
    });

    await t.test('⑨-3 连续刷新风暴：结果态不丢（值变化结果被拍到）且值指纹旁路真实生效', () => {
      const resultRows = snaps.filter((r) => r.why === 'after-response');
      assert.ok(resultRows.length >= 8, '值变化的结果态应被拍到（实际 ' + resultRows.length + '，无旁路/宽限时 ≈ 0）');
      for (const r of resultRows) {
        const vf = r['valueFp'] as Record<string, unknown>;
        assert.ok(vf && typeof vf.changed === 'number' && vf.changed > 0, '每张结果态行 valueFp.changed > 0：' + JSON.stringify(vf));
      }
      // F5 难例：结构 sim ≥ 0.92 但值变化 → 被 D1 旁路救回（decision=keep 而非 bypass-important）
      const bypassed = resultRows.filter((r) => {
        const sim = r.sim as { score?: number; decision?: string } | undefined;
        return sim && typeof sim.score === 'number' && sim.score >= 0.92 && sim.decision === 'keep';
      });
      assert.ok(bypassed.length >= 1, '应有 sim ≥ 0.92 仍 keep 的值变化结果态（D1 旁路生效）：' + bypassed.length);
      // bySubmitSeq 到达序一致性：每张结果态行的 bySubmitSeq = 该行之前最近一次 action.submit 的 seq
      let lastSubmitSeq: number | null = null;
      for (const r of rows) {
        if (r.kind === 'action.submit') lastSubmitSeq = r.seq;
        if (r.kind === 'snap.mark' && r.why === 'after-response') {
          assert.equal(r['bySubmitSeq'], lastSubmitSeq, '结果态行 bySubmitSeq 应等于最近 submit 的 seq（到达序）');
        }
      }
      // 旁路一致性：任何 dup skip 的 valueChanged 都不得为 true（值变了就不许判重）
      const badDup = doc.decisions.filter((d) => d.skipReason === 'dup' && d.valueChanged === true);
      assert.equal(badDup.length, 0, '不得出现「值已变化仍被判重」的决策：' + JSON.stringify(badDup));
    });

    await t.test('⑨-4 连续刷新风暴：同一分钟内 kept 结果态 ≤ RESULT_CAP_PER_MIN=15（冻结值）且 cap 真实绑定', () => {
      const resultRows = snaps.filter((r) => r.why === 'after-response');
      // 滚动 60s 窗口逐行核验（同一分钟内 ≤ 15）
      for (let i = 0; i < resultRows.length; i++) {
        const inWindow = resultRows.filter((r) => r.ts <= resultRows[i].ts && resultRows[i].ts - r.ts < 60000);
        assert.ok(
          inWindow.length <= 15,
          '第 ' + i + ' 张结果态行的 60s 窗口内已有 ' + inWindow.length + ' 张（> RESULT_CAP_PER_MIN=15）',
        );
      }
      assert.ok(doc.summary.skipReasons['result-cap'] >= 1, 'cap 必须真实绑定（应出现 result-cap skip 留痕）：' + JSON.stringify(doc.summary.skipReasons));
    });

    await t.test('⑨-5 additive 总验证：06 既有决策路径零漂移（min-interval 照常、dup 留痕、决策带值指纹维度）', () => {
      // 决策留痕：keep 与 skip（dup/no-change/三件套）均带 valueFp / valueChanged / vSim；
      // min-interval skip 在指纹求值**之前**短路（既有行为，与今天一致）→ 不要求带值指纹维度。
      for (const d of doc.decisions) {
        if (d.decision === 'fail' || d.skipReason === 'min-interval') continue;
        assert.equal(typeof d.valueFp, 'string', 'keep/skip 决策应带 valueFp：' + JSON.stringify(d).slice(0, 200));
        assert.ok(d.valueChanged === true || d.valueChanged === false || d.valueChanged === null);
        assert.ok(d.vSim === null || (typeof d.vSim === 'number' && d.vSim >= 0 && d.vSim <= 1));
      }
      // submit 宽限生效：本 run 的 after-response 候选全部在宽限内，不得被 min-interval 压制
      const minSkips = doc.decisions.filter((d) => d.skipReason === 'min-interval');
      for (const d of minSkips) {
        assert.notEqual(d.why, 'after-response', 'submit 宽限内的 after-response 不应被 min-interval 压制：' + JSON.stringify(d));
      }
      // submit-before 全部照常 kept（important 旁路不回退）：连续点击下间隔远小于 MIN_INTERVAL_MS
      const sb = snaps.filter((r) => r.why === 'submit-before');
      assert.ok(sb.length >= 20, '连续提交的 submit-before 快照应全部旁路 kept（实际 ' + sb.length + '）');
      for (const r of sb) assert.equal(r.important, 1, 'submit-before 必须 important=1');
      // 决策留痕 params 展示结果态三参数（实际生效值）
      assert.equal(doc.params.SUBMIT_GRACE_MS, 5000);
      assert.equal(doc.params.RESULT_MIN_GAP_MS, 500, '注入值应如实展示（本 run 经 AC_PARAMS_JSON 覆盖）');
      assert.equal(doc.params.RESULT_CAP_PER_MIN, 15, 'cap 未注入 → 冻结默认值生效');
    });

    await t.test('⑨-6 snapshotId 与落盘文件编号口径统一（shot + struct 严格同源，无孤儿文件、无复用）', () => {
      const ids = snaps.map((r) => String(r['snapshotId']));
      assert.ok(new Set(ids).size === ids.length, 'snapshotId 不得复用');
      const shotFiles = new Set<string>();
      for (const r of snaps) {
        const id = String(r['snapshotId']);
        const shot = r['shot'] as { ref: { file: string; sha256: string; size: number } };
        assert.equal(shot.ref.file, 'blobs/shot/' + id + '-v.png', 'shot 文件名与行内 snapshotId 同源');
        const st = r['struct'] as { ref: { file: string; sha256: string } | null };
        if (st && st.ref) {
          assert.equal(st.ref.file, 'blobs/struct/' + id + '.json', 'struct 文件名与行内 snapshotId 同源');
          const p = path.join(runDir, 'raw', st.ref.file);
          assert.ok(fs.existsSync(p), 'struct 文件存在');
          const buf = fs.readFileSync(p);
          assert.equal(st.ref.sha256, crypto.createHash('sha256').update(buf).digest('hex'), 'struct sha256 自洽');
        }
        const sp = path.join(runDir, 'raw', shot.ref.file);
        assert.ok(fs.existsSync(sp), 'shot 文件存在：' + shot.ref.file);
        const buf = fs.readFileSync(sp);
        assert.equal(shot.ref.size, buf.length, 'shot size 自洽');
        assert.equal(shot.ref.sha256, crypto.createHash('sha256').update(buf).digest('hex'), 'shot sha256 自洽');
        shotFiles.add(shot.ref.file);
      }
      // 无孤儿：blobs/shot/ 下的视口截图必须全部被行引用（失败路径已清理，不产生 ±1 错位或孤儿）
      const dir = path.join(runDir, 'raw', 'blobs', 'shot');
      const onDisk = fs.readdirSync(dir).filter((f) => f.endsWith('-v.png')).map((f) => 'blobs/shot/' + f);
      for (const f of onDisk) assert.ok(shotFiles.has(f), 'shot 目录出现未被行引用的孤儿文件：' + f);
    });
  } finally {
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    if (!process.env.AC_RESULT_KEEP) {
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    } else {
      console.log('[票08] run 目录保留在：' + runDir);
    }
  }
});
