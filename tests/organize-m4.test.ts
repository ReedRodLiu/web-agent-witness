/**
 * organize-m4.test.ts — 票 14 验收测试：M4 接口整理（endpoints.json）+ 关联模型（correlation.json）
 *
 * 接缝 = run 目录产物（Spec §Testing Decisions 单一接缝）：给定合成 raw/（action.* / net.* / snap.mark 行，
 * 字段形态按 src/capture/network.ts、src/capture/snapshot.ts 实际落行口径合成），断言
 * analysis/endpoints.json、analysis/correlation.json、analysis/index.json 的外部可观察内容。
 *
 * 算法定案来源（实现不得偏离）：
 *  - 接口整理：工单 09 Answer ④（endpoint 组 = method+host+path 归一 {n}/{uuid}/{hash}，复用
 *    page-classify 的 normalizeUrlPattern；参数形状 = query 键名频次、值不展开；§7.5 键黑名单自检零命中）；
 *  - 双向归因：工单 08 Answer Q1–Q4（basis 三档 url-evidence > window > last-of-many；
 *    Δ≤300ms candidate / >300ms time-adjacency-only + alts 留痕；反向窗口 =（前 kept 快照, 本快照]、
 *    四分类 single/multi:N/ws/other、manual-save 与 submit-before 不参与；WS 帧级并列 + src 标注、
 *    无 payload 语义；因果词表只有候选强度分级、无「已确认」级）；
 *  - 归因参数：PRE_MS/POST_MS/TIME_ADJACENCY_MS 从 params attribution 组读（冻结 150/1500/300，「待补样」）。
 *  - 反向用例逐条标注（Δ 边界两侧 / 多候选并列不选主 / 键黑名单可 FAIL / 值不展开可 FAIL）。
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
import { assertNoBannedKeys, BANNED_KEYS } from '../src/organize/endpoints';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


// ============================================================ 合成 raw 构造（仅走档案形态，不走模块内部）

const T = 1788416000000;
const PAGE_URL = 'https://fixture.local/app';

interface RowSpec {
  seq: number;
  kind: string;
  ts: number;
  [k: string]: unknown;
}

/** net.request 行（字段形态对齐 src/capture/network.ts emitRequestRow）。 */
function req(seq: number, ts: number, requestId: string, url: string, resourceType = 'xhr', method = 'GET'): RowSpec {
  return { seq, kind: 'net.request', ts, page: { url: PAGE_URL, title: '' }, pageId: 'p0', requestId, url, method, resourceType, isNavigationRequest: resourceType === 'document' };
}

/** net.response 行（requestfinished 时落行，timing 四字段 epoch ms；对齐 emitResponse）。 */
function resp(
  seq: number, ts: number, requestId: string, url: string, status: number,
  timing: { start: number; responseEnd: number }, resourceType = 'xhr',
): RowSpec {
  return {
    seq, kind: 'net.response', ts, page: { url: PAGE_URL, title: '' }, pageId: 'p0',
    requestId, url, resourceType, status, statusText: '', headers: {}, mimeType: 'application/json',
    fromServiceWorker: false,
    timing: { start: timing.start, requestStart: timing.start, responseStart: timing.start, responseEnd: timing.responseEnd },
  };
}

/** action.* 行（click/submit 等带 target；page-open 为 Node 侧行、无 target）。 */
function act(seq: number, ts: number, kind: string, target?: Record<string, unknown>): RowSpec {
  return { seq, kind: 'action.' + kind, ts, page: { url: PAGE_URL, title: '' }, ...(target ? { target } : {}) };
}

/** snap.mark 行（kept 快照；sim.prevSeq = 同页前 kept 快照 seq，06/票 05 口径；struct.ref=null 合法）。 */
function snap(seq: number, ts: number, why: string, simPrevSeq: number | null, snapshotId = 'snap-' + String(seq).padStart(5, '0')): RowSpec {
  return {
    seq, kind: 'snap.mark', ts, page: { url: PAGE_URL, title: '' }, snapshotId, why, important: 0,
    sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: simPrevSeq },
    shot: { ref: null }, struct: { ref: null },
  };
}

/** net.ws.* 行（CDP 帧级；字段形态对齐 emitWs / emitWsFrame）。 */
function wsRow(seq: number, ts: number, kind: 'net.ws.open' | 'net.ws.frame' | 'net.ws.close', wsUrl: string, direction?: 'sent' | 'received'): RowSpec {
  return {
    seq, kind, ts, page: { url: PAGE_URL, title: '' }, pageId: 'p0',
    cdpRequestId: 'w' + seq, wsUrl, ...(kind === 'net.ws.frame' ? { direction, opcode: 1, size: 10 } : {}),
    src: 'ws', tsSrc: 'cdp-mono',
  };
}

