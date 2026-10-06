/**
 * tests/p1-emit-contract.test.ts — RC-KL-1 回归锁：`emit` 三态契约（票 20 P-1 · Option B）
 *
 * ## 被测缺陷（RC closure 实测确认，非推断）
 *
 * `SessionBoot.emitRow` 返回 `boolean`：缓冲（行必写、seq 待定）与丢弃（行不会写）**都得到 true**。
 * `capture-child.emitRowWithSeq` 再把该 boolean 压成 `number | null`（seq 只在 `onRowWritten` 回调里捕获）。
 * 于是 `SnapshotCapture` 眼里的 `written == null` 同时意味着两件**语义相反**的事：
 *   - 「行已入缓冲、后续保证补写」⇒ **blob 必须保留**；
 *   - 「行被丢弃、永远不会写」⇒ blob 可以删。
 * 快照层无法区分，于是**一律删**。20s cap 超时（`FIRST_ROW_GATE_WAIT_CAP_MS`）恰好制造前一种情形：
 * 行进了 buffer、`seq` 仍 null → 截图被删 → 随后 `ensureSessionRow` 把 buffer 补写 →
 * `snap.mark` 行落盘却指向已删除文件 ⇒ **dangling ref**。
 * 探针实证：`.scratch/t20-review-4/probe-p1-timeout.cjs` → `dangling=[{seq:2,file:'blobs/shot/snap-00001-v.png'}]`。
 * **与 `snapshot.ts` 旧注释「档案仍自洽，不会产生断链引用」相反。**
 *
 * ## 契约（本次修复的最小面）
 *
 * `SnapshotSink.emit` 改为返回**显式三态**（由**拥有状态知识的 session-boot** 给出，snapshot 不得自行重判）：
 *   - `{ state:'written', seq }` —— 已定序 ⇒ blob 保留；
 *   - `{ state:'buffered' }`        —— **所有权已转给 writer，后续保证写** ⇒ blob 保留，**不记 fail**；
 *   - `{ state:'dropped', reason }` —— writer 明确未接受 ⇒ 此时才允许删 blob / 记 fail。
 *
 * `buffered` **不得**伪造 seq；`dropped` **不得**被映射成 buffered（否则退化成「所有 null 都保留 blob」）。
 *
 * ## 四类用例
 *
 * | # | 类 | 断言要点 |
 * |---|---|---|
 * | A | immediate written | seq 真实可得；blob 保留；ref 可达；无新 fail |
 * | B | buffered then flushed | 返回 `buffered`；blob 保留；首行建立后补写落盘；dangling=0 |
 * | C | **20s cap 超时（原缺陷）** | 返回 `buffered`；**blob 不得被删**；补写后 dangling=0；台账不自相矛盾 |
 * | D | true dropped | blob **可以**删；不得出现引用它的 timeline 行；fail 诚实记录 |
 *
 * 每条都断言**可观测事实**（磁盘文件是否存在、时间线有无该行、台账计数），
 * 而非仅「返回了什么」—— 这样即便契约字段改名，用例依然有效。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import type { Page } from 'playwright';
import { FROZEN_PARAMS } from '../src/capture/params';
import { SnapshotCapture, type SnapshotSink } from '../src/capture/snapshot';
import { TimelineWriter, readTimelineRows, type TimelineRowInput } from '../src/timeline/writer';
import { SessionBoot } from '../src/timeline/session-boot';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';

after(() => {
  cleanupAllTempDirs();
});

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const URL_APP = 'https://p1.internal/app';

// ---------------------------------------------------------------- 最小 page stub

interface PageStub {
  page: Page;
  setShot(fn: (opts: { path: string }) => Promise<void>): void;
}

function makePageStub(url: string): PageStub {
  const handlers: Record<string, Array<(...a: unknown[]) => void>> = {};
  let closed = false;
  let shotImpl = async (_opts: { path: string }): Promise<void> => {
    throw new Error('stub 不应触发截图');
  };
  const page = {
    url: () => url,
    title: async () => 'STUB-TITLE',
    isClosed: () => closed,
    frames: () => [] as unknown[],
    // since*≈0 ⇒ 候选不会自行进入稳定态（本文件只核「行↔文件」一致性）
    evaluate: async () => ({ lastSig: Date.now(), lastAny: Date.now(), lastLongTask: Date.now() }),
    on: (event: string, cb: (...a: unknown[]) => void) => {
      (handlers[event] = handlers[event] ?? []).push(cb);
    },
    screenshot: async (opts: { path: string }) => shotImpl(opts),
  };
  return {
    page: page as unknown as Page,
    setShot(fn) {
      shotImpl = fn;
    },
  };
}

// ---------------------------------------------------------------- 三态 sink（生产接线复刻）

/** `SnapshotSink.emit` 的返回契约（三态）。 */
type EmitOutcome = { state: 'written'; seq: number } | { state: 'buffered' } | { state: 'dropped'; reason: string };

