/**
 * struct-serialization.test.ts — 票 06「结构序列化 struct-v0.1（含 legend 释义）」的**端到端证据**
 *
 * 接缝 = **run 目录产物**（票 01–05 已确立）：多次真实 run（真实 capture-child + 真实 headful Chromium +
 * 本地靶场），断言只读 `<runDir>/raw/timeline.ndjson`、`<runDir>/raw/blobs/struct/*.json`、
 * `<runDir>/raw/blobs/{shot,dom}/`、`<runDir>/manifest.json` —— **不 mock 任何内部模块**。
 *
 * 六次 run（覆盖不同形态与判据；顺序执行，避免 headful 资源竞争）：
 *  ① `/struct-form`   查询表单型（默认护栏）—— 语义树单留 / 以 body 为根 / 文档序混排 / 三重定位 /
 *                     JSON 明文 / DOM 不默认落盘 / legend 齐备 / manifest 双流一致；
 *  ② `/struct-table`  表格列表型 —— 表格 3×6 采样 + 总量 / 列表前 5 项 + count / FLATTEN 透传 /
 *                     display:none 剪枝；
 *  ③ `/struct-frame`  iframe + canvas + svg —— 同源内嵌 / 跨域 frames[]+frameRef / 降级标注；
 *  ④ `/struct-text`   `--also-dom` 对比开关 —— 单文本块 4000 截断 + DOM 仅开关时落盘；
 *  ⑤ `/struct-table` + `AC_STRUCT_LIMITS_JSON={"maxNodes":20}` —— 节点预算触达 → budgetHit 可见 + 降级码；
 *  ⑥ `/struct-table` + `AC_STRUCT_LIMITS_JSON={"maxDepth":3}`  —— 深度预算触达 → budgetHit 可见 + 降级码。
 *
 * **path 回环**在真实浏览器里逐节点验证（产出 path → `querySelector` 命中且唯一，且 tag 相符）；
 * 每个硬判据都配一条**真实可 FAIL 的反向 fixture**（喂入缺陷产物 → 同一判据必须判失败并打印原因）。
 *
 * 判据⑪（盲读 3 张零实质偏差）是**人工判断题**，本文件不代答；材料见
 * `.scratch/v1-implementation/blind-read-06/`（struct 产物与页面真值文件分开放置）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';
import { chromium, type Frame, type Page } from 'playwright';

const REPO_ROOT = path.resolve(__dirname, '..', '..');

/**
 * 冻结护栏（独立事实源 = spec §7 冻结值总表 + 工单 07 Q2 定案）——判据据此写死，不读实现常量。
 * 前五项为裁判点名的冻结值；后三项为 07 定案同时冻结的数值。
 */
const FROZEN = {
  maxNodes: 1200,
  maxDepth: 24,
  maxTableRows: 3,
  maxTableCols: 6,
  maxListItem: 5,
  maxTextPerNode: 4000,
  maxName: 80,
  maxTextTotal: 4000,
  maxFrames: 8,
} as const;

/** legend 必须有释义的关键约定（缺释义直接拉低盲读成绩：07 遗留 2 + 本票判据⑨点名项）。 */
const LEGEND_REQUIRED = [
  'fallback',
  'overVisit',
  'budgetHit',
  'table.header=[]',
  'v',
  'name',
  'path',
  'bbox',
  'ref',
  '文本块 {t}',
  'canvas',
  'svg',
  'iframe',
  'frames',
  'frameRef',
  'landmarks',
  'meta',
  'guardrails',
] as const;

/**
 * fixture `#st-hidden-zone`（`display:none` 区）内的**纯文本哨兵**（无控件包裹；见 `fixture/server.js`
 * 的 `/struct-table` 页 `#st-hidden-sentinel`）。剪枝一旦失效，控件节点仍会被 `isVisible` 的
 * rect/computed 检查滤掉，但**文本节点没有可见性闸门** → 该 token 必然泄漏；故用它做判据⑤的
 * 整文档级泄漏检查。全仓唯一，子串断言无歧义。
 */
const HIDDEN_SENTINEL = 'ST-HIDDEN-TEXT-SENTINEL-DO-NOT-LEAK';

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  page: { url: string; title?: string };
  [k: string]: unknown;
}
interface Ref {
  file: string;
  sha256: string;
  size: number;
}
interface SNode {
  ref: string;
  tag: string;
  path: string;
  bbox: [number, number, number, number];
  role?: string;
  name?: string;
  value?: string;
  kids?: Array<SNode | { t: string }>;
  pathTrunc?: number;
  [k: string]: unknown;
}
interface StructDoc {
  format: string;
  v: number;
  capturedAt: number;
  url: string;
  title: string;
  viewport: { width: number; height: number } | null;
  guardrails: Record<string, number>;
  legend: Record<string, string>;
  tree: SNode | null;
  landmarks: Array<{ role: string; name: string; path: string }>;
  dialogOpen: number;
  frames: Array<{ ref: string; url: string; parentUrl: string; crossOrigin: number; tree: SNode | null; meta: Record<string, unknown> }>;
  meta: Record<string, unknown>;
}

interface FixtureUrls {
  structFormUrl: string;
  structTableUrl: string;
  structFrameUrl: string;
  structTextUrl: string;
  dlLabUrl: string;
  close: () => void;
}

function startFixture(): Promise<FixtureUrls> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as {
    startFixture: () => Promise<FixtureUrls>;
    DEMO: Record<string, string>;
  };
  return mod.startFixture();
}

/** 靶场 DEMO 假值（capture-time 阻断对象；用于断言结构产物零明文）。 */
function fixtureDemo(): Record<string, string> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as { DEMO: Record<string, string> };
  return mod.DEMO;
}

function runCapture(
  runDir: string,
  url: string,
  opts?: { alsoDom?: boolean; env?: Record<string, string> },
): Promise<{ code: number; out: string }> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  const args = [script, '--run-dir', runDir, '--url', url, '--demo', 'fixture/demo-driver-struct.js', '--demo-stop', 'float'];
  if (opts?.alsoDom) args.push('--also-dom');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: REPO_ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: Object.assign({}, process.env, opts?.env ?? {}),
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
      if (process.env.AC_STRUCT_VERBOSE) console.log(out);
      resolve({ code: typeof code === 'number' ? code : 1, out });
    });
  });
}

function readRows(runDir: string): Row[] {
  const f = path.join(runDir, 'raw', 'timeline.ndjson');
  assert.ok(fs.existsSync(f), '应产出 raw/timeline.ndjson');
  return fs
    .readFileSync(f, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
}

function readManifest(runDir: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
}

function snapRows(rows: Row[]): Row[] {
  return rows.filter((r) => r.kind === 'snap.mark');
}

function structOf(row: Row): { ref: Ref | null; budgetHit?: boolean; nodes?: number | null; frames?: number; format?: string; error?: string; domRef?: Ref } {
  return (row.struct ?? {}) as { ref: Ref | null; budgetHit?: boolean; nodes?: number | null; frames?: number; format?: string; error?: string; domRef?: Ref };
}

function readStructDoc(runDir: string, ref: Ref): StructDoc {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'raw', ref.file), 'utf8')) as StructDoc;
}

/** 递归遍历：全部元素节点（可选跳过 sameOrigin 子树——其 path 属于内嵌文档坐标系）。 */
function allNodes(node: unknown, out: SNode[] = [], skipSameOriginSubtrees = false): SNode[] {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const n of node) allNodes(n, out, skipSameOriginSubtrees);
    return out;
  }
  const n = node as SNode;
  if (n.tag) out.push(n);
  if (Array.isArray(n.kids)) {
    for (const k of n.kids) {
      if (skipSameOriginSubtrees && n.tag === 'iframe' && n.sameOrigin === 1) continue;
      allNodes(k, out, skipSameOriginSubtrees);
    }
  }
  return out;
}

function allNodesIncludingSameOrigin(node: unknown, out: SNode[] = []): SNode[] {
  return allNodes(node, out, false);
}

function textBlocks(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const n of node) textBlocks(n, out);
    return out;
  }
  if (typeof (node as { t?: unknown }).t === 'string') out.push((node as { t: string }).t);
  const n = node as SNode;
  if (Array.isArray(n.kids)) for (const k of n.kids) textBlocks(k, out);
  return out;
}

function findNode(node: unknown, pred: (n: SNode) => boolean): SNode | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const h = findNode(n, pred);
      if (h) return h;
    }
    return null;
  }
  const n = node as SNode;
  if (n.tag && pred(n)) return n;
  if (Array.isArray(n.kids)) {
    for (const k of n.kids) {
      const h = findNode(k, pred);
      if (h) return h;
    }
  }
  return null;
}

/** 子节点顺序索引（文档序断言用）。 */
function kidIndex(node: SNode, pred: (n: SNode | { t: string }) => boolean): number {
  return (node.kids ?? []).findIndex(pred);
}

/**
 * 反向 fixture 断言：判据必须判失败，并**打印实测 FAIL 原因**（可复核「判据非恒真」）。
 * 只用真实缺陷产物喂入同一判据实现，不用「只打印不判定」的假反例。
 */
function expectFail(label: string, verdict: { ok: boolean; why: string }): void {
  assert.equal(verdict.ok, false, '反向 fixture「' + label + '」必须判失败（实际 ok=true）');
  console.log('  反向 fixture ✓ ' + label + ' → FAIL：' + verdict.why);
}

