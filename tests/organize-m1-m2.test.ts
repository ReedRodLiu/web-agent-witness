/**
 * organize-m1-m2.test.ts — 票 12 验收测试：整理骨架 M1（身份分组瘦身）+ M2（页面归类）
 *
 * 接缝 = run 目录产物（Spec §Testing Decisions 单一接缝）：给定合成 raw/（snap.mark 行 +
 * blobs/struct/snap-<id>.json），断言 analysis/snapshots.json、analysis/pages.json、
 * analysis/index.json 的外部可观察内容。每条硬断言有真实失败路径；反向用例逐条标注。
 *
 * 算法定案来源（实现不得偏离）：
 *  - M1：工单 09 Answer ①（IDENT_TH=0.92 冻结、贪心代表制、三重保护、灰区 [0.90,0.92) 拒归留痕）；
 *  - M2：工单 09 Answer ②（四类判据、前进/回归边、弹窗 overlay、home 双判据分歧并列不硬选）；
 *  - 确定性时钟：工单 21 方案甲（generatedAt/rawCompletedAt 由 raw 最大 ts 推导）。
 *  - 票 11 消费口径（PROGRESS §3.1.2）：整理层不以 target.path / URL 为身份键（见末组测试）。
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

/** 构造一棵「body + n 个 div、末个 div 挂单个文本块」的树（tag 多重集 = {body} ∪ {div×n}）。 */
function divTree(nDiv: number, text: string): TNode {
  const kids: Array<TNode | { t: string }> = [];
  for (let i = 0; i < nDiv; i++) kids.push({ tag: 'div', path: `body>div:nth-of-type(${i + 1})` });
  kids.push({ t: text });
  return { tag: 'body', path: 'body', kids };
}

/** 构造带指定 tag 链深链的树（用于同形深链 fixture）。 */
function chainTree(chain: string[], extraTags: string[], text: string): TNode {
  let node: TNode = { tag: chain[chain.length - 1], path: 'body>' + chain.slice(1).join('>') + '>' + chain[chain.length - 1], kids: [{ t: text }] };
  for (let i = chain.length - 2; i >= 1; i--) {
    node = { tag: chain[i], path: 'body>' + chain.slice(1, i + 1).join('>'), kids: [node] };
  }
  const kids: Array<TNode | { t: string }> = [node];
  for (const t of extraTags) kids.push({ tag: t, path: 'body>' + t });
  return { tag: chain[0], path: 'body', kids };
}

interface SnapSpec {
  seq: number;
  ts: number;
  url: string;
  title?: string;
  why?: string;
  important?: 0 | 1;
  structUrl?: string; // struct 文件内容 url（默认 = url；用于 staleContent fixture）
  dialogOpen?: 0 | 1;
  tree: TNode;
  structRef?: 'auto' | null | 'missing-file'; // 默认 auto；null = 行内 ref:null；missing-file = ref 指向不存在文件
}

interface RowSpec {
  kind: string;
  seq: number;
  ts: number;
  url?: string;
  title?: string;
  target?: Record<string, unknown>;
  [k: string]: unknown;
}

interface RunSpec {
  snaps: SnapSpec[];
  rows?: RowSpec[]; // 追加在 meta.session 之后、snap.mark 之外的行（page-open / action…）
  withSeal?: boolean;
  corruptLine?: boolean; // 在时间线中插入一行坏 JSON（降级 fixture）
}

const BASE_TS = 1788416000000;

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

function sha8(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);
}