/** 合成最小 raw run：meta.session(seq 1) + 指定行（按 seq 排序）+ meta.seal。 */
function makeNetRun(rows: RowSpec[]): string {
  const runDir = path.join(createTempDir('ac-m4-'), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, {
    mode: 'demo',
    startedAt: T,
    targetUrl: PAGE_URL,
    tool: { capture: 'v0.1.0' },
    capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const all: object[] = [
    {
      v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T,
      page: { url: PAGE_URL, title: '' },
      runId: path.basename(runDir), targetUrl: PAGE_URL,
      startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo',
    },
    ...rows,
  ];
  // 按 seq 升序写时间线（seq 唯一；行序 = seq 序）
  all.sort((a, b) => (a as RowSpec).seq - (b as RowSpec).seq);
  const maxSeq = Math.max(...all.map((r) => (r as RowSpec).seq));
  const maxTs = Math.max(...all.map((r) => (r as RowSpec).ts));
  all.push({ v: 1, seq: maxSeq + 1, kind: 'meta.seal', ts: maxTs + 5000, recv: maxTs + 5001, page: { url: '', title: '' }, reason: 'float-stop', count: all.length + 1 });
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), all.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

// ============================================================ 读取产物的断言辅助

interface EndpointEntry {
  endpoint: string;
  method: string;
  host: string | null;
  pathPattern: string;
  resourceTypes: string[];
  calls: number;
  responses: number;
  statusDist: Record<string, number>;
  paramKeys: Array<{ key: string; n: number }>;
  firstTs: number;
  lastTs: number;
  triggeredBy: Array<{ action: string; actionKind: string; actionName: string; basis: string; causality: string; count: number; actionSeqs: number[]; evidence: number[] }>;
  attributed: string;
  evidence: number[];
}

interface WsEntry {
  endpoint: string;
  host: string | null;
  pathPattern: string;
  src: string;
  opens: number;
  closes: number;
  framesSent: number;
  framesReceived: number;
  evidence: number[];
}

interface ForwardEntry {
  reqSeq: number;
  requestId: string;
  actionSeq: number;
  actionKind: string;
  basis: string;
  alts: number[];
  deltaMs: number | null;
  causality: string;
  evidence: number[];
}

interface ReverseEntry {
  snapSeq: number;
  snapshotId: string | null;
  why: string;
  cls: string;
  candidates: number[];
  wsFrames: number;
  windowStart: number;
  evidence: number[];
}

interface ChainEntry {
  actionSeq: number;
  reqSeq: number;
  respSeq: number;
  snapSeq: number;
  fwdBasis: string;
  fwdCausality: string;
  respStatus: number;
  respMs: number | null;
  complete: number;
  evidence: number[];
}

function readAnalysis(runDir: string, name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', name), 'utf8')) as Record<string, unknown>;
}

function endpointsOf(runDir: string): EndpointEntry[] {
  return readAnalysis(runDir, 'endpoints.json').endpoints as unknown as EndpointEntry[];
}

function wsOf(runDir: string): WsEntry[] {
  return readAnalysis(runDir, 'endpoints.json').ws as unknown as WsEntry[];
}

function correlationOf(runDir: string): { forward: ForwardEntry[]; reverse: ReverseEntry[]; chains: ChainEntry[]; summary: Record<string, unknown> } {
  const doc = readAnalysis(runDir, 'correlation.json');
  return {
    forward: doc.forward as unknown as ForwardEntry[],
    reverse: doc.reverse as unknown as ReverseEntry[],
    chains: doc.chains as unknown as ChainEntry[],
    summary: doc.summary as Record<string, unknown>,
  };
}

function analysisText(runDir: string, name: string): string {
  return fs.readFileSync(path.join(runDir, 'analysis', name), 'utf8');
}

function shaFile(p: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

/** 递归哈希目录内容（raw 只读断言用；文件名 + 字节都进摘要）。 */
function hashDir(dir: string): string {
  const h = crypto.createHash('sha256');
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        h.update(e.name);
        h.update(fs.readFileSync(p));
      }
    }
  };
  walk(dir);
  return h.digest('hex');
}

// ============================================================ endpoint 分组：path 归一三规则 + 收敛

test('M4 分组：path 归一三规则 {n}/{uuid}/{hash} 生效，同类请求收敛为一组并带 evidence seq', () => {
  const runDir = makeNetRun([
    req(2, T + 100, 'r1', 'https://api.fixture.local/api/orders/123'),
    req(3, T + 200, 'r2', 'https://api.fixture.local/api/orders/456'),
    req(4, T + 300, 'r3', 'https://api.fixture.local/api/orders/456?tab=b'),
    req(5, T + 400, 'r4', 'https://api.fixture.local/api/users/550e8400-e29b-41d4-a716-446655440000'),
    req(6, T + 500, 'r5', 'https://api.fixture.local/f/0123456789abcdef0123456789abcdef'),
    req(7, T + 600, 'r6', 'https://api.fixture.local/f/ffffffffffffffff9'),
  ]);
  runOrganize(runDir);
  const eps = endpointsOf(runDir);
  assert.equal(eps.length, 3, '6 个请求收敛为 3 组（三条归一规则各证一组；反向：不归一则是 6 组）');
  const orders = eps.find((e) => e.pathPattern === '/api/orders/{n}');
  assert.ok(orders, '数字段归一为 {n}');
  assert.equal(orders!.calls, 3);
  assert.equal(orders!.host, 'api.fixture.local');
  assert.equal(orders!.method, 'GET');
  assert.deepEqual(orders!.evidence, [2, 3, 4], '组 evidence = 全部成员请求 seq');
  assert.equal(orders!.firstTs, T + 100);
  assert.equal(orders!.lastTs, T + 300);
  assert.ok(eps.find((e) => e.pathPattern === '/api/users/{uuid}'), 'UUID 段归一为 {uuid}');
  const hashes = eps.filter((e) => e.pathPattern === '/f/{hash}');
  assert.equal(hashes.length, 1, '两个 ≥16 位 hex 路径收敛为一组');
  assert.equal(hashes[0].calls, 2);
});

