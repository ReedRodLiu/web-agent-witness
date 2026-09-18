/* R2e: manifest / bundle-adjacent landing points (new angle) */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const BASE = 1788416000000;
const TOK = 'Zq7xK2mVpR4t';   // opaque secret in the target URL query
const targetUrl = 'https://fixture.local/login?token=' + TOK + '&user=demo';
const url = targetUrl;

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE, recv: BASE, page: { url, title: 'console' }, runId: 'x', targetUrl, startedAt: BASE, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: BASE + 10, recv: BASE + 11, page: { url, title: 'console' } },
  { v: 1, seq: 3, kind: 'meta.seal', ts: BASE + 9000, recv: BASE + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 3 },
];
const runDir = L.makeRun('r2e', { rows, manifest: { targetUrl } });
L.organize(runDir);
const { exportBundle } = require(path.join(L.SB, 'dist/src/export/export-bundle.js'));
exportBundle(runDir);

console.log('=== manifest / bundle 面 landing-point scan (target URL token) ===');
for (const [label, dir] of [['analysis', path.join(runDir, 'analysis')], ['bundle', path.join(runDir, 'bundle')], ['runRoot(manifest)', runDir]]) {
  const hits = L.scan(dir, [TOK]);
  console.log(label.padEnd(20), hits.length ? 'LEAK : ' + hits.map((h) => h.file).join(', ') : 'clean');
}
const m = L.readJson(path.join(runDir, 'manifest.json'));
console.log('manifest.targetUrl =', m.targetUrl);
const bi = L.readJson(path.join(runDir, 'analysis', 'index.json'));
console.log('index.overview.targetUrl =', bi.overview.targetUrl);
const bm = L.readJson(path.join(runDir, 'bundle', 'manifest.json'));
console.log('bundle/manifest.json targetUrl =', bm.targetUrl);
const s = L.readJson(path.join(runDir, 'analysis', 'evidence', 'index.json'));
console.log('evidence/index.json session.targetUrl =', s.session && s.session.targetUrl);
console.log('\nraw (A 类) 是否含 token：', L.scan(path.join(runDir, 'raw'), [TOK]).map((h) => h.file).join(', ') || '(clean → capture 期已阻断)');
fs.writeFileSync(path.join(__dirname, 'r2e-rundir.txt'), runDir);
