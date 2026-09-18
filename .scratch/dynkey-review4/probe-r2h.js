/**
 * probe-r2h.js — 精准取证：**无 value 兄弟的 name 位**（生产真实形态）。
 * 依据源码：`action.focus`（`rec('action.focus', el)`）与 `action.click`（`targetDesc(ctl,false)` + `td.name`）
 * 产出的 target **不含 value 键**；`struct` 节点亦仅在控件有值时才有 `value`。
 * 因此 pair-aware（要求 `'value' in obj`）不适用 → name 位明文。
 * 对照：action.input（有 value）走 pair-aware → name 被改名（已覆盖）。
 * 用法：node probe-r2h.js
 */
const { HEAD, OLD, fp, mkRun, organize, allFiles, whereLeaks, readJson, readText } = require('./lib');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const T = 1788416000000;
const S = 'Rk11Zq7xT2mVp';
const WRAPPED = 'data[sessionMap][' + S + ']';      // Spring/PHP 风格：动态 map 键作控件名
const BARE = S;                                     // 裸不透明串作控件名
const U = 'https://fixture.local/console';
const page = { url: U, title: '' };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function build(root) {
  const struct = JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: T, url: U, title: 'T', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [
      { tag: 'input', path: 'body > form > input', name: WRAPPED, ctrlType: 'text', kids: [] },   // 无 value 键（控件未填值/未采值）
      { tag: 'input', path: 'body > form > input.b', name: BARE, ctrlType: 'text', kids: [] },
    ] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 3, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  });
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page, runId: 'x', targetUrl: U, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page },
    { v: 1, seq: 3, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: { url: U, title: 'T' }, snapshotId: 'snap-00001', why: 'nav', important: 1,
      shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } } },
    // ① action.focus：target 无 value（源码 rec('action.focus', el) → targetDesc(el,true)）
    { v: 1, seq: 4, kind: 'action.focus', ts: T + 30, recv: T + 31, page, target: { tag: 'input', ctrlType: 'text', path: 'body > form > input', name: WRAPPED } },
    // ② action.click 落在 input 上：targetDesc(ctl,false) + td.name，无 value
    { v: 1, seq: 5, kind: 'action.click', ts: T + 40, recv: T + 41, page, target: { tag: 'input', ctrlType: 'text', path: 'body > form > input', name: WRAPPED } },
    // ③ 对照组：action.input（target 含 value）→ 应走 pair-aware 被改名
    { v: 1, seq: 6, kind: 'action.input', ts: T + 50, recv: T + 51, page, target: { tag: 'input', ctrlType: 'text', path: 'body > form > input', name: WRAPPED, value: 'v' } },
    { v: 1, seq: 7, kind: 'action.focus', ts: T + 60, recv: T + 61, page, target: { tag: 'input', ctrlType: 'text', path: 'body > form > input.b', name: BARE } },
    { v: 1, seq: 8, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: { url: '', title: '' }, reason: 'float-stop', count: 8 },
  ];
  return mkRun(root, { rows, blobs: { 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': struct } });
}

for (const [label, root] of [['HEAD', HEAD], ['OLD', OLD]]) {
  const runDir = build(root);
  organize(root, runDir);
  const leaks = whereLeaks(path.join(runDir, 'analysis'), [S]);
  console.log(`\n===== ${label} =====`);
  console.log('泄漏落点: ' + JSON.stringify(leaks[S]));
  for (const [tag, re] of [
    ['actions row(seq=4 focus)', /"seq":4,/],
    ['actions row(seq=5 click)', /"seq":5,/],
    ['actions row(seq=6 input)', /"seq":6,/],
    ['actions row(seq=7 focus bare)', /"seq":7,/],
  ]) {
    const line = readText(path.join(runDir, 'analysis', 'evidence', 'actions.ndjson')).split('\n').find((l) => re.test(l));
    console.log(`  ${tag}: ${line ? line.slice(0, 260) : '(缺)'}`);
  }
  const cov = readJson(path.join(runDir, 'analysis', 'coverage.json'));
  console.log('  coverage.discovery: ' + JSON.stringify(cov.discovery.map((d) => ({ kind: d.kind, name: d.name }))));
  console.log('  coverage.reportView.formControls: ' + JSON.stringify(cov.reportView.formControls).slice(0, 200));
  const log = readJson(path.join(runDir, 'analysis', 'redaction', 'log.json'));
  console.log(`  日志条目=${log.entries.length} 代理在位=${readText(path.join(runDir, 'analysis', 'evidence', 'actions.ndjson')).includes(fp(S))}`);
  if (label === 'HEAD') {
    const bmod = require(path.join(HEAD, 'dist/src/export/export-bundle.js'));
    try { bmod.exportBundle(runDir); } catch (e) { console.log('bundle err ' + e.message); }
    console.log('  bundle 泄漏: ' + JSON.stringify(whereLeaks(path.join(runDir, 'bundle'), [S])[S]));
  }
}