test('M4 分组：method 与 host 参与组键——同 path 不同 method / 不同 host 不并组', () => {
  const runDir = makeNetRun([
    req(2, T + 100, 'r1', 'https://h1.fixture.local/api/x', 'xhr', 'GET'),
    req(3, T + 200, 'r2', 'https://h1.fixture.local/api/x', 'xhr', 'POST'),
    req(4, T + 300, 'r3', 'https://h2.fixture.local/api/x', 'xhr', 'GET'),
  ]);
  runOrganize(runDir);
  const eps = endpointsOf(runDir);
  assert.equal(eps.length, 3, '反向：漏 method 或 host 会错并为 1 组');
  assert.deepEqual(
    eps.map((e) => e.endpoint).sort(),
    ['GET h1.fixture.local/api/x', 'GET h2.fixture.local/api/x', 'POST h1.fixture.local/api/x'],
  );
});

test('M4 请求/响应计数与状态分布只出事实（statusDist 按 status 分类，无 status 记 unknown）', () => {
  const runDir = makeNetRun([
    req(2, T + 100, 'r1', 'https://fixture.local/api/list'),
    req(3, T + 200, 'r2', 'https://fixture.local/api/list'),
    req(4, T + 300, 'r3', 'https://fixture.local/api/list'),
    resp(5, T + 150, 'r1', 'https://fixture.local/api/list', 200, { start: T + 100, responseEnd: T + 150 }),
    resp(6, T + 250, 'r2', 'https://fixture.local/api/list', 404, { start: T + 200, responseEnd: T + 250 }),
    // r3 无响应行（失败请求）→ responses 计数不含它
    req(7, T + 400, 'r4', 'https://fixture.local/api/broken'),
    resp(8, T + 450, 'r4', 'https://fixture.local/api/broken', 0, { start: T + 400, responseEnd: T + 450 }),
  ]);
  runOrganize(runDir);
  const eps = endpointsOf(runDir);
  const list = eps.find((e) => e.pathPattern === '/api/list')!;
  assert.equal(list.calls, 3);
  assert.equal(list.responses, 2, '只有落了 net.response 的请求计入响应计数');
  assert.deepEqual(list.statusDist, { '2xx': 1, '4xx': 1 });
  const broken = eps.find((e) => e.pathPattern === '/api/broken')!;
  assert.deepEqual(broken.statusDist, { unknown: 1 }, 'status=0（关闭瞬间取不到）如实记 unknown');
});

// ============================================================ 参数形状：只记键名、值不展开

test('M4 参数形状 = query 键名频次；响应/查询值一律不展开进 B 类（值不展开反向用例）', () => {
  const runDir = makeNetRun([
    req(2, T + 100, 'r1', 'https://fixture.local/api/list?page=2&user=alice-secret-123&token=SECRET-TOKEN-VALUE'),
    req(3, T + 200, 'r2', 'https://fixture.local/api/list?page=3&user=bob-456&token=SECRET-TOKEN-VALUE'),
    resp(4, T + 150, 'r1', 'https://fixture.local/api/list', 200, { start: T + 100, responseEnd: T + 150 }),
  ]);
  runOrganize(runDir);
  const eps = endpointsOf(runDir);
  const list = eps.find((e) => e.pathPattern === '/api/list')!;
  assert.deepEqual(
    list.paramKeys,
    [{ key: 'page', n: 2 }, { key: 'token', n: 2 }, { key: 'user', n: 2 }],
    '键名频次 = 组内携带该键的请求数（升序）',
  );
  const text = analysisText(runDir, 'endpoints.json');
  for (const value of ['alice-secret-123', 'bob-456', 'SECRET-TOKEN-VALUE', 'page=2', 'page=3', 'user=alice']) {
    assert.ok(!text.includes(value), `参数/查询值「${value}」不得泄漏进 B 类（值不展开）——出现即 FAIL`);
  }
  // correlation.json 同样不得展开 URL 值（forward 条目按 seq 承载，不带 URL 字面量）
  const corrText = analysisText(runDir, 'correlation.json');
  assert.ok(!corrText.includes('SECRET-TOKEN-VALUE'), 'correlation.json 也不展开参数值');
});

