#!/usr/bin/env node
/**
 * throwaway 演示脚本（工单 11，plan-only 纪律：非 V1 框架代码）
 *
 * extract-coverage.js <runDir> [--analysis <analysisDir>] [--out <file>]
 *
 * 从一个 run 的 raw/（timeline.ndjson + blobs/struct/*.json）提取：
 *   D 已发现集 —— kept 快照 struct（07 语义树）中的交互控件节点
 *   I 已交互集 —— timeline 操作事件流（click/change/submit/input）
 * 并做 D×I 对齐，产出「覆盖报告草案」JSON（coverage-draft）。
 *
 * 口径要点（对应 grilling 拍板点，均为草案实现，可按拍板结果调整）：
 *   - 发现判定：交互控件 = tag∈{a,button,select,input,textarea} 或 role∈{link,button,menuitem,tab,combobox,checkbox,radio,textbox,option}
 *   - 浮动采集控件按名字/路径排除（collector-ui）
 *   - 元素键 = pageId + normPath（页内）；跨 run 合并用 pagePath + normPath + normName（merge-runs.js）
 *   - 交互对齐：精确 path > 祖先 path 前缀（区域级点击归属）> 跨页 path+name 回退
 *   - 页面归属：交互行取「最近一条前置 snap.mark」所属身份组（09 snapshots.json）
 */
'use strict';
const fs = require('fs');
const path = require('path');

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : def;
}

const runDir = process.argv[2];
if (!runDir) { console.error('usage: extract-coverage.js <runDir> [--analysis dir] [--out file]'); process.exit(1); }
const analysisDir = arg('--analysis', null);
const outFile = arg('--out', null);

// ---------- 载入 ----------
const timeline = fs.readFileSync(path.join(runDir, 'raw/timeline.ndjson'), 'utf8')
  .trim().split('\n').map(l => JSON.parse(l));
const runId = JSON.parse(fs.readFileSync(path.join(runDir, 'raw/timeline.ndjson'), 'utf8').trim().split('\n')[0]).runId
  || path.basename(runDir);

// snap.mark 行 → 快照注册
const snapRows = timeline.filter(r => r.kind === 'snap.mark');
const seq2snap = new Map(snapRows.map(r => [r.seq, r]));

// 页面身份映射（09 analysis/snapshots.json：groups[].members[].seq → group id）
const seq2page = new Map();
let pagePathById = new Map();
let groupsCache = [];
if (analysisDir) {
  const snapAnalysis = JSON.parse(fs.readFileSync(path.join(analysisDir, 'snapshots.json'), 'utf8'));
  groupsCache = snapAnalysis.groups;
  for (const g of snapAnalysis.groups) for (const m of g.members) seq2page.set(m.seq, g.id);
  try {
    const pages = JSON.parse(fs.readFileSync(path.join(analysisDir, 'pages.json'), 'utf8'));
    pagePathById = new Map(pages.pages.map(p => [p.id, p.path]));
  } catch (e) { /* pages.json 缺失则退化为 seq2page only */ }
}

// ---------- 发现集提取（struct 扫描） ----------
const COLLECTOR_NAME_RE = /采集控件|手动保存|结束采集|添加备注/; // 浮动控件排除（V1 应按控件构造特征识别）
const INTERACTIVE_TAGS = new Set(['a', 'button', 'select', 'input', 'textarea']);
const INTERACTIVE_ROLES = new Set(['link', 'button', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'combobox', 'checkbox', 'radio', 'textbox', 'option', 'switch', 'treeitem']);

