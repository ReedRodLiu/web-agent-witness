/**
 * organize-m3-flows.test.ts — 票 13 验收测试：M3 流程切片 + 步骤-动作归属修复 + resultUnobserved（含 23 反证）
 *
 * 接缝 = run 目录产物（Spec §Testing Decisions 单一接缝）：给定合成 raw/（snap.mark + action.* 行 +
 * blobs/struct/snap-<id>.json），断言 analysis/flows.json 与 analysis/index.json 的外部可观察内容。
 * 每条硬断言有真实失败路径；反向用例逐条标注。
 *
 * 算法定案来源（实现不得偏离）：
 *  - M3 切片/步/enterVia/returnTo：工单 09 Answer ③（page-open ∪ 相邻快照 gap > FLOW_GAP_MS 切片；
 *    身份变化 = 步；enterVia = 10s 窗内 nav/route；步内操作 60s 回看；submit 后身份未变 →
 *    resultUnobserved=1 进 coverage.gaps 不假装链路完整；returnTo/return-home 标注）；
 *  - 动作归属修复（spec §6 V1 必修 2 / 票 22 carry-over）：动作按「所在片段 + 所属身份段」归步，
 *    60s（STEP_ACTION_BACK_MS）只是段头回看上限——不得把上一步（登录页）动作罩进下一步，
 *    起始步 actions 不得为空当动作确实发生过；
 *  - resultUnobserved 反证：工单 23 Answer（口径 B 步级 additive）——仅对已标 1 的步评估；
 *    主证据 = snap.mark 行 `bySubmitSeq === 本 submit.seq`（capture 实际行形态为行内扁平字段，
 *    无窗全段搜索）；辅证据 = why ∈ {dom-change, after-response} 且 valueFp.changed > 0
 *    （上界 = 下一 submit.ts，显式排除 submit-before 残差）；只信时间线证据，真漏拍仍报 1；
 *  - 老数据（无 bySubmitSeq/valueFp 字段）行为与冻结版逐字节一致（不产生 resultEvidence 字段）；
 *  - 行形态核实以 capture 实现为准（src/capture/snapshot.ts：valueFp{fp,n,changed,vSim} / 行内 bySubmitSeq）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runOrganize } from '../src/organize/organize-cli';
import { createManifest } from '../src/manifest';
import { generateRunId } from '../src/run-id';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


// ============================================================ 合成 raw 构造（仅走档案形态，不走模块内部）

interface TNode {
  tag?: string;
  t?: string;
  path?: string;
  kids?: Array<TNode | { t: string }>;
}

/** 构造一棵「body + n 个 div、末个 div 挂单个文本块」的树（同 n 同文本长度 → M1 sim=1.0 同身份）。 */
function divTree(nDiv: number, text: string): TNode {
  const kids: Array<TNode | { t: string }> = [];
  for (let i = 0; i < nDiv; i++) kids.push({ tag: 'div', path: `body>div:nth-of-type(${i + 1})` });
  kids.push({ t: text });
  return { tag: 'body', path: 'body', kids };
}

/** 身份树：不同页面用不同 div 数（异 path 或异构 → 不同身份）；同页面同文本长度 → 同身份。 */
const T_LOGIN = (): TNode => divTree(2, '登录表单');
const T_APP = (): TNode => divTree(10, 'x'.repeat(200));
const T_LIST = (value: string): TNode => divTree(6, value); // 值文本等长 → 结构同身份（值变化不进 struct 指纹）

interface SnapSpec {
  seq: number;
  ts: number;
  url: string;
  title?: string;
  why?: string;
  important?: 0 | 1;
  tree: TNode;
  /** 票 08 行内扁平字段：结果态锚点（bySubmitSeq === 提交行 seq）。缺省 = 老数据形态（无此字段）。 */
  bySubmitSeq?: number;
  /** 票 08 行内 valueFp{fp,n,changed,vSim} 的 changed 维度。缺省 = 无 valueFp 字段（老数据形态）。 */
  valueFpChanged?: number;
}

interface RowSpec {
  kind: string;
  seq: number;
  ts: number;
  url?: string;
  title?: string;
  [k: string]: unknown;
}

const BASE_TS = 1788416000000;

function sha8(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);
}

function countText(n: TNode | { t: string }): number {
  if (typeof (n as { t?: string }).t === 'string') return ((n as { t: string }).t as string).length;
  const kids = (n as TNode).kids;
  return Array.isArray(kids) ? kids.reduce((s: number, k) => s + countText(k as TNode), 0) : 0;
}

function countNodes(n: TNode | { t: string }): number {
  if (!(n as TNode).tag) return 0;
  const kids = (n as TNode).kids;
  return 1 + (Array.isArray(kids) ? kids.reduce((s: number, k) => s + countNodes(k as TNode), 0) : 0);
}

/**
 * 合成一份含 snap.mark 与 action.nav/route/page-open 等行 + struct blobs 的最小 raw run。
 * 全部行按 seq 升序写出（时间线 append-only 事实序）；快照行缺省不带证据字段 = 老数据形态。
 */