// ============================================================ 正向归因：basis 三档 + Δ 边界 + 白名单

test('M4 正向归因 basis 三档：url-evidence（submit.action / click.href 同路）> window > last-of-many（alts 留痕）', () => {
  const runDir = makeNetRun([
    // url-evidence：submit 的 form action 与请求 URL 同路
    act(2, T + 1000, 'submit', { tag: 'FORM', name: '查询表单', action: '/api/query', path: 'form' }),
    req(3, T + 1150, 'r1', 'https://fixture.local/api/query'),
    // url-evidence：click 的 href 与请求 URL 同路
    act(4, T + 3000, 'click', { tag: 'a', name: '详情', href: '/api/detail', path: 'a' }),
    req(5, T + 3100, 'r2', 'https://fixture.local/api/detail'),
    // 反例：href 与请求 URL 不同路 → 只能 window
    act(6, T + 5000, 'click', { tag: 'a', name: '其它', href: '/api/nope', path: 'a' }),
    req(7, T + 5100, 'r3', 'https://fixture.local/api/other'),
  ]);
  runOrganize(runDir);
  const { forward, summary } = correlationOf(runDir);
  assert.equal(forward.length, 3, '三个白名单请求全部归因');
  const r1 = forward.find((f) => f.reqSeq === 3)!;
  assert.equal(r1.basis, 'url-evidence', 'submit.target.action 与请求 URL 同路 → url-evidence（确定性观察）');
  assert.equal(r1.actionSeq, 2);
  assert.equal(r1.actionKind, 'submit');
  assert.equal(r1.deltaMs, 150);
  assert.equal(r1.causality, 'candidate', 'Δ=150 ≤ 300ms → 候选因果');
  const r2 = forward.find((f) => f.reqSeq === 5)!;
  assert.equal(r2.basis, 'url-evidence', 'click.target.href 同路同样升级');
  const r3 = forward.find((f) => f.reqSeq === 7)!;
  assert.equal(r3.basis, 'window', 'href 不同路 → 不升级，仅窗口唯一候选');
  assert.equal(r3.causality, 'candidate');
  assert.ok((summary.requests as Record<string, unknown>).attributed === 3);
});

test('M4 正向归因：多候选取最近（last-of-many + alts 留痕）；Δ 边界 300ms 两侧各一例；窗外不归因', () => {
  const runDir = makeNetRun([
    act(2, T, 'click', { tag: 'button', name: 'A', path: 'button' }),
    act(3, T + 400, 'click', { tag: 'button', name: 'B', path: 'button' }),
    act(4, T + 2000, 'click', { tag: 'button', name: 'C', path: 'button' }),
    // r1：窗内 A、B 两条 → 取最近 B（Δ200 → candidate），alts=[A]
    req(5, T + 600, 'r1', 'https://fixture.local/api/many'),
    // r2：唯一候选 C，Δ = (T+2300) − (T+2000) = 300 → candidate（边界内）
    req(6, T + 2300, 'r2', 'https://fixture.local/api/in-boundary'),
    // r3：唯一候选 C，Δ = 301 → time-adjacency-only（边界外，只标时间邻近）
    req(7, T + 2301, 'r3', 'https://fixture.local/api/out-boundary'),
    // r4：窗 [T+2001, T+3651] 无任何动作 → 不归因
    req(8, T + 3501, 'r4', 'https://fixture.local/api/no-action'),
  ]);
  runOrganize(runDir);
  const { forward } = correlationOf(runDir);
  const r1 = forward.find((f) => f.reqSeq === 5)!;
  assert.equal(r1.basis, 'last-of-many');
  assert.equal(r1.actionSeq, 3, '取窗口内最近动作');
  assert.deepEqual(r1.alts, [2], '其余并列候选留痕（不丢弃、不选主）');
  assert.equal(r1.deltaMs, 200);
  assert.equal(r1.causality, 'candidate');
  assert.ok(r1.evidence.includes(5) && r1.evidence.includes(3) && r1.evidence.includes(2), 'evidence 含请求 seq + 主候选 + alts');
  const r2 = forward.find((f) => f.reqSeq === 6)!;
  assert.equal(r2.basis, 'window');
  assert.equal(r2.deltaMs, 300);
  assert.equal(r2.causality, 'candidate', 'Δ=300ms 恰在边界上 → 候选因果（≤300）');
  const r3 = forward.find((f) => f.reqSeq === 7)!;
  assert.equal(r3.basis, 'window');
  assert.equal(r3.deltaMs, 301);
  assert.equal(r3.causality, 'time-adjacency-only', 'Δ=301ms > 300 → 只标时间邻近（反向用例：不得记为候选因果）');
  assert.equal(forward.find((f) => f.reqSeq === 8), undefined, '窗内无动作 → 不归因（无条目）');
  // 组级归因汇总只出事实：全 time-adjacency-only 的组不得标 candidate-causality
  const eps = endpointsOf(runDir);
  assert.equal(eps.find((e) => e.pathPattern === '/api/many')!.attributed, 'candidate-causality');
  assert.equal(eps.find((e) => e.pathPattern === '/api/out-boundary')!.attributed, 'time-adjacency-only');
  assert.equal(eps.find((e) => e.pathPattern === '/api/no-action')!.attributed, 'none');
  // triggeredBy 聚合：只聚合主归因（A 在 r1 是 alts 并列候选、不是主归因，不在组级冒充触发者）
  const many = eps.find((e) => e.pathPattern === '/api/many')!;
  assert.equal(many.triggeredBy.length, 1);
  assert.deepEqual(
    many.triggeredBy[0],
    {
      action: 'click[B]', actionKind: 'click', actionName: 'B',
      basis: 'last-of-many', causality: 'candidate',
      count: 1, actionSeqs: [3], evidence: [5],
    },
    '组级触发操作 = 主归因聚合（basis/causality 随行留痕，evidence 回查请求 seq）',
  );
  assert.equal(many.attributed, 'candidate-causality');
  // A 的并列候选身份只留在 correlation.json 的 alts（已在上文断言 deepEqual(r1.alts, [2])）
});