/** 合成一份含 snap.mark + struct blobs 的最小 raw run，返回 run 目录。 */
function makeSnapRun(spec: RunSpec): string {
  const runDir = path.join(createTempDir('ac-m12-'), generateRunId());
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
      ...(r.target ? { target: r.target } : {}),
    });
  }

  let snapNo = 0;
  for (const s of spec.snaps) {
    snapNo++;
    const snapshotId = 'snap-' + String(snapNo).padStart(5, '0');
    const doc = {
      format: 'struct-v0.1', v: 1,
      capturedAt: s.ts,
      url: s.structUrl ?? s.url,
      title: s.title ?? '',
      viewport: null, guardrails: {}, legend: {},
      tree: s.tree,
      landmarks: [],
      dialogOpen: s.dialogOpen ?? 0,
      frames: [],
      meta: { visited: 1, nodes: countNodes(s.tree), textChars: countText(s.tree), hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
    };
    const docJson = JSON.stringify(doc);
    const ref: Record<string, unknown> | null =
      s.structRef === null
        ? null
        : { file: `blobs/struct/${snapshotId}.json`, sha256: sha8(docJson), size: docJson.length };
    const structField: Record<string, unknown> = {
      ref,
      format: 'struct-v0.1',
      budgetHit: false,
      nodes: countNodes(s.tree),
      frames: 0,
      landmarks: 0,
    };
    if (s.structRef === null) structField.error = '结构建立失败（合成 fixture）';
    rows.push({
      v: 1, seq: s.seq, kind: 'snap.mark', ts: s.ts, recv: s.ts + 1,
      page: { url: s.url, title: s.title ?? '' },
      snapshotId,
      why: s.why ?? 'dom-change',
      important: s.important ?? 0,
      stable: { waitMs: 10, quietSig: 800, quietAny: 300, longQuiet: null, netInflight: 0, readyState: 'complete' },
      sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: null },
      shot: { ref: { file: `blobs/shot/${snapshotId}-v.png`, sha256: sha8(snapshotId), size: 10 } },
      struct: structField,
    });
    if (s.structRef !== 'missing-file') {
      fs.writeFileSync(path.join(structDir, `${snapshotId}.json`), docJson, 'utf8');
    }
  }

  const maxSeq = Math.max(...rows.map((r) => (r as { seq: number }).seq));
  const maxTs = Math.max(...rows.map((r) => (r as { ts: number }).ts));
  if (spec.withSeal !== false) {
    rows.push({
      v: 1, seq: maxSeq + 1, kind: 'meta.seal', ts: maxTs + 5000, recv: maxTs + 5001,
      page: { url: '', title: '' }, reason: 'float-stop', count: rows.length + 1,
    });
  }
  let text = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  if (spec.corruptLine) text += '{"v":1,"seq":999,"kind":"action.cli'; // 撕裂坏行（降级 fixture）
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), text, 'utf8');
  return runDir;
}

// ============================================================ 读取产物的断言辅助

function readJson(runDir: string, name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', name), 'utf8')) as Record<string, unknown>;
}

interface M1Group {
  id: string;
  repSeq: number;
  repSnapshotId?: string;
  repUrl?: string;
  path: string | null;
  title: string | null;
  dialogOpen: boolean;
  occurrences: number;
  members: Array<{ seq: number; ts: number; why: string; important: boolean; simToRep: number | null; slimmed: boolean; staleContent: number | null; structMissing?: number }>;
  structMissing?: boolean;
  evidence: number[];
}

interface PageEntry {
  id: string;
  category: string;
  homeCandidate: boolean;
  homeBy: string[];
  repSnapSeq: number;
  repUrl: string | null;
  path: string | null;
  title: string | null;
  urlPattern: { host: string | null; path: string | null; queryKeys: string[] };
  occurrences: number;
  returns: number;
  overlayOn: string[];
  inSources: string[];
  outTargets: string[];
  evidence: number[];
}

function groupsOf(runDir: string): M1Group[] {
  return (readJson(runDir, 'snapshots.json').groups as unknown as M1Group[]) ?? [];
}

function pagesOf(runDir: string): PageEntry[] {
  return (readJson(runDir, 'pages.json').pages as unknown as PageEntry[]) ?? [];
}

function groupContaining(groups: M1Group[], seq: number): M1Group | undefined {
  return groups.find((g) => g.members.some((m) => m.seq === seq));
}

function pageOfId(pages: PageEntry[], id: string): PageEntry {
  const p = pages.find((x) => x.id === id);
  assert.ok(p, `pages.json 必须含身份 ${id}`);
  return p;
}

// ============================================================ M1 身份分组