// ==================================================================== 判据（正向/反向共用同一实现）

/**
 * 判据①a + ⑩：`struct.ref` 指向**真实文件**——相对路径、存在、非空、sha256/size 自洽、**JSON 明文**
 * （可 JSON.parse 且不含 gzip 魔数 1f 8b）、`format='struct-v0.1'` / `v=1`。
 */
export function structRefVerdict(runDir: string, row: Row): { ok: boolean; why: string } {
  const st = structOf(row);
  if (!st.ref) return { ok: false, why: 'snap.mark.struct.ref 为空（结构树未落盘）：' + JSON.stringify(st).slice(0, 200) };
  const ref = st.ref;
  if (ref.file.startsWith('/') || /^[A-Za-z]:[\\/]/.test(ref.file)) {
    return { ok: false, why: 'ref.file 不得是绝对路径：' + ref.file };
  }
  if (!ref.file.startsWith('blobs/struct/')) return { ok: false, why: 'ref.file 应外置于 blobs/struct/：' + ref.file };
  const abs = path.join(runDir, 'raw', ref.file);
  if (!fs.existsSync(abs)) return { ok: false, why: 'ref 指向的结构文件不存在：' + ref.file };
  const buf = fs.readFileSync(abs);
  if (buf.length === 0) return { ok: false, why: '结构文件为空：' + ref.file };
  if (typeof ref.size === 'number' && ref.size !== buf.length) {
    return { ok: false, why: 'ref.size 与文件字节数不符：' + ref.size + ' vs ' + buf.length };
  }
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  if (typeof ref.sha256 === 'string' && ref.sha256 && ref.sha256 !== sha) {
    return { ok: false, why: 'ref.sha256 与文件内容不符' };
  }
  if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    return { ok: false, why: '结构文件是 gzip 字节流（07 定案：JSON 明文落盘，gzip 不默认启用）' };
  }
  let doc: StructDoc;
  try {
    doc = JSON.parse(buf.toString('utf8')) as StructDoc;
  } catch (e) {
    return { ok: false, why: '结构文件不是可解析的 JSON 明文：' + String((e as Error).message).slice(0, 120) };
  }
  if (doc.format !== 'struct-v0.1') return { ok: false, why: 'format 应为 struct-v0.1：' + String(doc.format) };
  if (doc.v !== 1) return { ok: false, why: '顶层 v 应为 1：' + String(doc.v) };
  if (!doc.legend || typeof doc.legend !== 'object') return { ok: false, why: '结构文件缺 legend 释义' };
  return {
    ok: true,
    why: ref.file + '（' + buf.length + ' bytes，sha256 自洽，JSON 明文，format=' + doc.format + ' v=' + doc.v + '）',
  };
}

/** 判据①b：语义树单留 + 以 body 为根 + kids 文档序混排 `{t}` 与元素节点。 */
export function treeShapeVerdict(doc: StructDoc): { ok: boolean; why: string } {
  const t = doc.tree;
  if (!t) return { ok: false, why: 'tree 为 null' };
  if (t.tag !== 'body') return { ok: false, why: '根节点应为 body：' + t.tag };
  if (t.path !== 'body' || t.ref !== 'e0') return { ok: false, why: '根节点应为 ref=e0 / path=body：' + JSON.stringify({ ref: t.ref, path: t.path }) };
  if (!Array.isArray(t.bbox) || t.bbox.length !== 4) return { ok: false, why: '根节点缺 bbox 四元组' };
  const blocks = textBlocks(t);
  const els = allNodesIncludingSameOrigin(t);
  if (!blocks.length) return { ok: false, why: '全树没有任何文本块 {t}' };
  if (!els.length) return { ok: false, why: '全树没有任何元素节点' };
  // 「按文档序混排」的可判定形态：存在某个父节点，其 kids 同时含文本块与元素节点（相邻关系即顺序）。
  let mixedParents = 0;
  const scan = (n: SNode): void => {
    const kids = n.kids ?? [];
    const hasT = kids.some((k) => typeof (k as { t?: unknown }).t === 'string');
    const hasE = kids.some((k) => !!(k as SNode).tag);
    if (hasT && hasE) mixedParents++;
    for (const k of kids) if ((k as SNode).tag) scan(k as SNode);
  };
  scan(t);
  if (!mixedParents) return { ok: false, why: '全树没有任何「文本块与元素节点同层混排」的父节点（文档序混排缺失）' };
  return {
    ok: true,
    why: 'body 为根（ref=e0/path=body/bbox 齐备）；全树 ' + els.length + ' 个元素节点 + ' + blocks.length + ' 个文本块，' + mixedParents + ' 个父节点内文本块与元素节点按文档序混排',
  };
}

/** 判据①c + ④：每节点三重定位齐备（ref/path/bbox），path 非空且非 pathTrunc。 */
export function tripleLocatorVerdict(doc: StructDoc): { ok: boolean; why: string } {
  const nodes = allNodesIncludingSameOrigin(doc.tree);
  if (!nodes.length) return { ok: false, why: '树里没有任何元素节点' };
  for (const n of nodes) {
    if (typeof n.ref !== 'string' || !n.ref) return { ok: false, why: '节点缺 ref：' + JSON.stringify(n).slice(0, 120) };
    if (typeof n.path !== 'string' || !n.path) return { ok: false, why: '节点 ' + n.ref + ' 缺 path' };
    if (!Array.isArray(n.bbox) || n.bbox.length !== 4 || n.bbox.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
      return { ok: false, why: '节点 ' + n.ref + ' 的 bbox 非法：' + JSON.stringify(n.bbox) };
    }
    if (n.pathTrunc === 1) return { ok: false, why: '节点 ' + n.ref + ' 的 path 被截断（pathTrunc=1），不可回环：' + n.path };
  }
  const refs = new Set(nodes.map((n) => n.ref));
  if (refs.size !== nodes.length) return { ok: false, why: 'ref 在同一棵树内不唯一' };
  return { ok: true, why: nodes.length + ' 个节点 ref/path/bbox 三重定位齐备且 ref 唯一' };
}

/** 判据②/④：护栏实际生效值 === 冻结值（spec §7 + 07 定案）。 */
export function guardrailVerdict(doc: StructDoc): { ok: boolean; why: string } {
  const g = doc.guardrails ?? {};
  const bad: string[] = [];
  for (const [k, v] of Object.entries(FROZEN)) {
    if (g[k] !== v) bad.push(k + '=' + String(g[k]) + '（冻结 ' + v + '）');
  }
  if (bad.length) return { ok: false, why: '护栏实际生效值 ≠ 冻结值：' + bad.join('，') };
  return { ok: true, why: '护栏冻结值未被擅改：' + Object.keys(FROZEN).map((k) => k + '=' + FROZEN[k as keyof typeof FROZEN]).join(' / ') };
}

/** 判据②/⑧：表格采样前 3 行 × 6 列，且总量字段（rows/cols）在。 */
export function tableSampleVerdict(
  doc: StructDoc,
  expect: { rows: number; cols: number },
): { ok: boolean; why: string } {
  const tb = findNode(doc.tree, (n) => n.tag === 'table');
  if (!tb) return { ok: false, why: '树里没有 table 节点' };
  const info = tb.table as { rows: number; cols: number; header: string[]; sample: string[][] } | undefined;
  if (!info) return { ok: false, why: 'table 节点缺 table 采样字段' };
  if (info.rows !== expect.rows) return { ok: false, why: 'table.rows 应等于总量 ' + expect.rows + '：' + info.rows };
  if (info.cols !== expect.cols) return { ok: false, why: 'table.cols 应等于总量 ' + expect.cols + '：' + info.cols };
  if (info.sample.length !== FROZEN.maxTableRows) {
    return { ok: false, why: 'table.sample 应为前 ' + FROZEN.maxTableRows + ' 行：' + info.sample.length };
  }
  for (const r of info.sample) {
    if (!Array.isArray(r) || r.length > FROZEN.maxTableCols) {
      return { ok: false, why: 'table.sample 每行应 ≤ ' + FROZEN.maxTableCols + ' 列：' + JSON.stringify(r) };
    }
  }
  if (!Array.isArray(info.header) || info.header.length > FROZEN.maxTableCols) {
    return { ok: false, why: 'table.header 应 ≤ ' + FROZEN.maxTableCols + ' 列且为数组：' + JSON.stringify(info.header) };
  }
  return {
    ok: true,
    why: 'rows=' + info.rows + ' / cols=' + info.cols + '（总量）- sample=' + info.sample.length + '×' + info.sample[0].length + ' / header=' + info.header.length + ' → 读档方可判「还有更多未展开」',
  };
}

/** 判据②/⑧：列表采样前 5 项，count 为总量。 */
export function listSampleVerdict(doc: StructDoc, expect: { count: number }): { ok: boolean; why: string } {
  const ls = findNode(doc.tree, (n) => n.tag === 'ul' || n.tag === 'ol');
  if (!ls) return { ok: false, why: '树里没有 ul/ol 节点' };
  if (ls.count !== expect.count) return { ok: false, why: 'list.count 应等于总量 ' + expect.count + '：' + String(ls.count) };
  const liCount = (ls.kids ?? []).filter((k) => (k as SNode).tag === 'li').length;
  if (liCount !== FROZEN.maxListItem) {
    return { ok: false, why: 'li 展开项应为前 ' + FROZEN.maxListItem + ' 项：' + liCount };
  }
  return { ok: true, why: 'count=' + ls.count + '（总量）/ li 展开 ' + liCount + ' 项 → 读档方可判「还有更多未展开」' };
}