function makeFlowRun(spec: { rows?: RowSpec[]; snaps: SnapSpec[]; withSeal?: boolean }): string {
  const runDir = path.join(createTempDir('ac-m13-'), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  const structDir = path.join(rawDir, 'blobs', 'struct');
  fs.mkdirSync(structDir, { recursive: true });
  createManifest(runDir, {
    mode: 'demo',
    startedAt: BASE_TS,
    targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' },
    capture: { status: 'sealed', sealReason: 'float-stop' },
  });

  const rows: object[] = [
    {
      v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS,
      page: { url: 'https://fixture.local/', title: '' },
      runId: path.basename(runDir), targetUrl: 'https://fixture.local/',
      startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo',
    },
  ];
  for (const r of spec.rows ?? []) {
    rows.push({
      v: 1, seq: r.seq, kind: r.kind, ts: r.ts, recv: r.ts + 1,
      page: { url: r.url ?? '', title: r.title ?? '' },
      ...Object.fromEntries(Object.entries(r).filter(([k]) => !['v', 'seq', 'kind', 'ts', 'recv', 'url', 'title'].includes(k))),
    });
  }
  let snapNo = 0;
  for (const s of spec.snaps) {
    snapNo++;
    const snapshotId = 'snap-' + String(snapNo).padStart(5, '0');
    const doc = {
      format: 'struct-v0.1', v: 1,
      capturedAt: s.ts,
      url: s.url,
      title: s.title ?? '',
      viewport: null, guardrails: {}, legend: {},
      tree: s.tree,
      landmarks: [],
      dialogOpen: 0,
      frames: [],
      meta: { visited: 1, nodes: countNodes(s.tree), textChars: countText(s.tree), hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
    };
    const docJson = JSON.stringify(doc);
    rows.push({
      v: 1, seq: s.seq, kind: 'snap.mark', ts: s.ts, recv: s.ts + 1,
      page: { url: s.url, title: s.title ?? '' },
      snapshotId,
      why: s.why ?? 'dom-change',
      important: s.important ?? 0,
      stable: { waitMs: 10, quietSig: 800, quietAny: 300, longQuiet: null, netInflight: 0, readyState: 'complete' },
      sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: null },
      shot: { ref: { file: `blobs/shot/${snapshotId}-v.png`, sha256: sha8(snapshotId), size: 10 } },
      struct: {
        ref: { file: `blobs/struct/${snapshotId}.json`, sha256: sha8(docJson), size: docJson.length },
        format: 'struct-v0.1', budgetHit: false, nodes: countNodes(s.tree), frames: 0, landmarks: 0,
      },
      // 票 08 实际行形态（src/capture/snapshot.ts）：valueFp{fp,n,changed,vSim} / 行内扁平 bySubmitSeq。
      // 两字段缺省 = 老数据形态（降级路径的输入）。
      ...(s.valueFpChanged != null ? { valueFp: { fp: 'vf-' + s.seq, n: 3, changed: s.valueFpChanged, vSim: 0.4 } } : {}),
      ...(s.bySubmitSeq != null ? { bySubmitSeq: s.bySubmitSeq } : {}),
    });
    fs.writeFileSync(path.join(structDir, `${snapshotId}.json`), docJson, 'utf8');
  }
  rows.sort((a, b) => (a as { seq: number }).seq - (b as { seq: number }).seq);

  const maxSeq = Math.max(...rows.map((r) => (r as { seq: number }).seq));
  const maxTs = Math.max(...rows.map((r) => (r as { ts: number }).ts));
  if (spec.withSeal !== false) {
    rows.push({
      v: 1, seq: maxSeq + 1, kind: 'meta.seal', ts: maxTs + 5000, recv: maxTs + 5001,
      page: { url: '', title: '' }, reason: 'float-stop', count: rows.length + 1,
    });
  }
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

// ============================================================ 读取产物的断言辅助

function readJson(runDir: string, name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', name), 'utf8')) as Record<string, unknown>;
}

interface StepResultEvidence {
  snapSeq: number;
  why: string | null;
  submitSeq: number;
  via: 'result-anchor' | 'value-fp';
  bySubmitSeq?: number;
  valueChanged?: number;
}

interface FlowStep {
  idx: number;
  identity: string;
  startSnapSeq: number;
  endSnapSeq: number;
  enterVia: 'nav' | 'route' | 'interaction';
  enterViaSeq?: number;
  snaps: number[];
  actions: Record<string, number>;
  submit: { seq: number } | null;
  resultUnobserved: 0 | 1;
  returnTo: 0 | 1;
  returnToSeq?: number;
  stepLabel: 'return-home' | null;
  resultEvidence?: StepResultEvidence;
  evidence: number[];
}

interface Flow {
  segment: number;
  startTs: number;
  endTs: number;
  pageOpenSeq: number | null;
  evidence: number[];
  steps: FlowStep[];
}

function flowsOf(runDir: string): Flow[] {
  return (readJson(runDir, 'flows.json').flows as unknown as Flow[]) ?? [];
}

function stepsOf(flow: Flow): FlowStep[] {
  return flow.steps;
}

// ============================================================ M3 片段切片（page-open ∪ gap 两边界）

test('M3 切片：page-open 边界与 gap>FLOW_GAP_MS 边界各自成段；同片段同身份连续快照合并为一步', () => {
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/a' },
      { kind: 'action.page-open', seq: 4, ts: BASE_TS + 200, url: 'https://fixture.local/b' },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 100, url: 'https://fixture.local/a', tree: T_APP() },                 // 段1（page-open seq2 锚）
      { seq: 5, ts: BASE_TS + 300, url: 'https://fixture.local/b', tree: T_LOGIN() },               // 段2（page-open seq4 在段1 末拍之后 → 切开）
      { seq: 6, ts: BASE_TS + 310, url: 'https://fixture.local/b', tree: T_LOGIN() },               // 段2 内同身份连续 → 同一步
      { seq: 7, ts: BASE_TS + 310 + 300001, url: 'https://fixture.local/b', tree: T_LOGIN() },      // gap 300001 > 300000 → 段3
    ],
  });
  runOrganize(runDir);
  const flows = flowsOf(runDir);
  assert.equal(flows.length, 3, '三个片段（反向：漏 page-open 或 gap 任一边界都会少于 3）');
  assert.equal(flows[0].pageOpenSeq, 2, '段1 锚 = 首个 page-open 行 seq');
  assert.equal(flows[1].pageOpenSeq, 4, '段2 锚 = 新 page-open 行 seq');
  assert.equal(flows[2].pageOpenSeq, 4, 'gap 段仍归属最近 page-open（无新 page-open）');
  assert.equal(stepsOf(flows[0]).length, 1, '段1 单步');
  assert.equal(stepsOf(flows[1]).length, 1, '段2 同身份连续快照合并为一步（不是两步）');
  assert.deepEqual(stepsOf(flows[1])[0].snaps, [5, 6], '步内 snaps = 同身份快照 seq 序列');
  assert.equal(stepsOf(flows[2]).length, 1, '段3 单步');
  // 每片段带 evidence（成员快照 seq）
  assert.deepEqual(flows[0].evidence, [3]);
  assert.deepEqual(flows[1].evidence, [5, 6]);
  assert.deepEqual(flows[2].evidence, [7]);
  // returnTo 按片段判定：段3 首步不因「上一片段见过同身份」而标返回（09 原型口径：段内 seen）
  assert.equal(stepsOf(flows[2])[0].returnTo, 0);
  // 顶层文档形态
  const doc = readJson(runDir, 'flows.json');
  assert.equal(doc.kind, 'b-archive.flows');
  assert.equal(doc.generatedAt, doc.rawCompletedAt);
});