test('M1：IDENT_TH=0.92 归组——结构近似的同 URL 快照并为一个身份，非代表成员瘦身并保留 seq 证据', () => {
  // s2/s3 同 URL、同构（仅文本长度 200→180，sim≈0.975 ≥ 0.92）→ 同身份；s4 异构 → 新身份
  const runDir = makeSnapRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(200)) },
      { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(180)) },
      { seq: 4, ts: BASE_TS + 300, url: 'https://fixture.local/login', title: '登录', tree: divTree(2, 'login') },
    ],
  });
  runOrganize(runDir);
  const groups = groupsOf(runDir);
  assert.equal(groups.length, 2, '两个身份组（反向：若按 URL 归组会错并为 1 组）');
  const g1 = groups.find((g) => g.repSeq === 2)!;
  assert.ok(g1, '组代表 = 首个快照（贪心代表制）');
  assert.equal(g1.members.length, 2);
  const m3 = g1.members.find((m) => m.seq === 3)!;
  assert.ok(m3.simToRep !== null && m3.simToRep >= 0.92 && m3.simToRep < 1, '成员 simToRep 记录相似度');
  assert.equal(m3.slimmed, true, '同身份非代表、非 important 成员被瘦身');
  assert.equal(g1.members.find((m) => m.seq === 2)!.slimmed, false, '代表本身不瘦身');
  assert.equal(g1.members.find((m) => m.seq === 2)!.simToRep, null, '代表无 simToRep');
  assert.deepEqual(g1.evidence, [2, 3], '组条目带 evidence（timeline seq 数组）');
  const summary = readJson(runDir, 'snapshots.json').summary as Record<string, unknown>;
  assert.equal(summary.groups, 2);
  assert.equal(summary.slimmed, 1);
  assert.equal(summary.identTh, 0.92, 'summary 携带生效阈值（冻结默认）');
  // pages.json 与 snapshots.json 的身份键空间一致
  const pages = pagesOf(runDir);
  assert.equal(pages.length, 2);
  assert.ok(pages.some((p) => p.repSnapSeq === 2));
});

test('M1 反向：分组独立于 URL——同 URL 不同结构拆为不同身份（URL 不是身份键）', () => {
  // s2/s3 同 URL 同 path，但结构差异大（登录表单 vs 表格台）→ 不得因 URL 相同而合并
  const runDir = makeSnapRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/app', title: '登录', tree: divTree(2, 'login') },
      { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(200)) },
    ],
  });
  runOrganize(runDir);
  const groups = groupsOf(runDir);
  assert.equal(groups.length, 2, '同 URL 异构必须拆分（失败路径：若实现按 URL 键归组会得 1 组）');
  const paths = groups.map((g) => g.path);
  assert.deepEqual([...new Set(paths)], ['/app'], '两组的触发时刻 path 相同——分组由 struct 内容决定');
});

test('M1：dialogOpen 异态硬隔离（sim=0）——同构树因弹窗开合不同拆分，且归类为 dialog-state', () => {
  const runDir = makeSnapRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(200)), dialogOpen: 0 },
      { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(200)), dialogOpen: 1 },
    ],
  });
  runOrganize(runDir);
  const groups = groupsOf(runDir);
  assert.equal(groups.length, 2, '弹窗开合异态 sim=0（反向：若不隔离会错并）');
  assert.equal(groups.find((g) => g.dialogOpen)?.repSeq, 3, '弹窗态组如实标注');
  const pages = pagesOf(runDir);
  const dialogPage = pages.find((p) => p.repSnapSeq === 3)!;
  assert.equal(dialogPage.category, 'dialog-state', 'M2：dialog 硬信号 → dialog-state');
  assert.equal(pages.find((p) => p.repSnapSeq === 2)!.category, 'unclassified');
});

test('M1 三重保护①：important 快照可归组但永不 slim', () => {
  const runDir = makeSnapRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(200)) },
      { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(180)), important: 1, why: 'manual-save' },
      { seq: 4, ts: BASE_TS + 300, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(190)) },
    ],
  });
  runOrganize(runDir);
  const groups = groupsOf(runDir);
  assert.equal(groups.length, 1, 'important 快照可归入同身份组（服务页面身份统计）');
  const g = groups[0];
  assert.equal(g.members.find((m) => m.seq === 3)!.important, true);
  assert.equal(g.members.find((m) => m.seq === 3)!.slimmed, false, 'important 永不 slim（反向：若 slim 会丢失 B 类独立详情）');
  assert.equal(g.members.find((m) => m.seq === 4)!.slimmed, true, '普通成员照常瘦身（对照）');
  const summary = readJson(runDir, 'snapshots.json').summary as Record<string, unknown>;
  assert.equal(summary.slimmed, 1);
});

test('M1 三重保护②：staleContent 注记——struct 内容 URL path 与触发 page.url path 不一致时如实标注', () => {
  // 06 S3 内容滞后口径：submit-before 内容采集滞后于触发（归属按触发时刻 page.url）
  const runDir = makeSnapRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/list', title: '列表', structUrl: 'https://fixture.local/next', tree: divTree(10, 'x'.repeat(200)) },
      { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/list', title: '列表', tree: divTree(10, 'x'.repeat(180)) },
    ],
  });
  runOrganize(runDir);
  const groups = groupsOf(runDir);
  assert.equal(groups.length, 1, '归属按触发时刻 page.url（两行触发 URL 相同 → 同身份）');
  const m2 = groups[0].members.find((m) => m.seq === 2)!;
  const m3 = groups[0].members.find((m) => m.seq === 3)!;
  assert.equal(m2.staleContent, 1, '内容滞后件带 staleContent 注记（反向：漏标会让读档方把滞后内容当触发态）');
  assert.equal(m3.staleContent, 0, '一致件不标注');
});