test('M4 正向归因白名单 = xhr/fetch/document：eventsource 等其余资源类型只留时间线并列、不归因', () => {
  const runDir = makeNetRun([
    act(2, T, 'click', { tag: 'button', name: '订阅', path: 'button' }),
    req(3, T + 100, 'r1', 'https://fixture.local/api/stream', 'eventsource'),
  ]);
  runOrganize(runDir);
  const { forward, summary } = correlationOf(runDir);
  assert.equal(forward.length, 0, '反向：白名单外资源被归因即 FAIL');
  const requests = summary.requests as Record<string, number>;
  assert.equal(requests.total, 1);
  assert.equal(requests.whitelisted, 0);
  assert.equal(requests.attributed, 0);
  const eps = endpointsOf(runDir);
  assert.equal(eps.find((e) => e.pathPattern === '/api/stream')!.attributed, 'none', '组级如实标 none（只说无归因，不臆测「系统自动」）');
});

// ============================================================ 反向关联：四分类 + 排除 + 窗口边界

test('M4 反向关联四分类：single / multi:N（列全部候选不选主）/ ws / other；manual-save 与 submit-before 不参与', () => {
  const runDir = makeNetRun([
    act(2, T - 2000, 'page-open'),
    // s1（nav）：窗口 = (page-open T-2000, T+1000]；nav 快照只看 document 响应——
    // xhr r1 虽在窗内但不是候选（document-only），d1 是唯一候选 → single
    resp(3, T + 900, 'd1', 'https://fixture.local/app', 200, { start: T + 800, responseEnd: T + 900 }, 'document'),
    resp(4, T + 950, 'r1', 'https://fixture.local/api/poll', 200, { start: T + 900, responseEnd: T + 950 }, 'xhr'),
    snap(5, T + 1000, 'nav', null, 'snap-00001'),
    // s2：窗口 = (T+1000, T+1100]；无响应候选，但窗内有 WS 收帧 → ws
    wsRow(6, T + 1050, 'net.ws.frame', 'wss://push.fixture.local/v1', 'received'),
    snap(7, T + 1100, 'dom-change', 5, 'snap-00002'),
    // s3：窗口 = (T+1100, T+1600]；两条 xhr 响应 → multi:2，列全部候选
    resp(8, T + 1200, 'r2', 'https://fixture.local/api/list', 200, { start: T + 1150, responseEnd: T + 1200 }),
    resp(9, T + 1300, 'r3', 'https://fixture.local/api/list', 200, { start: T + 1250, responseEnd: T + 1300 }),
    snap(10, T + 1600, 'dom-change', 7, 'snap-00003'),
    // 排除类：manual-save（用户主动）/ submit-before（前置态）
    snap(11, T + 2000, 'manual-save', 10, 'snap-00004'),
    snap(12, T + 2100, 'submit-before', 11, 'snap-00005'),
    // s6：窗口 = (T+2100, T+2400]；r4(end T+2350)、r5(end T+2400 == 快照 ts，上边界含) → multi:2
    resp(13, T + 2350, 'r4', 'https://fixture.local/api/list', 200, { start: T + 2300, responseEnd: T + 2350 }),
    resp(14, T + 2400, 'r5', 'https://fixture.local/api/list', 200, { start: T + 2360, responseEnd: T + 2400 }),
    snap(15, T + 2400, 'dom-change', 12, 'snap-00006'),
    // s7：窗口 = (T+2400, T+2800]；r5 end == 下界 T+2400 被严格排除（> lb 才算），r4 更早 → other
    snap(16, T + 2800, 'dom-change', 15, 'snap-00007'),
  ]);
  runOrganize(runDir);
  const { reverse, summary } = correlationOf(runDir);
  const bySnap = new Map(reverse.map((r) => [r.snapSeq, r]));

  const s1 = bySnap.get(5)!;
  assert.equal(s1.cls, 'single');
  assert.deepEqual(s1.candidates, [3], 'nav 快照只看 document 响应（xhr r1 在窗内也不是候选）');
  assert.equal(s1.windowStart, T - 2000, '首拍无 sim.prevSeq → 回退最近的 action.page-open 作下界');

  const s2 = bySnap.get(7)!;
  assert.equal(s2.cls, 'ws');
  assert.equal(s2.wsFrames, 1);
  assert.deepEqual(s2.candidates, []);
  assert.equal(s2.windowStart, T + 1000, '下界 = sim.prevSeq（前 kept 快照）的 ts');

  const s3 = bySnap.get(10)!;
  assert.equal(s3.cls, 'multi:2');
  assert.deepEqual(s3.candidates, [8, 9], '多候选全部列出（不替分析方选主）');
  const s3Keys = Object.keys(s3).sort();
  // 票 16（证据包双写）如实追加 evidencePack/evidencePackTotal：`evidence:[seq]` 内网溯源锚**原样保留**，
  // 新增外发必达引用（ADR-0003 第 2 条「七清单条目的 evidence 全部双写」）；形状锁门的原意图
  //（不存在「主候选/唯一因果」类字段）不变——两个新键都是**引用**，不是因果断言。
  assert.deepEqual(s3Keys, ['candidates', 'cls', 'evidence', 'evidencePack', 'evidencePackTotal', 'snapSeq', 'snapshotId', 'why', 'windowStart', 'wsFrames'],
    '反向条目形状锁门：不存在「主候选/唯一因果」类字段（多候选并列不出唯一因果的反向用例）；票 16 additive 双写引用除外');

  assert.equal(bySnap.get(11), undefined, 'manual-save 不参与反向关联');
  assert.equal(bySnap.get(12), undefined, 'submit-before 不参与反向关联');

  const s6 = bySnap.get(15)!;
  assert.equal(s6.cls, 'multi:2');
  assert.deepEqual(s6.candidates, [13, 14], 'responseEnd == 快照 ts（上边界）含入窗口');

  const s7 = bySnap.get(16)!;
  assert.equal(s7.cls, 'other', '响应 end == 窗口下界被严格排除（> lb 才算）→ 无候选无 WS → other');
  assert.deepEqual(s7.candidates, []);
  assert.equal(s7.windowStart, T + 2400);

  const revSummary = summary.reverse as Record<string, unknown>;
  assert.equal(revSummary.participating, 5);
  assert.equal(revSummary.excluded, 2, '排除类如实计数（不静默消失）');
  assert.deepEqual(revSummary.byClass, { single: 1, ws: 1, 'multi:2': 2, other: 1 });
});

