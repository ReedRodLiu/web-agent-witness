/**
 * organize-m5-coverage-merge.test.ts — 票 17 验收测试：多轮补漏合并（runs[] 会话链 + 五类转移）
 *
 * 接缝 = run 目录产物：base run 与 gap-fill run 各自合成 raw/ → 分别 organize，断言 delta run 的
 * analysis/coverage.json 会话链/转移/前后对比，以及 base run 档案字节不变（原始档案不物理合并）。
 *
 * 定案来源：工单 11 Answer Q3（补漏 = 新 runId 照常全量采集、采集器无特殊补漏模式；合并在覆盖报告
 * 视图层完成、跨 run 匹配键 = 页面 URL path + 控件归一路径、同键多页面身份保留全部 pageId 证据不丢条目；
 * 五类转移 already-interacted / promoted-by-gap-fill / new-in-delta-and-interacted /
 * new-in-delta-discovered-only / still-uncovered）+ 工单 17 Q6（多页并存主视图 = 站点级全局合并）。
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


// ============================================================ 合成 raw 构造（与单 run 测试同范式）

interface TNode {
  tag?: string;
  t?: string;
  path?: string;
  role?: string;
  name?: string;
  href?: string;
  kids?: Array<TNode | { t: string }>;
  [k: string]: unknown;
}

interface SnapSpec {
  seq: number;
  ts: number;
  url: string;
  why?: string;
  important?: 0 | 1;
  tree: TNode;
}

interface ActSpec {
  seq: number;
  ts: number;
  kind: string;
  url?: string;
  target?: Record<string, unknown>;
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

function makeCoverageRun(spec: { snaps: SnapSpec[]; acts?: ActSpec[] }): string {
  const runDir = path.join(createTempDir('ac-m17m-'), generateRunId());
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
  for (const a of spec.acts ?? []) {
    rows.push({
      v: 1, seq: a.seq, kind: 'action.' + a.kind, ts: a.ts, recv: a.ts + 1,
      page: { url: a.url ?? 'https://fixture.local/inv', title: '' },
      ...(a.target ? { target: a.target } : {}),
    });
  }
  let snapNo = 0;
  for (const s of spec.snaps) {
    snapNo++;
    const snapshotId = 'snap-' + String(snapNo).padStart(5, '0');
    const doc = {
      format: 'struct-v0.1', v: 1, capturedAt: s.ts, url: s.url, title: '',
      viewport: null, guardrails: {}, legend: {}, tree: s.tree, landmarks: [],
      dialogOpen: 0, frames: [],
      meta: { visited: 1, nodes: countNodes(s.tree), textChars: countText(s.tree), hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
    };
    const docJson = JSON.stringify(doc);
    rows.push({
      v: 1, seq: s.seq, kind: 'snap.mark', ts: s.ts, recv: s.ts + 1,
      page: { url: s.url, title: '' }, snapshotId, why: s.why ?? 'dom-change', important: s.important ?? 0,
      stable: { waitMs: 10, quietSig: 800, quietAny: 300, longQuiet: null, netInflight: 0, readyState: 'complete' },
      sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: null },
      shot: { ref: { file: `blobs/shot/${snapshotId}-v.png`, sha256: sha8(snapshotId), size: 10 } },
      struct: { ref: { file: `blobs/struct/${snapshotId}.json`, sha256: sha8(docJson), size: docJson.length }, format: 'struct-v0.1', budgetHit: false, nodes: countNodes(s.tree), frames: 0, landmarks: 0 },
    });
    fs.writeFileSync(path.join(structDir, `${snapshotId}.json`), docJson, 'utf8');
  }
  const maxSeq = Math.max(...spec.snaps.map((s) => s.seq), ...(spec.acts ?? []).map((a) => a.seq), 1);
  const maxTs = Math.max(...spec.snaps.map((s) => s.ts), ...(spec.acts ?? []).map((a) => a.ts), BASE_TS);
  rows.push({
    v: 1, seq: maxSeq + 1, kind: 'meta.seal', ts: maxTs + 5000, recv: maxTs + 5001,
    page: { url: '', title: '' }, reason: 'float-stop', count: rows.length + 1,
  });
  (rows as Array<{ seq: number }>).sort((a, b) => a.seq - b.seq);
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

function readJson(runDir: string, name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', name), 'utf8')) as Record<string, unknown>;
}

function shaFile(p: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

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

// ============================================================ fixture：base run（第一轮）与 delta run（第二轮只碰没碰过的）

const INV_TREE = (): TNode => ({
  tag: 'body', path: 'body',
  kids: [
    { tag: 'button', path: 'button#add-to-cart', name: '加入购物车' },
    { tag: 'select', path: 'select#sort', name: '排序', role: 'combobox' },
    { tag: 'button', path: 'button#checkout', name: '结账' },
    { tag: 'footer', path: 'footer', kids: [{ tag: 'a', path: 'footer>a:nth-of-type(1)', name: 'Twitter', href: 'https://twitter.com/x' }] },
  ],
});

const BASE_SPEC = { snaps: [{ seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv', tree: INV_TREE() }] };

/** 第二轮：开菜单（menu-open 快照 → 菜单项新发现）、操作第一轮没碰过的排序/页脚/Reset。 */
const DELTA_SPEC = (): { snaps: SnapSpec[]; acts: ActSpec[] } => ({
  snaps: [
    { seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv', tree: INV_TREE() },
    {
      seq: 4, ts: BASE_TS + 3000, url: 'https://fixture.local/inv', why: 'menu-open', important: 1,
      tree: {
        tag: 'body', path: 'body',
        kids: [
          { tag: 'button', path: 'button#menu-button', name: 'Open Menu' },
          { tag: 'nav', path: 'nav', role: 'navigation', kids: [
            { tag: 'a', path: 'nav>a:nth-of-type(1)', name: 'Reset App State', href: 'https://fixture.local/reset' },
          ] },
        ],
      },
    },
  ],
  acts: [
    { seq: 3, ts: BASE_TS + 2000, kind: 'click', target: { tag: 'button', name: 'Open Menu', path: 'button#menu-button' } },
    { seq: 5, ts: BASE_TS + 4000, kind: 'change', target: { tag: 'select', name: '排序', path: 'select#sort' } },
    { seq: 6, ts: BASE_TS + 5000, kind: 'click', target: { tag: 'a', name: 'Reset App State', path: 'nav>a:nth-of-type(1)' } },
    { seq: 7, ts: BASE_TS + 6000, kind: 'click', target: { tag: 'a', name: 'Twitter', path: 'footer>a:nth-of-type(1)' } },
  ],
});

// ============================================================ 会话链 + 五类转移

test('M5 补漏合并：runs[] 会话链（base/gap-fill + gapFillFor）+ 五类转移 + promoted-by-gap-fill 非空', () => {
  const baseDir = makeCoverageRun({ ...BASE_SPEC, acts: [{ seq: 3, ts: BASE_TS + 2000, kind: 'click', target: { tag: 'button', name: '加入购物车', path: 'button#add-to-cart' } }] });
  const baseRunId = path.basename(baseDir);
  runOrganize(baseDir);

  const deltaDir = makeCoverageRun(DELTA_SPEC());
  const deltaRunId = path.basename(deltaDir);
  runOrganize(deltaDir, { gapFillFor: baseDir });

  const cov = readJson(deltaDir, 'coverage.json') as {
    runs: Array<{ runId: string; role: string; gapFillFor?: string }>;
    reportView: { gapFill: Record<string, unknown> };
    stats: Record<string, unknown>;
  };
  // 会话链
  assert.deepEqual(
    cov.runs.map((r) => ({ runId: r.runId, role: r.role, gapFillFor: r.gapFillFor })),
    [
      { runId: baseRunId, role: 'base', gapFillFor: undefined },
      { runId: deltaRunId, role: 'gap-fill', gapFillFor: baseRunId },
    ],
    'runs[] 会话链：base + gap-fill 并带 gapFillFor 指针',
  );
  // 五类转移（站点级 rollup：跨 run 键 = pagePath + 归一路径）
  const gapFill = cov.reportView.gapFill as {
    transitions: Record<string, number>;
    promotedByGapFill: Array<{ names: string[] }>;
    newInteractedInDelta: Array<{ names: string[] }>;
    round3Candidates: Array<{ names: string[] }>;
    newDiscoveredOnly: unknown[];
    interactedSiteElements: { before: number; after: number };
  };
  const t = gapFill.transitions;
  assert.equal(t['already-interacted'], 1, '加入购物车：本来就用过');
  assert.equal(t['promoted-by-gap-fill'], 2, '排序下拉 + Twitter：第一轮见过没用、第二轮用了');
  assert.equal(t['new-in-delta-and-interacted'], 2, 'Open Menu + Reset App State：第二轮（开菜单）才见到并用了');
  assert.equal(t['new-in-delta-discovered-only'], 0, '本轮没有「新见到还没用」的控件');
  assert.equal(t['still-uncovered'], 1, '结账：还没碰——第三轮候选');
  // promoted-by-gap-fill 非空（补漏成功的直接证据）
  const promotedNames = gapFill.promotedByGapFill.flatMap((x) => x.names);
  assert.ok(promotedNames.includes('排序') && promotedNames.includes('Twitter'), '晋升清单非空且条目正确');
  assert.ok(gapFill.newInteractedInDelta.some((x) => x.names.includes('Reset App State')) && gapFill.newInteractedInDelta.some((x) => x.names.includes('Open Menu')));
  assert.ok(gapFill.round3Candidates.some((x) => x.names.includes('结账')), '第三轮候选清单');
  assert.deepEqual(gapFill.interactedSiteElements, { before: 1, after: 5 }, '前后对比：站点级交互元素 base 1 项 → 合并后 5 项（含晋升 2 + 新发现即交互 2）');
});

test('M5 补漏合并：合并视图是累计态——delta 的七类视图反映合并后状态（发现未点击不再含已晋升项）', () => {
  const baseDir = makeCoverageRun({ ...BASE_SPEC, acts: [{ seq: 3, ts: BASE_TS + 2000, kind: 'click', target: { tag: 'button', name: '加入购物车', path: 'button#add-to-cart' } }] });
  runOrganize(baseDir);
  const deltaDir = makeCoverageRun(DELTA_SPEC());
  runOrganize(deltaDir, { gapFillFor: baseDir });
  const cov = readJson(deltaDir, 'coverage.json') as {
    reportView: { buttons: { appearedNotClicked: Array<{ names: string[] }>; clicked: Array<{ names: string[] }> } };
  };
  const notClicked = cov.reportView.buttons.appearedNotClicked.flatMap((x) => x.names);
  const clicked = cov.reportView.buttons.clicked.flatMap((x) => x.names);
  assert.ok(clicked.includes('加入购物车'), '合并态：base 点过的按钮在 clicked');
  assert.ok(!clicked.includes('结账') && notClicked.includes('结账'), '未碰的结账按钮如实留在出现未点击');
  assert.ok(!notClicked.includes('加入购物车'), '合并态不自相矛盾：base 点过的按钮不得再列出现未点击');
  assert.ok(!notClicked.includes('排序'), 'select 控件不进 button 视图（排序已晋升，在 formControls / gapFill 晋升清单）');
});

test('M5 补漏合并：原始档案不物理合并——base run 的 analysis 字节不变', () => {
  const baseDir = makeCoverageRun({ ...BASE_SPEC, acts: [{ seq: 3, ts: BASE_TS + 2000, kind: 'click', target: { tag: 'button', name: '加入购物车', path: 'button#add-to-cart' } }] });
  const baseRunId = path.basename(baseDir);
  runOrganize(baseDir);
  const before = hashDir(path.join(baseDir, 'analysis'));
  const deltaDir = makeCoverageRun(DELTA_SPEC());
  runOrganize(deltaDir, { gapFillFor: baseDir });
  assert.equal(hashDir(path.join(baseDir, 'analysis')), before, '合并只在 delta 的报告视图层：base 档案零改动');
  // base 自己的 coverage.json 仍是单 run 形态（runs 只有自己、无 gapFill 块）
  const baseCov = readJson(baseDir, 'coverage.json') as { runs: Array<{ role: string }>; reportView: Record<string, unknown> };
  assert.equal(baseCov.runs.length, 1);
  assert.equal(baseCov.runs[0].role, 'base');
  assert.ok(!('gapFill' in baseCov.reportView), 'base 报告无补漏合并块');
  void baseRunId;
});

test('M5 补漏合并：同 URL 多页面身份跨 run 不因键碰撞丢条目（站点级 rollup 保留全部 pageId 证据）', () => {
  // base：同 URL（/）两个页面身份（两次登录访问、结构不同），input#user-name 各出现一次、都没交互
  const loginTree = (withError: boolean): TNode => ({
    tag: 'body', path: 'body',
    kids: [
      { tag: 'input', path: 'input#user-name', name: '用户名' },
      ...(withError ? [{ tag: 'div', path: 'div.error', name: '错误' } as TNode] : []),
    ],
  });
  const baseDir = makeCoverageRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/', tree: loginTree(false) },
      { seq: 3, ts: BASE_TS + 2000, url: 'https://fixture.local/', tree: loginTree(true) },
    ],
  });
  runOrganize(baseDir);
  const baseCov = readJson(baseDir, 'coverage.json') as { discovery: Array<{ normPath: string; pageId: string }> };
  assert.equal(baseCov.discovery.filter((e) => e.normPath === 'input#user-name').length, 2, 'base 内同 URL 两身份各一条（run 内键含页面身份）');

  // delta：又一轮登录（第三个身份），本轮把这个输入框用上了
  const deltaDir = makeCoverageRun({
    snaps: [{ seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/', tree: loginTree(false) }],
    acts: [{ seq: 3, ts: BASE_TS + 2000, kind: 'input', target: { tag: 'input', name: '用户名', path: 'input#user-name' } }],
  });
  runOrganize(deltaDir, { gapFillFor: baseDir });
  const deltaCov = readJson(deltaDir, 'coverage.json') as {
    reportView: { gapFill: { transitions: Record<string, number>; promotedByGapFill: Array<{ names: string[]; evidence: Record<string, { pageIds: string[]; status: string }> }> } };
  };
  // 跨 run 键 = pagePath + normPath：input#user-name 三条 run 内条目合并为一条站点级条目，pageId 证据全保留
  const promoted = deltaCov.reportView.gapFill.promotedByGapFill;
  const userField = promoted.find((r) => r.names.includes('用户名'));
  assert.ok(userField, '站点级合并为一条（反向：键碰撞丢条目会变成 0 条或互相覆盖）');
  assert.equal(userField!.evidence[Object.keys(userField!.evidence)[0]].pageIds.length, 2, 'base 侧两个页面身份的证据都保留（不因同 URL 键碰撞互相覆盖）');
  assert.equal(Object.keys(userField!.evidence).length, 2, '两个 run 的证据都在（base + delta）');
  const gf = deltaCov.reportView.gapFill as unknown as { transitions: Record<string, number> };
  assert.equal(gf.transitions['promoted-by-gap-fill'], 1, 'base discovered-only → delta 已交互 = promoted');
});

test('M5 补漏合并：base run 无 coverage.json 时如实失败（不静默产出半份合并报告）', () => {
  const baseDir = makeCoverageRun({ snaps: [] });
  // base 未整理（无 analysis/coverage.json）
  const deltaDir = makeCoverageRun(DELTA_SPEC());
  const rawBefore = hashDir(path.join(deltaDir, 'raw'));
  assert.throws(() => runOrganize(deltaDir, { gapFillFor: baseDir }), /coverage\.json/, '缺 base 覆盖报告必须显式报错');
  assert.equal(hashDir(path.join(deltaDir, 'raw')), rawBefore, '失败不触碰 delta 的 raw（A 类原始档案完好）');
});