test('M3 步 = 身份变化：同片段内身份变化即新步；回归步标 returnTo/returnToSeq，返回 home 标 return-home', () => {
  const runDir = makeFlowRun({
    rows: [{ kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/app' }],
    snaps: [
      { seq: 3, ts: BASE_TS + 100, url: 'https://fixture.local/app', tree: T_APP() },   // 身份 A
      { seq: 4, ts: BASE_TS + 200, url: 'https://fixture.local/app', tree: T_LOGIN() }, // 身份 B（无 page-open，同片段）
      { seq: 5, ts: BASE_TS + 300, url: 'https://fixture.local/app', tree: T_APP() },   // 回到身份 A
    ],
  });
  runOrganize(runDir);
  const flows = flowsOf(runDir);
  assert.equal(flows.length, 1, '无 page-open、无 gap → 单片段');
  const steps = stepsOf(flows[0]);
  assert.equal(steps.length, 3, '身份变化两次 = 三步（反向：按 URL 切步会少步/多步）');
  assert.equal(steps[0].identity, steps[2].identity, '第 1/3 步同一身份（M1 组）');
  assert.notEqual(steps[0].identity, steps[1].identity, '第 2 步异身份');
  assert.equal(steps[2].returnTo, 1, '回归步标 returnTo=1');
  assert.equal(steps[2].returnToSeq, steps[0].startSnapSeq, 'returnToSeq = 早前同身份步首拍 seq');
  assert.equal(steps[1].returnTo, 0);
  // home 双判据一致（M2：首个内容页 = A，最大回归 = A）→ 返回 A 的步标 return-home
  assert.equal(steps[2].stepLabel, 'return-home');
  assert.equal(steps[1].stepLabel, null);
});

// ============================================================ enterVia（ENTER_NEAR_MS=10000 窗内 nav/route）

test('M3 enterVia：步首拍前 10s 窗内最近 nav/route 行判定 nav/route 并带 enterViaSeq；窗外如实 interaction', () => {
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/a' },
      { kind: 'action.nav', seq: 3, ts: BASE_TS + 2000, url: 'https://fixture.local/b' },
      { kind: 'action.route', seq: 5, ts: BASE_TS + 4000, url: 'https://fixture.local/c' },
    ],
    snaps: [
      { seq: 4, ts: BASE_TS + 2500, url: 'https://fixture.local/b', tree: T_APP() },            // 距 nav 0.5s → nav
      { seq: 6, ts: BASE_TS + 4500, url: 'https://fixture.local/c', tree: T_LOGIN() },          // 距 route 0.5s → route
      { seq: 7, ts: BASE_TS + 15000, url: 'https://fixture.local/d', tree: T_LIST('y'.repeat(200)) }, // 距 route 11s > 10s → interaction
    ],
  });
  runOrganize(runDir);
  const flows = flowsOf(runDir);
  assert.equal(flows.length, 1);
  const steps = stepsOf(flows[0]);
  assert.equal(steps.length, 3);
  assert.equal(steps[0].enterVia, 'nav');
  assert.equal(steps[0].enterViaSeq, 3, 'enterVia 证据行 seq 可回查');
  assert.equal(steps[1].enterVia, 'route');
  assert.equal(steps[1].enterViaSeq, 5);
  assert.equal(steps[2].enterVia, 'interaction', '10s 窗外（11s）如实 interaction（反向：无窗会误标 route）');
  assert.equal(steps[2].enterViaSeq, undefined, 'interaction 无 nav/route 证据行 → 不带 enterViaSeq');
});

// ============================================================ 动作归属修复（spec §6 V1 必修 2 / 票 22 carry-over）

