/**
 * organize-m5-coverage.test.ts — 票 17 验收测试：覆盖报告（coverage.json）+ 覆盖质量修复
 *
 * 接缝 = run 目录产物（Spec §Testing Decisions 单一接缝）：给定合成 raw/（snap.mark + action.* 行 +
 * blobs/struct/snap-<id>.json），断言 analysis/coverage.json 与 analysis/index.json 的外部可观察内容。
 * 每条硬断言有真实失败路径；反向用例逐条标注（误报修复三件各配「会误报的 fixture」）。
 *
 * 算法定案来源（实现不得偏离）：
 *  - 发现 vs 交互模型 / 报告结构 / 补漏合并语义 / 误报控制：工单 11 Answer Q1–Q4（HITL 拍板，约束力最高）；
 *  - discovery[] / reportView 七类 / runs[] / 01-07 路径归一 / 五级对齐链：schema CHANGELOG 工单 11 追记；
 *  - 误报修复三件（Ticket 22 carry-over §14-⑪，spec §6 V1 必修 1）：interacted 与 appearedNotClicked
 *    自相矛盾 = FAIL；dialogsOpened 不误列页面元素；div 型菜单/Tab 识别、menus/links 非空壳；
 *  - 消费口径（PROGRESS §3.1.2）：target.path 只是候选定位依据之一、五级链逐级收敛、
 *    证据不足显式 unresolved 进 gaps（带原因码），不得静默猜；
 *  - 可见性口径（工单 11 Q4 / CONTEXT「已发现」词条）：以快照时点可见为准——hover 展开 = 发现非交互、
 *    折叠/隐藏不发现、staleContent 快照不参与发现扫描、采集器悬浮控件一律排除。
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
  role?: string;
  name?: string;
  href?: string;
  kids?: Array<TNode | { t: string }>;
  [k: string]: unknown;
}

/** 快照规格：struct 树 + 触发页 URL（structUrl 可异构以触发 staleContent）。 */
interface SnapSpec {
  seq: number;
  ts: number;
  url: string;
  title?: string;
  why?: string;
  important?: 0 | 1;
  structUrl?: string;
  dialogOpen?: 0 | 1;
  tree: TNode;
}

/** action 行规格：kind 不带前缀（click/input/change/submit）；target 形态按 capture 实落字段。 */
interface ActSpec {
  seq: number;
  ts: number;
  kind: string;
  url?: string;
  target?: Record<string, unknown>;
  [k: string]: unknown;
}

interface RunSpec {
  snaps: SnapSpec[];
  acts?: ActSpec[];
  rows?: Array<Record<string, unknown>>; // 额外自由行（meta 之外）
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

/** 合成一份含 snap.mark + struct blobs + action 行的最小 raw run（行按 seq 升序）。 */
function makeCoverageRun(spec: RunSpec): string {
  const runDir = path.join(createTempDir('ac-m17-'), generateRunId());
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
  const all: Array<{ seq: number; ts: number }> = [];
  for (const a of spec.acts ?? []) {
    rows.push({
      v: 1, seq: a.seq, kind: 'action.' + a.kind, ts: a.ts, recv: a.ts + 1,
      page: { url: a.url ?? 'https://fixture.local/', title: '' },
      ...(a.target ? { target: a.target } : {}),
      ...Object.fromEntries(Object.entries(a).filter(([k]) => !['seq', 'ts', 'kind', 'url', 'target'].includes(k))),
    });
    all.push({ seq: a.seq, ts: a.ts });
  }
  for (const extra of spec.rows ?? []) rows.push(extra);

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
    rows.push({
      v: 1, seq: s.seq, kind: 'snap.mark', ts: s.ts, recv: s.ts + 1,
      page: { url: s.url, title: s.title ?? '' },
      snapshotId,
      why: s.why ?? 'dom-change',
      important: s.important ?? 0,
      stable: { waitMs: 10, quietSig: 800, quietAny: 300, longQuiet: null, netInflight: 0, readyState: 'complete' },
      sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: null },
      shot: { ref: { file: `blobs/shot/${snapshotId}-v.png`, sha256: sha8(snapshotId), size: 10 } },
      struct: { ref: { file: `blobs/struct/${snapshotId}.json`, sha256: sha8(docJson), size: docJson.length }, format: 'struct-v0.1', budgetHit: false, nodes: countNodes(s.tree), frames: 0, landmarks: 0 },
    });
    all.push({ seq: s.seq, ts: s.ts });
    fs.writeFileSync(path.join(structDir, `${snapshotId}.json`), docJson, 'utf8');
  }

  const maxSeq = Math.max(...all.map((r) => r.seq), 1);
  const maxTs = Math.max(...all.map((r) => r.ts), BASE_TS);
  rows.push({
    v: 1, seq: maxSeq + 1, kind: 'meta.seal', ts: maxTs + 5000, recv: maxTs + 5001,
    page: { url: '', title: '' }, reason: 'float-stop', count: rows.length + 1,
  });
  (rows as Array<{ seq: number }>).sort((a, b) => a.seq - b.seq);
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

// ============================================================ 读取产物的断言辅助

function readJson(runDir: string, name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', name), 'utf8')) as Record<string, unknown>;
}

interface DiscoveryEntry {
  kind: string;
  zone: string;
  name: string;
  path: string;
  normPath: string;
  href: string | null;
  pageId: string;
  pagePath: string | null;
  status: 'interacted' | 'discovered-only';
  seenInSnaps: number[];
  interactions: Array<{ seq: number; kind: string; how: string }>;
}