/** 判据②：单文本块截断到 maxTextPerNode（冻结 4000）。 */
export function textBlockVerdict(doc: StructDoc, sourceLength: number): { ok: boolean; why: string } {
  const blocks = textBlocks(doc.tree);
  if (blocks.length !== 1) return { ok: false, why: '该页应只有 1 个文本块，实际 ' + blocks.length };
  if (blocks[0].length !== FROZEN.maxTextPerNode) {
    return { ok: false, why: '文本块长度应为 ' + FROZEN.maxTextPerNode + '（源文本 ' + sourceLength + ' 字符）：' + blocks[0].length };
  }
  if (!(sourceLength > FROZEN.maxTextPerNode)) {
    return { ok: false, why: '源文本长度 ' + sourceLength + ' 未超过上限，截断未被真实验证' };
  }
  return { ok: true, why: '单文本块 ' + blocks[0].length + ' 字符（源 ' + sourceLength + ' → 截断在冻结上限 ' + FROZEN.maxTextPerNode + '）' };
}

/** 判据③：触达预算 → 读档方**可见** budgetHit（行内 + 结构文件 + 降级码）。 */
export function budgetHitVerdict(
  runDir: string,
  row: Row,
  doc: StructDoc,
  reason: string,
  limitKey: keyof typeof FROZEN,
): { ok: boolean; why: string } {
  const st = structOf(row);
  if (st.budgetHit !== true) return { ok: false, why: 'snap.mark.struct.budgetHit 应为 true（读档方须能感知截断）：' + JSON.stringify(st) };
  if (doc.meta.budgetHit !== 1) return { ok: false, why: '结构文件 meta.budgetHit 应为 1：' + String(doc.meta.budgetHit) };
  if (doc.meta.budgetReason !== reason) return { ok: false, why: 'budgetReason 应为 ' + reason + '：' + String(doc.meta.budgetReason) };
  if (typeof st.nodes !== 'number') return { ok: false, why: '行内应带 nodes 计数：' + JSON.stringify(st) };
  const limit = doc.guardrails[limitKey];
  if (reason === 'nodes' && !(st.nodes > limit)) {
    return { ok: false, why: 'nodes=' + st.nodes + ' 未超过注入上限 ' + limit + '（注入未生效）' };
  }
  const manifest = readManifest(runDir);
  const codes = ((manifest.degrade ?? []) as Array<{ code: string }>).map((d) => d.code);
  if (!codes.includes('struct.budget-hit')) {
    return { ok: false, why: 'manifest.degrade[] 缺 struct.budget-hit：' + JSON.stringify(codes) };
  }
  return { ok: true, why: 'budgetHit 可见（row.struct.budgetHit=true + meta.budgetReason=' + reason + ' + degrade codestruct.budget-hit），nodes=' + st.nodes + ' > 注入上限 ' + limit };
}

/**
 * 判据⑤：`display:none` 剪枝 + 其余不可见容器 FLATTEN 透传（容器误剪枝 → 控件缺席 = FAIL）。
 *
 * `leakToken` = fixture `#st-hidden-zone`（`display:none` 区）内的**纯文本哨兵**。结构化节点名检查
 * （`prunedName`）只覆盖「控件节点」——而剪枝一旦失效，真正必然泄漏的是**文本块**（控件自身仍会被
 * `isVisible` 的 rect/computed 检查滤掉，文本节点却没有任何可见性闸门）。故此处再做一次
 * **整文档字节级检查**：`JSON.stringify(doc)` 任何位置（文本块 / 控件 / 区域 / frame / 任意字段）
 * 都不得出现该哨兵 → 覆盖任意节点形态的泄漏。
 */
export function pruneFlattenVerdict(
  doc: StructDoc,
  expect: { flattenName: string; prunedName: string; leakToken: string },
): { ok: boolean; why: string } {
  const nodes = allNodesIncludingSameOrigin(doc.tree);
  const flat = nodes.filter((n) => n.name === expect.flattenName);
  const pruned = nodes.filter((n) => n.name === expect.prunedName);
  if (!flat.length) {
    return { ok: false, why: 'FLATTEN 容器（rect 退化但子控件可见）内的控件缺席：「' + expect.flattenName + '」未落树（容器被误整树剪枝）' };
  }
  if (pruned.length) {
    return { ok: false, why: 'display:none 区内的控件不应落树：「' + expect.prunedName + '」出现 ' + pruned.length + ' 次（剪枝失效）' };
  }
  if (typeof doc.meta.hidden !== 'number' || (doc.meta.hidden as number) < 1) {
    return { ok: false, why: 'meta.hidden 应 ≥1（不可见判定确实命中过）：' + String(doc.meta.hidden) };
  }
  // 整文档级：display:none 区内的纯文本哨兵不得出现在序列化文档的任何位置（含文本块）。
  const serialized = JSON.stringify(doc);
  if (serialized.includes(expect.leakToken)) {
    return {
      ok: false,
      why: 'display:none 区内的纯文本哨兵泄漏进结构文档（剪枝失效）：「' + expect.leakToken + '」出现在 JSON.stringify(doc) 中（文本节点无可见性闸门，剪枝一旦失效必然泄漏）',
    };
  }
  return {
    ok: true,
    why: 'FLATTEN 透传：「' + expect.flattenName + '」落树（path=' + flat[0].path + '）；display:none 剪枝：「' + expect.prunedName + '」0 次 + 纯文本哨兵「' + expect.leakToken + '」在整文档中 0 次；meta.hidden=' + doc.meta.hidden,
  };
}

/** 判据⑥：同源 iframe 内嵌；跨域 iframe 由 frames[] 独立成树 + frameRef 关联。 */
export function iframeVerdict(
  doc: StructDoc,
  expect: { sameInnerText: string; crossInnerText: string },
): { ok: boolean; why: string } {
  const iframes = allNodesIncludingSameOrigin(doc.tree).filter((n) => n.tag === 'iframe');
  const same = iframes.find((n) => n.sameOrigin === 1);
  const cross = iframes.find((n) => n.crossOrigin === 1);
  if (!same) return { ok: false, why: '没有 sameOrigin=1 的同源 iframe 节点' };
  if (typeof same.frameUrl !== 'string' || !same.frameUrl) return { ok: false, why: '同源 iframe 缺 frameUrl' };
  const sameText = textBlocks(same.kids).join(' ');
  if (!sameText.includes(expect.sameInnerText)) {
    return { ok: false, why: '同源 iframe 未内嵌其文档内容（kids 内无「' + expect.sameInnerText + '」）：' + sameText.slice(0, 120) };
  }
  if (!cross) return { ok: false, why: '没有 crossOrigin=1 的跨域 iframe 节点' };
  if (typeof cross.frameRef !== 'string' || !cross.frameRef) {
    return { ok: false, why: '跨域 iframe 缺 frameRef（无法与 frames[] 关联）' };
  }
  const fr = doc.frames.find((f) => f.ref === cross.frameRef);
  if (!fr) return { ok: false, why: 'frameRef=' + cross.frameRef + ' 在顶层 frames[] 中找不到对应元素' };
  if (fr.crossOrigin !== 1) return { ok: false, why: 'frames[] 元素应标 crossOrigin=1：' + JSON.stringify(fr).slice(0, 160) };
  const crossText = textBlocks(fr.tree).join(' ');
  if (!crossText.includes(expect.crossInnerText)) {
    return { ok: false, why: 'frames[] 的独立树未含跨域内容「' + expect.crossInnerText + '」：' + crossText.slice(0, 120) };
  }
  if (cross.kids && cross.kids.length > 0) {
    return { ok: false, why: '跨域 iframe 节点不应带内嵌 kids（页内读不到 contentDocument）' };
  }
  return {
    ok: true,
    why: '同源内嵌（sameOrigin=1，frameUrl=' + same.frameUrl + '，内嵌文本含「' + expect.sameInnerText + '」）；跨域独立成树（crossOrigin=1 → frameRef=' + fr.ref + ' → frames[] url=' + fr.url + '，含「' + expect.crossInnerText + '」）',
  };
}