// ============================================================ WS：帧级计数并列 + src 标注，无 payload 语义

test('M4 WS：帧级计数并列（opens/sent/received/closes）+ src 标注；不做 payload 语义关联', () => {
  const runDir = makeNetRun([
    wsRow(2, T, 'net.ws.open', 'wss://push.fixture.local/v1/stream'),
    wsRow(3, T + 10, 'net.ws.frame', 'wss://push.fixture.local/v1/stream', 'sent'),
    wsRow(4, T + 20, 'net.ws.frame', 'wss://push.fixture.local/v1/stream', 'received'),
    wsRow(5, T + 30, 'net.ws.frame', 'wss://push.fixture.local/v1/stream', 'received'),
    wsRow(6, T + 40, 'net.ws.frame', 'wss://push.fixture.local/v1/stream', 'sent'),
    wsRow(7, T + 50, 'net.ws.close', 'wss://push.fixture.local/v1/stream'),
  ]);
  runOrganize(runDir);
  const ws = wsOf(runDir);
  assert.equal(ws.length, 1);
  const w = ws[0];
  assert.equal(w.endpoint, 'push.fixture.local/v1/stream');
  assert.equal(w.opens, 1);
  assert.equal(w.closes, 1);
  assert.equal(w.framesSent, 2);
  assert.equal(w.framesReceived, 2);
  assert.equal(w.src, 'ws', 'src 通道标注（与分析侧反向分类 cls 同名不同域，schema 追记⑫(b)）');
  assert.deepEqual(w.evidence, [2, 7], 'evidence = open/close 行 seq（帧级行可按 wsUrl 回查计数）');
  // WS 组形状锁门：条目字段固定，不含 payload 语义字段（08 Q4 定案）
  assert.deepEqual(
    Object.keys(w).sort(),
    ['closes', 'endpoint', 'evidence', 'framesReceived', 'framesSent', 'host', 'opens', 'pathPattern', 'src'],
  );
  const wsJson = JSON.stringify(wsOf(runDir));
  assert.ok(!wsJson.includes('payload'), 'WS 组条目不带 payload 语义字段（08 Q4 定案）');
});

// ============================================================ 全链（chains）：三环齐才组装，仍属候选因果