interface CoverageDoc {
  v: number;
  kind: string;
  runId: string;
  generatedAt: number;
  rawCompletedAt: number;
  stats: Record<string, unknown>;
  discovery: DiscoveryEntry[];
  reportView: Record<string, unknown>;
  runs: Array<{ runId: string; role: string; gapFillFor?: string }>;
  gaps: Record<string, unknown>;
  knownBlindSpots: string[];
}

function coverageOf(runDir: string): CoverageDoc {
  return readJson(runDir, 'coverage.json') as unknown as CoverageDoc;
}

function shaFile(p: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

// ============================================================ slice 1：discovery[] 元素级条目 + entries 指针

test('M5 coverage：discovery[] 元素级条目齐全（kind/zone/name/path/href/pageId/status/seenInSnaps/interactions）', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inventory',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            { tag: 'div', path: 'div#content' , kids: [
              { tag: 'a', path: 'div#content>a:nth-of-type(1)', name: '商品一', href: 'https://fixture.local/item/1', kids: [{ t: '商品一' }] },
              { tag: 'button', path: 'div#content>button', name: '加入购物车', kids: [{ t: '加入购物车' }] },
              { tag: 'select', path: 'div#content>select', name: '排序', role: 'combobox' },
              { tag: 'input', path: 'div#content>input', name: '搜索' },
            ] },
          ],
        },
      },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  assert.equal(cov.kind, 'b-archive.coverage');
  assert.equal(cov.v, 1);
  assert.ok(Array.isArray(cov.discovery) && cov.discovery.length === 4, '4 个交互控件全部发现');
  const link = cov.discovery.find((e) => e.path === 'div#content>a:nth-of-type(1)')!;
  assert.equal(link.kind, 'link');
  assert.equal(link.name, '商品一');
  assert.equal(link.href, 'https://fixture.local/item/1');
  assert.equal(link.pageId, 'pg-001');
  assert.equal(link.zone, 'content');
  assert.equal(link.status, 'discovered-only', '无交互 → discovered-only（capability 未观察到不得报 covered）');
  assert.deepEqual(link.seenInSnaps, [2], '证据快照 seq');
  assert.deepEqual(link.interactions, []);
  const btn = cov.discovery.find((e) => e.kind === 'button')!;
  assert.equal(btn.name, '加入购物车');
  const sel = cov.discovery.find((e) => e.kind === 'select')!;
  assert.equal(sel.name, '排序');
  const input = cov.discovery.find((e) => e.kind === 'input')!;
  assert.equal(input.name, '搜索');
  // 指针与统计块（index.json additive）
  const index = readJson(runDir, 'index.json');
  assert.equal((index.entries as Record<string, string>).coverage, 'coverage.json', 'entries.coverage 从占位改为真实指向');
  const sc = (index.summary as Record<string, Record<string, unknown>>).coverage;
  assert.equal(sc.discovered, 4);
  assert.equal(sc.interacted, 0);
  assert.equal(sc.discoveredOnly, 4);
  // B 类条目 evidence 契约（generatedAt 确定性推导口径与其他 B 文档一致：由原始时间线最大时间戳推导）
  assert.equal(cov.generatedAt, cov.rawCompletedAt);
});

// ============================================================ slice 2：run 内键 = (页面身份, 归一路径)，name 不进键；01/07 方言归一对齐

test('M5 coverage：name 不进匹配键——徽标可访问名随状态变化，同一路径跨快照合并为一条', () => {
  // 购物车图标先例（工单 11 实测）：可访问名随徽标计数变化（空 ↔ "1"），键带 name 会对不上
  const cart = (badge: string): TNode => ({
    tag: 'body', path: 'body',
    kids: [{ tag: 'a', path: 'div#header>a.shopping_cart_link', role: 'link', name: badge, kids: [] }],
  });
  const runDir = makeCoverageRun({
    snaps: [
      { seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv', tree: cart('') },
      { seq: 3, ts: BASE_TS + 4000, url: 'https://fixture.local/inv', tree: cart('1') },
    ],
    acts: [
      { seq: 4, ts: BASE_TS + 5000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'a', name: '1', path: 'a.shopping_cart_link < div#header' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  assert.equal(cov.discovery.length, 1, '同 (页面身份, 归一路径) 只建档一条（反向：键带 name 会拆成两条）');
  const e = cov.discovery[0];
  assert.deepEqual(e.seenInSnaps, [2, 3], '两次快照证据都保留');
  assert.equal(e.status, 'interacted', '01 事件流对账后置为 interacted');
  assert.equal(e.interactions.length, 1);
  assert.equal(e.interactions[0].seq, 4);
});

test('M5 coverage：01/07 路径方言归一（反转 → :nth(N) → id 段去 class）后 exact-path 对齐', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/login',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            { tag: 'input', path: 'input#user-name', name: '用户名' },
            { tag: 'button', path: 'input#login-button', name: '登录' },
          ],
        },
      },
    ],
    acts: [
      // 01 方言：子先父后、id 段带 class；归一后与 07 的 input#user-name 全等
      { seq: 3, ts: BASE_TS + 2000, kind: 'input', url: 'https://fixture.local/login', target: { tag: 'input', name: '用户名', path: 'input#user-name.input_error' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const e = cov.discovery.find((x) => x.path === 'input#user-name')!;
  assert.equal(e.status, 'interacted');
  assert.equal(e.interactions[0].how, 'exact-path', '方言归一后 exact-path 命中（反向：不归一则 path 漂移）');
  const untouched = cov.discovery.find((x) => x.path === 'input#login-button')!;
  assert.equal(untouched.status, 'discovered-only');
});

// ============================================================ slice 3：五级对齐链 + 未命中 gaps 原因码

test('M5 五级链② ancestor-path：点在链接内部文字（h3）上，归到包住它的链接（最近交互祖先）', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            { tag: 'a', path: 'a#item_1_title_link', role: 'link', name: '商品标题', kids: [{ tag: 'h3', path: 'a#item_1_title_link>h3' }] },
          ],
        },
      },
    ],
    acts: [
      { seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'h3', path: 'h3 < a#item_1_title_link' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const link = cov.discovery.find((x) => x.path === 'a#item_1_title_link')!;
  assert.equal(link.status, 'interacted', '区域级点击归最近交互祖先');
  assert.equal(link.interactions[0].how, 'ancestor-path');
});