/** 判据⑦：canvas / svg 降级标注（w/h/fallback + note 指向同 snap 截图）。 */
export function degradedAnnotationVerdict(doc: StructDoc): { ok: boolean; why: string } {
  const nodes = allNodesIncludingSameOrigin(doc.tree);
  const canvases = nodes.filter((n) => n.tag === 'canvas');
  const svgs = nodes.filter((n) => n.tag === 'svg');
  if (!canvases.length) return { ok: false, why: '树里没有 canvas 节点' };
  if (!svgs.length) return { ok: false, why: '树里没有 svg 节点' };
  for (const n of canvases.concat(svgs)) {
    if (typeof n.w !== 'number' || !(n.w > 0)) return { ok: false, why: n.tag + ' ' + n.ref + ' 缺 w：' + String(n.w) };
    if (typeof n.h !== 'number' || !(n.h > 0)) return { ok: false, why: n.tag + ' ' + n.ref + ' 缺 h：' + String(n.h) };
    if (n.fallback !== 0 && n.fallback !== 1) return { ok: false, why: n.tag + ' ' + n.ref + ' 的 fallback 应为 0/1：' + String(n.fallback) };
    if (typeof n.note !== 'string' || !n.note.includes('截图')) {
      return { ok: false, why: n.tag + ' ' + n.ref + ' 的 note 未指向同 snap 截图：' + String(n.note) };
    }
  }
  const fb = new Set(nodes.filter((n) => n.tag === 'canvas' || n.tag === 'svg').map((n) => n.fallback));
  if (!(fb.has(0) && fb.has(1))) {
    return { ok: false, why: 'fallback 两个取值未同时取证（该页刻意含回退内容与无回退两种）：' + JSON.stringify([...fb]) };
  }
  return {
    ok: true,
    why: canvases.map((n) => 'canvas w=' + n.w + '/h=' + n.h + '/fallback=' + n.fallback).join('；') +
      '；' + svgs.map((n) => 'svg w=' + n.w + '/h=' + n.h + '/fallback=' + n.fallback).join('；') + '，note 均指向同 snap 截图',
  };
}

/** 判据⑨：legend 释义齐备（关键约定均有非空释义）。 */
export function legendVerdict(doc: StructDoc): { ok: boolean; why: string } {
  const legend = doc.legend ?? {};
  const missing = LEGEND_REQUIRED.filter((k) => typeof legend[k] !== 'string' || !legend[k].trim());
  if (missing.length) return { ok: false, why: 'legend 缺释义（会直接拉低盲读成绩）：' + missing.join('，') };
  const short = Object.entries(legend).filter(([, v]) => typeof v !== 'string' || v.trim().length < 8).map(([k]) => k);
  if (short.length) return { ok: false, why: 'legend 存在过短/空洞的释义条目：' + short.join('，') };
  return { ok: true, why: legend.length + ' 条释义齐备（含 ' + LEGEND_REQUIRED.length + ' 条点名约定）：' + Object.keys(legend).join('，') };
}

/** 判据①：DOM 不默认落盘（`--also-dom` 仅对比开关）——按期望形态断言两向。 */
export function domAuxVerdict(runDir: string, rows: Row[], expectDom: boolean): { ok: boolean; why: string } {
  const snaps = snapRows(rows);
  const withDom = snaps.filter((r) => !!structOf(r).domRef);
  const domDir = path.join(runDir, 'raw', 'blobs', 'dom');
  const files = fs.existsSync(domDir) ? fs.readdirSync(domDir) : [];
  if (!expectDom) {
    if (withDom.length) return { ok: false, why: '默认（无 --also-dom）时不应有 domRef：' + withDom.length + ' 行带 domRef' };
    if (files.length) return { ok: false, why: '默认（无 --also-dom）时不应落 DOM 文件：' + JSON.stringify(files) };
    return { ok: true, why: '默认 run 的 ' + snaps.length + ' 张快照均无 domRef，raw/blobs/dom/ 未落任何文件（DOM 不默认落盘）' };
  }
  if (!withDom.length) return { ok: false, why: '--also-dom 时应至少 1 行带 domRef' };
  for (const r of withDom) {
    const ref = structOf(r).domRef as Ref;
    const abs = path.join(runDir, 'raw', ref.file);
    if (!fs.existsSync(abs)) return { ok: false, why: 'domRef 指向的 DOM 文件不存在：' + ref.file };
    const buf = fs.readFileSync(abs);
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    if (sha !== ref.sha256 || buf.length !== ref.size) return { ok: false, why: 'domRef 的 sha256/size 与文件不符：' + ref.file };
    if (!/<!doctype html|<html/i.test(buf.toString('utf8').slice(0, 400))) {
      return { ok: false, why: 'domRef 指向的文件不是 HTML 对比件：' + ref.file };
    }
  }
  return { ok: true, why: '--also-dom 落 ' + files.length + ' 个 DOM 对比件，' + withDom.length + ' 行带可校验的 domRef（外置于 blobs/dom/）' };
}

/**
 * 判据⑪不代答，但「行内/清单/结构产物无宿主绝对路径」是硬约束（证据侧可机器断言）。
 * 口径：**解码后的字符串值**里不得出现盘符绝对路径（`X:\` / `X:/`）或 `/Users|/home/` 前缀，
 * 也不得出现宿主临时目录——按值判而非按原文判，避免把 JSON 转义反斜杠（`\"`）误判成盘符路径。
 */
export function noHostPathVerdict(runDir: string): { ok: boolean; why: string } {
  const tmp = os.tmpdir();
  const bad: string[] = [];
  const scan = (value: unknown, where: string, trail: string[] = []): void => {
    if (typeof value === 'string') {
      if (/^[A-Za-z]:[\\/]/.test(value) || /^\/(?:Users|home)\//.test(value) || (tmp && value.includes(tmp))) {
        bad.push(where + ' ' + trail.join('.') + ' = ' + value.slice(0, 120));
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((v, i) => scan(v, where, trail.concat('[' + i + ']')));
      return;
    }
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) scan(v, where, trail.concat(k));
    }
  };
  for (const rel of ['manifest.json', 'raw/meta/snapshots.json']) {
    const p = path.join(runDir, rel);
    if (!fs.existsSync(p)) continue;
    try {
      scan(JSON.parse(fs.readFileSync(p, 'utf8')), rel);
    } catch {
      /* 非 JSON（理论不可达）：跳过 */
    }
  }
  const timeline = path.join(runDir, 'raw', 'timeline.ndjson');
  if (fs.existsSync(timeline)) {
    const lines = fs.readFileSync(timeline, 'utf8').split('\n').filter((l) => l.trim());
    lines.forEach((l, i) => {
      try {
        scan(JSON.parse(l), 'raw/timeline.ndjson#' + (i + 1));
      } catch {
        /* 坏行由完整性核验负责 */
      }
    });
  }
  const structDir = path.join(runDir, 'raw', 'blobs', 'struct');
  if (fs.existsSync(structDir)) {
    for (const f of fs.readdirSync(structDir)) {
      try {
        scan(JSON.parse(fs.readFileSync(path.join(structDir, f), 'utf8')), 'blobs/struct/' + f);
      } catch {
        /* 非 JSON：由 structRefVerdict 负责 */
      }
    }
  }
  if (bad.length) return { ok: false, why: '结构化产物含宿主绝对路径：' + bad.slice(0, 5).join('；') };
  return { ok: true, why: '时间线 / manifest / 决策留痕 / 结构文件（按解码值判）均无宿主绝对路径字面量' };
}

/** 时间线不变量（票 01–05 不回退）。`required` = 本 run 必然产出的 kind 白名单。 */
export function timelineInvariantVerdict(rows: Row[], required: string[]): { ok: boolean; why: string } {
  if (rows[0]?.kind !== 'meta.session') return { ok: false, why: '首行必须是 meta.session：' + String(rows[0]?.kind) };
  if (rows[rows.length - 1]?.kind !== 'meta.seal') return { ok: false, why: '末行必须是 meta.seal：' + String(rows[rows.length - 1]?.kind) };
  for (let i = 1; i < rows.length; i++) {
    if (!(rows[i].seq > rows[i - 1].seq)) return { ok: false, why: 'seq 非全局单调（#' + rows[i - 1].seq + ' → #' + rows[i].seq + '）' };
  }
  const kinds = new Set(rows.map((r) => r.kind));
  const miss = required.filter((k) => !kinds.has(k));
  if (miss.length) return { ok: false, why: '本 run 应产出的 kind 消失：' + miss.join('，') + '（实际 ' + [...kinds].join('，') + '）' };
  return {
    ok: true,
    why: rows.length + ' 行：首行 meta.session / 末行 meta.seal / seq 单调 / kind=' + [...kinds].join('，'),
  };
}

/**
 * 判据（跨票不变量 · ADR-0002）：结构产物作为 capture 侧直写的文本介质，
 * **高危秘密原值不得落盘**——URL 型字段经写盘前阻断（鉴权 query 参数 → `sha256:前8` 指纹），
 * 密码类控件 `value` 只落 `<password>` 占位符。`forbidden` = 不得在结构产物字节里出现的原值。
 */
