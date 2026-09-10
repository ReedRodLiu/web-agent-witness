/**
 * coverage-extract.js — 工单22 接线层：把工单 11 定案的 coverage 扩展（discovery[] / reportView 七类 / runs[]）
 * 接进 09 organize 输出。
 *
 * ── 来源与纪律 ────────────────────────────────────────────────────────
 * 本文件**抽自** `.scratch/v1-roadmap/prototypes/11-coverage-model/src/extract-coverage.js`
 * （工单 11 定案的可 `require` 纯函数化封装，只读复用其逻辑，**不修改 11 原文件**）。
 * 11 原文件是脚本（顶层直接执行 + console.log，无 module.exports，使用顶层 draft/result 变量），
 * 无法在 22 管线里 require；故在 22 侧新增本薄封装，逐字移植其发现集/交互集/对齐/七类视图逻辑，
 * 包成 `extractCoverage(runDir, analysisDir)`。口径与 11 完全一致（路径归一、对齐五级、浮动控件排除）。
 *
 * 用途（R5/F2）：`organize-cli.js` 在 09 `runPipeline` + `writeDocs` 之后调用本模块，把
 * `discovery` / `reportView` / `runs` **additive** 合并进 `analysis/coverage.json`，
 * 不动 09 冻结的 `stats` / `gaps` / `knownBlindSpots`。兑现 schema §4 工单 11 追记与验收清单 §14-⑪/§2.11。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const COLLECTOR_NAME_RE = /采集控件|手动保存|结束采集|添加备注/; // 浮动采集控件排除（采集器自身 UI）
const INTERACTIVE_TAGS = new Set(['a', 'button', 'select', 'input', 'textarea']);
const INTERACTIVE_ROLES = new Set(['link', 'button', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'combobox', 'checkbox', 'radio', 'textbox', 'option', 'switch', 'treeitem']);
const ELEMENT_KINDS = new Set(['click', 'change', 'submit', 'input']);
const NON_ELEMENT_TAGS = new Set(['form', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'ul', 'label', 'td', 'tr', 'section', 'body']);

function zoneOf(nodePath) {
  const p = (nodePath || '').toLowerCase();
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
  const ts = (node.kids || []).filter((k) => k.t !== undefined).map((k) => k.t).join(' ').trim();
  return ts || '';
}
// 归一（11 定案口径）——01「子先父后、' < ' 分隔」与 07「父先子后、'>' 分隔」方言拉平
function normPath(p) {
  let s = (p || '').trim();
  if (s.includes(' < ')) s = s.split(' < ').reverse().join('>');
  return s
    .replace(/:nth-of-type\((\d+)\)/g, ':nth($1)')
    .replace(/([a-z][a-z0-9-]*)#([^.#>]+)(\.[^>#]+)?/gi, '$1#$2');
}
function normName(s) { return (s || '').replace(/\s+/g, ' ').trim(); }
function relaxedEq(a, b) {
  const A = a.split('>'), B = b.split('>');
  if (A.length !== B.length) return false;
  for (let i = 0; i < A.length - 1; i++) if (A[i] !== B[i]) return false;
  const seg = (s) => ({ tag: (s.match(/^[a-z][a-z0-9-]*/i) || [''])[0].toLowerCase(), id: (s.match(/#([^.#>]+)/) || [])[1] || null });
  const x = seg(A[A.length - 1]), y = seg(B[B.length - 1]);
  if (!x.tag || x.tag !== y.tag) return false;
  if (x.id && y.id) return x.id === y.id;
  return !x.id && !y.id;
}

function walkDiscovered(node, entries, snapSeq, pageId, dialogOpen, pagePathById) {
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
          if (!e.name && name) e.name = name;
        }
      }
    }
  }
  (node.kids || []).forEach((k) => walkDiscovered(k, entries, snapSeq, pageId, dialogOpen, pagePathById));
}

/**
 * 从 run 的 raw + 09 analysis 提取覆盖扩展。
 * @param {string} runDir run 根目录（读 raw/timeline.ndjson + blobs/struct）
 * @param {string} analysisDir 09 analysis 目录（读 snapshots.json / pages.json；缺则退化）
 * @returns {discovery, reportView, interactions, unmatched, stats} 确定性结果（无墙上时钟）
 */