test('M1 灰区：sim ∈ [IDENT_TH-0.02, IDENT_TH) 拒归留痕（greyZonePairs）', () => {
  // 同构 tag 多重集、同 title、textLen 比 130/200=0.65 → sim = 0.75+0.25×0.65 ≈ 0.9125 ∈ [0.90,0.92)
  // 灰区对 {2,3}：拒归（不得硬并）；对照组 {4,5} 在另一 path 上（sim≈0.975 ≥ 0.92 正常归组，且不与灰区组串扰）
  const runDir = makeSnapRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(200)) },
      { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(130)) },
      { seq: 4, ts: BASE_TS + 300, url: 'https://fixture.local/other', title: '其他', tree: divTree(10, 'y'.repeat(200)) },
      { seq: 5, ts: BASE_TS + 400, url: 'https://fixture.local/other', title: '其他', tree: divTree(10, 'y'.repeat(180)) },
    ],
  });
  runOrganize(runDir);
  const doc = readJson(runDir, 'snapshots.json');
  const groups = doc.groups as unknown as M1Group[];
  // 灰区成员拒归 → 自成新组（它自己是代表）；对照组 {4,5} 正常归组
  assert.equal(groupContaining(groups, 2)!.repSeq, 2);
  assert.equal(groupContaining(groups, 3)!.repSeq, 3, '灰区成员拒归，自成一组（反向：硬并 = one incorrect merged record）');
  assert.equal(groupContaining(groups, 4)!.repSeq, 4, '对照组：阈值上成员正常归组');
  assert.equal(groupContaining(groups, 5)!.repSeq, 4);
  assert.equal(groups.length, 3);
  const grey = doc.greyZonePairs as Array<{ a: number; b: number; sim: number }>;
  assert.ok(Array.isArray(grey), 'greyZonePairs 落盘');
  const pair = grey.find((p) => (p.a === 2 && p.b === 3) || (p.a === 3 && p.b === 2));
  assert.ok(pair, '灰区对 {2,3} 留痕（反向：漏留痕会让「为何未并」不可复核）');
  assert.ok(pair!.sim >= 0.9 && pair!.sim < 0.92, `灰区 sim 落在 [0.90,0.92)：${pair!.sim}`);
  assert.equal(grey.length, 1, '对照组与跨 path 对不进灰区');
  const summary = doc.summary as Record<string, unknown>;
  assert.equal(summary.greyZonePairs, 1);
  assert.equal(summary.groups, 3);
});

test('M1 保守边界：struct 缺失 / ref 为 null / 文件不可读 → 自成一组并如实标注，不整链失败', () => {
  const runDir = makeSnapRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/a', title: 'A', tree: divTree(3, 'aaa'), structRef: 'missing-file' },
      { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/b', title: 'B', tree: divTree(3, 'bbb'), structRef: null },
      { seq: 4, ts: BASE_TS + 300, url: 'https://fixture.local/c', title: 'C', tree: divTree(3, 'ccc') },
      { seq: 5, ts: BASE_TS + 400, url: 'https://fixture.local/c', title: 'C', tree: divTree(3, 'ccc') },
    ],
  });
  runOrganize(runDir); // 不得抛异常
  const doc = readJson(runDir, 'snapshots.json');
  const groups = doc.groups as unknown as M1Group[];
  assert.equal(groups.length, 3, '无 struct 两张各自成组 + 有 struct 两张归一组');
  const g2 = groups.find((g) => g.repSeq === 2)!;
  const g3 = groups.find((g) => g.repSeq === 3)!;
  assert.equal(g2.structMissing, true, 'ref 指向缺失文件 → 组级如实标注');
  assert.equal(g3.structMissing, true, 'ref 为 null → 组级如实标注');
  assert.equal(g2.members[0].structMissing, 1);
  assert.equal(g2.members[0].staleContent, null, '无 struct 时 staleContent 不可判 → 如实 null（反向：冒充 0 = 假装「一致」）');
  assert.equal(g3.members[0].structMissing, 1);
  assert.equal(groups.find((g) => g.repSeq === 4)!.structMissing, undefined, '有 struct 的组不标注');
  const summary = doc.summary as Record<string, unknown>;
  assert.equal(summary.structMissingSnaps, 2);
});