test('M5 五级链③ name 精确：path 漂移时按可访问名命中（页面身份内）', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv',
        tree: {
          tag: 'body', path: 'body',
          kids: [{ tag: 'button', path: 'div#footer>button:nth-of-type(1)', name: '重置应用状态' }],
        },
      },
    ],
    acts: [
      // struct 与 action 的路径完全不同形（漂移），但 name 精确相同
      { seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'button', name: '重置应用状态', path: 'button.reset < div.react-bar' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const btn = cov.discovery.find((x) => x.kind === 'button')!;
  assert.equal(btn.status, 'interacted');
  assert.equal(btn.interactions[0].how, 'name');
});

test('M5 五级链④ 末段 id 感知宽松：两侧末段都带 #id 必须同 id（宁缺勿错配），tag 相同不带 id 才等价', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            { tag: 'a', path: 'div#cart>a:nth-of-type(1)', role: 'link', name: '' },
            { tag: 'a', path: 'div#cart>a:nth-of-type(2)', role: 'link', name: '其他链接' },
          ],
        },
      },
    ],
    acts: [
      // 01 方言 2 段：id 段去 class 后与 07 的 div#cart 对位；末段 a 无 id → tag 相同即等价 → path-relaxed
      { seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'a', path: 'a.shopping_cart_link < div#cart' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const hit = cov.discovery.find((x) => x.path === 'div#cart>a:nth-of-type(1)')!;
  assert.equal(hit.status, 'interacted', '购物车图标先例（工单 11 实测 path-relaxed 匹配形态）');
  assert.equal(hit.interactions[0].how, 'path-relaxed');
  const other = cov.discovery.find((x) => x.path === 'div#cart>a:nth-of-type(2)')!;
  assert.equal(other.status, 'discovered-only', '只命中最长对位的一条（不串到同形兄弟）');
});

test('M5 五级链⑤ 跨页兜底：动作归属的页面里没有该控件时，按 path+name 全局找，how 如实标注 cross-page', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv',
        tree: {
          tag: 'body', path: 'body',
          kids: [{ tag: 'button', path: 'button#menu-button', name: 'Open Menu' }],
        },
      },
      {
        seq: 3, ts: BASE_TS + 3000, url: 'https://fixture.local/settings',
        tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: 'div#settings' }] },
      },
    ],
    acts: [
      // 动作 page.url 归属 /settings（pg-002），但该控件只在 /inv（pg-001）的快照里出现过——
      // 页面身份内 1-4 级全部落空 → 跨页兜底按 path 命中（不丢交互证据、不强行归属到错误页）
      { seq: 4, ts: BASE_TS + 5000, kind: 'click', url: 'https://fixture.local/settings', target: { tag: 'button', name: 'Open Menu', path: 'button#menu-button' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const btn = cov.discovery.find((x) => x.path === 'button#menu-button')!;
  assert.equal(btn.status, 'interacted', '跨页兜底命中（不丢交互证据）');
  assert.equal(btn.interactions[0].how, 'cross-page-path', 'how = ' + btn.interactions[0].how);
});

test('M5 覆盖对齐：匿名链接路径方言不同时用唯一 href 命中并进入已访问视图', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://demoqa.com/',
        tree: {
          tag: 'body', path: 'body',
          kids: [{
            tag: 'a', role: 'link', name: 'Elements',
            path: 'div#root>div:nth-of-type(1)>div:nth-of-type(1)>div:nth-of-type(2)>div:nth-of-type(1)>a:nth-of-type(1)',
            href: 'https://demoqa.com/elements',
          }],
        },
      },
    ],
    acts: [
      {
        seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://demoqa.com/',
        target: {
          tag: 'a', href: 'https://demoqa.com/elements',
          path: 'a:nth-of-type(1) < div.category-cards < div.home-body < div.home-content < div.body-height',
        },
      },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const link = cov.discovery.find((e) => e.name === 'Elements')!;
  assert.equal(link.status, 'interacted', '匿名 action 缺少 name 且 path 不同形时仍应对齐同一链接');
  assert.equal(link.interactions[0].how, 'href-exact');
  const links = cov.reportView.links as { visited: Array<{ names: string[] }>; discoveredNotVisited: Array<{ names: string[] }> };
  assert.ok(links.visited.some((e) => e.names.includes('Elements')), '实际点击的链接进入已访问视图');
  assert.ok(!links.discoveredNotVisited.some((e) => e.names.includes('Elements')), '不得同时出现在未访问视图');
});