test('M4 全链：反向唯一响应 ↔ 其请求 ↔ 正向归因动作 三环齐 → chain；任一环缺失不组装', () => {
  const runDir = makeNetRun([
    act(2, T - 500, 'page-open'),
    act(3, T, 'click', { tag: 'button', name: '查询', path: 'button' }),
    req(4, T + 200, 'r1', 'https://fixture.local/api/query'),
    resp(5, T + 600, 'r1', 'https://fixture.local/api/query', 200, { start: T + 200, responseEnd: T + 600 }),
    snap(6, T + 700, 'dom-change', null, 'snap-00001'),
    // 反例：请求无正向归因（窗内无动作）→ 即便反向 single 也不组装 chain
    req(7, T + 1600, 'r2', 'https://fixture.local/api/none'),
    resp(8, T + 2000, 'r2', 'https://fixture.local/api/none', 200, { start: T + 1600, responseEnd: T + 2000 }),
    snap(9, T + 2100, 'dom-change', 6, 'snap-00002'),
  ]);
  runOrganize(runDir);
  const { chains } = correlationOf(runDir);
  assert.equal(chains.length, 1, '反向:1 只有一环齐（forward none）→ 不组装');
  const c = chains[0];
  assert.equal(c.actionSeq, 3);
  assert.equal(c.reqSeq, 4);
  assert.equal(c.respSeq, 5);
  assert.equal(c.snapSeq, 6);
  assert.equal(c.fwdBasis, 'window');
  assert.equal(c.fwdCausality, 'candidate');
  assert.equal(c.respStatus, 200);
  assert.equal(c.respMs, 400);
  assert.equal(c.complete, 1, 'act.ts ≤ 请求起点 且 responseEnd ≥ act.ts → 时序齐整（仍只是候选因果）');
  assert.deepEqual(c.evidence, [3, 4, 5, 6], '全链 evidence = 四环 seq');
});

// ============================================================ 因果词表：只含候选分级，无「已确认」级

test('M4 词表：因果字段取值全在候选分级集合内；B 类产物字节级不含「已确认」；不混写 byActionSeq', () => {
  const runDir = makeNetRun([
    act(2, T, 'click', { tag: 'button', name: '查询', path: 'button' }),
    req(3, T + 200, 'r1', 'https://fixture.local/api/query'),
    resp(4, T + 600, 'r1', 'https://fixture.local/api/query', 200, { start: T + 200, responseEnd: T + 600 }),
    snap(5, T + 700, 'dom-change', null, 'snap-00001'),
  ]);
  runOrganize(runDir);
  const ALLOWED_BASIS = new Set(['url-evidence', 'window', 'last-of-many']);
  const ALLOWED_CAUSALITY = new Set(['candidate', 'time-adjacency-only']);
  const { forward, reverse, chains } = correlationOf(runDir);
  for (const f of forward) {
    assert.ok(ALLOWED_BASIS.has(f.basis), `basis 取值越界：${f.basis}`);
    assert.ok(ALLOWED_CAUSALITY.has(f.causality), `causality 取值越界：${f.causality}`);
  }
  for (const r of reverse) assert.match(r.cls, /^(single|ws|other|multi:\d+)$/, `反向分类越界：${r.cls}`);
  for (const c of chains) {
    assert.ok(ALLOWED_BASIS.has(c.fwdBasis));
    assert.ok(ALLOWED_CAUSALITY.has(c.fwdCausality));
  }
  for (const name of ['endpoints.json', 'correlation.json', 'index.json']) {
    const text = analysisText(runDir, name);
    assert.ok(!text.includes('已确认'), `${name} 不得出现「已确认」措辞（因果词表只有候选强度分级）`);
  }
  for (const name of ['endpoints.json', 'correlation.json']) {
    const text = analysisText(runDir, name);
    assert.ok(!text.includes('byActionSeq'), `${name} 不混写到达序线索 byActionSeq（到达序 ≠ 因果，两者不得混写；index 的 vocabulary 释义键除外）`);
  }
  // index vocabulary 增补 M4 新概念释义（B 类字段释义自包含）
  const index = readAnalysis(runDir, 'index.json');
  const vocab = index.vocabulary as Record<string, string>;
  for (const key of ['endpoint 组', 'paramKeys', 'basis（归因依据三档）', 'causality', 'alts', 'cls（反向关联分类）', 'WS 帧计数并列', 'chains']) {
    assert.ok(vocab[key], `vocabulary 缺 M4 释义键：${key}`);
  }
});

// ============================================================ §7.5 键黑名单自检：零命中；命中即整理失败（可 FAIL）