test('动作归属修复：登录页动作归登录步、不串到下一步；步 evidence 收齐动作/快照/enterVia 行 seq', () => {
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/login' },
      { kind: 'action.input', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/login', target: { tag: 'input', name: '用户名' } },
      { kind: 'action.input', seq: 5, ts: BASE_TS + 2000, url: 'https://fixture.local/login', target: { tag: 'input', name: '密码' } },
      { kind: 'action.click', seq: 6, ts: BASE_TS + 3000, url: 'https://fixture.local/login', target: { tag: 'button', name: '登录' } },
      { kind: 'action.submit', seq: 7, ts: BASE_TS + 4000, url: 'https://fixture.local/login', target: { tag: 'FORM' } },
      { kind: 'action.nav', seq: 8, ts: BASE_TS + 4500, url: 'https://fixture.local/app' },
      { kind: 'action.click', seq: 10, ts: BASE_TS + 7000, url: 'https://fixture.local/app', target: { tag: 'a', name: '订单' } },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/login', tree: T_LOGIN() }, // 登录步首拍
      { seq: 9, ts: BASE_TS + 6000, url: 'https://fixture.local/app', tree: T_APP() },    // 应用步首拍（submit 后身份变化 → 链路完整）
      { seq: 11, ts: BASE_TS + 8000, url: 'https://fixture.local/app', tree: T_APP() },
    ],
  });
  runOrganize(runDir);
  const flows = flowsOf(runDir);
  assert.equal(flows.length, 1);
  const steps = stepsOf(flows[0]);
  assert.equal(steps.length, 2);
  const login = steps[0];
  const app = steps[1];
  // 正例：登录步收齐自己的动作（起始步 actions 非空当动作确实发生过）
  assert.deepEqual(login.actions, { input: 2, click: 1, submit: 1 },
    '登录动作（含 submit）全部归登录步——反向：工单 22 实测缺陷（60s 窗把登录动作罩进下一步、登录步 actions={}）会让本断言 FAIL');
  assert.deepEqual(login.submit, { seq: 7 }, '步内提交标注');
  assert.equal(login.resultUnobserved, 0, '提交后第一个快照身份已变化（app 页）→ 链路完整，不报缺口');
  // 反向（串步反向用例）：应用步不得含登录页动作——若实现退回「逐步窗口 find-first」旧口径，本断言 FAIL
  assert.equal(app.actions.input, undefined, '登录输入不得串到应用步');
  assert.equal(app.actions.submit, undefined, '登录提交不得串到应用步');
  assert.deepEqual(app.actions, { click: 1 }, '应用步只含自己的动作');
  assert.equal(app.submit, null);
  assert.equal(app.enterVia, 'nav', '应用步经跨文档导航进入');
  assert.equal(app.enterViaSeq, 8);
  // evidence：登录步 = 首拍 + 动作行 seq；应用步 = enterVia 行（nav）+ 两拍 + 自身动作
  assert.deepEqual(login.evidence, [3, 4, 5, 6, 7]);
  assert.deepEqual(app.evidence, [8, 9, 10, 11]);
  // summary 派生
  const summary = readJson(runDir, 'flows.json').summary as Record<string, unknown>;
  assert.deepEqual(summary, { segments: 1, steps: 2, resultUnobserved: 0 });
});

test('动作归属修复：起始步首拍之前的动作按段头 60s 回看收录（page-open 锚之内），不丢起始步动作', () => {
  // 首个 kept 快照在操作之后才建立（如 submit-before 旁路形态）：动作在首拍前、page-open 后。
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/login' },
      { kind: 'action.input', seq: 3, ts: BASE_TS + 1000, url: 'https://fixture.local/login' },
      { kind: 'action.input', seq: 4, ts: BASE_TS + 2000, url: 'https://fixture.local/login' },
      { kind: 'action.nav', seq: 6, ts: BASE_TS + 3500, url: 'https://fixture.local/app' },
    ],
    snaps: [
      { seq: 5, ts: BASE_TS + 3000, url: 'https://fixture.local/login', tree: T_LOGIN() }, // 首拍晚于动作
      { seq: 7, ts: BASE_TS + 4000, url: 'https://fixture.local/app', tree: T_APP() },
    ],
  });
  runOrganize(runDir);
  const steps = stepsOf(flowsOf(runDir)[0]);
  assert.deepEqual(steps[0].actions, { input: 2 },
    '起始步回看收录首拍前动作（反向：冻结原型把动作域硬卡在首拍之后会让起始步 actions={}——票 22 实测缺陷形态）');
  assert.deepEqual(steps[1].actions, {}, '无动作的步如实为空');
});

test('动作归属反向：60s 是段头回看上限——61s 前的动作不收录；STEP_ACTION_BACK_MS 经参数纪律可覆盖', () => {
  // 无 page-open 的 gap 切段：段2 首拍前 61s 的动作（也不属于段1 的动作域）
  const base = {
    rows: [{ kind: 'action.input', seq: 3, ts: BASE_TS + 349000, url: 'https://fixture.local/a' }],
    snaps: [
      { seq: 2, ts: BASE_TS + 100000, url: 'https://fixture.local/a', tree: T_APP() },
      { seq: 4, ts: BASE_TS + 410000, url: 'https://fixture.local/a', tree: T_APP() }, // gap 310000 → 段2
    ],
  };
  const runDir1 = makeFlowRun(base);
  runOrganize(runDir1);
  let flows = flowsOf(runDir1);
  assert.equal(flows.length, 2, 'gap 310000 > FLOW_GAP_MS 300000 → 两段');
  assert.deepEqual(stepsOf(flows[0])[0].actions, {});
  assert.deepEqual(stepsOf(flows[1])[0].actions, {}, '61s > 60s 回看上限 → 如实不收录（反向：无上限会误收）');

  const prev = process.env.AC_PARAMS_JSON;
  try {
    // STEP_ACTION_BACK_MS 覆盖 → 参数真实生效（organize 组纪律，与票 12 IDENT_TH 同范式）
    process.env.AC_PARAMS_JSON = JSON.stringify({ organize: { STEP_ACTION_BACK_MS: 120000 } });
    const runDir2 = makeFlowRun(base);
    runOrganize(runDir2);
    flows = flowsOf(runDir2);
    assert.deepEqual(stepsOf(flows[1])[0].actions, { input: 1 }, '120s 回看窗覆盖后动作收录（参数生效）');

    // FLOW_GAP_MS 覆盖 → 同一 gap 不再切段
    process.env.AC_PARAMS_JSON = JSON.stringify({ organize: { FLOW_GAP_MS: 400000 } });
    const runDir3 = makeFlowRun(base);
    runOrganize(runDir3);
    assert.equal(flowsOf(runDir3).length, 1, 'FLOW_GAP_MS=400000 覆盖 → gap 310000 同段（参数生效）');
  } finally {
    if (prev === undefined) delete process.env.AC_PARAMS_JSON;
    else process.env.AC_PARAMS_JSON = prev;
  }
});

