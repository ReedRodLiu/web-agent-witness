/**
 * rev7 R2g — surface checks: object-key vs path-field inconsistency for UUID-form secrets,
 * bundle copies, page-states / evidence-index / manifest / checklist surfaces.
 * Usage: REV7_SB=<sandbox> node probe-r2g.js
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
const UU = '550E8400-E29B-41D4-A716-446655440000';
const DASH = 'Zq41xK2m-VpR4tYw8';
const H32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const PCC = 'RqA2xK2mVpR4t';

console.log('## A. object-key position: is a UUID-form key covered?');
{
  for (const [label, k] of [['uuid lower', U], ['uuid upper', UU], ['dash pair', DASH], ['hex32', H32]]) {
    const eng = L.engine();
    const doc = { sessionMap: { [k]: { sid: 1 } } };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const keys = Object.keys(doc.sessionMap);
    console.log(`- ${label.padEnd(11)} key -> ${keys[0] === k ? '**KEPT (plaintext key)**' : 'proxy ' + keys[0]}`);
  }
}

// production fixture: element ids with UUID / dash forms -> path fields, plus a percent-encoded frame
function build(name) {
  const blobs = { 'blobs/shot/snap-00001-v.png': 'png' };
  const structDoc = {
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: 'https://fixture.local/app', title: 'app',
    viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [
      { tag: 'div', path: 'body>div#' + U, role: 'button', name: 'go' },
      { tag: 'div', path: 'body>div#' + DASH, role: 'button', name: 'stop' },
      { tag: 'div', path: 'body>div#' + H32, role: 'button', name: 'reset' },
    ] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 4, textChars: 2, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
  blobs['blobs/struct/snap-00001.json'] = JSON.stringify(structDoc);
  const wsText = 'payload data=' + encodeURIComponent(JSON.stringify({ sessionMap: { [PCC]: {} } })) + '&pad=1';
  const rows = []; let seq = 0; const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
  push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/app?' + PCC + '=1', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
  push({ kind: 'snap.mark', ts: BASE_TS + 10, page, snapshotId: 'snap-00001', why: 'nav', important: 0, shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha(JSON.stringify(structDoc)).slice(0, 8), size: 100 } } });
  push({ kind: 'net.ws.frame', ts: BASE_TS + 30, page, wsUrl: 'wss://f/ws?' + PCC + '=1', direction: 'received', opcode: 1, size: wsText.length, payload: { text: wsText } });
  push({ kind: 'action.click', ts: BASE_TS + 50, page, key: 'k', target: { tag: 'div', name: 'go', path: 'body>div#' + U, role: 'button', href: 'https://fixture.local/go?' + PCC + '=1' }, clickCount: 1 });
  push({ kind: 'meta.seal', ts: BASE_TS + 900, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
  const runDir = L.makeRun(name, { rows, blobs, manifest: { targetUrl: 'https://fixture.local/app?' + PCC + '=1' } });
  let err = null; try { L.organize(runDir); } catch (e) { err = e.message; }
  let berr = null; try { L.bundle(runDir); } catch (e) { berr = e.message; }
  return { runDir, err, berr };
}

console.log('\n## B. production: paths + percent-encoded content copy, analysis & bundle');
{
  const { runDir, err, berr } = build('r2g');
  const a = path.join(runDir, 'analysis'); const b = path.join(runDir, 'bundle');
  console.log('organize err=' + (err || 'none') + ' bundle err=' + (berr || 'none'));
  for (const [label, sec] of [['uuid', U], ['dash-pair', DASH], ['hex32', H32], ['pct-enc key', PCC]]) {
    const ha = L.scan(a, [sec]); const hb = L.scan(b, [sec]);
    console.log(`- ${label.padEnd(11)} analysis: ${ha.length ? '**LEAK [' + [...new Set(ha.map((h) => h.file))].join(', ') + ']**' : 'clean'}  | bundle: ${hb.length ? '**LEAK [' + [...new Set(hb.map((h) => h.file))].join(', ') + ']**' : 'clean'}`);
  }
  // per-surface checks
  const surfaces = ['index.json', 'evidence/index.json', 'redaction/log.json', 'redaction/review-checklist.md', 'redaction/rules.json'];
  for (const f of surfaces) {
    let t = ''; try { t = fs.readFileSync(path.join(a, f), 'utf8'); } catch { continue; }
    const hits = [U, DASH, H32, PCC].filter((s) => t.includes(s));
    console.log(`- ${f.padEnd(32)} ${hits.length ? '**CONTAINS ' + hits.join(',') + '**' : 'clean'}`);
  }
  // manifest + bundle manifest
  for (const p of [path.join(runDir, 'manifest.json'), path.join(b, 'manifest.json')]) {
    if (!fs.existsSync(p)) continue;
    const t = fs.readFileSync(p, 'utf8');
    const hits = [U, DASH, H32, PCC].filter((s) => t.includes(s));
    console.log(`- ${path.relative(runDir, p).replace(/\\/g, '/').padEnd(32)} ${hits.length ? '**CONTAINS ' + hits.join(',') + '**' : 'clean'}`);
  }
  // coverage/actions/structs path fields for the three id shapes
  try {
    const cov = JSON.parse(fs.readFileSync(path.join(a, 'coverage.json'), 'utf8'));
    console.log('- coverage.discovery[].path = ' + JSON.stringify(cov.discovery.map((d) => d.path)));
    console.log('- coverage.discovery[].name = ' + JSON.stringify(cov.discovery.map((d) => d.name)));
  } catch (e) { console.log('- coverage read err: ' + e.message); }
  console.log('RUNDIR=' + runDir);
}