export function structSecretVerdict(
  runDir: string,
  docs: Array<{ row: Row; doc: StructDoc }>,
  forbidden: string[],
): { ok: boolean; why: string } {
  if (!docs.length) return { ok: false, why: '没有结构产物可扫描' };
  const bad: string[] = [];
  const notes: string[] = [];
  for (const { doc } of docs) {
    const text = JSON.stringify(doc);
    for (const v of forbidden) {
      if (v && text.includes(v)) bad.push('结构产物含原值「' + v.slice(0, 24) + '…」');
    }
    // 正向形态证据：URL 型字段若命中鉴权参数键名，其值应为 sha256 指纹或已被剔除
    const urls: string[] = [doc.url, ...doc.frames.map((f) => f.url)];
    const walk = (n: unknown): void => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(walk);
      const x = n as SNode;
      if (typeof x.href === 'string') urls.push(x.href);
      if (typeof x.frameUrl === 'string') urls.push(x.frameUrl);
      if (Array.isArray(x.kids)) walk(x.kids);
    };
    walk(doc.tree);
    for (const u of urls) {
      if (/[?&](token|signature|sign|secret|access_token|api_key|apikey|session|sid)=([^&]*)/i.test(u)) {
        const m = /[?&](?:token|signature|sign|secret|access_token|api_key|apikey|session|sid)=([^&]*)/i.exec(u) as RegExpExecArray;
        notes.push('鉴权参数已阻断为 ' + decodeURIComponent(m[1]).slice(0, 18));
      }
    }
    // 密码类控件占位符形态
    const pwdNodes = allNodesIncludingSameOrigin(doc.tree).filter((n) => {
      const t = String(n.tag);
      return t === 'input' && String(n.value ?? '') === '<password>';
    });
    if (pwdNodes.length) notes.push('密码类控件 ' + pwdNodes.length + ' 个落 <password> 占位符');
  }
  if (bad.length) return { ok: false, why: '结构产物出现高危秘密原值：' + bad.slice(0, 4).join('；') };
  return {
    ok: true,
    why: '结构产物零明文（' + docs.length + ' 份，扫描 ' + forbidden.length + ' 个原值）；' + (notes.length ? [...new Set(notes)].join('；') : '本页无鉴权 URL/密码控件'),
  };
}

// ---------------------------------------------------------------- path 回环（真实浏览器）

interface ElInfo {
  count: number;
  tag: string | null;
  text: string;
  innerText: string;
  value: string;
  ariaLabel: string;
  placeholder: string;
  title: string;
  alt: string;
}

/** 在指定 frame 内对一批 path 求 querySelectorAll 结果（只读）。 */
async function queryPaths(frame: Frame, paths: string[]): Promise<Record<string, ElInfo>> {
  const res = (await frame.evaluate((ps: string[]) => {
    const g = globalThis as unknown as {
      document: { querySelectorAll: (s: string) => ArrayLike<unknown> };
    };
    const out: Record<string, { count: number; error?: string; tag?: string | null; text?: string; innerText?: string; value?: string; ariaLabel?: string; placeholder?: string; title?: string; alt?: string }> = {};
    for (const p of ps) {
      try {
        const els = g.document.querySelectorAll(p);
        const el = els.length ? (els[0] as unknown as Record<string, unknown>) : null;
        const str = (v: unknown): string => (typeof v === 'string' ? v : '');
        out[p] = {
          count: els.length,
          tag: el ? String((el.tagName as string) || '').toLowerCase() : null,
          text: el ? str(el.textContent) : '',
          innerText: el ? str(el.innerText) : '',
          value: el ? str(el.value) : '',
          ariaLabel: el && el.getAttribute ? str((el.getAttribute as (n: string) => unknown)('aria-label')) : '',
          placeholder: el && el.getAttribute ? str((el.getAttribute as (n: string) => unknown)('placeholder')) : '',
          title: el && el.getAttribute ? str((el.getAttribute as (n: string) => unknown)('title')) : '',
          alt: el && el.getAttribute ? str((el.getAttribute as (n: string) => unknown)('alt')) : '',
        };
      } catch (e) {
        out[p] = { count: -1, error: String((e as Error).message).slice(0, 120) };
      }
    }
    return out;
  }, paths)) as Record<string, ElInfo & { error?: string }>;
  return res;
}

/** 单条 path 的判定：命中且唯一 + tag 相符（+ 有可读文本时身份相符）。 */
export function pathHitVerdict(
  pathStr: string,
  node: { tag: string; name?: string },
  info: ElInfo | undefined,
): { ok: boolean; why: string } {
  if (!info) return { ok: false, why: '未取得 querySelector 结果：' + pathStr };
  if (info.count < 0) return { ok: false, why: 'path 不是合法选择器（' + pathStr + '）：' + String((info as { error?: string }).error) };
  if (info.count === 0) return { ok: false, why: 'path 未命中原元素（count=0）：' + pathStr };
  if (info.count > 1) return { ok: false, why: 'path 不唯一（count=' + info.count + '）：' + pathStr };
  if (info.tag !== node.tag) return { ok: false, why: 'path 命中的 tag 与节点不符（' + String(info.tag) + ' ≠ ' + node.tag + '）：' + pathStr };
  if (node.name) {
    const probe = node.name.slice(0, 24);
    // 可访问名的来源与元素上可复算的字段对照（innerText 优先——区域节点的 name 即 innerText 折叠）；
    // 元素若没有任何可读字段（纯图形等），视为「身份不可复核」而非失败。
    const fields = [info.innerText, info.text, info.value, info.ariaLabel, info.placeholder, info.title, info.alt];
    const anyField = fields.some((f) => f && f.trim().length > 0);
    if (anyField && !fields.some((f) => f && f.replace(/\s+/g, ' ').includes(probe))) {
      return {
        ok: false,
        why: 'path 命中的元素与节点身份不符（name「' + probe + '」在元素的 innerText/text/value/aria/placeholder/title/alt 中均未出现）：' + pathStr,
      };
    }
  }
  return { ok: true, why: '唯一命中 ' + node.tag + '：' + pathStr };
}

/** 判据④（真实回环）：主树（不含 sameOrigin 子树）+ 同源 iframe 文档 + frames[] 各自坐标系内逐节点验证。 */
export async function pathRoundtripVerdict(
  page: Page,
  doc: StructDoc,
): Promise<{ ok: boolean; why: string; checked: number; frames: number }> {
  const groups: Array<{ label: string; frame: Frame | null; nodes: SNode[] }> = [];
  groups.push({ label: 'main', frame: page.mainFrame(), nodes: allNodes(doc.tree, [], true) });
  // 同源 iframe 的内嵌子树：path 属于该 iframe 文档坐标系。
  for (const iframeNode of allNodes(doc.tree, [], false).filter((n) => n.tag === 'iframe' && n.sameOrigin === 1)) {
    const url = String(iframeNode.frameUrl || '');
    const f = page.frames().find((x) => (x.url() || '') === url) ?? null;
    groups.push({ label: 'same-origin iframe ' + url, frame: f, nodes: allNodes(iframeNode.kids ?? [], [], false) });
  }
  for (const fr of doc.frames) {
    const f = page.frames().find((x) => (x.url() || '') === fr.url) ?? null;
    groups.push({ label: 'frames[] ' + fr.ref + ' ' + fr.url, frame: f, nodes: allNodes(fr.tree, [], false) });
  }

  let checked = 0;
  let frameCount = 0;
  for (const g of groups) {
    if (!g.nodes.length) continue;
    if (!g.frame) return { ok: false, why: '找不到承载「' + g.label + '」的 frame（无法回环验证）', checked, frames: frameCount };
    frameCount++;
    const infos = await queryPaths(g.frame, g.nodes.map((n) => n.path));
    for (const n of g.nodes) {
      const v = pathHitVerdict(n.path, { tag: n.tag, name: typeof n.name === 'string' ? n.name : undefined }, infos[n.path]);
      checked++;
      if (!v.ok) return { ok: false, why: '[' + g.label + '] ' + v.why, checked, frames: frameCount };
    }
  }
  if (!checked) return { ok: false, why: '没有任何节点参与回环验证', checked, frames: frameCount };
  return { ok: true, why: checked + ' 个节点在 ' + frameCount + ' 个文档坐标系内逐一 querySelector 命中且唯一、tag 相符', checked, frames: frameCount };
}

// ==================================================================== run 目录脚手架

interface RunHandle {
  runDir: string;
  rows: Row[];
  snaps: Row[];
  docs: Array<{ row: Row; doc: StructDoc }>;
  manifest: Record<string, unknown>;
}