test('动作归属反向：page-open 是段头回看锚——上一页面的动作不得越过 page-open 被新片段首步回看收录', () => {
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.click', seq: 3, ts: BASE_TS + 5000, url: 'https://fixture.local/a' }, // 段1 末拍之后、page-open 之前（旧页面动作）
      { kind: 'action.page-open', seq: 4, ts: BASE_TS + 20000, url: 'https://fixture.local/b' },
    ],
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/a', tree: T_APP() },
      { seq: 5, ts: BASE_TS + 21000, url: 'https://fixture.local/b', tree: T_LOGIN() }, // 距 click 16s < 60s，但在 page-open 之前
    ],
  });
  runOrganize(runDir);
  const flows = flowsOf(runDir);
  assert.equal(flows.length, 2);
  assert.equal(stepsOf(flows[0])[0].actions.click, undefined, '段1 动作域止于末拍（原型口径不变）');
  assert.deepEqual(stepsOf(flows[1])[0].actions, {},
    '新片段首步回看不越过 page-open 锚（反向：纯 60s 回看会把旧页面点击罩进新页面首步——与「不得串步」同型缺陷）');
});

// ============================================================ resultUnobserved（冻结判据）+ 真漏拍 + 不信自报

test('resultUnobserved 冻结判据：提交后第一个 kept 快照身份未变 → 如实报 1；真漏拍（无任何证据字段）不假装链路完整', () => {
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/list' },
      { kind: 'action.submit', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/list', target: { tag: 'FORM' } },
      // 自报形态的干扰行（19 实验期 resultCovered 标记）：整理侧只信时间线实际证据，不读任何自报
      { kind: 'meta.policy', seq: 6, ts: BASE_TS + 1500, url: 'https://fixture.local/list', resultCovered: 2 },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/list', tree: T_LIST('旧值五字') },
      { seq: 5, ts: BASE_TS + 1200, url: 'https://fixture.local/list', tree: T_LIST('新值五字') }, // 值变、身份不变、无证据字段 = 真漏拍形态
    ],
  });
  runOrganize(runDir);
  const flows = flowsOf(runDir);
  assert.equal(flows.length, 1);
  const step = stepsOf(flows[0])[0];
  assert.deepEqual(step.submit, { seq: 4 });
  assert.equal(step.resultUnobserved, 1, '冻结判据：提交后首拍身份未变 → 1（缺口如实暴露，不假装链路完整）');
  assert.equal(step.resultEvidence, undefined, '无证据字段 → 无反证、无 resultEvidence（老数据降级路径）');
  const flowsJson = JSON.stringify(readJson(runDir, 'flows.json').flows);
  assert.ok(!flowsJson.includes('resultEvidence'), 'flows.json 的 flows 数组内不出现 resultEvidence 字段（schema 注记与 vocabulary 释义除外）');
  assert.ok(!flowsJson.includes('bySubmitSeq'), 'flows 数组不出现证据字段名');
  const summary = readJson(runDir, 'flows.json').summary as Record<string, unknown>;
  assert.equal(summary.resultUnobserved, 1);
});

// ============================================================ 工单 23 反证：主证据（result 锚点自归因，无窗全段）

test('23 主证据：结果态行 bySubmitSeq === 本 submit.seq → 误报清零并附 resultEvidence（via=result-anchor）', () => {
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/list' },
      { kind: 'action.submit', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/list', target: { tag: 'FORM' } },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/list', tree: T_LIST('旧值五字') },
      {
        seq: 5, ts: BASE_TS + 1200, url: 'https://fixture.local/list', tree: T_LIST('新值五字'),
        bySubmitSeq: 4, // 票 08 结果态锚点：行内扁平字段，自归因指向本次提交
      },
    ],
  });
  runOrganize(runDir);
  const step = stepsOf(flowsOf(runDir)[0])[0];
  assert.equal(step.resultUnobserved, 0, '反向：23 之前「值变身份不变」持续误报——反证命中必须清零');
  assert.deepEqual(step.resultEvidence, {
    snapSeq: 5, why: 'dom-change', submitSeq: 4, via: 'result-anchor', bySubmitSeq: 4,
  }, 'resultEvidence 形态（schema 工单23 追记③：主证据不带 valueChanged）');
  const summary = readJson(runDir, 'flows.json').summary as Record<string, unknown>;
  assert.equal(summary.resultUnobserved, 0);
});

test('23 主证据：锚点延迟到达也认（无窗全段搜索）；bySubmitSeq 指向他处不得凭空虚清', () => {
  // 延迟锚点：提交后首拍无证据（8.8s 后的第二拍才带锚点）→ 仍应清零（实测锚点最迟 11386ms）
  const delayed = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/list' },
      { kind: 'action.submit', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/list', target: { tag: 'FORM' } },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/list', tree: T_LIST('旧值五字') },
      { seq: 5, ts: BASE_TS + 1200, url: 'https://fixture.local/list', tree: T_LIST('新值五字') },
      { seq: 6, ts: BASE_TS + 9800, url: 'https://fixture.local/list', tree: T_LIST('新值六字x'), bySubmitSeq: 4 },
    ],
  });
  runOrganize(delayed);
  const stepDelayed = stepsOf(flowsOf(delayed)[0])[0];
  assert.equal(stepDelayed.resultUnobserved, 0, '无窗全段搜索：延迟 8.8s 到达的锚点也认（反向：只看提交后第一拍会漏）');
  assert.equal(stepDelayed.resultEvidence?.snapSeq, 6, 'resultEvidence 指向真正携带锚点的快照');

  // 锚点指向别处（异 submit / 不存在）→ 不清零（自归因判据，不凭空虚清）
  const mismatch = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/list' },
      { kind: 'action.submit', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/list', target: { tag: 'FORM' } },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/list', tree: T_LIST('旧值五字') },
      { seq: 5, ts: BASE_TS + 1200, url: 'https://fixture.local/list', tree: T_LIST('新值五字') },
      { seq: 6, ts: BASE_TS + 9800, url: 'https://fixture.local/list', tree: T_LIST('新值六字x'), bySubmitSeq: 99 },
    ],
  });
  runOrganize(mismatch);
  const stepMismatch = stepsOf(flowsOf(mismatch)[0])[0];
  assert.equal(stepMismatch.resultUnobserved, 1, '锚点不指向本 submit → 不清零（真漏拍仍如实报）');
  assert.equal(stepMismatch.resultEvidence, undefined);
});