/**
 * 复刻 `capture-child.ts` 的 `emitRowWithOutcome`，**直接调用生产的 {@link SessionBoot.submitRow}**。
 *
 * ⚠️ 刻意**不**在测试里自己拼三态：那样会让本文件绕过被测的生产代码，
 * 导致「`submitRow` 把buffered 谎报成 dropped」这类变异**杀不掉**（实测已踩到：变异 1 未被杀死）。
 * 本helper 只做 seq 捕获与形状透传，**三态的判定权完全交给生产实现**。
 */
function makeBootSink(writer: TimelineWriter): { boot: SessionBoot; emit(input: TimelineRowInput): EmitOutcome } {
  let seqCapture: ((row: { seq: number }) => void) | null = null;
  const boot = new SessionBoot(writer, {
    onWarn: () => {},
    onRowWritten: (_input, row) => {
      if (seqCapture) seqCapture(row);
    },
  });
  return {
    boot,
    emit(input): EmitOutcome {
      // seq 只从 onRowWritten 回调捕获（与 capture-child 同一手法、同一真值来源）。
      seqCapture = () => {};
      try {
        return boot.submitRow(input);
      } finally {
        seqCapture = null;
      }
    },
  };
}

// ---------------------------------------------------------------- 可观测事实校验

/**磁盘上是否存在 shot 文件（拍过就会写；被删则不存在）。 */
function shotFiles(rawDir: string): string[] {
  try {
    return fs.readdirSync(path.join(rawDir, 'blobs', 'shot')).map((f) => 'blobs/shot/' + f);
  } catch {
    return [];
  }
}

/** 时间线里 snap.mark 引用的文件（区分「行是否落盘」与「引用是否可达」）。 */
function snapMarkRefs(rawDir: string): Array<{ seq: number; file: string; exists: boolean }> {
  const out: Array<{ seq: number; file: string; exists: boolean }> = [];
  for (const r of readTimelineRows(rawDir)) {
    if (r.kind !== 'snap.mark') continue;
    const refs: string[] = [];
    const shot = r.shot as { ref?: { file?: string } } | undefined;
    if (shot?.ref?.file) refs.push(shot.ref.file);
    const st = r.struct as { ref?: { file?: string } } | undefined;
    if (st?.ref?.file) refs.push(st.ref.file);
    for (const f of refs) out.push({ seq: Number(r.seq), file: f, exists: fs.existsSync(path.join(rawDir, f)) });
  }
  return out;
}

interface DecisionRec {
  decision: string;
  why: string;
  ts?: number;
  error?: string;
}

function decisionList(rawDir: string): DecisionRec[] {
  try {
    const f = JSON.parse(fs.readFileSync(path.join(rawDir, 'meta', 'snapshots.json'), 'utf8'));
    return (f.decisions ?? []) as DecisionRec[];
  } catch {
    return [];
  }
}

/** 台账与时间线自相矛盾数：决策记 fail「行未落盘」，但同 why 的 snap.mark 行确实在时间线里。 */
function ledgerContradictions(rawDir: string): number {
  const marks = readTimelineRows(rawDir).filter((r) => r.kind === 'snap.mark');
  let n = 0;
  for (const d of decisionList(rawDir)) {
    if (d.decision !== 'fail' || !/行未落盘/.test(d.error ?? '')) continue;
    if (marks.some((m) => m.why === d.why && Math.abs(Number(m.ts) - Number(d.ts ?? 0)) < 5)) n++;
  }
  return n;
}

// ---------------------------------------------------------------- 场景搭建

interface Built {
  rawDir: string;
  boot: SessionBoot;
  writer: TimelineWriter;
  cap: SnapshotCapture;
  results: EmitOutcome[];
}

/**
 * 通用搭建：真实 `TimelineWriter` + 真实 `SessionBoot` + 真实 `SnapshotCapture`。
 *
 * @param opts.gate `'gate'` = 提供真实首行门等待（生产同形）；`'never'` = **不提供**
 *   `awaitSessionRow`，等价于「20s cap 耗尽后继续」（生产里就是首行门迟迟不开）。
 * @param opts.capMs 首行门等待上限（测试内调小；生产仍为 `FIRST_ROW_GATE_WAIT_CAP_MS` = 20s）。
 * @param opts.preSeal `true` = 搭建后立刻封口 writer（构造 true dropped 场景）。
 */
