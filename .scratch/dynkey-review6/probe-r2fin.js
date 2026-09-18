/* R2-FINAL: BLOCK candidates — name-position family holes, production E2E + capture gating */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const C = require(path.join(L.SB, 'dist/src/capture/suppress.js'));
const cap = C.createSuppressEngine();
const BASE = 1788416000000;

// name-position vectors (secret placed IN the name position, per rounds 2–5 methodology)
const V = {
  A_nameStar:  { s: 'Aq6xK2mVpR4t', text: "Content-Disposition: form-data; name*=UTF-8''Aq6xK2mVpR4t", fam: 'multipart RFC2231 name*（declared family: multipart/filename*）' },
  B_ptrMulti:  { s: 'Cd8pLd9wXc2Q', text: '{"$ref":"#/defs/Cd8pLd9wXc2Q"}', fam: 'JSON Pointer 多段（declared family: JSON Pointer·JSONPath 段）' },
  B2_ptrLead:  { s: 'Ef2rNy4yUi8O', text: '{"$ref":"#/Ef2rNy4yUi8O/x"}', fam: 'JSON Pointer 首段为秘密后接段（declared family）' },
  D_iniSect:   { s: 'Gh5zNc7mLk3J', text: '[Gh5zNc7mLk3J]\nuser = sa', fam: 'INI/TOML section header（declared family: YAML·TOML 键）' },
  D_tomlQ:     { s: 'Ij8xSf8nQa6D', text: '"Ij8xSf8nQa6D" = 1', fam: 'TOML/YAML 带引号键（declared family: YAML·TOML 键）' },
  D_yamlQ:     { s: 'Kl4rYe9uIo1P', text: '"Kl4rYe9uIo1P": 1', fam: 'YAML 带引号键' },
  C_pathId:    { s: 'Mn7kNq7zWs5L', text: null, fam: 'CSS 路径段内元素 id（derived view）' },
};

// capture gating per vector
console.log('=== 1) capture-time 门控（free text / URL）===');
for (const [n, v] of Object.entries(V)) {
  if (v.text == null) { console.log('  ' + n.padEnd(12) + ' structured field (path/id) — 无 capture 文本门'); continue; }
  const o = cap.suppressText(v.text);
  console.log('  ' + n.padEnd(12) + (o.includes(v.s) ? 'pass-through' : 'BLOCKED') + '   ' + v.fam);
}

// production run carrying all vectors
const url = 'https://fixture.local/console';
const structDoc = {
  format: 'struct-v0.1', v: 1, capturedAt: BASE, url, title: 'console', viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', ref: 'e1', path: 'body>div#' + V.C_pathId.s, name: 'btn-' + V.C_pathId.s, bbox: [0, 0, 1, 1] }] },
  landmarks: [], dialogOpen: 0, frames: [],
  meta: { visited: 2, nodes: 2, textChars: 4, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
};
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE, recv: BASE, page: { url, title: 'console' }, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: BASE + 10, recv: BASE + 11, page: { url, title: 'console' } },
  { v: 1, seq: 3, kind: 'snap.mark', ts: BASE + 20, recv: BASE + 21, page: { url, title: 'console' }, snapshotId: 'snap-00001', why: 'nav', important: 1, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } } },
  { v: 1, seq: 4, kind: 'action.click', ts: BASE + 30, recv: BASE + 31, page: { url, title: 'console' }, target: { tag: 'div', name: 'btn-' + V.C_pathId.s, path: 'body < div#' + V.C_pathId.s } },
];
let t = 100;
for (const [n, v] of Object.entries(V)) {
  if (v.text == null) continue;
  rows.push({ v: 1, seq: rows.length + 1, kind: 'net.ws.frame', ts: BASE + (t += 10), recv: BASE + t + 1, page: { url, title: 'console' }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: v.text } });
}
rows.push({ v: 1, seq: rows.length + 1, kind: 'meta.seal', ts: BASE + 9000, recv: BASE + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: rows.length });

const runDir = L.makeRun('r2fin', { rows, blobs: { 'blobs/struct/snap-00001.json': JSON.stringify(structDoc) } });
L.organize(runDir);
const { exportBundle } = require(path.join(L.SB, 'dist/src/export/export-bundle.js'));
exportBundle(runDir);

console.log('\n=== 2) 生产 runOrganize：B 类 analysis/ + bundle 泄漏 ===');
const A = path.join(runDir, 'analysis');
for (const [n, v] of Object.entries(V)) {
  const hits = L.scan(A, [v.s]);
  const bh = L.scan(path.join(runDir, 'bundle'), [v.s]);
  console.log('  ' + (hits.length ? 'LEAK ' : 'clean') + n.padEnd(12) + (hits.length ? ' @ ' + hits.map((h) => h.file).join(',') : '') + (bh.length ? '  [bundle: ' + bh.length + ']' : '') + '   ' + v.fam);
}

console.log('\n=== 3) 零明文判据 & 代理在位 ===');
const all = Object.values(V).map((v) => v.s);
const bad = L.scan(A, all);
console.log('  泄漏 (B 类 analysis/):', bad.length ? bad.map((h) => h.file + ':' + h.secret).join(', ') : '(none)');

console.log('\n=== 4) assertEvidenceReachable ===');
const { assertEvidenceReachable } = require(path.join(L.SB, 'dist/src/verify/evidence-reachability.js'));
const r = assertEvidenceReachable(A);
console.log('  pass =', r.pass, ' danglingRefs =', (r.danglingRefs || []).length, ' secretShapedHits =', r.secretShapedHits);

console.log('\n=== 5) 同节点对照（name 已代理 / path 明文）===');
const st = L.readJson(path.join(A, 'evidence/structs/snap-00001.json'));
console.log('  struct node: name=' + JSON.stringify(st.tree.kids[0].name).slice(0, 60) + '  path=' + JSON.stringify(st.tree.kids[0].path));
const act = fs.readFileSync(path.join(A, 'evidence/actions.ndjson'), 'utf8').split('\n')[1];
console.log('  actions row target: ' + act.slice(act.indexOf('"target"'), act.indexOf('"target"') + 160));
fs.writeFileSync(path.join(__dirname, 'r2fin-rundir.txt'), runDir);