test('M4 键黑名单自检：产出物零命中（bannedKeyHits=0）；自检器对黑名单键真实可 FAIL', () => {
  // 产出物：真实 run 的 endpoints/correlation 产物零命中
  const runDir = makeNetRun([
    act(2, T, 'click', { tag: 'button', name: '查询', path: 'button' }),
    req(3, T + 200, 'r1', 'https://fixture.local/api/query?purpose=filter'),
  ]);
  runOrganize(runDir);
  const epsDoc = readAnalysis(runDir, 'endpoints.json');
  const corrDoc = readAnalysis(runDir, 'correlation.json');
  assert.equal((epsDoc.summary as Record<string, unknown>).bannedKeyHits, 0);
  assert.equal((corrDoc.summary as Record<string, unknown>).bannedKeyHits, 0);
  // 反向对照①：query 键名叫 purpose 也只是「值」——键名频次条目 {key:'purpose'} 不得触发黑名单
  const list = (epsDoc.endpoints as EndpointEntry[])[0];
  assert.deepEqual(list.paramKeys, [{ key: 'purpose', n: 1 }]);

  // 反向对照②：自检器本身对黑名单序列化键真实可 FAIL（嵌套对象 / 中文键都查）
  assert.ok(BANNED_KEYS.includes('purpose') && BANNED_KEYS.includes('用途'));
  assert.throws(() => assertNoBannedKeys({ endpoints: [{ purpose: '查询订单' }] }, 'test'), /黑名单/, '顶层命中必须抛');
  assert.throws(() => assertNoBannedKeys({ a: [{ b: { usage: { 用途: 1 } } }] }, 'test'), /黑名单/, '深层嵌套命中必须抛');
  assert.doesNotThrow(() => assertNoBannedKeys({ paramKeys: [{ key: 'purpose', n: 1 }] }, 'test'), '键名以「值」形态出现不属序列化键，不得误伤');
});

// ============================================================ index.json additive 更新

test('index.json：entries.endpoints/correlation 改真实指向；summary.endpoints/correlation additive 统计块', () => {
  const runDir = makeNetRun([
    act(2, T, 'click', { tag: 'button', name: '查询', path: 'button' }),
    req(3, T + 200, 'r1', 'https://fixture.local/api/query'),
    req(4, T + 300, 'r2', 'https://fixture.local/api/query'),
    resp(5, T + 600, 'r1', 'https://fixture.local/api/query', 200, { start: T + 200, responseEnd: T + 600 }),
    snap(6, T + 700, 'dom-change', null, 'snap-00001'),
    wsRow(7, T + 800, 'net.ws.open', 'wss://push.fixture.local/v1'),
  ]);
  runOrganize(runDir);
  const index = readAnalysis(runDir, 'index.json');
  const entries = index.entries as Record<string, string>;
  assert.equal(entries.endpoints, 'endpoints.json', 'endpoints 指针从「未生成」改为真实指向');
  assert.equal(entries.correlation, 'correlation.json', 'correlation 指针从「未生成」改为真实指向');
  assert.equal(entries.flows, 'flows.json', 'flows 指针自票 13 起为真实指向（集成后状态）');
  assert.equal(entries.coverage, 'coverage.json', 'coverage 指针自票 17 起为真实指向（跨票过期断言如实更新）');
  const se = index.summary as Record<string, Record<string, unknown>>;
  assert.equal(se.endpoints.endpoints, 1);
  assert.equal(se.endpoints.requests, 2);
  assert.equal(se.endpoints.responses, 1);
  assert.equal(se.endpoints.wsConnections, 1);
  assert.equal((se.correlation.requests as Record<string, unknown>).attributed, 2, '同组两请求各自归因');
  assert.equal((se.correlation.reverse as Record<string, unknown>).participating, 1);
  // generatedAt/rawCompletedAt 沿用既有推导零改动
  assert.equal(index.generatedAt, index.rawCompletedAt);
});

// ============================================================ 确定性：新文件幂等 + raw 只读

test('M4 确定性：同一 raw 反复整理 endpoints/correlation/index 字节一致；raw 全目录只读', () => {
  const runDir = makeNetRun([
    act(2, T, 'click', { tag: 'button', name: '查询', path: 'button' }),
    req(3, T + 200, 'r1', 'https://fixture.local/api/query?page=1'),
    req(4, T + 300, 'r2', 'https://fixture.local/api/query?page=2'),
    resp(5, T + 600, 'r1', 'https://fixture.local/api/query?page=1', 200, { start: T + 200, responseEnd: T + 600 }),
    resp(6, T + 700, 'r2', 'https://fixture.local/api/query?page=2', 200, { start: T + 300, responseEnd: T + 700 }),
    snap(7, T + 800, 'dom-change', null, 'snap-00001'),
    wsRow(8, T + 850, 'net.ws.open', 'wss://push.fixture.local/v1'),
    wsRow(9, T + 860, 'net.ws.frame', 'wss://push.fixture.local/v1', 'received'),
  ]);
  const rawBefore = hashDir(path.join(runDir, 'raw'));
  runOrganize(runDir);
  const first = ['index.json', 'pages.json', 'snapshots.json', 'endpoints.json', 'correlation.json']
    .map((n) => [n, shaFile(path.join(runDir, 'analysis', n))] as const);
  runOrganize(runDir);
  for (const [name, sha1] of first) {
    assert.equal(shaFile(path.join(runDir, 'analysis', name)), sha1, `${name} 两轮整理字节一致（幂等）`);
  }
  assert.equal(hashDir(path.join(runDir, 'raw')), rawBefore, 'organize 只读 raw（全目录字节哈希不变）');
});
