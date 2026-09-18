/* R2h: final confirmation — same element: name redacted but id (in path) plaintext, in one file */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const BASE = 1788416000000;
const NAME = 'Zq7xK2mVpR4t';   // control accessible name (secret)
const ID = 'Hm3pLd9wXc2Q';     // element id (secret)
const url = 'https://fixture.local/console';

const structDoc = {
  format: 'struct-v0.1', v: 1, capturedAt: BASE, url, title: 'console', viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', ref: 'e1', path: 'body>div#' + ID, name: NAME, bbox: [0, 0, 1, 1] }] },
  landmarks: [], dialogOpen: 0, frames: [],
  meta: { visited: 2, nodes: 2, textChars: 4, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
};
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE, recv: BASE, page: { url, title: 'console' }, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: BASE + 10, recv: BASE + 11, page: { url, title: 'console' } },
  {
    v: 1, seq: 3, kind: 'snap.mark', ts: BASE + 20, recv: BASE + 21, page: { url, title: 'console' }, snapshotId: 'snap-00001', why: 'nav', important: 1,
    struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
  },
  { v: 1, seq: 4, kind: 'action.click', ts: BASE + 30, recv: BASE + 31, page: { url, title: 'console' }, target: { tag: 'div', name: NAME, path: 'body < div#' + ID } },
  { v: 1, seq: 5, kind: 'meta.seal', ts: BASE + 9000, recv: BASE + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
];
const runDir = L.makeRun('r2h', { rows, blobs: { 'blobs/struct/snap-00001.json': JSON.stringify(structDoc) } });
L.organize(runDir);
const { exportBundle } = require(path.join(L.SB, 'dist/src/export/export-bundle.js'));
exportBundle(runDir);
const A = path.join(runDir, 'analysis');
console.log('=== 同一元素：name（名位）vs id（path 段） 在 B 类各文件的实测 ===');
for (const [label, secret, kind] of [['name', NAME, '名位'], ['id', ID, '路径段内的元素 id']]) {
  const hits = L.scan(A, [secret]);
  console.log('  ' + kind + ' (' + label + '=' + secret + ') → ' + (hits.length ? 'LEAK @ ' + hits.map((h) => h.file).join(', ') : 'clean'));
}
const st = L.readJson(path.join(A, 'evidence', 'structs', 'snap-00001.json'));
console.log('  struct 同节点: name=' + JSON.stringify(st.tree.kids[0].name) + '  path=' + JSON.stringify(st.tree.kids[0].path));
const ac = fs.readFileSync(path.join(A, 'evidence', 'actions.ndjson'), 'utf8').split('\n')[1];
console.log('  actions 行 target: ' + ac.slice(0, 260));
fs.writeFileSync(path.join(__dirname, 'r2h-rundir.txt'), runDir);

const cv = L.readJson(path.join(A, 'coverage.json'));
const o = [];
const find = (n, p) => {
  if (typeof n === 'string') { if (n.includes(ID)) o.push(p); return; }
  if (Array.isArray(n)) { n.forEach((x, i) => find(x, p + '/' + i)); return; }
  if (n && typeof n === 'object') for (const k of Object.keys(n)) { if (k.includes(ID)) o.push(p + '/' + k + '  <KEY>'); find(n[k], p + '/' + k); }
};
find(cv, '');
console.log('\n=== id 在 coverage.json 的命中路径 ===');
o.forEach((x) => console.log('   ' + x));
console.log('  discovery 条目数:', (cv.discovery || []).length);
console.log('  gaps.unmatched:', JSON.stringify(cv.gaps && cv.gaps.unmatchedInteractions).slice(0, 300));

// gating: id never passes through capture-time at all
const C = require(path.join(L.SB, 'dist/src/capture/suppress.js'));
const eng = C.createSuppressEngine();
console.log('\n=== capture-time 对 id 段（无键名锚定）的处理 ===');
console.log('  suppressUrl("https://f/x?" + id + "=1") =', eng.suppressUrl('https://f.local/x?' + ID + '=1'));
console.log('  suppressText("<div id=\'' + ID + '\'>") =', eng.suppressText('<div id="' + ID + '">'));
fs.writeFileSync(path.join(__dirname, 'r2h-rundir.txt'), runDir);