async function capture(
  url: string,
  opts?: { alsoDom?: boolean; env?: Record<string, string>; tag?: string },
): Promise<RunHandle> {
  const runDir = path.join(os.tmpdir(), 'ac-struct-' + (opts?.tag ?? 'run') + '-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  const { code, out } = await runCapture(runDir, url, opts);
  assert.equal(code, 0, '采集子进程应正常退出（' + (opts?.tag ?? '') + '）：' + out.slice(-500));
  const rows = readRows(runDir);
  const snaps = snapRows(rows);
  const docs: Array<{ row: Row; doc: StructDoc }> = [];
  for (const r of snaps) {
    const st = structOf(r);
    if (st.ref) docs.push({ row: r, doc: readStructDoc(runDir, st.ref) });
  }
  return { runDir, rows, snaps, docs, manifest: readManifest(runDir) };
}

test('票06 结构序列化：语义树单留 / 护栏 / budgetHit / 三重定位 / path 回环 / 剪枝 FLATTEN', async (t) => {
  const fixture = await startFixture();
  const browser = await chromium.launch({ headless: true });
  const runDirs: string[] = [];
  try {
    // ---------------------------------------------------------------- ① 表单型（默认护栏）
    const form = await capture(fixture.structFormUrl, { tag: 'form' });
    runDirs.push(form.runDir);
    console.log('[票06] 表单型 run=' + form.runDir);
    console.log('[票06] snap.mark.struct：' + JSON.stringify(form.snaps.map((r) => ({ id: r.snapshotId, why: r.why, struct: r.struct }))));

    await t.test('① 语义树单留：DOM 不默认落盘；以 body 为根；kids 文档序混排', () => {
      const dom = domAuxVerdict(form.runDir, form.rows, false);
      assert.ok(dom.ok, dom.why);
      assert.ok(form.docs.length >= 1, '应至少 1 张快照带 struct.ref');
      for (const { doc } of form.docs) {
        const v = treeShapeVerdict(doc);
        assert.ok(v.ok, v.why);
      }
      const doc = form.docs[0].doc;
      // 文档序：h1 → 文本块 → form 依次出现；form 内 文本/控件 交错
      const tree = doc.tree as SNode;
      const main = findNode(tree, (n) => n.tag === 'main');
      assert.ok(main, '应有 main 区域节点');
      const h1 = kidIndex(main!, (k) => (k as SNode).tag === 'h1');
      const pIdx = kidIndex(main!, (k) => typeof (k as { t?: unknown }).t === 'string');
      const formIdx = kidIndex(main!, (k) => (k as SNode).tag === 'form');
      assert.ok(h1 >= 0 && pIdx >= 0 && formIdx >= 0, 'main 下应有 h1 / 文本块 / form：' + JSON.stringify({ h1, pIdx, formIdx }));
      assert.ok(h1 < pIdx && pIdx < formIdx, 'main.kids 应保持文档序（h1 < 文本块 < form）：' + JSON.stringify({ h1, pIdx, formIdx }));
      const formNode = main!.kids![formIdx] as SNode;
      const kidKinds = (formNode.kids ?? []).map((k) => ((k as SNode).tag ? (k as SNode).tag : 't'));
      assert.ok(kidKinds.includes('t'), 'form.kids 应含文本块：' + JSON.stringify(kidKinds));
      assert.ok(kidKinds.indexOf('h2') < kidKinds.indexOf('t'), 'h2 应排在后续文本块之前（文档序）：' + JSON.stringify(kidKinds));
      console.log('  文档序实证：main.kids=' + JSON.stringify(kidKinds.slice(0, 12)));
      console.log('  ' + dom.why);
    });

    await t.test('② 护栏：五项冻结值实际生效 + 三重定位齐备；JSON 明文落盘', () => {
      const doc = form.docs[0].doc;
      const g = guardrailVerdict(doc);
      assert.ok(g.ok, g.why);
      const triple = tripleLocatorVerdict(doc);
      assert.ok(triple.ok, triple.why);
      for (const { row } of form.docs) {
        const v = structRefVerdict(form.runDir, row);
        assert.ok(v.ok, v.why);
      }
      const st = structOf(form.snaps[0]);
      assert.equal(st.budgetHit, false, '默认护栏下该页不应触达预算：' + JSON.stringify(st));
      console.log('  ' + g.why);
      console.log('  ' + triple.why);
      console.log('  ' + structRefVerdict(form.runDir, form.snaps[0]).why);
      // 反向 fixture：篡改护栏记录（maxNodes 1000）→ 同一判据必须判失败
      const bad = { ...doc, guardrails: { ...doc.guardrails, maxNodes: 1000 } };
      expectFail('护栏记录被改成 maxNodes=1000（偏离冻结值）', guardrailVerdict(bad));
      // 反向 fixture：节点缺 bbox → 三重定位判据必须判失败
      const bad2: StructDoc = JSON.parse(JSON.stringify(doc));
      delete (bad2.tree!.kids![0] as Record<string, unknown>).bbox;
      expectFail('某节点缺 bbox（三重定位不齐）', tripleLocatorVerdict(bad2));
      // 反向 fixture：把结构文件换成 gzip 字节流 → JSON 明文判据必须判失败（真实缺陷产物喂入同一实现）
      const gzDir = path.join(os.tmpdir(), 'ac-struct-gzip-' + Date.now());
      fs.mkdirSync(path.join(gzDir, 'raw', 'blobs', 'struct'), { recursive: true });
      const gz = zlib.gzipSync(Buffer.from(JSON.stringify(doc), 'utf8'));
      const gzAbs = path.join(gzDir, 'raw', 'blobs', 'struct', 'snap-00001.json');
      fs.writeFileSync(gzAbs, gz);
      const gzRow: Row = {
        ...form.snaps[0],
        struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: crypto.createHash('sha256').update(gz).digest('hex'), size: gz.length } },
      };
      expectFail('结构文件以 gzip 魔数开头（非 JSON 明文）', structRefVerdict(gzDir, gzRow));
      fs.rmSync(gzDir, { recursive: true, force: true });
    });

    await t.test('③ legend 释义齐备（fallback / overVisit / table.header=[] 等点名约定）', () => {
      const v = legendVerdict(form.docs[0].doc);
      assert.ok(v.ok, v.why);
      const legend = form.docs[0].doc.legend;
      for (const k of LEGEND_REQUIRED) console.log('  legend[' + k + '] = ' + legend[k].slice(0, 110) + (legend[k].length > 110 ? '…' : ''));
      // 反向 fixture：删掉 overVisit 释义 → 判据必须判失败
      const bad = { ...form.docs[0].doc, legend: { ...legend } };
      delete (bad.legend as Record<string, string>).overVisit;
      expectFail('legend 缺 overVisit 释义', legendVerdict(bad));
    });

    await t.test('④ 时间线不变量未回退 + 无宿主绝对路径 + manifest 双流一致 + 结构产物零明文', () => {
      const inv = timelineInvariantVerdict(form.rows, ['action.click', 'action.nav', 'action.page-open', 'net.request', 'snap.mark']);
      assert.ok(inv.ok, inv.why);
      const hp = noHostPathVerdict(form.runDir);
      assert.ok(hp.ok, hp.why);
      const capture = form.manifest.capture as Record<string, unknown>;
      const channels = capture.channels as Record<string, unknown>;
      assert.equal(channels.struct, true, 'manifest.capture.channels.struct 应为 true');
      const summary = capture.snapshot as Record<string, number>;
      assert.equal(summary.structs, form.docs.length, 'manifest.capture.snapshot.structs 应与实际结构文件数一致');
      assert.equal(summary.structFailed, 0, '本 run 不应有结构失败');
      assert.equal(summary.structBudgetHit, 0, '本 run 不应有预算触达');
      const decisions = JSON.parse(fs.readFileSync(path.join(form.runDir, 'raw', 'meta', 'snapshots.json'), 'utf8')) as {
        struct: Record<string, unknown>;
      };
      assert.equal(decisions.struct.written, form.docs.length, 'raw/meta/snapshots.json 的 struct.written 应与产物一致');
      assert.deepEqual(decisions.struct.limitOverrides, {}, '默认 run 不应有护栏覆盖（limitOverrides 空 = 冻结默认值全量生效）');
      console.log('  ' + inv.why);
      console.log('  ' + hp.why);
      console.log('  manifest.capture.snapshot=' + JSON.stringify(summary));
      // 跨票不变量（ADR-0002）：结构产物零明文 + 密码类控件占位符
      const sec = structSecretVerdict(form.runDir, form.docs, ['DEMO_STRUCT_PWD_2026']);
      assert.ok(sec.ok, sec.why);
      console.log('  ' + sec.why);
      // 反向 fixture：把原值写回结构产物 → 同一判据必须判失败（判据非恒真）
      const leaky: StructDoc = JSON.parse(JSON.stringify(form.docs[0].doc));
      const pwdNode = allNodesIncludingSameOrigin(leaky.tree).find((n) => n.value === '<password>')!;
      pwdNode.value = 'DEMO_STRUCT_PWD_2026';
      expectFail('结构产物被写回密码原值', structSecretVerdict(form.runDir, [{ row: form.docs[0].row, doc: leaky }], ['DEMO_STRUCT_PWD_2026']));
      const leaky2: StructDoc = JSON.parse(JSON.stringify(form.docs[0].doc));
      leaky2.url = leaky2.url + '?token=DEMO_DL_TOKEN_9f8e7d6c5b4a3f21';
      expectFail('结构产物 URL 字段被写回鉴权参数原值', structSecretVerdict(form.runDir, [{ row: form.docs[0].row, doc: leaky2 }], ['DEMO_DL_TOKEN_9f8e7d6c5b4a3f21']));
    });

    // ---------------------------------------------------------------- ② 表格列表型
    const table = await capture(fixture.structTableUrl, { tag: 'table' });
    runDirs.push(table.runDir);
    console.log('[票06] 表格型 run=' + table.runDir);
    const tableDoc = table.docs[0].doc;

    await t.test('⑤ 表格 3×6 采样 + 总量字段；列表前 5 项 + count', () => {
      const tv = tableSampleVerdict(tableDoc, { rows: 9, cols: 8 });
      assert.ok(tv.ok, tv.why);
      const lv = listSampleVerdict(tableDoc, { count: 8 });
      assert.ok(lv.ok, lv.why);
      const tb = findNode(tableDoc.tree, (n) => n.tag === 'table')!;
      console.log('  ' + tv.why);
      console.log('  table.header=' + JSON.stringify((tb.table as { header: string[] }).header));
      console.log('  table.sample=' + JSON.stringify((tb.table as { sample: string[][] }).sample));
      console.log('  ' + lv.why);
      // 反向 fixture：sample 只给 2 行（采样不足）→ 判据必须判失败
      const bad: StructDoc = JSON.parse(JSON.stringify(tableDoc));
      const bt = findNode(bad.tree, (n) => n.tag === 'table')!;
      (bt.table as { sample: string[][] }).sample = (bt.table as { sample: string[][] }).sample.slice(0, 2);
      expectFail('表格 sample 只给 2 行（应 3 行）', tableSampleVerdict(bad, { rows: 9, cols: 8 }));
      // 反向 fixture：丢掉 rows 总量（改 0）→ 判据必须判失败
      const bad2: StructDoc = JSON.parse(JSON.stringify(tableDoc));
      const bt2 = findNode(bad2.tree, (n) => n.tag === 'table')!;
      (bt2.table as { rows: number }).rows = 0;
      expectFail('表格总量字段 rows 被抹成 0', tableSampleVerdict(bad2, { rows: 9, cols: 8 }));
      // 反向 fixture：列表 count 丢失（改成展开项数 5）→ 判据必须判失败
      const bad3: StructDoc = JSON.parse(JSON.stringify(tableDoc));
      const bl = findNode(bad3.tree, (n) => n.tag === 'ul')!;
      bl.count = 5;
      expectFail('列表 count 被改成展开项数 5（总量丢失）', listSampleVerdict(bad3, { count: 8 }));
    });

    await t.test('⑥ 剪枝规则：display:none 整树剪枝 + 其余不可见容器 FLATTEN 透传', async () => {
      // 阳性对照（防新负断言恒真）：哨兵须真实存在于活页 DOM，且其所在容器 computed display:none。
      // 若 fixture 被改名/删除，这里先 FAIL，而非让「文档中不含哨兵」的负断言因哨兵根本不存在而恒真。
      const probe = await browser.newPage();
      try {
        await probe.goto(fixture.structTableUrl, { waitUntil: 'domcontentloaded' });
        const live = await probe.evaluate((token: string) => {
          const g = globalThis as unknown as {
            document: {
              getElementById: (id: string) => { textContent: string | null } | null;
            };
            getComputedStyle: (el: object) => { display: string };
          };
          const sentinel = g.document.getElementById('st-hidden-sentinel');
          const zone = g.document.getElementById('st-hidden-zone');
          return {
            found: !!sentinel && String(sentinel.textContent ?? '').includes(token),
            display: zone ? g.getComputedStyle(zone).display : null,
          };
        }, HIDDEN_SENTINEL);
        assert.ok(live.found, '阳性对照失败：活页 DOM 未渲染哨兵「' + HIDDEN_SENTINEL + '」（fixture 改名/丢失会使负断言恒真）');
        assert.equal(live.display, 'none', '阳性对照失败：#st-hidden-zone 活页 computed display 应为 none：' + String(live.display));
        console.log('  阳性对照 ✓ 活页 DOM 含哨兵「' + HIDDEN_SENTINEL + '」，#st-hidden-zone computed display=none');
      } finally {
        await probe.close();
      }

      const expect = { flattenName: '刷 新', prunedName: '隐藏按钮（display:none 区内）', leakToken: HIDDEN_SENTINEL };
      const v = pruneFlattenVerdict(tableDoc, expect);
      assert.ok(v.ok, v.why);
      console.log('  ' + v.why);
      // 反向 fixture（本票头号 FAIL 形态）：容器被误整树剪枝 → 内部控件缺席
      const defect: StructDoc = JSON.parse(JSON.stringify(tableDoc));
      const strip = (node: SNode | null | undefined): void => {
        if (!node || !Array.isArray(node.kids)) return;
        node.kids = node.kids.filter((k) => !((k as SNode).name === '刷 新'));
        for (const k of node.kids) if ((k as SNode).tag) strip(k as SNode);
      };
      strip(defect.tree);
      expectFail('FLATTEN 容器被误剪枝 → 「刷 新」控件缺席', pruneFlattenVerdict(defect, expect));
      // 反向 fixture：display:none 区内的控件混进树 → 判据必须判失败
      const defect2: StructDoc = JSON.parse(JSON.stringify(tableDoc));
      const inject = (node: SNode | null | undefined): boolean => {
        if (!node || !Array.isArray(node.kids)) return false;
        if (node.kids.some((k) => (k as SNode).name === '刷 新')) {
          node.kids.push({ ref: 'eX', tag: 'button', path: 'button#st-hidden-btn', bbox: [0, 0, 10, 10], role: 'button', name: '隐藏按钮（display:none 区内）' });
          return true;
        }
        for (const k of node.kids) if ((k as SNode).tag && inject(k as SNode)) return true;
        return false;
      };
      inject(defect2.tree);
      expectFail('display:none 区内的控件未被剪枝（剪枝失效）', pruneFlattenVerdict(defect2, expect));
      // 反向 fixture：只把纯文本哨兵注入为**文本块**（剪枝失效时的真实泄漏形态——控件被 isVisible 滤掉、
      // 文本节点却无闸门）→ 前面所有结构化检查都会通过，唯有整文档级哨兵检查必须判失败。
      const defect3: StructDoc = JSON.parse(JSON.stringify(tableDoc));
      const injectText = (node: SNode | null | undefined): boolean => {
        if (!node || !Array.isArray(node.kids)) return false;
        if (node.kids.some((k) => (k as SNode).name === '刷 新')) {
          node.kids.push({ t: HIDDEN_SENTINEL } as unknown as SNode);
          return true;
        }
        for (const k of node.kids) if ((k as SNode).tag && injectText(k as SNode)) return true;
        return false;
      };
      injectText(defect3.tree);
      expectFail('display:none 区内的纯文本哨兵以文本块形式泄漏（剪枝失效）', pruneFlattenVerdict(defect3, expect));
    });

    // ---------------------------------------------------------------- ③ iframe + canvas + svg
    const frame = await capture(fixture.structFrameUrl, { tag: 'frame' });
    runDirs.push(frame.runDir);
    console.log('[票06] iframe/canvas 型 run=' + frame.runDir);
    const frameDoc = frame.docs[0].doc;

    await t.test('⑦ iframe：同源内嵌 + 跨域独立成树（frames[] + frameRef）', () => {
      const v = iframeVerdict(frameDoc, { sameInnerText: '同源 iframe 内容', crossInnerText: '跨域 iframe 内容' });
      assert.ok(v.ok, v.why);
      console.log('  ' + v.why);
      console.log('  frames[]=' + JSON.stringify(frameDoc.frames.map((f) => ({ ref: f.ref, url: f.url, parentUrl: f.parentUrl, meta: f.meta }))));
      // 反向 fixture：跨域 iframe 节点丢 frameRef → 判据必须判失败
      const bad: StructDoc = JSON.parse(JSON.stringify(frameDoc));
      const cross = allNodesIncludingSameOrigin(bad.tree).find((n) => n.tag === 'iframe' && n.crossOrigin === 1)!;
      delete cross.frameRef;
      expectFail('跨域 iframe 节点缺 frameRef（无法与 frames[] 关联）', iframeVerdict(bad, { sameInnerText: '同源 iframe 内容', crossInnerText: '跨域 iframe 内容' }));
      // 反向 fixture：frames[] 里没有该 frame 的独立树 → 判据必须判失败
      const bad2: StructDoc = JSON.parse(JSON.stringify(frameDoc));
      bad2.frames = [];
      expectFail('顶层 frames[] 空（跨域内容无从获取）', iframeVerdict(bad2, { sameInnerText: '同源 iframe 内容', crossInnerText: '跨域 iframe 内容' }));
    });

    await t.test('⑧ canvas / svg 降级标注（w/h/fallback + note 指向同 snap 截图）', () => {
      const v = degradedAnnotationVerdict(frameDoc);
      assert.ok(v.ok, v.why);
      const snaps = allNodesIncludingSameOrigin(frameDoc.tree).filter((n) => n.tag === 'canvas' || n.tag === 'svg');
      for (const n of snaps) {
        console.log('  ' + n.tag + ' ' + n.ref + ' w=' + n.w + ' h=' + n.h + ' fallback=' + n.fallback + ' note=' + String(n.note));
      }
      console.log('  ' + v.why);
      // 反向 fixture：canvas 的 note 被抹掉（失去与截图的互补指向）→ 判据必须判失败
      const bad: StructDoc = JSON.parse(JSON.stringify(frameDoc));
      const cv = allNodesIncludingSameOrigin(bad.tree).find((n) => n.tag === 'canvas')!;
      delete cv.note;
      expectFail('canvas note 被抹掉（未指向同 snap 截图）', degradedAnnotationVerdict(bad));
      // 反向 fixture：canvas 尺寸被清零 → 判据必须判失败
      const bad2: StructDoc = JSON.parse(JSON.stringify(frameDoc));
      const cv2 = allNodesIncludingSameOrigin(bad2.tree).find((n) => n.tag === 'canvas')!;
      cv2.w = 0;
      expectFail('canvas w=0（降级标注失效）', degradedAnnotationVerdict(bad2));
    });

    // ---------------------------------------------------------------- ④ 文本护栏 + --also-dom
    const textRun = await capture(fixture.structTextUrl, { alsoDom: true, tag: 'text' });
    runDirs.push(textRun.runDir);
    console.log('[票06] 长文本型（--also-dom）run=' + textRun.runDir);
    const textDoc = textRun.docs[0].doc;

    await t.test('⑨ 单文本块冻结 4000 截断；--also-dom 仅对比开关（DOM 不默认落盘）', () => {
      const v = textBlockVerdict(textDoc, 6299);
      assert.ok(v.ok, v.why);
      console.log('  ' + v.why);
      const dom = domAuxVerdict(textRun.runDir, textRun.rows, true);
      assert.ok(dom.ok, dom.why);
      console.log('  ' + dom.why);
      // 反向 fixture：块长少 1 字符（未按上限截断）→ 判据必须判失败
      const bad: StructDoc = JSON.parse(JSON.stringify(textDoc));
      (bad.tree!.kids as Array<{ t?: string }>) = (bad.tree!.kids as Array<{ t?: string }>).map((k) =>
        typeof k.t === 'string' ? { t: k.t.slice(0, -1) } : k,
      );
      expectFail('文本块长度 3999（未在冻结上限 4000 截断）', textBlockVerdict(bad, 6299));
      // 反向 fixture：默认 run 的行被伪造成带 domRef → 「DOM 不默认落盘」判据必须判失败
      const faked = form.rows.map((r) =>
        r.kind === 'snap.mark'
          ? { ...r, struct: { ...(r.struct as object), domRef: { file: 'blobs/dom/x.html', sha256: 'x', size: 1 } } }
          : r,
      );
      expectFail('默认 run 出现 domRef（DOM 被默认落盘）', domAuxVerdict(form.runDir, faked, false));
    });

    // ---------------------------------------------------------------- ⑤ 含鉴权 URL 的真实页面（ADR-0002 结构产物零明文）
    const download = await capture(fixture.dlLabUrl, { tag: 'dl' });
    runDirs.push(download.runDir);
    console.log('[票06] 下载实验台（含 ?token= 链接）run=' + download.runDir);

    await t.test('⑩ 结构产物零明文：URL 型字段写盘前阻断 + 密码类控件占位符（ADR-0002）', () => {
      const DEMO = fixtureDemo();
      const v = structSecretVerdict(download.runDir, download.docs, [DEMO.dlToken, DEMO.dlSignature]);
      assert.ok(v.ok, v.why);
      console.log('  ' + v.why);
      const hrefs: string[] = [];
      const walk = (n: unknown): void => {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) return n.forEach(walk);
        const x = n as SNode;
        if (typeof x.href === 'string') hrefs.push(x.href);
        if (Array.isArray(x.kids)) walk(x.kids);
      };
      walk(download.docs[0].doc.tree);
      const blocked = hrefs.filter((h) => /[?&](?:token|signature)=/.test(h));
      console.log('  含鉴权参数的链接（阻断后形态）：' + JSON.stringify(blocked.slice(0, 3)));
      assert.ok(blocked.length > 0, '该页应有携带鉴权 query 参数的链接（真值：下载实验台的带 token 下载链接）');
      assert.ok(
        blocked.every((h) => /sha256%3A[0-9a-f]{8}/.test(h)),
        '鉴权参数值应已被改写为 sha256 前 8 位指纹：' + JSON.stringify(blocked),
      );
      // 反向 fixture：把鉴权参数原值写回结构产物 → 同一判据必须判失败
      const leaky: StructDoc = JSON.parse(JSON.stringify(download.docs[0].doc));
      const a = allNodesIncludingSameOrigin(leaky.tree).find((n) => typeof n.href === 'string' && /[?&]token=/.test(String(n.href)))!;
      a.href = String(a.href).replace(/token=[^&]*/, 'token=' + DEMO.dlToken);
      expectFail('结构产物 URL 字段被写回鉴权参数原值', structSecretVerdict(download.runDir, [{ row: download.docs[0].row, doc: leaky }], [DEMO.dlToken]));
    });

    // ---------------------------------------------------------------- ⑥ 预算注入
    await t.test('⑪ 触达预算置 budgetHit=true 且读档方可见（含降级码 struct.budget-hit）', async () => {
      const nodesRun = await capture(fixture.structTableUrl, {
        env: { AC_STRUCT_LIMITS_JSON: JSON.stringify({ maxNodes: 20 }) },
        tag: 'budget-nodes',
      });
      runDirs.push(nodesRun.runDir);
      const nr = nodesRun.snaps[0];
      const nv = budgetHitVerdict(nodesRun.runDir, nr, nodesRun.docs[0].doc, 'nodes', 'maxNodes');
      assert.ok(nv.ok, nv.why);
      console.log('  ' + nv.why + ' | runDir=' + nodesRun.runDir);

      const depthRun = await capture(fixture.structTableUrl, {
        env: { AC_STRUCT_LIMITS_JSON: JSON.stringify({ maxDepth: 3 }) },
        tag: 'budget-depth',
      });
      runDirs.push(depthRun.runDir);
      const dr = depthRun.snaps[0];
      const dv = budgetHitVerdict(depthRun.runDir, dr, depthRun.docs[0].doc, 'depth', 'maxDepth');
      assert.ok(dv.ok, dv.why);
      console.log('  ' + dv.why + ' | runDir=' + depthRun.runDir);

      // 注入的护栏只影响该 run（默认 run 的护栏值仍为冻结值）
      assert.ok(guardrailVerdict(form.docs[0].doc).ok, '默认 run 的护栏不应被其它 run 的注入污染');
      // 注入的偏离被如实登记（raw/meta/snapshots.json.struct.limitOverrides），默认 run 为空
      const injected = JSON.parse(fs.readFileSync(path.join(nodesRun.runDir, 'raw', 'meta', 'snapshots.json'), 'utf8')) as {
        struct: { limitOverrides: Record<string, number> };
      };
      assert.deepEqual(injected.struct.limitOverrides, { maxNodes: 20 }, '注入的最大节点数应如实登记在决策留痕中');
      const injectedDepth = JSON.parse(fs.readFileSync(path.join(depthRun.runDir, 'raw', 'meta', 'snapshots.json'), 'utf8')) as {
        struct: { limitOverrides: Record<string, number> };
      };
      assert.deepEqual(injectedDepth.struct.limitOverrides, { maxDepth: 3 }, '注入的最大深度应如实登记在决策留痕中');
      // 反向 fixture：拿默认 run（未触达预算）喂同一判据 → 必须判失败
      expectFail('默认 run（未触达预算）被当作触达节点预算', budgetHitVerdict(form.runDir, form.snaps[0], form.docs[0].doc, 'nodes', 'maxNodes'));
      const noDegradeRun = depthRun.runDir;
      const manifest = readManifest(noDegradeRun);
      const codes = ((manifest.degrade ?? []) as Array<{ code: string }>).map((d) => d.code);
      console.log('  注入 run 的 degrade[]=' + JSON.stringify(codes));
    });

    // ---------------------------------------------------------------- ④ path 回环（真实浏览器）
    await t.test('⑫ path 可 querySelector 回环唯一定位原元素（真实浏览器 + 反向）', async () => {
      const page = await browser.newPage();
      try {
        await page.goto(fixture.structTableUrl, { waitUntil: 'domcontentloaded' });
        const v = await pathRoundtripVerdict(page, tableDoc);
        assert.ok(v.ok, v.why);
        console.log('  [表格型] ' + v.why);
        // 反向 fixture A：构造一个不唯一的 path（去掉 nth-of-type 段）→ 判据必须判失败
        // 取一个**无 id** 的列表项（`ul#st-pager>li:nth-of-type(N)`）：去掉 nth 段后同类兄弟全部命中。
        const li = findNode(tableDoc.tree, (n) => n.tag === 'li')!;
        const weakened = String(li.path).replace(/:nth-of-type\(\d+\)/g, '');
        assert.notEqual(weakened, li.path, '反向 fixture 前置：弱化后 path 应确实变化（原 path 含 nth-of-type）');
        const infos = await queryPaths(page.mainFrame(), [weakened]);
        expectFail('把 path 弱化为「' + weakened + '」（命中多个同类元素）', pathHitVerdict(weakened, { tag: li.tag }, infos[weakened]));
        // 反向 fixture B：把元素挪走 → 同一 path 必须判失败
        const target = String(allNodes(tableDoc.tree, [], true).find((n) => n.name === '刷 新')!.path);
        await page.evaluate((p: string) => {
          const g = globalThis as unknown as { document: { querySelector: (s: string) => { remove?: () => void } | null } };
          const el = g.document.querySelector(p);
          if (el && el.remove) el.remove();
        }, target);
        const after = await queryPaths(page.mainFrame(), [target]);
        expectFail('元素被挪走后原 path 失配（count=0）', pathHitVerdict(target, { tag: 'button', name: '刷 新' }, after[target]));
      } finally {
        await page.close();
      }

      // iframe 型：同源内嵌子树 + 跨域 frames[] 各自坐标系内回环
      const page2 = await browser.newPage();
      try {
        await page2.goto(fixture.structFrameUrl, { waitUntil: 'load' });
        await page2.waitForTimeout(600);
        const v2 = await pathRoundtripVerdict(page2, frameDoc);
        assert.ok(v2.ok, v2.why);
        console.log('  [iframe 型] ' + v2.why);
      } finally {
        await page2.close();
      }
    });
  } finally {
    try {
      await browser.close();
    } catch {
      /* ignore */
    }
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    if (!process.env.AC_STRUCT_KEEP) {
      for (const d of runDirs) {
        try {
          fs.rmSync(d, { recursive: true, force: true });
        } catch {
          /* ignore */
        }
      }
    } else {
      console.log('[票06] run 目录保留在：' + JSON.stringify(runDirs));
    }
  }
});