// ============================================================ M2 页面归类

/** 构造一条身份序列 run：page-open + 各身份首拍与回归拍。 */
function makeSequenceRun(spec: {
  pageOpen: { seq: number; ts: number; url: string };
  snaps: Array<{ seq: number; ts: number; url: string; tree: TNode; title?: string; dialogOpen?: 0 | 1; structRef?: 'auto' | null | 'missing-file' }>;
}): string {
  return makeSnapRun({
    rows: [{ kind: 'action.page-open', seq: spec.pageOpen.seq, ts: spec.pageOpen.ts, url: spec.pageOpen.url }],
    snaps: spec.snaps,
  });
}

const T_HOME = divTree(6, 'home');
const T_MOD = divTree(8, 'module');
const T_D1 = divTree(4, 'detail-one');
const T_D2 = divTree(5, 'detail-two');

test('M2：四类判据 + 前进/回归边区分 + 弹窗 overlay + home 双判据一致定案，转移边带 evidence', () => {
  const runDir = makeSequenceRun({
    pageOpen: { seq: 2, ts: BASE_TS, url: 'https://fixture.local/home' },
    snaps: [
      { seq: 3, ts: BASE_TS + 100, url: 'https://fixture.local/home', tree: T_HOME, title: '首页' }, // H
      { seq: 4, ts: BASE_TS + 200, url: 'https://fixture.local/mod', tree: T_MOD, title: '模块' }, // M
      { seq: 5, ts: BASE_TS + 300, url: 'https://fixture.local/d1', tree: T_D1, title: '详情一' }, // D1
      { seq: 6, ts: BASE_TS + 400, url: 'https://fixture.local/mod', tree: T_MOD, title: '模块' }, // 回归 M
      { seq: 7, ts: BASE_TS + 500, url: 'https://fixture.local/d2', tree: T_D2, title: '详情二' }, // D2
      { seq: 8, ts: BASE_TS + 600, url: 'https://fixture.local/d2', tree: T_D2, title: '详情二', dialogOpen: 1 }, // DL（弹窗态）
      { seq: 9, ts: BASE_TS + 700, url: 'https://fixture.local/home', tree: T_HOME, title: '首页' }, // 回归 H
    ],
  });
  runOrganize(runDir);
  const pages = pagesOf(runDir);
  assert.equal(pages.length, 5, '身份：H / M / D1 / D2 / DL（DL 因 dialogOpen 异态独立）');
  const h = pages.find((p) => p.repSnapSeq === 3)!;
  const m = pages.find((p) => p.repSnapSeq === 4)!;
  const d1 = pages.find((p) => p.repSnapSeq === 5)!;
  const d2 = pages.find((p) => p.repSnapSeq === 7)!;
  const dl = pages.find((p) => p.repSnapSeq === 8)!;
  assert.ok(h && m && d1 && d2 && dl, '五个身份全部落盘');
  assert.equal(m.category, 'module', 'module = 前进出边目标身份数 ≥2（M→D1、M→D2）');
  assert.deepEqual([...m.outTargets].sort(), [d1.id, d2.id].sort(), '复核字段 outTargets');
  assert.equal(d1.category, 'detail', 'detail = 前进入边 1 且前进出边 0');
  assert.equal(d2.category, 'detail');
  assert.deepEqual(d1.inSources, [m.id], '复核字段 inSources');
  assert.equal(dl.category, 'dialog-state');
  assert.deepEqual(dl.overlayOn, [d2.id], '弹窗转移作 overlay（不算下钻也不算返回）');
  // 转移边区分前进/回归（目标此前出现过 = 回归边，不算下钻）
  const summary = readJson(runDir, 'pages.json').summary as Record<string, unknown>;
  const fwd = summary.forwardEdges as Array<{ from: string; to: string; evidence: number[] }>;
  const ret = summary.returnEdges as Array<{ from: string; to: string; evidence: number[] }>;
  assert.ok(fwd.some((e) => e.from === h.id && e.to === m.id), 'H→M 前进边');
  assert.ok(fwd.some((e) => e.from === m.id && e.to === d1.id), 'M→D1 前进边');
  assert.ok(fwd.some((e) => e.from === m.id && e.to === d2.id), 'M→D2 前进边');
  assert.equal(fwd.length, 3, '前进边恰 3 条（反向：若把回归边算成前进会多出）');
  assert.ok(ret.some((e) => e.from === d1.id && e.to === m.id), 'D1→M 回归边（M 此前已出现）');
  assert.ok(ret.some((e) => e.from === dl.id && e.to === h.id), 'DL→H 回归边');
  assert.equal(ret.length, 2);
  for (const e of [...fwd, ...ret]) {
    assert.equal(e.evidence.length, 2, '每条转移边带 evidence（相邻两拍的 timeline seq）');
  }
  assert.deepEqual(fwd.find((e) => e.from === h.id && e.to === m.id)!.evidence, [3, 4], '前进边 evidence = 相邻快照对');
  assert.deepEqual(ret.find((e) => e.from === d1.id && e.to === m.id)!.evidence, [5, 6], '回归边 evidence 同口径');
  // home 双判据一致 → 定案
  assert.equal(summary.home, h.id, 'home = 首个内容页身份 且 最大回归次数身份（一致 → 定案）');
  assert.deepEqual(summary.homeCandidates, [], '一致时不并列');
  assert.equal(h.homeCandidate, true);
  assert.ok(h.homeBy.includes('first-content-page') && h.homeBy.includes('max-returns'));
  assert.equal(h.returns, 1, '回归次数复核字段');
  // 每条目带 evidence seq
  assert.deepEqual(m.evidence, [4, 6], '页面条目 evidence = 该身份全部成员 seq');
});