// ============================================================ 工单 23 反证：辅证据（value-fp 合成 fixture，spec §8 末条）

test('23 辅证据（合成 fixture 固化，spec §8 末条）：dom-change/after-response + valueFp.changed>0 无锚点 → via=value-fp 清零', () => {
  const mk = (why: string): string =>
    makeFlowRun({
      rows: [
        { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/list' },
        { kind: 'action.submit', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/list', target: { tag: 'FORM' } },
      ],
      snaps: [
        { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/list', tree: T_LIST('旧值五字') },
        { seq: 5, ts: BASE_TS + 1200, url: 'https://fixture.local/list', tree: T_LIST('新值五字'), why, valueFpChanged: 12 },
      ],
    });
  for (const why of ['dom-change', 'after-response']) {
    const runDir = mk(why);
    runOrganize(runDir);
    const step = stepsOf(flowsOf(runDir)[0])[0];
    assert.equal(step.resultUnobserved, 0, `${why} 路径：值变化结果态已拍到 → 不报缺口`);
    assert.deepEqual(step.resultEvidence, {
      snapSeq: 5, why, submitSeq: 4, via: 'value-fp', valueChanged: 12,
    }, `${why} 路径：resultEvidence 形态（辅证据不带 bySubmitSeq）`);
  }
});

test('23 辅证据边界：上界 = 下一 submit.ts、显式排除 submit-before 残差——上一提交不被下一轮证据误清', () => {
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/a' },
      { kind: 'action.submit', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/a', target: { tag: 'FORM' } },
      // submit-before 旁路快照可能携带上一轮结果残差 valueFp.changed>0（工单 23 实测陷阱②）——显式排除
      { kind: 'action.nav', seq: 7, ts: BASE_TS + 1600, url: 'https://fixture.local/b' },
      { kind: 'action.submit', seq: 9, ts: BASE_TS + 2500, url: 'https://fixture.local/b', target: { tag: 'FORM' } },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/a', tree: T_APP() },
      { seq: 5, ts: BASE_TS + 1200, url: 'https://fixture.local/a', tree: T_APP() },                    // 提交1 后首拍：身份未变 → 冻结 1
      { seq: 6, ts: BASE_TS + 1400, url: 'https://fixture.local/a', tree: T_APP(), why: 'submit-before', important: 1, valueFpChanged: 12 }, // 残差陷阱
      { seq: 8, ts: BASE_TS + 2000, url: 'https://fixture.local/b', tree: T_LOGIN() },
      { seq: 10, ts: BASE_TS + 2700, url: 'https://fixture.local/b', tree: T_LOGIN(), why: 'dom-change', valueFpChanged: 15 }, // 在提交2 之后（提交1 的上界之外）
    ],
  });
  runOrganize(runDir);
  const steps = stepsOf(flowsOf(runDir)[0]);
  const stepA = steps[0];
  const stepB = steps[1];
  assert.equal(stepA.resultUnobserved, 1, '提交1 的步仍报 1：残差被 why 排除、真结果态被上界（下一 submit.ts）挡住——反向：无上界/不排 submit-before 会误清（FAIL）');
  assert.equal(stepA.resultEvidence, undefined);
  assert.equal(stepB.resultUnobserved, 0, '提交2 的步：自身上界内确有值变化结果态 → 清零（口径 B 步级）');
  assert.deepEqual(stepB.resultEvidence, { snapSeq: 10, why: 'dom-change', submitSeq: 9, via: 'value-fp', valueChanged: 15 });
  const summary = readJson(runDir, 'flows.json').summary as Record<string, unknown>;
  assert.equal(summary.resultUnobserved, 1);
});

test('23 反证门禁反向（审查 N1）：链路完整未标 1 的步不被越门评估——可命中锚点在位也不得附 resultEvidence', () => {
  // 登录 submit 步链路完整（提交后第一个 kept 快照身份已变化 → 冻结判据**不标** resultUnobserved=1）；
  // 在提交后新页面的结果态快照上放一颗「本可命中」的锚点（bySubmitSeq 自归因指向该 submit）。
  // 门禁「仅对已标 1 的步评估」若被删除（变异实验 N1：删 `if (!st.resultUnobserved) continue;`），
  // 反证会扫到该锚点并给从未标 1 的步附上 resultEvidence —— 本断言随之 FAIL（真实失败路径）。
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/login' },
      { kind: 'action.input', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/login', target: { tag: 'input', name: '密码' } },
      { kind: 'action.submit', seq: 5, ts: BASE_TS + 2000, url: 'https://fixture.local/login', target: { tag: 'FORM' } },
      { kind: 'action.nav', seq: 6, ts: BASE_TS + 2500, url: 'https://fixture.local/app' },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/login', tree: T_LOGIN() },
      // 新页面结果态快照（document 型提交形态）：锚点自归因指向登录 submit（seq5）——若门禁被删即可命中
      { seq: 7, ts: BASE_TS + 3000, url: 'https://fixture.local/app', tree: T_APP(), bySubmitSeq: 5 },
    ],
  });
  runOrganize(runDir);
  const flows = flowsOf(runDir);
  assert.equal(flows.length, 1);
  const steps = stepsOf(flows[0]);
  const login = steps[0];
  const app = steps[1];
  assert.deepEqual(login.submit, { seq: 5 }, '登录 submit 归登录步（身份窗口归属）');
  assert.equal(login.resultUnobserved, 0, '提交后首拍身份已变化（app 页）→ 冻结判据不标 1（链路完整）');
  assert.equal(login.resultEvidence, undefined,
    '门禁反向锁定：反证只对已标 1 的步评估——可命中锚点不得越门给未标 1 的步附 resultEvidence（审查 N1）');
  assert.equal(app.resultUnobserved, 0);
  assert.equal(app.resultEvidence, undefined, '无提交的步同样不涉反证');
  const summary = readJson(runDir, 'flows.json').summary as Record<string, unknown>;
  assert.equal(summary.resultUnobserved, 0);
});