async function build(
  opts: { gate: 'gate' | 'never'; capMs: number; preSeal?: boolean },
): Promise<Built> {
  const rawDir = createTempDir('ac-p1-emit-');
  const writer = new TimelineWriter(rawDir);
  const { boot, emit } = makeBootSink(writer);
  const stub = makePageStub(URL_APP);
  stub.setShot(async (o) => {
    fs.writeFileSync(o.path, Buffer.from('P1-PNG'));
  });
  const results: EmitOutcome[] = [];
  const cap = new SnapshotCapture(
    {
      emit(input: TimelineRowInput) {
        const r = emit(input);
        results.push(r);
        return r;
      },
    } as unknown as SnapshotSink,
    {
      params: FROZEN_PARAMS.snapshot,
      rawDir,
      structEnabled: false, // 本文件只核「截图 ref ↔ 磁盘文件」；结构 ref 走同一条清理分支
      firstRowGateWaitCapMs: opts.capMs,
      ...(opts.gate === 'gate' ? { awaitSessionRow: () => boot.whenSessionRowWritten() } : {}),
    },
  );
  cap.wire(stub.page);
  if (opts.preSeal) writer.seal('p1-preseal');
  return { rawDir, boot, writer, cap, results };
}

/** 触发一次会拍截图的 keep 候选（submit-before 是前置态，票08 定案会拍）。 */
function shoot(cap: SnapshotCapture): void {
  cap.submitBefore({ page: { url: URL_APP } });
}

/**
 * 等候选结算。
 *
 * ⚠️ 为什么 B 要等「cap + 余量」而不是几十毫秒：带 `awaitSessionRow` 时，
 * `fireNow` 会**同步等首行门**，而首行门在测试里直到我们手动 `ensureSessionRow` 才打开
 * ⇒ `emit` 必然发生在 cap耗尽之后。等不够就会读到「emit 次数 0」这种假失败。
 * （用例 C 反而必须等够 —— 它断言的正是「cap 耗尽后仍照常发出」。）
 */
async function settle(capWaitMs: number): Promise<void> {
  await wait(capWaitMs + 250);
}

// ---------------------------------------------------------------- A · immediate written