test('M5 覆盖对齐：重复目的地 href 不足以猜测被点击的链接', () => {
  const href = 'https://demoqa.com/elements';
  const runDir = makeCoverageRun({
    snaps: [{
      seq: 2, ts: BASE_TS + 1000, url: 'https://demoqa.com/',
      tree: {
        tag: 'body', path: 'body',
        kids: [
          { tag: 'a', role: 'link', name: '主导航 Elements', path: 'a#primary-elements', href },
          { tag: 'a', role: 'link', name: '页脚 Elements', path: 'a#footer-elements', href },
        ],
      },
    }],
    acts: [{
      seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://demoqa.com/',
      target: { tag: 'a', href, path: 'a#unknown-elements' },
    }],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  assert.ok(cov.discovery.every((e) => e.status === 'discovered-only'), '多个 href 候选时不得任意晋级');
  const unmatched = cov.gaps.unmatchedInteractions as Array<{ seq: number }>;
  assert.ok(unmatched.some((e) => e.seq === 3), '歧义交互继续如实进入 gaps');
});

test('M5 gaps：未命中如实进 gaps 并带原因码（快照盲区 / 区域点击），不强行归属', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv',
        tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'button#known', name: '已知按钮' }] },
      },
    ],
    acts: [
      // ① 点了「汉堡菜单项」——任何快照都没拍到过该控件（tag 是交互控件）→ element-not-in-any-snap
      { seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'a', name: 'All Items', path: 'a#inventory_sidebar_link' } },
      // ② 点在表单空白 / 错误提示文字（非交互 tag）→ region-click-no-interactive-ancestor
      { seq: 4, ts: BASE_TS + 3000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'h3', name: '错误提示', path: 'h3.error < div#login_box' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const unmatched = cov.gaps.unmatchedInteractions as Array<{ seq: number; reason: string; target: { tag: string; name: string } }>;
  assert.equal(unmatched.length, 2, '两条未命中都如实留痕（反向：静默丢弃或强行归属即 FAIL）');
  assert.equal(unmatched.find((u) => u.seq === 3)!.reason, 'element-not-in-any-snap', '交互控件未被任何快照拍到 = 快照盲区信号');
  assert.equal(unmatched.find((u) => u.seq === 4)!.reason, 'region-click-no-interactive-ancestor', '区域点击不归属');
  assert.equal((cov.stats.interactedElements as number), 0, '已交互计数不受未命中污染');
});

// ============================================================ slice 4：误报修复三件（Ticket 22 carry-over，V1 必修；各配「会误报的 fixture」）

test('M5 误报修复①：实际点过的控件不得出现在「出现未点击」（与 clicked 自相矛盾 = FAIL）', () => {
  // 会误报的 fixture 形态：点过的按钮 path 与 struct 漂移（旧实现按原始 path 对账会把已点控件
  // 同时列进 appearedNotClicked——Ticket 22 §14-⑪ 实锤形态）
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/app',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            { tag: 'button', path: 'div#toolbar>button:nth-of-type(1)', name: '查 询' },
            { tag: 'button', path: 'div#toolbar>button:nth-of-type(2)', name: '导 出' },
          ],
        },
      },
    ],
    acts: [
      // 「查 询」确实点过（path 漂移 → 走 name 级命中）
      { seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/app', target: { tag: 'button', name: '查 询', path: 'button.query < div.react-toolbar' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const rv = cov.reportView as { buttons: { clicked: Array<{ names: string[] }>; appearedNotClicked: Array<{ names: string[] }> }; unexploredEntries: Record<string, Array<{ names: string[] }>> };
  const clickedNames = rv.buttons.clicked.flatMap((x) => x.names);
  const notClickedNames = rv.buttons.appearedNotClicked.flatMap((x) => x.names);
  assert.ok(clickedNames.includes('查 询'), '点过的按钮在 clicked 里');
  assert.ok(!notClickedNames.includes('查 询'), '点过的按钮不得同时出现在 appearedNotClicked（自相矛盾 = FAIL）');
  assert.deepEqual(notClickedNames, ['导 出'], '没点过的按钮如实留在 appearedNotClicked');
  const unexploredNames = Object.values(rv.unexploredEntries).flatMap((z) => z.flatMap((x) => x.names as string[]));
  assert.ok(!unexploredNames.includes('查 询'), 'unexploredEntries 同样不得列实际点过的控件（Ticket 22 同族误报）');
});

test('M5 误报修复②：dialogsOpened 只引用 dialogOpen 身份组，不误列页面元素', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/app',
        tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'button#page-btn', name: '页面按钮' }] },
      },
      {
        seq: 3, ts: BASE_TS + 3000, url: 'https://fixture.local/app', why: 'dialog-open', important: 1, dialogOpen: 1,
        tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: 'div#modal', role: 'dialog', kids: [{ tag: 'button', path: 'div#modal>button', name: '弹窗按钮' }] }] },
      },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const rv = cov.reportView as { dialogsOpened: Array<{ identity: string; occurrences: number }> };
  assert.ok(Array.isArray(rv.dialogsOpened) && rv.dialogsOpened.length === 1, '只列 dialogOpen 身份组');
  assert.equal(rv.dialogsOpened[0].identity, 'pg-002', '引用 dialogOpen 异态身份组（pg-002）');
  const dlgJson = JSON.stringify(rv.dialogsOpened);
  assert.ok(!dlgJson.includes('页面按钮') && !dlgJson.includes('弹窗按钮'), 'dialogsOpened 不误列页面元素名（Ticket 22 实锤误报形态，反向用例）');
});