test('M2：home 双判据分歧 → homeCandidates 并列不硬选', () => {
  // 身份序列 A B A B C B：首个内容页 = A，最大回归次数 = B（2 次）→ 分歧
  const runDir = makeSequenceRun({
    pageOpen: { seq: 2, ts: BASE_TS, url: 'https://fixture.local/a' },
    snaps: [
      { seq: 3, ts: BASE_TS + 100, url: 'https://fixture.local/a', tree: T_HOME, title: 'A' },
      { seq: 4, ts: BASE_TS + 200, url: 'https://fixture.local/b', tree: T_MOD, title: 'B' },
      { seq: 5, ts: BASE_TS + 300, url: 'https://fixture.local/a', tree: T_HOME, title: 'A' },
      { seq: 6, ts: BASE_TS + 400, url: 'https://fixture.local/b', tree: T_MOD, title: 'B' },
      { seq: 7, ts: BASE_TS + 500, url: 'https://fixture.local/c', tree: T_D1, title: 'C' },
      { seq: 8, ts: BASE_TS + 600, url: 'https://fixture.local/b', tree: T_MOD, title: 'B' },
    ],
  });
  runOrganize(runDir);
  const pages = pagesOf(runDir);
  const a = pages.find((p) => p.repSnapSeq === 3)!;
  const b = pages.find((p) => p.repSnapSeq === 4)!;
  const summary = readJson(runDir, 'pages.json').summary as Record<string, unknown>;
  assert.equal(summary.home, null, '分歧 → 不硬选 home（反向：硬选会臆测业务含义）');
  assert.deepEqual([...(summary.homeCandidates as string[])].sort(), [a.id, b.id].sort(), '两个候选并列');
  assert.ok(a.homeCandidate && b.homeCandidate);
  assert.deepEqual(a.homeBy, ['first-content-page']);
  assert.deepEqual(b.homeBy, ['max-returns']);
  assert.equal(b.returns, 2, 'B 回归 2 次（复核字段）');
});

// ============================================================ 幂等 / 只读 / 降级