function zoneOf(nodePath) {
  const p = nodePath.toLowerCase();
  if (p.includes('>footer') || p.startsWith('footer')) return 'footer';
  if (p.includes('>nav') || p.startsWith('nav') || p.includes('menu_wrapper') || p.includes('sidebar')) return 'nav';
  return 'content';
}
function kindOf(node) {
  const role = node.role || '';
  if (role === 'menuitem' || role === 'menuitemcheckbox' || role === 'menuitemradio') return 'menuitem';
  if (role === 'tab') return 'tab';
  if (node.tag === 'select' || role === 'combobox') return 'select';
  if (node.tag === 'textarea' || (node.tag === 'input' && !['submit', 'button', 'checkbox', 'radio'].includes((node.type || '').toLowerCase()))) return 'input';
  if (node.tag === 'button' || role === 'button' || (node.tag === 'input' && ['submit', 'button'].includes((node.type || '').toLowerCase()))) return 'button';
  if (node.tag === 'a' || role === 'link') return 'link';
  return 'other';
}
function textOf(node) {
  if (node.name) return node.name;
  const ts = (node.kids || []).filter(k => k.t !== undefined).map(k => k.t).join(' ').trim();
  return ts || '';
}
function normPath(p) {
  // 归一（草案口径）——01 与 07 的路径方言差拉平：
  // ① 方向：01 action.target.path 是「子先父后」用 ' < ' 分隔（a < div#x），
  //    07 struct.path 是「父先子后」用 '>' 分隔（div#x>a）→ 先反转统一；
  // ② nth 写法 :nth-of-type(N) → :nth(N)；
  // ③ id 锚点段去 class 后缀（input#login-button.submit-button → input#login-button）。
  let s = (p || '').trim();
  if (s.includes(' < ')) s = s.split(' < ').reverse().join('>');
  return s
    .replace(/:nth-of-type\((\d+)\)/g, ':nth($1)')
    .replace(/([a-z][a-z0-9-]*)#([^.#>]+)(\.[^>#]+)?/gi, '$1#$2');
}
function normName(s) { return (s || '').replace(/\s+/g, ' ').trim(); }
// 01/07 定位方言差的宽松对齐：段数相同、非末段全等、末段 id 感知等价——
// 两侧末段都带 #id → id 必须相同；都不带 id（tag / tag:nth）→ tag 相同即可；一侧带 id 一侧不带 → 不等价（宁缺勿错配）。
function relaxedEq(a, b) {
  const A = a.split('>'), B = b.split('>');
  if (A.length !== B.length) return false;
  for (let i = 0; i < A.length - 1; i++) if (A[i] !== B[i]) return false;
  const seg = s => ({ tag: (s.match(/^[a-z][a-z0-9-]*/i) || [''])[0].toLowerCase(), id: (s.match(/#([^.#>]+)/) || [])[1] || null });
  const x = seg(A[A.length - 1]), y = seg(B[B.length - 1]);
  if (!x.tag || x.tag !== y.tag) return false;
  if (x.id && y.id) return x.id === y.id;
  return !x.id && !y.id;
}

function walkDiscovered(node, entries, snapSeq, pageId, dialogOpen) {
  if (node.tag) {
    const isInteractive = INTERACTIVE_TAGS.has(node.tag) || (node.role && INTERACTIVE_ROLES.has(node.role));
    if (isInteractive) {
      const name = normName(textOf(node));
      const p = node.path || '';
      const collectorUi = COLLECTOR_NAME_RE.test(name) || COLLECTOR_NAME_RE.test(p);
      if (!collectorUi) {
        const key = (pageId || 'pg?') + '|' + normPath(p);
        let e = entries.get(key);
        if (!e) {
          e = {
            key, pageId, pagePath: pagePathById.get(pageId) || null, dialogOpen,
            kind: kindOf(node), zone: zoneOf(p),
            name, path: p, normPath: normPath(p), href: node.href || null, ref: node.ref,
            firstSeenSnap: snapSeq, seenInSnaps: [snapSeq],
          };
          entries.set(key, e);
        } else {
          if (!e.seenInSnaps.includes(snapSeq)) e.seenInSnaps.push(snapSeq);
          if (!e.name && name) e.name = name; // 后见快照可能补出可访问名
        }
      }
    }
  }
  (node.kids || []).forEach(k => walkDiscovered(k, entries, snapSeq, pageId, dialogOpen));
}

const entries = new Map();
const skippedStale = [];
for (const r of snapRows) {
  if (!r.struct || !r.struct.file) continue;
  const structPath = path.join(runDir, r.struct.file);
  if (!fs.existsSync(structPath)) continue;
  const member = analysisDir ? (() => {
    // 09 snapshots.json 成员级 staleContent 注记：内容采集滞后（06 S3），元素归属下一状态，
    // 该状态会由后续快照正确采集——为防发现集重复计数，滞后快照不参与发现扫描。
    for (const g of groupsCache) { const m = g.members.find(m => m.seq === r.seq); if (m) return m; }
    return null;
  })() : null;
  if (member && member.staleContent) { skippedStale.push(r.snapshotId || r.seq); continue; }
  const s = JSON.parse(fs.readFileSync(structPath, 'utf8'));
  const pageId = seq2page.get(r.seq) || null;
  walkDiscovered(s.tree, entries, r.seq, pageId, !!s.dialogOpen);
  // 跨域 frames[] 同样扫描（07 frames 语义）
  (s.frames || []).forEach(fr => { if (fr.tree) walkDiscovered(fr.tree, entries, r.seq, pageId, !!s.dialogOpen); });
}

// ---------- 交互集提取与对齐 ----------
const ELEMENT_KINDS = new Set(['click', 'change', 'submit', 'input']);
function actionPageId(row) {
  // 最近一条前置 snap.mark 的身份组（seq 全序，O(n) 从后扫）
  for (let i = timeline.length - 1; i >= 0; i--) {
    const t = timeline[i];
    if (t.seq < row.seq && t.kind === 'snap.mark') return seq2page.get(t.seq) || null;
  }
  return null;
}
function findMatch(row, pageId) {
  const t = row.target || {};
  const cPath = normPath(t.path || '');
  const cName = normName(t.name || '');
  const tryEntry = (e, how) => ({ key: e.key, how });
  // 1) 精确 path
  for (const e of entries.values()) if (e.pageId === pageId && cPath && e.normPath === cPath) return tryEntry(e, 'exact-path');
  // 2) 祖先前缀（区域级点击：点在交互元素内部，如 h3 在 a 里）
  if (cPath) {
    let best = null;
    for (const e of entries.values()) {
      if (e.pageId !== pageId || !e.normPath) continue;
      if (cPath.startsWith(e.normPath + '>') && (!best || e.normPath.length > best.e.normPath.length)) best = { e };
    }
    if (best) return tryEntry(best.e, 'ancestor-path');
  }
  // 2.5) 末段宽松对齐（01/07 方言差回退：a.shopping_cart_link vs a:nth(1)）
  if (cPath) {
    let best = null;
    for (const e of entries.values()) {
      if (e.pageId !== pageId || !e.normPath) continue;
      if (relaxedEq(e.normPath, cPath) && (!best || e.normPath.length > best.e.normPath.length)) best = { e };
    }
    if (best) return tryEntry(best.e, 'path-relaxed');
  }
  // 3) name 精确（path 漂移时）
  if (cName) for (const e of entries.values()) if (e.pageId === pageId && e.name && e.name === cName) return tryEntry(e, 'name');
  // 4) 跨页回退（页归属滞后/快照缺位时按 path+name 全局找）
  for (const e of entries.values()) if (cPath && e.normPath === cPath) return tryEntry(e, 'cross-page-path');
  if (cName) for (const e of entries.values()) if (e.name && e.name === cName) return tryEntry(e, 'cross-page-name');
  return null;
}
const NON_ELEMENT_TAGS = new Set(['form', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'ul', 'label', 'td', 'tr', 'section', 'body']);

const interactions = [];
const byKey = new Map(); // key -> [interaction]
for (const row of timeline) {
  if (!ELEMENT_KINDS.has(row.kind)) continue;
  const t = row.target || {};
  const hasTargetPath = !!(t.path || '').trim();
  if (row.kind === 'submit' && !hasTargetPath) {
    // 页面级信号（表单提交事件无元素指向），不参与元素级对齐，单独计数
    interactions.push({ seq: row.seq, kind: row.kind, target: t, pageId: actionPageId(row), matched: null, pageLevel: true, excluded: null });
    continue;
  }
  const isCollector = COLLECTOR_NAME_RE.test(t.name || '') || COLLECTOR_NAME_RE.test(t.path || '');
  if (isCollector) { interactions.push({ seq: row.seq, kind: row.kind, target: t, pageId: null, matched: null, excluded: 'collector-ui' }); continue; }
  const pageId = actionPageId(row);
  const m = findMatch(row, pageId);
  const rec = { seq: row.seq, kind: row.kind, target: t, pageId, matched: m, excluded: null };
  if (m && byKey.has(m.key)) byKey.get(m.key).push(rec);
  else if (m) byKey.set(m.key, [rec]);
  interactions.push(rec);
}

// ---------- 状态判定与统计 ----------
const discovery = [...entries.values()].map(e => {
  const hits = byKey.get(e.key) || [];
  return { ...e, status: hits.length ? 'interacted' : 'discovered-only', interactions: hits.map(h => ({ seq: h.seq, kind: h.kind, how: h.matched ? h.matched.how : null })) };
});
const unmatched = interactions.filter(i => !i.excluded && !i.pageLevel && !i.matched).map(i => ({
  seq: i.seq, kind: i.kind, pageId: i.pageId,
  target: { tag: i.target.tag, name: i.target.name || '', path: i.target.path || '' },
  reason: i.pageId && entries.size ? (NON_ELEMENT_TAGS.has((i.target.tag || '').toLowerCase()) ? 'region-click-no-interactive-ancestor' : 'element-not-in-any-snap') : 'no-snapshot-before-action',
}));

const stat = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
const draft = {
  v: 1,
  kind: 'coverage-draft',
  generator: 'prototypes/11-coverage-model/src/extract-coverage.js (throwaway, 工单 11 演示)',
  runId,
  stats: {
    discovered: discovery.length,
    interactedElements: discovery.filter(e => e.status === 'interacted').length,
    discoveredOnly: discovery.filter(e => e.status === 'discovered-only').length,
    interactionRows: interactions.filter(i => !i.excluded && !i.pageLevel).length,
    pageLevelSubmits: interactions.filter(i => i.pageLevel).length,
    matchedInteractions: interactions.filter(i => i.matched).length,
    unmatchedInteractions: unmatched.length,
    collectorUiExcluded: interactions.filter(i => i.excluded === 'collector-ui').length,
    byKindDiscovered: stat(discovery, e => e.kind),
    byKindDiscoveredOnly: stat(discovery.filter(e => e.status === 'discovered-only'), e => e.kind),
    byPage: stat(discovery, e => e.pageId || 'pg?'),
  },
  discovery,
  interactions: interactions.map(i => ({ seq: i.seq, kind: i.kind, pageId: i.pageId, target: { tag: i.target.tag, name: i.target.name || '', path: i.target.path || '' }, matched: i.matched, excluded: i.excluded })),
  unmatched,
};

// 七类清单视图（§9 映射草案；「页面」「弹窗」直接引用 09 既有清单）
const pagesVisited = analysisDir ? (() => {
  try { return JSON.parse(fs.readFileSync(path.join(analysisDir, 'pages.json'), 'utf8')).pages.map(p => ({ id: p.id, path: p.path, category: p.category, occurrences: p.occurrences })); }
  catch (e) { return null; }
})() : null;
const reportView = {
  menus: {
    visited: discovery.filter(e => e.kind === 'menuitem' && e.status === 'interacted').map(e => e.name || e.path),
    discoveredNotVisited: discovery.filter(e => e.kind === 'menuitem' && e.status === 'discovered-only').map(e => e.name || e.path),
  },
  buttons: {
    clicked: discovery.filter(e => e.kind === 'button' && e.status === 'interacted').map(e => e.name || e.path),
    appearedNotClicked: discovery.filter(e => e.kind === 'button' && e.status === 'discovered-only').map(e => e.name || e.path),
  },
  links: {
    visited: discovery.filter(e => e.kind === 'link' && e.status === 'interacted').map(e => ({ zone: e.zone, name: e.name || e.path })),
    discoveredNotVisited: discovery.filter(e => e.kind === 'link' && e.status === 'discovered-only').map(e => ({ zone: e.zone, name: e.name || e.path })),
  },
  formControls: {
    used: discovery.filter(e => (e.kind === 'input' || e.kind === 'select') && e.status === 'interacted').map(e => e.name || e.path),
    appearedNotUsed: discovery.filter(e => (e.kind === 'input' || e.kind === 'select') && e.status === 'discovered-only').map(e => e.name || e.path),
  },
  pagesVisited: pagesVisited ? pagesVisited.map(p => ({ id: p.id, path: p.path, category: p.category })) : '需要 09 analysis（pages.json）',
  dialogsOpened: '引用 09：dialogOpen 异态身份组（本样例 0）',
  unexploredEntries: discovery.filter(e => e.status === 'discovered-only' && (e.kind === 'menuitem' || (e.kind === 'link' && e.href) || e.kind === 'button')).map(e => ({ kind: e.kind, zone: e.zone, name: e.name || '(未命名 ' + e.kind + ')', path: e.path, pageId: e.pageId })),
};

const result = { ...draft, reportView };
if (outFile) { fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, JSON.stringify(result, null, 1)); console.log('written:', outFile); }

// ---------- 控制台摘要 ----------
console.log('== stats =='); console.log(JSON.stringify(result.stats, null, 1));
console.log('== 七类清单视图 =='); console.log(JSON.stringify(reportView, null, 1));
console.log('== unmatched（交互未对齐）==');
unmatched.forEach(u => console.log(` #${u.seq} ${u.kind} ${u.target.tag}#${u.target.name} [${u.reason}]`));
console.log('== interacted 明细 ==');
discovery.filter(e => e.status === 'interacted').forEach(e => console.log(` [${e.kind}/${e.zone}] "${e.name || '(未命名)'}" page=${e.pageId} via=${e.interactions.map(i => '#' + i.seq + '(' + i.how + ')').join(',')} snaps=${e.seenInSnaps.join(',')}`));