// ============================================================ 老数据降级路径（逐字节一致）

test('老数据降级：无证据字段时与冻结版行为一致——配对 twin 证明差异仅 resultUnobserved/resultEvidence 两字段', () => {
  const mk = (rich: boolean): string =>
    makeFlowRun({
      rows: [
        { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/list' },
        { kind: 'action.submit', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/list', target: { tag: 'FORM' } },
      ],
      snaps: [
        { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/list', tree: T_LIST('旧值五字') },
        rich
          ? { seq: 5, ts: BASE_TS + 1200, url: 'https://fixture.local/list', tree: T_LIST('新值五字'), bySubmitSeq: 4 }
          : { seq: 5, ts: BASE_TS + 1200, url: 'https://fixture.local/list', tree: T_LIST('新值五字') },
      ],
    });
  const oldDir = mk(false);
  const richDir = mk(true);
  runOrganize(oldDir);
  runOrganize(richDir);
  const oldDoc = JSON.parse(fs.readFileSync(path.join(oldDir, 'analysis', 'flows.json'), 'utf8')) as Record<string, unknown>;
  const richDoc = JSON.parse(fs.readFileSync(path.join(richDir, 'analysis', 'flows.json'), 'utf8')) as Record<string, unknown>;
  const oldSteps = (oldDoc.flows as Flow[]).flatMap((f) => f.steps);
  const richSteps = (richDoc.flows as Flow[]).flatMap((f) => f.steps);
  assert.equal(oldSteps[0].resultUnobserved, 1, '老数据：冻结判据行为（报 1）');
  assert.equal(richSteps[0].resultUnobserved, 0, '证据字段存在：反证生效（清 0）');
  // additive 证明：把 rich 版的 resultEvidence 去掉、resultUnobserved 翻回 1，再归一 runId 与
  // 派生 summary，即与老数据版逐字段一致 → 老数据（无证据字段）行为与冻结版一致
  // （23 定案回归口径：flows 仅 resultUnobserved/resultEvidence 差异）。
  const richNormalized = JSON.parse(JSON.stringify(richDoc)) as {
    runId: string;
    flows: Array<{ steps: Array<Record<string, unknown>> }>;
    summary: Record<string, unknown>;
  };
  let unobserved = 0;
  for (const f of richNormalized.flows) {
    for (const st of f.steps) {
      if (st.resultEvidence !== undefined) {
        delete st.resultEvidence;
        st.resultUnobserved = 1;
      }
      unobserved += st.resultUnobserved === 1 ? 1 : 0;
    }
  }
  richNormalized.runId = 'run-normalized';
  richNormalized.summary.resultUnobserved = unobserved;
  const oldNormalized = JSON.parse(JSON.stringify(oldDoc)) as { runId: string };
  oldNormalized.runId = 'run-normalized';
  assert.deepEqual(richNormalized, JSON.parse(JSON.stringify(oldNormalized)), '剔除反证字段后与老数据版逐字段同构（降级路径零漂移）');
});

// ============================================================ 幂等 / 只读 / 产物接线

test('字节级幂等：同 raw 两轮整理，flows.json 与 index/pages/snapshots 全部字节一致；raw 与 blobs 只读', () => {
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/login' },
      { kind: 'action.input', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/login' },
      { kind: 'action.submit', seq: 5, ts: BASE_TS + 2000, url: 'https://fixture.local/login', target: { tag: 'FORM' } },
      { kind: 'action.nav', seq: 6, ts: BASE_TS + 2500, url: 'https://fixture.local/app' },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/login', tree: T_LOGIN() },
      { seq: 7, ts: BASE_TS + 3000, url: 'https://fixture.local/app', tree: T_APP() },
      { seq: 8, ts: BASE_TS + 303600, url: 'https://fixture.local/app', tree: T_APP() }, // gap → 第二片段
    ],
  });
  const timeline = path.join(runDir, 'raw', 'timeline.ndjson');
  const structFile = path.join(runDir, 'raw', 'blobs', 'struct', 'snap-00001.json');
  const before: Record<string, string> = {};
  for (const f of [timeline, structFile, path.join(runDir, 'manifest.json')]) {
    before[f] = sha8(fs.readFileSync(f).toString('utf8')) + fs.statSync(f).size;
  }
  runOrganize(runDir);
  const first: Record<string, Buffer> = {};
  for (const name of ['index.json', 'pages.json', 'snapshots.json', 'flows.json']) {
    first[name] = fs.readFileSync(path.join(runDir, 'analysis', name));
  }
  runOrganize(runDir);
  for (const name of ['index.json', 'pages.json', 'snapshots.json', 'flows.json']) {
    const second = fs.readFileSync(path.join(runDir, 'analysis', name));
    assert.ok(first[name].equals(second), `${name} 两轮字节一致（反向：任一非确定字段都会 FAIL）`);
  }
  for (const f of [timeline, structFile, path.join(runDir, 'manifest.json')]) {
    const after = sha8(fs.readFileSync(f).toString('utf8')) + fs.statSync(f).size;
    assert.equal(after, before[f], `organize 只读：${path.basename(f)} 不被改动`);
  }
  // flows.json 确定性时钟同源
  const flowsDoc = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'flows.json'), 'utf8')) as Record<string, unknown>;
  assert.equal(flowsDoc.generatedAt, flowsDoc.rawCompletedAt);
  assert.equal(flowsDoc.rawCompletedAt, BASE_TS + 303600 + 5001, '由 raw 最大时间戳（seal recv）确定性推导');
  // 两片段：提交步链路完整（身份变化）→ resultUnobserved=0
  assert.equal((flowsDoc.summary as Record<string, unknown>).segments, 2);
  assert.equal((flowsDoc.summary as Record<string, unknown>).resultUnobserved, 0);
});