test('M5 误报修复③：div 型菜单 / Tab 被识别——menus / links 不再空壳', () => {
  // 会误报的 fixture 形态：左侧菜单是无 link 语义的 div（Ticket 22 靶场实锤：div.menu-item）——
  // 只按 tag/role 分类时 menus 视图恒为空壳
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/app',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            { tag: 'nav', path: 'nav', role: 'navigation', kids: [
              { tag: 'div', path: 'nav>div:nth-of-type(1)', name: '库存管理' },
              { tag: 'div', path: 'nav>div:nth-of-type(2)', name: '关于系统' },
            ] },
            { tag: 'div', path: 'div#tabs', role: 'tablist', kids: [
              { tag: 'div', path: 'div#tabs>div:nth-of-type(1)', name: '概览页签' },
              { tag: 'div', path: 'div#tabs>div:nth-of-type(2)', name: '明细页签' },
            ] },
            { tag: 'a', path: 'a:nth-of-type(1)', name: '普通链接', href: 'https://fixture.local/x' },
          ],
        },
      },
    ],
    acts: [
      // 点了 div 菜单项「库存管理」（01 方言 path；div 无交互语义 → name 级命中）
      { seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/app', target: { tag: 'div', name: '库存管理', path: 'div.menu-item < nav' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const rv = cov.reportView as {
    menus: { visited: Array<{ names: string[] }>; discoveredNotVisited: Array<{ names: string[] }> };
    links: { visited: Array<{ names: string[] }>; discoveredNotVisited: Array<{ names: string[] }> };
  };
  const visitedNames = rv.menus.visited.flatMap((x) => x.names);
  const notVisitedNames = rv.menus.discoveredNotVisited.flatMap((x) => x.names);
  assert.ok(visitedNames.includes('库存管理'), 'div 型菜单项被点过 → menus.visited 非空壳');
  assert.ok(notVisitedNames.includes('关于系统'), 'div 型菜单项未点 → 发现未访问（旧实现 menus 空壳，反向用例）');
  const tabs = cov.discovery.filter((e) => e.kind === 'tab').map((e) => e.name);
  assert.deepEqual(tabs.sort(), ['明细页签', '概览页签'], 'div 型 Tab 识别为 tab kind（tablist 上下文）');
  assert.ok(rv.links.discoveredNotVisited.length === 1 && rv.links.discoveredNotVisited[0].names.includes('普通链接'), 'links 视图非空壳');
  // discovery 元素级条目同步承载 kind 判定
  const menuItem = cov.discovery.find((e) => e.name === '库存管理')!;
  assert.equal(menuItem.kind, 'menuitem');
  assert.equal(menuItem.zone, 'nav', 'nav 上下文的 zone 归类');
});

// ============================================================ slice 5：可见性口径 + 悬浮控件排除 + staleContent