test('字节级幂等：同 raw 两轮整理，pages/snapshots/index 三件全部字节一致；raw 与 blobs 只读', () => {
  const runDir = makeSequenceRun({
    pageOpen: { seq: 2, ts: BASE_TS, url: 'https://fixture.local/home' },
    snaps: [
      { seq: 3, ts: BASE_TS + 100, url: 'https://fixture.local/home', tree: T_HOME, title: '首页' },
      { seq: 4, ts: BASE_TS + 200, url: 'https://fixture.local/mod', tree: T_MOD, title: '模块' },
      { seq: 5, ts: BASE_TS + 300, url: 'https://fixture.local/home', tree: T_HOME, title: '首页' },
      { seq: 6, ts: BASE_TS + 400, url: 'https://fixture.local/mod', tree: T_MOD, title: '模块', structRef: null },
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
  for (const name of ['index.json', 'pages.json', 'snapshots.json']) {
    first[name] = fs.readFileSync(path.join(runDir, 'analysis', name));
  }
  runOrganize(runDir);
  for (const name of ['index.json', 'pages.json', 'snapshots.json']) {
    const second = fs.readFileSync(path.join(runDir, 'analysis', name));
    assert.ok(first[name].equals(second), `${name} 两轮字节一致（反向：任一非确定字段都会 FAIL）`);
  }
  for (const f of [timeline, structFile, path.join(runDir, 'manifest.json')]) {
    const after = sha8(fs.readFileSync(f).toString('utf8')) + fs.statSync(f).size;
    assert.equal(after, before[f], `organize 只读：${path.basename(f)} 不被改动`);
  }
  // 确定性时钟：generatedAt/rawCompletedAt 三件同源
  for (const name of ['index.json', 'pages.json', 'snapshots.json']) {
    const doc = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', name), 'utf8'));
    assert.equal(doc.generatedAt, doc.rawCompletedAt);
    assert.equal(doc.rawCompletedAt, BASE_TS + 5401, '由 raw 最大时间戳（seal 行 recv = 末拍 ts+400 再 +5001）确定性推导');
  }
});

test('degraded：坏行 + 未封口 run 仍可整理，M1/M2 照常产出并如实降级', () => {
  const runDir = makeSnapRun({
    withSeal: false,
    corruptLine: true,
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/a', title: 'A', tree: divTree(3, 'aaa') },
      { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/a', title: 'A', tree: divTree(3, 'aaa') },
    ],
  });
  const res = runOrganize(runDir); // 不得抛异常
  assert.equal(res.degraded, true, '坏行 + 未封口 → 如实降级');
  const groups = groupsOf(runDir);
  assert.equal(groups.length, 1, '可解析的快照照常分组');
  assert.equal(groups[0].members.length, 2);
  assert.ok(fs.existsSync(path.join(runDir, 'analysis', 'pages.json')), 'pages.json 照常产出');
  const index = readJson(runDir, 'index.json');
  assert.equal((index.overview as Record<string, unknown>).degraded, true);
});

test('零快照 run：M1/M2 产出空清单（不假装、不报错），entries 指针仍真实', () => {
  const runDir = makeSnapRun({ snaps: [] });
  runOrganize(runDir);
  const doc = readJson(runDir, 'snapshots.json');
  assert.equal((doc.groups as unknown[]).length, 0);
  const summary = doc.summary as Record<string, unknown>;
  assert.equal(summary.snapshots, 0);
  assert.equal((readJson(runDir, 'pages.json').pages as unknown[]).length, 0);
});

// ============================================================ 票 11 消费口径（PROGRESS §3.1.2）回归

test('消费口径反向回归：整理层不以 target.path / URL 为身份键——同形深链 + 同 URL 异构不得错误合并', () => {
  // 歧义 fixture：两棵子树共享逐字节相同的深链形态（同 ambiguity-lab），两张快照同 URL，
  // 两行 action 的 target.path 逐字节相同（≤5 层封顶、未锚定）——
  // 若实现把 target.path 或 URL 当身份键，这两张快照会被错误合并成 one incorrect merged record。
  const deepChain = ['body', 'div', 'div', 'div', 'div', 'span'];
  const runDir = makeSnapRun({
    rows: [
      {
        kind: 'action.click', seq: 2, ts: BASE_TS + 50, url: 'https://fixture.local/lab',
        target: { tag: 'button', name: '导出报表', path: 'button.tile < div.action-slot < div.action-row < div.toolbar-zone < div.panel-body' },
      },
      {
        kind: 'action.click', seq: 5, ts: BASE_TS + 350, url: 'https://fixture.local/lab',
        target: { tag: 'button', name: '重置筛选', path: 'button.tile < div.action-slot < div.action-row < div.toolbar-zone < div.panel-body' },
      },
    ],
    snaps: [
      // 同形深链骨架 + 各自不同的其余结构（tag 多重集差异大 → sim < 0.92）
      { seq: 3, ts: BASE_TS + 100, url: 'https://fixture.local/lab', title: '实验室', tree: chainTree(deepChain, ['section', 'aside'], '导出报表'.repeat(10)) },
      { seq: 6, ts: BASE_TS + 400, url: 'https://fixture.local/lab', title: '实验室', tree: chainTree(deepChain, ['nav', 'form', 'footer'], '重置筛选'.repeat(10)) },
    ],
  });
  runOrganize(runDir);
  const groups = groupsOf(runDir);
  assert.equal(groups.length, 2, 'two records：同形深链 + 同 URL + 同 target.path 仍拆分（分组只由 struct 内容相似度决定）');
  const pages = pagesOf(runDir);
  assert.equal(pages.length, 2, 'M2 身份数与 M1 一致（不得被 path/URL 错误并页）');
  // 对照（正例）：无任何 target 行、近同构树 → 正常并为一个身份（证明分组确实由 struct 相似度驱动）
  const ctrlDir = makeSnapRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/lab', title: '实验室', tree: chainTree(deepChain, ['section'], '同文'.repeat(20)) },
      { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/lab', title: '实验室', tree: chainTree(deepChain, ['section'], '同文'.repeat(18)) },
    ],
  });
  runOrganize(ctrlDir);
  assert.equal(groupsOf(ctrlDir).length, 1, '对照：结构近似正常归组（判据非恒拆）');
});

test('IDENT_TH 经 config/params.json 纪律生效：可覆盖、非法值回落冻结 0.92', () => {
  const snaps: SnapSpec[] = [
    { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(200)) },
    { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(180)) }, // sim≈0.975
  ];
  const prev = process.env.AC_PARAMS_JSON;
  try {
    process.env.AC_PARAMS_JSON = JSON.stringify({ organize: { IDENT_TH: 0.99 } });
    const runDir1 = makeSnapRun({ snaps });
    runOrganize(runDir1);
    const g1 = groupsOf(runDir1);
    assert.equal(g1.length, 2, 'override 0.99 → sim 0.975 不再归组（参数真实生效）');
    const p1 = readJson(runDir1, 'snapshots.json').params as Record<string, unknown>;
    assert.equal(p1.identTh, 0.99);
    assert.equal(p1.identThSource, 'override');

    process.env.AC_PARAMS_JSON = JSON.stringify({ organize: { IDENT_TH: -1 } });
    const runDir2 = makeSnapRun({ snaps });
    runOrganize(runDir2);
    const g2 = groupsOf(runDir2);
    assert.equal(g2.length, 1, '非法值（负数）回落冻结 0.92 → 归组（20 纪律：非法值不改变冻结语义）');
    const p2 = readJson(runDir2, 'snapshots.json').params as Record<string, unknown>;
    assert.equal(p2.identTh, 0.92);
    assert.equal(p2.identThSource, 'default');
  } finally {
    if (prev === undefined) delete process.env.AC_PARAMS_JSON;
    else process.env.AC_PARAMS_JSON = prev;
  }
});