function extractCoverage(runDir, analysisDir) {
  const timeline = fs.readFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), 'utf8')
    .split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  const runId = path.basename(runDir);

  const snapRows = timeline.filter((r) => r.kind === 'snap.mark');

  const seq2page = new Map();
  let pagePathById = new Map();
  let groupsCache = [];
  if (analysisDir) {
    try {
      const snapAnalysis = JSON.parse(fs.readFileSync(path.join(analysisDir, 'snapshots.json'), 'utf8'));
      groupsCache = snapAnalysis.groups || [];
      for (const g of groupsCache) for (const m of g.members || []) seq2page.set(m.seq, g.id);
    } catch (e) { /* snapshots.json 缺失则退化为无身份 */ }
    try {
      const pages = JSON.parse(fs.readFileSync(path.join(analysisDir, 'pages.json'), 'utf8'));
      pagePathById = new Map((pages.pages || []).map((p) => [p.id, p.path]));
    } catch (e) { /* pages.json 缺失 */ }
  }

  // ---------- 发现集提取（struct 扫描） ----------
  const entries = new Map();
  for (const r of snapRows) {
    if (!r.struct || !r.struct.file) continue;
    const structPath = path.join(runDir, r.struct.file);
    if (!fs.existsSync(structPath)) continue;
    let member = null;
    if (analysisDir) {
      for (const g of groupsCache) { const m = (g.members || []).find((x) => x.seq === r.seq); if (m) { member = m; break; } }
    }
    if (member && member.staleContent) continue;   // 滞后快照不参与发现扫描（11 口径）
    const s = JSON.parse(fs.readFileSync(structPath, 'utf8'));
    const pageId = seq2page.get(r.seq) || null;
    walkDiscovered(s.tree, entries, r.seq, pageId, !!s.dialogOpen, pagePathById);
    (s.frames || []).forEach((fr) => { if (fr.tree) walkDiscovered(fr.tree, entries, r.seq, pageId, !!s.dialogOpen, pagePathById); });
  }

  // ---------- 交互集提取与对齐 ----------
  function actionPageId(row) {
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
    for (const e of entries.values()) if (e.pageId === pageId && cPath && e.normPath === cPath) return tryEntry(e, 'exact-path');
    if (cPath) {
      let best = null;
      for (const e of entries.values()) {
        if (e.pageId !== pageId || !e.normPath) continue;
        if (cPath.startsWith(e.normPath + '>') && (!best || e.normPath.length > best.e.normPath.length)) best = { e };
      }
      if (best) return tryEntry(best.e, 'ancestor-path');
    }
    if (cPath) {
      let best = null;
      for (const e of entries.values()) {
        if (e.pageId !== pageId || !e.normPath) continue;
        if (relaxedEq(e.normPath, cPath) && (!best || e.normPath.length > best.e.normPath.length)) best = { e };
      }
      if (best) return tryEntry(best.e, 'path-relaxed');
    }
    if (cName) for (const e of entries.values()) if (e.pageId === pageId && e.name && e.name === cName) return tryEntry(e, 'name');
    for (const e of entries.values()) if (cPath && e.normPath === cPath) return tryEntry(e, 'cross-page-path');
    if (cName) for (const e of entries.values()) if (e.name && e.name === cName) return tryEntry(e, 'cross-page-name');
    return null;
  }

  const interactions = [];
  const byKey = new Map();
  for (const row of timeline) {
    if (!ELEMENT_KINDS.has(row.kind)) continue;
    const t = row.target || {};
    const hasTargetPath = !!(t.path || '').trim();
    if (row.kind === 'submit' && !hasTargetPath) {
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
  const discovery = [...entries.values()].map((e) => {
    const hits = byKey.get(e.key) || [];
    return { ...e, status: hits.length ? 'interacted' : 'discovered-only', interactions: hits.map((h) => ({ seq: h.seq, kind: h.kind, how: h.matched ? h.matched.how : null })) };
  });
  const unmatched = interactions.filter((i) => !i.excluded && !i.pageLevel && !i.matched).map((i) => ({
    seq: i.seq, kind: i.kind, pageId: i.pageId,
    target: { tag: i.target.tag, name: i.target.name || '', path: i.target.path || '' },
    reason: i.pageId && entries.size ? (NON_ELEMENT_TAGS.has((i.target.tag || '').toLowerCase()) ? 'region-click-no-interactive-ancestor' : 'element-not-in-any-snap') : 'no-snapshot-before-action',
  }));

  const stat = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});

  // ---------- 七类清单视图（§9 映射；页面/弹窗引用 09 既有清单） ----------
  const pagesVisited = analysisDir ? (() => {
    try { return JSON.parse(fs.readFileSync(path.join(analysisDir, 'pages.json'), 'utf8')).pages.map((p) => ({ id: p.id, path: p.path, category: p.category, occurrences: p.occurrences })); }
    catch (e) { return null; }
  })() : null;
  const reportView = {
    menus: {
      visited: discovery.filter((e) => e.kind === 'menuitem' && e.status === 'interacted').map((e) => e.name || e.path),
      discoveredNotVisited: discovery.filter((e) => e.kind === 'menuitem' && e.status === 'discovered-only').map((e) => e.name || e.path),
    },
    buttons: {
      clicked: discovery.filter((e) => e.kind === 'button' && e.status === 'interacted').map((e) => e.name || e.path),
      appearedNotClicked: discovery.filter((e) => e.kind === 'button' && e.status === 'discovered-only').map((e) => e.name || e.path),
    },
    links: {
      visited: discovery.filter((e) => e.kind === 'link' && e.status === 'interacted').map((e) => ({ zone: e.zone, name: e.name || e.path })),
      discoveredNotVisited: discovery.filter((e) => e.kind === 'link' && e.status === 'discovered-only').map((e) => ({ zone: e.zone, name: e.name || e.path })),
    },
    formControls: {
      used: discovery.filter((e) => (e.kind === 'input' || e.kind === 'select') && e.status === 'interacted').map((e) => e.name || e.path),
      appearedNotUsed: discovery.filter((e) => (e.kind === 'input' || e.kind === 'select') && e.status === 'discovered-only').map((e) => e.name || e.path),
    },
    pagesVisited: pagesVisited ? pagesVisited.map((p) => ({ id: p.id, path: p.path, category: p.category })) : null,
    dialogsOpened: discovery.filter((e) => e.dialogOpen).map((e) => ({ pageId: e.pageId, name: e.name || e.path })),
    unexploredEntries: discovery.filter((e) => e.status === 'discovered-only' && (e.kind === 'menuitem' || (e.kind === 'link' && e.href) || e.kind === 'button')).map((e) => ({ kind: e.kind, zone: e.zone, name: e.name || '(未命名 ' + e.kind + ')', path: e.path, pageId: e.pageId })),
  };

  const stats = {
    discovered: discovery.length,
    interactedElements: discovery.filter((e) => e.status === 'interacted').length,
    discoveredOnly: discovery.filter((e) => e.status === 'discovered-only').length,
    interactionRows: interactions.filter((i) => !i.excluded && !i.pageLevel).length,
    pageLevelSubmits: interactions.filter((i) => i.pageLevel).length,
    matchedInteractions: interactions.filter((i) => i.matched).length,
    unmatchedInteractions: unmatched.length,
    collectorUiExcluded: interactions.filter((i) => i.excluded === 'collector-ui').length,
    byKindDiscovered: stat(discovery, (e) => e.kind),
    byKindDiscoveredOnly: stat(discovery.filter((e) => e.status === 'discovered-only'), (e) => e.kind),
    byPage: stat(discovery, (e) => e.pageId || 'pg?'),
  };

  return {
    discovery,
    reportView,
    stats,
    interactions: interactions.map((i) => ({ seq: i.seq, kind: i.kind, pageId: i.pageId, target: { tag: i.target.tag, name: i.target.name || '', path: i.target.path || '' }, matched: i.matched, excluded: i.excluded })),
    unmatched,
  };
}

module.exports = { extractCoverage, normPath, relaxedEq };