test('M5 可见性：hover/点击展开（menu-open 快照）= 发现非交互；折叠（无快照）不发现', () => {
  const menuBtn = { tag: 'button', path: 'button#menu-button', name: 'Open Menu' };
  const runDir = makeCoverageRun({
    snaps: [
      // 折叠态：菜单项不在结构树（07 display:none 剪枝 / 未展开不落树）
      { seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv', tree: { tag: 'body', path: 'body', kids: [menuBtn] } },
      // menu-open important 快照：展开那一刻菜单项进结构树 = 发现时刻（工单 11 Q4）
      {
        seq: 3, ts: BASE_TS + 3000, url: 'https://fixture.local/inv', why: 'menu-open', important: 1,
        tree: {
          tag: 'body', path: 'body',
          kids: [
            menuBtn,
            { tag: 'nav', path: 'nav', role: 'navigation', kids: [
              { tag: 'a', path: 'nav>a:nth-of-type(1)', name: 'All Items', href: 'https://fixture.local/inventory' },
              { tag: 'a', path: 'nav>a:nth-of-type(2)', name: 'About', href: 'https://fixture.local/about' },
            ] },
          ],
        },
      },
    ],
    acts: [
      { seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'button', name: 'Open Menu', path: 'button#menu-button' } },
      // 菜单项没点：只 hover 展开
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const menuBtnEntry = cov.discovery.find((e) => e.name === 'Open Menu')!;
  assert.equal(menuBtnEntry.status, 'interacted');
  const allItems = cov.discovery.find((e) => e.name === 'All Items')!;
  assert.equal(allItems.status, 'discovered-only', 'hover 展开 = 发现非交互（如实进发现未点击清单）');
  assert.deepEqual(allItems.seenInSnaps, [3], '发现时刻 = menu-open 快照');
  // 折叠不发现的反向：菜单项从未进任何快照时不在发现名单（只出现在 gaps 快照盲区）
  const closed = makeCoverageRun({
    snaps: [{ seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv', tree: { tag: 'body', path: 'body', kids: [menuBtn] } }],
    acts: [{ seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'a', name: 'All Items', path: 'nav>a:nth-of-type(1)' } }],
  });
  runOrganize(closed);
  const closedCov = coverageOf(closed);
  assert.ok(!closedCov.discovery.some((e) => e.name === 'All Items'), '折叠/未展开的控件不发现（无快照无证据，工单 11 Q4）');
  const unmatched = closedCov.gaps.unmatchedInteractions as Array<{ reason: string }>;
  assert.ok(unmatched.some((u) => u.reason === 'element-not-in-any-snap'), '点击留痕如实进 gaps 快照盲区信号');
});

test('M5 staleContent：内容滞后快照不参与发现扫描（防重复计数），并如实计数', () => {
  const runDir = makeCoverageRun({
    snaps: [
      // 内容滞后：struct 内容 URL path（/next）≠ 触发 page.url path（/form）→ M1 staleContent=1
      { seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/form', structUrl: 'https://fixture.local/next', why: 'submit-before', important: 1, tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'button#late', name: '迟到按钮' }] } },
      { seq: 3, ts: BASE_TS + 3000, url: 'https://fixture.local/next', tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'button#late', name: '迟到按钮' }] } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  assert.equal((cov.stats.staleSnapshotsSkipped as number), 1, '滞后快照如实计数');
  // 同一路径控件只由正常的 /next 快照发现一次（滞后快照不参与 → 不会出现两条同路径条目）
  const late = cov.discovery.filter((e) => e.path === 'button#late');
  assert.equal(late.length, 1, '同控件不因滞后快照重复建档');
  assert.deepEqual(late[0].seenInSnaps, [3], '证据只来自正常快照');
});

test('M5 悬浮控件：采集器自身 UI（#ac-float / 结束采集 / 手动保存 / 添加备注）一律排除出发现名单', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/app',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            { tag: 'button', path: 'button#real', name: '业务按钮' },
            { tag: 'div', path: 'div#ac-float', kids: [
              { tag: 'button', path: 'div#ac-float>button:nth-of-type(1)', name: '结束采集' },
              { tag: 'button', path: 'div#ac-float>button:nth-of-type(2)', name: '手动保存' },
              { tag: 'button', path: 'div#ac-float>button:nth-of-type(3)', name: '添加备注' },
            ] },
          ],
        },
      },
    ],
    acts: [
      // 采集器 UI 的点击（如手动保存）不进交互对账、也不进 gaps
      { seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/app', target: { tag: 'button', name: '手动保存', path: 'button.ac-act < div#ac-float' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const names = cov.discovery.map((e) => e.name);
  assert.deepEqual(names, ['业务按钮'], '悬浮控件全部排除（工单 11 Q4：工具 UI 不是平台控件）');
  assert.ok((cov.stats.collectorUiExcluded as number) >= 1, '排除数如实计数');
  assert.equal((cov.gaps.unmatchedInteractions as unknown[]).length, 0, '采集器 UI 的点击不进 gaps（既非发现也非盲区）');
});

// ============================================================ slice 6：reportView 七类齐备 + 引用不重复造 + knownBlindSpots

test('M5 reportView 七类齐备：pagesVisited 引用 pages.json、dialogsOpened 引用身份组、unexploredEntries 按 zone 分区', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            { tag: 'nav', path: 'nav', role: 'navigation', kids: [
              { tag: 'a', path: 'nav>a:nth-of-type(1)', name: '导航链接', href: 'https://fixture.local/nav-target' },
            ] },
            { tag: 'button', path: 'button#content-btn', name: '内容按钮' },
            { tag: 'input', path: 'input#q', name: '搜索框' },
            { tag: 'footer', path: 'footer', kids: [
              { tag: 'a', path: 'footer>a:nth-of-type(1)', name: 'Twitter', href: 'https://twitter.com/x' },
            ] },
          ],
        },
      },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const rv = cov.reportView as Record<string, unknown>;
  // 七类视图键齐备（《开发计划》§9 映射）
  for (const key of ['menus', 'buttons', 'links', 'formControls', 'pagesVisited', 'dialogsOpened', 'unexploredEntries']) {
    assert.ok(key in rv, `reportView 缺七类视图键：${key}`);
  }
  // ⑤ 访问过的页面：直接引用 pages.json（不重复造——与 pages.json 投影逐字一致）
  const pages = readJson(runDir, 'pages.json') as { pages: Array<{ id: string; path: string; category: string; occurrences: number }> };
  assert.deepEqual(rv.pagesVisited, pages.pages.map((p) => ({ id: p.id, path: p.path, category: p.category, occurrences: p.occurrences })));
  // ⑥ 打开过的弹窗：0 也如实空列（本 fixture 无弹窗）
  assert.deepEqual(rv.dialogsOpened, []);
  // ⑦ 未探索业务入口：footer/nav 分区（footer 的 Twitter 落 footer 区）
  const ue = rv.unexploredEntries as { footer: Array<{ names: string[] }>; nav: Array<{ names: string[] }>; content: Array<{ names: string[] }> };
  assert.ok(ue.footer.some((x) => x.names.includes('Twitter')), 'footer 区未探索入口');
  assert.ok(ue.nav.some((x) => x.names.includes('导航链接')), 'nav 区未探索入口');
  // 单 run 会话链：runs[] = [{runId, role:'base'}]
  assert.equal(cov.runs.length, 1);
  assert.equal(cov.runs[0].role, 'base');
  assert.equal(cov.runs[0].runId, cov.runId);
});