// ============================================================ index.json 接线（entries 指针 / vocabulary / 统计）

test('index.json：entries.pages / entries.snapshots / entries.flows / entries.endpoints / entries.correlation 为真实指向，coverage 维持未生成；vocabulary 自包含', () => {
  const runDir = makeSnapRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 100, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(200)) },
      { seq: 3, ts: BASE_TS + 200, url: 'https://fixture.local/app', title: '控制台', tree: divTree(10, 'x'.repeat(180)) },
    ],
  });
  runOrganize(runDir);
  const index = readJson(runDir, 'index.json');
  const entries = index.entries as Record<string, string>;
  assert.equal(entries.pages, 'pages.json', 'pages 指针从「未生成」改为真实指向');
  assert.equal(entries.snapshots, 'snapshots.json');
  assert.equal(entries.flows, 'flows.json', 'flows 指针自票 13 起为真实指向');
  assert.equal(entries.endpoints, 'endpoints.json', 'endpoints 指针由票 14 改为真实指向');
  assert.equal(entries.correlation, 'correlation.json', 'correlation 指针由票 14 改为真实指向');
  assert.equal(entries.coverage, 'coverage.json', 'coverage 指针自票 17 起为真实指向（跨票过期断言如实更新）');
  for (const name of ['pages.json', 'snapshots.json', 'flows.json', 'endpoints.json', 'correlation.json']) {
    assert.ok(fs.existsSync(path.join(runDir, 'analysis', name)), `${name} 实际存在（指针不悬空）`);
  }
  // vocabulary 增补新概念释义（B 类字段释义自包含，09 登记 V1 要求）
  const vocab = index.vocabulary as Record<string, string>;
  for (const key of ['页面身份', 'slimmed', 'staleContent', 'greyZonePairs', '前进边/回归边', 'IDENT_TH']) {
    assert.ok(vocab[key] && vocab[key].length > 10, `vocabulary 须含「${key}」释义`);
  }
  // 统计 additive 扩充
  const summary = index.summary as Record<string, unknown>;
  const ps = summary.pages as Record<string, unknown>;
  const ss = summary.snapshots as Record<string, unknown>;
  assert.equal(ss.groups, 1);
  assert.equal(ss.slimmed, 1);
  assert.equal(ps.identities, 1);
  assert.ok(ps.byCategory && typeof ps.byCategory === 'object');
});