test('index.json 接线：entries.flows 改真实指向、summary.flows additive 统计块、vocabulary 增补 flows 释义', () => {
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/list' },
      { kind: 'action.submit', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/list', target: { tag: 'FORM' } },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/list', tree: T_LIST('旧值五字') },
      { seq: 5, ts: BASE_TS + 1200, url: 'https://fixture.local/list', tree: T_LIST('新值五字') },
    ],
  });
  runOrganize(runDir);
  const index = readJson(runDir, 'index.json');
  const entries = index.entries as Record<string, string>;
  assert.equal(entries.flows, 'flows.json', 'flows 指针从「未生成」改为真实指向（票 13 交付）');
  assert.ok(fs.existsSync(path.join(runDir, 'analysis', 'flows.json')), '指针不悬空');
  // 票 14 交付后 endpoints/correlation 亦为真实指向（原「未生成」断言随票 14 rebase 如实更新）
  assert.equal(entries.endpoints, 'endpoints.json', 'endpoints 指针自票 14 起为真实指向');
  assert.equal(entries.correlation, 'correlation.json', 'correlation 指针自票 14 起为真实指向');
  assert.equal(entries.coverage, 'coverage.json', 'coverage 指针自票 17 起为真实指向（跨票过期断言如实更新）');
  // summary.flows additive 统计块（含 resultUnobserved 计数）
  const flowsSummary = (index.summary as Record<string, unknown>).flows as Record<string, unknown>;
  assert.deepEqual(flowsSummary, { segments: 1, steps: 1, resultUnobserved: 1 });
  // vocabulary 增补 flows 新概念释义（B 类字段释义自包含，工单 09 登记 V1 要求）
  const vocab = index.vocabulary as Record<string, string>;
  for (const key of ['片段（flows）', '步（路径步）', 'enterVia', 'returnTo', 'actions', 'submit（步）', 'resultUnobserved', 'resultEvidence', 'FLOW_GAP_MS', 'ENTER_NEAR_MS', 'STEP_ACTION_BACK_MS']) {
    assert.ok(vocab[key] && vocab[key].length > 10, `vocabulary 须含「${key}」释义`);
  }
});

test('零快照 run：flows.json 照常产出空清单（不假装、不报错），entries 指针仍真实', () => {
  const runDir = makeFlowRun({ snaps: [] });
  runOrganize(runDir);
  const doc = readJson(runDir, 'flows.json');
  assert.equal((doc.flows as unknown[]).length, 0);
  assert.deepEqual(doc.summary, { segments: 0, steps: 0, resultUnobserved: 0 });
  const index = readJson(runDir, 'index.json');
  assert.equal((index.entries as Record<string, string>).flows, 'flows.json');
  assert.deepEqual(((index.summary as Record<string, unknown>).flows as Record<string, unknown>), {
    segments: 0, steps: 0, resultUnobserved: 0,
  });
});

// ============================================================ M1/M2 零回归（票 13 接入不改变身份分组与瘦身语义）

test('M1/M2 零回归锁门：接入 M3 后同一 raw 的身份分组 / slimmed / 页面归类与票 12 语义逐值一致', () => {
  const runDir = makeFlowRun({
    rows: [
      { kind: 'action.page-open', seq: 2, ts: BASE_TS, url: 'https://fixture.local/a' },
      { kind: 'action.submit', seq: 4, ts: BASE_TS + 1000, url: 'https://fixture.local/a', target: { tag: 'FORM' } },
      { kind: 'action.nav', seq: 7, ts: BASE_TS + 1600, url: 'https://fixture.local/b' },
      { kind: 'action.submit', seq: 9, ts: BASE_TS + 2500, url: 'https://fixture.local/b', target: { tag: 'FORM' } },
    ],
    snaps: [
      { seq: 3, ts: BASE_TS + 500, url: 'https://fixture.local/a', tree: T_APP() },
      { seq: 5, ts: BASE_TS + 1200, url: 'https://fixture.local/a', tree: T_APP() },
      { seq: 6, ts: BASE_TS + 1400, url: 'https://fixture.local/a', tree: T_APP(), why: 'submit-before', important: 1 },
      { seq: 8, ts: BASE_TS + 2000, url: 'https://fixture.local/b', tree: T_LOGIN() },
      { seq: 10, ts: BASE_TS + 2700, url: 'https://fixture.local/b', tree: T_LOGIN() },
    ],
  });
  runOrganize(runDir);
  // M1 锁门（票 12 冻结语义；若 M3 接入扰动分组/瘦身，此处 FAIL）：
  // 5 拍 → 2 组（T_APP×3 / T_LOGIN×2）；slimmed = 非代表非 important 的 2 拍（seq5、seq10）；
  // submit-before（seq6）important 永不 slim；structMissing=0、灰区=0。
  const snapSummary = readJson(runDir, 'snapshots.json').summary as Record<string, unknown>;
  assert.equal(snapSummary.snapshots, 5);
  assert.equal(snapSummary.groups, 2);
  assert.equal(snapSummary.slimmed, 2);
  assert.equal(snapSummary.identTh, 0.92);
  assert.equal(snapSummary.greyZonePairs, 0);
  assert.equal(snapSummary.structMissingSnaps, 0);
  // M2 锁门：2 身份；APP→LOGIN 前进边；detail/unclassified 归类不变
  const pagesDoc = readJson(runDir, 'pages.json');
  const pagesSummary = pagesDoc.summary as Record<string, unknown>;
  assert.equal(pagesSummary.identities, 2);
  assert.equal((pagesSummary.forwardEdges as unknown[]).length, 1);
  assert.equal((pagesSummary.returnEdges as unknown[]).length, 0);
  // index 的 pages/snapshots 统计块同步零变化
  const indexSummary = readJson(runDir, 'index.json').summary as Record<string, unknown>;
  assert.equal((indexSummary.snapshots as Record<string, unknown>).groups, 2);
  assert.equal((indexSummary.snapshots as Record<string, unknown>).slimmed, 2);
  assert.equal((indexSummary.pages as Record<string, unknown>).identities, 2);
});
