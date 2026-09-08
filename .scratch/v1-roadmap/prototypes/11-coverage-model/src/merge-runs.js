#!/usr/bin/env node
/**
 * throwaway 演示脚本（工单 11）：两轮覆盖草案的合并（补漏语义演示）。
 *
 * merge-runs.js <baseDraft.json> <deltaDraft.json> [--out merged.json]
 *
 * 合并语义（草案，待 HITL 拍板）：
 *   - 发现条目在 run 内按 (pageIdentity, normPath) 记录；跨 run 合并键取
 *     (pagePath, normPath)——页面身份编号在 run 间独立，以 URL path 为跨 run 锚点
 *     （09 M2「URL 归一仅辅助」的限定使用）。同键多条目 = 站点级同一元素
 *     的多次页面身份出现（如两次登录页访问），合并为一条站点级条目、
 *     保留全部 pageId 证据（rollup，不丢数据）；
 *   - 状态提升：base 全部 discovered-only 而 delta 有交互 → promoted（补漏成功证据）；
 *   - 新发现：delta 独有 → new-in-delta（第一轮看不到的控件，如 menu-open 才可见的菜单项）；
 *   - runId 关系：各 run 档案独立保留，合并在 coverage 视图层完成；
 *     delta run 标注 role=gap-fill + gapFillFor=<baseRunId>；
 *   - 增量更新：输出前后对比 + 第三轮候选（仍 discovered-only）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
function arg(name, def) { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : def; }

const basePath = process.argv[2], deltaPath = process.argv[3];
if (!basePath || !deltaPath) { console.error('usage: merge-runs.js <baseDraft> <deltaDraft> [--out file]'); process.exit(1); }
const outFile = arg('--out', null);
const base = JSON.parse(fs.readFileSync(basePath, 'utf8'));
const delta = JSON.parse(fs.readFileSync(deltaPath, 'utf8'));

// ---- 分组：跨 run 键 = pagePath|normPath；同键多条目 rollup ----
const groups = new Map(); // key -> { key, kind, zone, names:Set, paths, runs: { runId: [entry,...] } }
function addEntry(e, runId) {
  const k = (e.pagePath || '?') + '|' + e.normPath;
  let g = groups.get(k);
  if (!g) { g = { key: k, kind: e.kind, zone: e.zone, names: new Set(), runs: {} }; groups.set(k, g); }
  if (e.name) g.names.add(e.name);
  (g.runs[runId] = g.runs[runId] || []).push(e);
  return g;
}
base.discovery.forEach(e => addEntry(e, base.runId));
delta.discovery.forEach(e => addEntry(e, delta.runId));

const rows = [...groups.values()].map(g => {
  const runStatus = {};
  for (const [rid, entries] of Object.entries(g.runs)) {
    runStatus[rid] = {
      pageIds: entries.map(e => e.pageId),
      status: entries.some(e => e.status === 'interacted') ? 'interacted' : 'discovered-only',
      snaps: entries.flatMap(e => e.seenInSnaps),
      interactionSeqs: entries.flatMap(e => (e.interactions || []).map(i => i.seq)),
    };
  }
  const b = runStatus[base.runId], d = runStatus[delta.runId];
  const mergedStatus = (b && b.status === 'interacted') || (d && d.status === 'interacted') ? 'interacted' : 'discovered-only';
  let transition;
  if (!b) transition = d.status === 'interacted' ? 'new-in-delta-and-interacted' : 'new-in-delta-discovered-only';
  else if (b.status === 'interacted') transition = 'already-interacted';
  else if (d && d.status === 'interacted') transition = 'promoted-by-gap-fill';
  else transition = 'still-uncovered';
  return {
    kind: g.kind, zone: g.zone, names: [...g.names], pagePath: g.key.split('|')[0], normPath: g.key.split('|').slice(1).join('|'),
    baseStatus: b ? b.status : null, deltaStatus: d ? d.status : null, mergedStatus, transition,
    evidence: runStatus,
  };
});

const cnt = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
const result = {
  v: 1,
  kind: 'coverage-merged',
  generator: 'prototypes/11-coverage-model/src/merge-runs.js (throwaway, 工单 11 演示)',
  runs: [
    { runId: base.runId, role: 'base', discoveryEntries: base.stats.discovered },
    { runId: delta.runId, role: 'gap-fill', gapFillFor: base.runId, discoveryEntries: delta.stats.discovered },
  ],
  keySemantics: '跨 run 元素键 = pagePath + normPath（站点级 rollup）；run 内条目按 (pageIdentity, normPath) 记录，同键多身份出现保留全部 pageId 证据',
  stats: {
    siteElements: rows.length,
    baseEntries: base.stats.discovered,
    interactedSiteElements: { before: rows.filter(r => r.baseStatus === 'interacted').length, after: rows.filter(r => r.mergedStatus === 'interacted').length },
    discoveredOnlySiteElements: { before: rows.filter(r => r.baseStatus === 'discovered-only').length, after: rows.filter(r => r.mergedStatus === 'discovered-only').length },
    transitions: cnt(rows, r => r.transition),
  },
  reportView: {
    promotedByGapFill: rows.filter(r => r.transition === 'promoted-by-gap-fill').map(r => ({ kind: r.kind, names: r.names, pagePath: r.pagePath })),
    newInteractedInDelta: rows.filter(r => r.transition === 'new-in-delta-and-interacted').map(r => ({ kind: r.kind, names: r.names, pagePath: r.pagePath })),
    round3Candidates: rows.filter(r => r.transition === 'still-uncovered').map(r => ({ kind: r.kind, zone: r.zone, names: r.names, pagePath: r.pagePath })),
    newDiscoveredOnly: rows.filter(r => r.transition === 'new-in-delta-discovered-only').map(r => ({ kind: r.kind, zone: r.zone, names: r.names, pagePath: r.pagePath })),
  },
  elements: rows,
};
if (outFile) { fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, JSON.stringify(result, null, 1)); console.log('written:', outFile); }
console.log('== 合并统计 =='); console.log(JSON.stringify(result.stats, null, 1));
console.log('== 补漏晋升（第一轮发现未交互 → 第二轮已交互）==');
result.reportView.promotedByGapFill.forEach(r => console.log(' +', r.kind, JSON.stringify(r.names), r.pagePath));
console.log('== 第二轮新发现且已交互 ==');
result.reportView.newInteractedInDelta.forEach(r => console.log(' +', r.kind, JSON.stringify(r.names), r.pagePath));
console.log('== 第三轮候选（仍未覆盖）==', result.reportView.round3Candidates.length, '项');
result.reportView.round3Candidates.forEach(r => console.log(' -', r.kind, JSON.stringify(r.names), r.pagePath));
console.log('== 第二轮新增发现仍未交互 ==');
result.reportView.newDiscoveredOnly.forEach(r => console.log(' -', r.kind, JSON.stringify(r.names), r.pagePath));
