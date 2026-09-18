/**
 * rev7 R2i — discriminating "same value, two standards" evidence for the path-field holes.
 * Usage: REV7_SB=<sandbox> node probe-two-standards.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');

const BASE_TS = 1788416000000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const page = { url: 'https://fixture.local/app', title: 'app' };
const U = '550e8400-e29b-41d4-a716-446655440000';
const DASH = 'Zq02xK2m-VpR4tYw8';

// ---- A. engine level: same value, different positions ----
console.log('## A. engine level — the same UUID in different positions');
const ENG = [
  ['object key (user-data map)', (eng, d) => eng.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }), { sessionMap: { [U]: { sid: 1 } } }, U, (d) => JSON.stringify(d)],
  ['struct `name` (accessible name)', (eng, d) => eng.redactDoc(d, 'evidence/structs/snap-00001.json', { userDataKeys: true }), { name: U }, U, (d) => JSON.stringify(d)],
  ['`path` field (element id via CSS)', (eng, d) => eng.redactDoc(d, 'coverage.json'), { path: 'body>div#' + U }, U, (d) => JSON.stringify(d)],
  ['`normPath` field', (eng, d) => eng.redactDoc(d, 'coverage.json'), { normPath: 'body>div#' + U }, U, (d) => JSON.stringify(d)],
  ['`selector` field', (eng, d) => eng.redactDoc(d, 'coverage.json'), { selector: 'body>div#' + U }, U, (d) => JSON.stringify(d)],
  ['`$ref` field', (eng, d) => eng.redactDoc(d, 'coverage.json'), { $ref: '#/defs/' + U }, U, (d) => JSON.stringify(d)],
  ['netBody leaf (value position)', (eng, d) => eng.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }), { x: 'cfg ' + U }, U, (d) => JSON.stringify(d)],
];
for (const [label, apply, doc, sec, ser] of ENG) {
  const eng = L.engine();
  apply(eng, doc);
  const out = ser(doc);
  console.log('- ' + label.padEnd(32) + (out.includes(sec) ? '**LEAK (plaintext kept)**' : 'clean -> ' + out.slice(0, 90)));
}
console.log('\n(control) the same UUID as a *whole* JSON map key: ' + (() => { const eng = L.engine(); const d = { sessionMap: { [U]: 1 } }; eng.redactDoc(d, 'x.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }); return Object.keys(d.sessionMap)[0]; })());

// ---- B. production: struct with an element whose NAME is the secret and whose ID is the secret ----
console.log('\n## B. production — element with secret id + secret accessible name');
{
  const S = 'Rq03xK2mVpR4t';
  const struct = {
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: page.url, title: 'app', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [
      { tag: 'div', path: 'body>div#' + U, role: 'button', name: 'go', 'aria-label': U },
      { tag: 'div', path: 'body>div#' + S, role: 'button', name: S },
      { tag: 'div', path: 'body>div#' + DASH, role: 'button', name: 'stop' },
    ] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 4, textChars: 3, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
  const blobs = { 'blobs/shot/snap-00001-v.png': 'png', 'blobs/struct/snap-00001.json': JSON.stringify(struct) };
  const rows = []; let seq = 0; const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
  push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/app', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
  push({ kind: 'snap.mark', ts: BASE_TS + 10, page, snapshotId: 'snap-00001', why: 'nav', important: 0, shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha(JSON.stringify(struct)).slice(0, 8), size: 9 } } });
  for (let i = 0; i < 3; i++) push({ kind: 'action.click', ts: BASE_TS + 20 + i, page, key: 'k' + i, target: { tag: 'div', name: i === 0 ? 'go' : (i === 1 ? S : 'stop'), path: i === 0 ? 'body>div#' + U : (i === 1 ? 'body>div#' + S : 'body>div#' + DASH), role: 'button' }, clickCount: 1 });
  push({ kind: 'meta.seal', ts: BASE_TS + 900, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
  const runDir = L.makeRun('twostd', { rows, blobs });
  let err = null; try { L.organize(runDir); } catch (e) { err = e.message; }
  const a = path.join(runDir.endsWith('abdd') ? runDir : runDir, 'analysis');
  console.log('organize: ' + (err || 'ok'));
  for (const [lbl, sec] of [['UUID element id', U], ['opaque element id', S], ['dash-pair element id', DASH]]) {
    const h = L.scan(a, [sec]);
    console.log(`- secret=${lbl.padEnd(20)} ${h.length ? '**LEAK** [' + [...new Set(h.map((x) => x.file))].join(', ') + ']' : 'clean'}`);
  }
  const cov = JSON.parse(fs.readFileSync(path.join(a, 'coverage.json'), 'utf8'));
  console.log('- coverage.discovery[].path = ' + JSON.stringify(cov.discovery.map((d) => d.path)));
  console.log('- coverage.discovery[].name = ' + JSON.stringify(cov.discovery.map((d) => d.name)));
  const acts = L.readNdjson(path.join(a, 'evidence/actions.ndjson'));
  console.log('- actions[].target.path    = ' + JSON.stringify(acts.map((r) => r.target && r.target.path)));
  console.log('- actions[].target.name    = ' + JSON.stringify(acts.map((r) => r.target && r.target.name)));
  const st = JSON.parse(fs.readFileSync(path.join(a, 'evidence/structs/snap-00001.json'), 'utf8'));
  console.log('- struct tree paths/names  = ' + JSON.stringify(st.tree.kids.map((k) => [k.path, k.name])));
  console.log('RUNDIR=' + runDir);
}