test('A · immediate written：首行已落盘 ⇒written + 真实 seq；blob 保留、ref 可达、无 fail', async () => {
  const { rawDir, boot, writer, cap, results } = await build({ gate: 'gate', capMs: 2000 });
  try {
    boot.ensureSessionRow({ kind: 'meta.session', ts: Date.now(), page: { url: URL_APP } });
    shoot(cap);
    await settle(0);
    writer.seal('p1-a');
    await wait(30);

    assert.equal(results.length, 1, '应恰好产生一次 snap.mark emit');
    const r = results[0];
    assert.equal(r.state, 'written', '首行已落盘 ⇒ 必须 written（实得 ' + JSON.stringify(r) + '）');
    assert.equal(r.state === 'written' ? typeof r.seq : 'n/a', 'number', 'written 必须带正式 seq');

    assert.equal(shotFiles(rawDir).length, 1, '截图必须保留');
    const refs = snapMarkRefs(rawDir);
    assert.equal(refs.length, 1, '时间线必须有一条 snap.mark');
    assert.equal(refs[0].exists, true, 'ref 必须可达（不得断链）');
    assert.equal(decisionList(rawDir).filter((d) => d.decision === 'fail').length, 0, '正常路径不得有 fail');
    assert.equal(ledgerContradictions(rawDir), 0, '台账与时间线不得矛盾');
  } finally {
    fs.rmSync(rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- B · buffered then flushed

test('B · buffered then flushed：返回 buffered、不伪造 seq、blob 保留；首行建立后补写，dangling=0', async () => {
  const CAP = 2000;
  const { rawDir, boot, writer, cap, results } = await build({ gate: 'gate', capMs: CAP });
  try {
    shoot(cap); // 首行尚未落盘 ⇒ 必被缓冲
    await settle(CAP);

    assert.equal(results.length, 1, '应产生一次 snap.mark emit');
    const r = results[0];
    assert.equal(r.state, 'buffered', '首行未落盘 ⇒ 必须 buffered（实得 ' + JSON.stringify(r) + '）');
    assert.equal(
      Object.prototype.hasOwnProperty.call(r, 'seq'),
      false,
      'buffered 不得携带 seq（更不得伪造）',
    );
    assert.equal(shotFiles(rawDir).length, 1, 'buffered 期间截图必须保留');

    boot.ensureSessionRow({ kind: 'meta.session', ts: Date.now(), page: { url: URL_APP } });
    await wait(80);
    writer.seal('p1-b');
    await wait(30);

    const refs = snapMarkRefs(rawDir);
    assert.equal(refs.length, 1, 'buffered 行必须被补写落盘');
    assert.equal(refs[0].exists, true, '补写后 ref 必须可达（dangling=0）');
    assert.equal(ledgerContradictions(rawDir), 0, '不得记「行未落盘」而又确实落盘');
  } finally {
    fs.rmSync(rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- C · 20s cap 超时（杀死旧实现的那一条）

test('C · 20s cap 超时（原缺陷）：返回 buffered、blob 不得被删；补写后 dangling=0、台账不自相矛盾', async () => {
  // gate:'never' ⇒ 不提供 awaitSessionRow ⇒ waitBounded 立即返回 = cap 耗尽后继续
  const { rawDir, boot, writer, cap, results } = await build({ gate: 'never', capMs: 1 });
  try {
    shoot(cap);
    await settle(1);

    assert.equal(results.length, 1, '应产生一次 snap.mark emit');
    assert.equal(
      results[0].state,
      'buffered',
      'cap 超时但首行仍未落盘 ⇒ 行已入缓冲，必须 buffered（实得 ' + JSON.stringify(results[0]) + '）',
    );
    assert.equal(
      shotFiles(rawDir).length,
      1,
      '★ 关键：cap 超时的 buffered 行**不得**被删 blob（旧实现在此删图）',
    );

    // 迟到的首行门打开 ⇒ buffer 补写 ⇒ 行落盘（此时 ref 必须仍可达）
    boot.ensureSessionRow({ kind: 'meta.session', ts: Date.now(), page: { url: URL_APP } });
    await wait(80);
    writer.seal('p1-c');
    await wait(30);

    const refs = snapMarkRefs(rawDir);
    assert.equal(refs.length, 1, 'buffered 行最终必须补写落盘');
    assert.equal(refs[0].exists, true, '★ 关键：补写后 ref 必须可达 —— dangling=0（旧实现此处 =1）');
    assert.equal(ledgerContradictions(rawDir), 0, '台账不得与时间线矛盾');
    assert.equal(
      decisionList(rawDir).filter((d) => d.decision === 'fail' && /行未落盘/.test(d.error ?? '')).length,
      0,
      '★ buffered 不得被记为「行未落盘」的 fail（所有权已转移，不是失败）',
    );
  } finally {
    fs.rmSync(rawDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- D · true dropped

test('D · true dropped：writer 已封口 ⇒ dropped + reason；blob 可删、无引用行、fail 诚实记录', async () => {
  const { rawDir, cap, results } = await build({ gate: 'gate', capMs: 2000, preSeal: true });
  try {
    shoot(cap);
    await settle(2000);

    assert.equal(results.length, 1, '应产生一次 snap.mark emit');
    const r = results[0];
    assert.equal(r.state, 'dropped', 'writer 已封口 ⇒ 必须 dropped（实得 ' + JSON.stringify(r) + '）');
    assert.equal(
      r.state === 'dropped' ? typeof r.reason : 'n/a',
      'string',
      'dropped 必须带 reason（不得静默）',
    );
    assert.equal(shotFiles(rawDir).length, 0, '★ dropped 允许删 blob（防「所有 null 都保留 blob」）');
    assert.equal(snapMarkRefs(rawDir).length, 0, 'dropped 不得出现引用该 blob 的 timeline 行');
    assert.ok(
      decisionList(rawDir).some((d) => d.decision === 'fail'),
      'dropped 必须诚实记 fail',
    );
  } finally {
    fs.rmSync(rawDir, { recursive: true, force: true });
  }
});

// ----------------------------------------------------------------旧实现可杀性自证

test('★ 自证：旧语义（seq===null 一律删图）在同一场景确实产生 dangling ⇒ 用例 C 判据非恒真', async () => {
  // 复刻旧接线：emit 只返回 seq（buffered ⇒ null），snapshot 侧据null 删图。
  const rawDir = createTempDir('ac-p1-legacy-');
  const writer = new TimelineWriter(rawDir);
  const stub = makePageStub(URL_APP);
  stub.setShot(async (o) => {
    fs.writeFileSync(o.path, Buffer.from('P1-PNG'));
  });
  const boot = new SessionBoot(writer, { onWarn: () => {}, onRowWritten: () => {} });
  const cap = new SnapshotCapture(
    { emit: (input: TimelineRowInput) => boot.emitRow(input) ? null : null } as unknown as SnapshotSink,
    { params: FROZEN_PARAMS.snapshot, rawDir, structEnabled: false, firstRowGateWaitCapMs: 1 },
  );
  cap.wire(stub.page);
  try {
    shoot(cap);
    await settle(1);
    const afterEmit = shotFiles(rawDir).length;
    boot.ensureSessionRow({ kind: 'meta.session', ts: Date.now(), page: { url: URL_APP } });
    await wait(80);
    writer.seal('p1-legacy');
    await wait(30);

    const refs = snapMarkRefs(rawDir);
    assert.equal(afterEmit, 0, '旧语义下 buffered 行被删图（本用例须能观测到删除）');
    assert.ok(
      refs.some((x) => !x.exists),
      '★ 旧语义确实产生 dangling（行在、文件没了）—— 证明用例 C 能杀死旧实现且判据非恒真',
    );
  } finally {
    fs.rmSync(rawDir, { recursive: true, force: true });
  }
});