test('M5 knownBlindSpots：非空且明确声明「DOM 里不存在的功能发现不了」（不假装穷尽）', () => {
  const runDir = makeCoverageRun({
    snaps: [{ seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/app', tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'button#b', name: 'B' }] } }],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  assert.ok(Array.isArray(cov.knownBlindSpots) && cov.knownBlindSpots.length > 0, 'knownBlindSpots 非空');
  assert.ok(
    cov.knownBlindSpots.some((s) => s.includes('DOM 里不存在的功能发现不了')),
    '必须明确声明 DOM 缺席的功能发现不了（工单 11 Q4）',
  );
  // 09 覆盖骨架 gaps 四键 additive 保留
  for (const key of ['resultUnobserved', 'greyZonePairs', 'unattributedEndpoints', 'unclassifiedPages']) {
    assert.ok(key in cov.gaps, `gaps 缺 09 骨架键：${key}`);
  }
});

// ============================================================ slice 7：脱敏过 coverage（票 10 规则）+ vocabulary + 确定性

test('M5 脱敏：含秘密形态 name 的 discovery 条目在 coverage.json 中被脱敏（positive+negative）', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/app',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            // 秘密形态 name（VR08 值形态规则：token=… → sha256 指纹）——控件可访问名是文本，按票 10 全量过脱敏
            { tag: 'button', path: 'button#leak', name: 'token=SECRET-TOKEN-VALUE-777' },
            { tag: 'button', path: 'button#plain', name: '普通查询按钮' },
          ],
        },
      },
    ],
  });
  runOrganize(runDir);
  const covText = fs.readFileSync(path.join(runDir, 'analysis', 'coverage.json'), 'utf8');
  // positive：秘密形态原值不得出现在 B 类 coverage.json
  assert.ok(!covText.includes('SECRET-TOKEN-VALUE-777'), '秘密形态 name 原值泄漏进 coverage.json = FAIL');
  assert.ok(covText.includes('sha256:'), '秘密形态 name 被四档动作之一（hash）处理');
  // negative：普通业务 name 原样保留（不过度脱敏）
  assert.ok(covText.includes('普通查询按钮'), '普通业务 name 不被误伤（negative 对照）');
  // 脱敏日志三方对应：coverage.json 的命中进了 log（medium=struct 通道值形态兜底）
  const log = readJson(runDir, 'redaction/log.json') as { entries: Array<{ medium: string; where: string; valueFp: string }> };
  const covHits = log.entries.filter((e) => e.where.startsWith('coverage.json#'));
  assert.ok(covHits.length >= 1, 'coverage.json 的脱敏命中进台账（where 指针可回查）');
  assert.ok(covHits.every((e) => e.medium === 'struct'), '控件 name 走 struct 通道值形态兜底');
});

test('M5 vocabulary：index.json 增补覆盖报告释义键（B 类字段释义自包含）', () => {
  const runDir = makeCoverageRun({
    snaps: [{ seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/app', tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'button#b', name: 'B' }] } }],
  });
  runOrganize(runDir);
  const index = readJson(runDir, 'index.json');
  const vocab = index.vocabulary as Record<string, string>;
  for (const key of ['discovery', 'reportView（七类视图）', 'runs（会话链）', '01-07 路径归一', '五级对齐链', 'gaps（覆盖缺口）', 'knownBlindSpots', 'unexploredEntries（未探索入口）', '补漏合并（报告视图层）']) {
    assert.ok(vocab[key], `vocabulary 缺票 17 释义键：${key}`);
  }
});

test('M5 确定性：同一 raw 反复整理 coverage.json 字节一致；raw 全目录只读', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/app',
        tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'button#b', name: 'B' }, { tag: 'a', path: 'a:nth-of-type(1)', name: 'L', href: 'https://fixture.local/l' }] },
      },
    ],
    acts: [{ seq: 3, ts: BASE_TS + 2000, kind: 'click', target: { tag: 'button', name: 'B', path: 'button#b' } }],
  });
  const rawBefore = shaFile(path.join(runDir, 'raw', 'timeline.ndjson'));
  runOrganize(runDir);
  const first = shaFile(path.join(runDir, 'analysis', 'coverage.json'));
  runOrganize(runDir);
  assert.equal(shaFile(path.join(runDir, 'analysis', 'coverage.json')), first, 'coverage.json 两轮整理字节一致（幂等）');
  assert.equal(shaFile(path.join(runDir, 'raw', 'timeline.ndjson')), rawBefore, 'organize 只读 raw');
});

// ============================================================ 审查补锁（独立审查 M7/M8/M9 测试真空，2026-09-14）
// 三处「实现正确但无回归锁」的语义，各自反向锁定：换级序 / 去 nth 归一 / 去页面归属守卫都必须 FAIL。

test('M5 审查锁 M7：name 候选与宽松候选并存时按工单 11 Answer 权威级序命中 name（不得提前到宽松）', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            { tag: 'div', path: 'div#wrap', kids: [{ tag: 'div', path: 'div#wrap>div#content', kids: [
              // A：name 精确候选（第 3 级）——tag 与动作 path 末段不同，宽松级不可能命中
              { tag: 'a', path: 'div#wrap>div#content>a:nth(5)', role: 'link', name: '保存', href: 'https://fixture.local/save' },
              // B：末段宽松候选（第 4 级）——同 tag 无 id，与动作 path 宽松等价
              { tag: 'button', path: 'div#wrap>div#content>button:nth(3)', name: '删除' },
            ] }] },
          ],
        },
      },
    ],
    acts: [
      // path 不与任何条目 exact/ancestor 对位；name 恰命中 A；宽松恰命中 B——两级候选并存
      { seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'button', name: '保存', path: 'div#wrap>div#content>button:nth(9)' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const a = cov.discovery.find((x) => x.name === '保存')!;
  const b = cov.discovery.find((x) => x.name === '删除')!;
  assert.equal(a.status, 'interacted', '权威级序：name 层（第 3 级）先于宽松层命中 A');
  assert.equal(a.interactions[0].how, 'name', 'how = ' + a.interactions[0].how + '（若宽松提前到 name 之前，此处会变 path-relaxed）');
  assert.equal(b.status, 'discovered-only', '宽松候选 B 不得因级序错乱抢先吃掉交互');
});

test('M5 审查锁 M8：:nth-of-type(N)→:nth(N) 归一半区——跨写法 exact-path 命中，同写法不同数字不得 exact', () => {
  const runDir = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/inv',
        tree: {
          tag: 'body', path: 'body',
          kids: [
            // 07 侧用裸 :nth —— 与 01 侧 :nth-of-type 跨写法对位
            { tag: 'button', path: 'div#content>button:nth(2)', name: '正向锁' },
            // 07 侧用 :nth-of-type —— 与 01 侧裸 :nth 跨写法对位（对称方向）
            { tag: 'button', path: 'div#content>button:nth-of-type(7)', name: '反向锁' },
            // 同写法不同数字：不得 exact 命中（宽松级容忍是另一层的既有语义）；独立 wrapper 隔离其余条目
            { tag: 'button', path: 'div#side>button:nth(4)', name: '数字漂移' },
          ],
        },
      },
    ],
    acts: [
      { seq: 3, ts: BASE_TS + 2000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'button', path: 'div#content>button:nth-of-type(2)' } },
      { seq: 4, ts: BASE_TS + 3000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'button', path: 'div#content>button:nth(7)' } },
      { seq: 5, ts: BASE_TS + 4000, kind: 'click', url: 'https://fixture.local/inv', target: { tag: 'button', path: 'div#side>button:nth(6)' } },
    ],
  });
  runOrganize(runDir);
  const cov = coverageOf(runDir);
  const fwd = cov.discovery.find((x) => x.name === '正向锁')!;
  assert.equal(fwd.interactions[0]?.how, 'exact-path', '01 侧 :nth-of-type(2) 与 07 侧 :nth(2) 归一后必须 exact（去归一则会降级 path-relaxed）');
  const rev = cov.discovery.find((x) => x.name === '反向锁')!;
  assert.equal(rev.interactions[0]?.how, 'exact-path', '对称方向：07 侧 :nth-of-type(7) 与 01 侧 :nth(7) 同样必须 exact');
  const drift = cov.discovery.find((x) => x.name === '数字漂移')!;
  assert.equal(drift.interactions[0]?.how, 'path-relaxed', '同写法 nth 数字不同（4 vs 6）不得 exact——归一不得退化为无脑相等；宽容命中属第 4 级既有语义');
});

test('M5 审查锁 M9：交互行页面归属——ts 守卫（不认领晚于动作的快照）+ page.url 同页优先', () => {
  // (a) ts 倒挂：seq 前置但 ts 晚于动作的快照（/beta）不得认领；动作落回 /alpha 组（G1）
  const runA = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 2000, url: 'https://fixture.local/alpha',
        tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: 'div#alpha', kids: [
          { tag: 'button', path: 'div#alpha>button:nth(1)', name: '目标甲' },
        ] }] },
      },
      {
        seq: 3, ts: BASE_TS + 5000, url: 'https://fixture.local/beta', // ts 晚于动作（BASE_TS+3000）：守卫必须跳过
        tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: 'div#beta', kids: [
          { tag: 'button', path: 'div#beta>button:nth(1)', name: '目标乙' },
        ] }] },
      },
    ],
    acts: [
      // 动作 url=/gamma 不与任何快照同页 → 走 fallback；守卫在位 → 唯一合法前置 = /alpha（G1）→ 页内 name 命中
      { seq: 4, ts: BASE_TS + 3000, kind: 'click', url: 'https://fixture.local/gamma', target: { tag: 'button', name: '目标甲', path: 'button#jia' } },
    ],
  });
  runOrganize(runA);
  const covA = coverageOf(runA);
  const jia = covA.discovery.find((x) => x.name === '目标甲')!;
  assert.equal(jia.interactions[0]?.how, 'name', '守卫在位：归属 G1 后页内 name 命中（去守卫则倒挂快照抢走归属，降级 cross-page-name）');
  const yi = covA.discovery.find((x) => x.name === '目标乙')!;
  assert.equal(yi.status, 'discovered-only');

  // (b) page.url 同页优先：动作落同 url 的较早快照（G1），而非 seq 更近的他页快照（G2）
  const runB = makeCoverageRun({
    snaps: [
      {
        seq: 2, ts: BASE_TS + 1000, url: 'https://fixture.local/same',
        tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: 'div#same', kids: [
          { tag: 'button', path: 'div#same>button:nth(1)', name: '同页按钮' },
        ] }] },
      },
      {
        seq: 3, ts: BASE_TS + 2000, url: 'https://fixture.local/other', // seq 更近但异页
        tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: 'div#other', kids: [
          { tag: 'button', path: 'div#other>button:nth(1)', name: '他页按钮' },
        ] }] },
      },
    ],
    acts: [
      { seq: 4, ts: BASE_TS + 3000, kind: 'click', url: 'https://fixture.local/same', target: { tag: 'button', name: '同页按钮', path: 'button#same' } },
    ],
  });
  runOrganize(runB);
  const covB = coverageOf(runB);
  const same = covB.discovery.find((x) => x.name === '同页按钮')!;
  assert.equal(same.interactions[0]?.how, 'name', '同页优先：信封 page.url 命中 G1 后页内 name 命中（去优先级则归属漂到 G2，降级 cross-page-name）');
  const other = covB.discovery.find((x) => x.name === '他页按钮')!;
  assert.equal(other.status, 'discovered-only');
});
