/**
 * rev7 R10 — T15 regressions + T15→T16 contract + self-written production E2E
 * (runOrganize → exportBundle → assertEvidenceReachable), with the round-7 vectors inside.
 * Usage: REV7_SB=<sandbox> node probe-r10.js <tag>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const L = require('./lib.js');
const TAG = process.argv[2] || 'HEAD';

const BASE_TS = 1788416000000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const page = { url: 'https://fixture.local/app', title: 'app' };

// vectors: name-position map keys, id-shaped secrets, percent-escaped containers
const S_JS = 'Zq71xK2mVpR4t';                 // dynamic key in JSON (covered class)
const S_PCT = 'Zq72xK2mVpR4t';                 // pct-encoded family
const U_ID = '550e8400-e29b-41d4-a716-446655440000';
const H32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const DASH = 'Zq73xK2m-VpR4tYw8';
const ALL = [S_JS, S_PCT, U_ID, H32, DASH];

const blobs = { 'blobs/shot/snap-00001-v.png': 'png' };
const structDoc = {
  format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: page.url, title: 'app',
  viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: [
    { tag: 'input', path: 'body>input#i1', name: 'jsessionid', value: 'x'.repeat(20) },
    { tag: 'div', path: 'body>div#' + U_ID, role: 'button', name: 'go' },
    { tag: 'div', path: 'body>div#' + DASH, role: 'button', name: 'stop' },
  ] },
  landmarks: [], dialogOpen: false, frames: [],
  meta: { visited: 1, nodes: 4, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
};
blobs['blobs/struct/snap-00001.json'] = JSON.stringify(structDoc);
const body = JSON.stringify({ sessionMap: { [S_JS]: { sid: 1 } }, pad: 'x' });
blobs['blobs/body.json'] = body;

const rows = []; let seq = 0; const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/app?' + S_PCT + '=1', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
push({ kind: 'snap.mark', ts: BASE_TS + 10, page, snapshotId: 'snap-00001', why: 'nav', important: 0, shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha(JSON.stringify(structDoc)).slice(0, 8), size: 10 } } });
push({ kind: 'net.body', ts: BASE_TS + 20, page, url: 'https://fixture.local/api/list', for: 'r1', forSeq: 4, dir: 'response', requestId: 'r1', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, ref: { file: 'blobs/body.json', sha256: sha(body).slice(0, 8), size: body.length }, sha256: sha(body).slice(0, 8), mimeType: 'application/json' });
push({ kind: 'net.request', ts: BASE_TS + 30, page, requestId: 'r1', url: 'https://fixture.local/api/list?k=' + S_JS, method: 'GET', resourceType: 'xhr', headers: { key: 'Vc3kNq7zWs5L', 'user-agent': 'demo' } });
push({ kind: 'net.ws.frame', ts: BASE_TS + 40, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: 'log data=' + encodeURIComponent(JSON.stringify({ sessionMap: { [S_PCT]: {} } })) + '&pad=1' } });
push({ kind: 'action.input', ts: BASE_TS + 50, page, key: 'k', target: { tag: 'input', name: 'jsessionid', path: 'body>input#i1', role: 'textbox', href: null }, fields: [{ name: 'jsessionid', type: 'text', value: 'x'.repeat(20) }], value: 'x'.repeat(20) });
push({ kind: 'action.click', ts: BASE_TS + 60, page, key: 'k2', target: { tag: 'div', name: 'go', path: 'body>div#' + U_ID, role: 'button', href: 'https://fixture.local/go' }, clickCount: 1 });
push({ kind: 'download.record', ts: BASE_TS + 70, page, downloadId: 'd1', url: 'https://fixture.local/dl', sourceType: 'xhr', state: 'completed', suggestedFilename: 'report.csv', textHeadSample: 'data=%7B%22sessionMap%22%3A%7B%22' + S_PCT + '%22%3A%7B%7D%7D%7D' });
push({ kind: 'meta.seal', ts: BASE_TS + 900, page: { url: '', title: '' }, reason: 'float-stop', count: seq });

const runDir = L.makeRun('r10-' + TAG, { rows, blobs, manifest: { targetUrl: 'https://fixture.local/app?' + S_PCT + '=1' } });
let err = null; try { L.organize(runDir); } catch (e) { err = e.message; }
let berr = null; try { L.bundle(runDir); } catch (e) { berr = e.message; }
const a = path.join(runDir, 'analysis'); const b = path.join(runDir, 'bundle');

const leaksA = L.scan(a, ALL); const leaksB = L.scan(b, ALL);
console.log('### R10 E2E  tag=' + TAG + '  organize=' + (err || 'ok') + ' bundle=' + (berr || 'ok'));
console.log('① analysis plaintext hits: ' + leaksA.length + (leaksA.length ? ' -> ' + JSON.stringify([...new Set(leaksA.map((h) => h.file + ' :: ' + h.secret))]) : ''));
console.log('② bundle   plaintext hits: ' + leaksB.length + (leaksB.length ? ' -> ' + JSON.stringify([...new Set(leaksB.map((h) => h.file + ' :: ' + h.secret))]) : ''));
// log hygiene
let logEntries = [];
try { logEntries = JSON.parse(fs.readFileSync(path.join(a, 'redaction/log.json'), 'utf8')).entries || []; } catch {}
const logTxt = (() => { try { return fs.readFileSync(path.join(a, 'redaction/log.json'), 'utf8'); } catch { return ''; } })();
console.log('③ log entries=' + logEntries.length + ' | log contains originals: ' + (ALL.filter((s) => logTxt.includes(s)).join(',') || 'none'));
// where resolvable
const rd = L.loadModules().redaction;
let ok = 0; const bad = [];
for (const e of logEntries) { if (rd.resolveRedactionWhere(a, e.where) === undefined) bad.push(e.where); else ok++; }
console.log('④ where resolved ' + ok + '/' + logEntries.length + (bad.length ? ' | UNRESOLVED: ' + bad.slice(0, 5).join(' ; ') : ''));
// assertEvidenceReachable
let vr = null;
try { vr = L.loadModules().verify.assertEvidenceReachable(a); } catch (e) { vr = { error: e.message }; }
if (vr && vr.pass !== undefined) {
  console.log('⑤ assertEvidenceReachable pass=' + vr.pass + ' | checks: ' + vr.checks.map((c) => c.name + '=' + c.pass).join(' '));
  console.log('    secretShapedHits=' + JSON.stringify(vr.secretShapedHits) + ' | filesScanned=' + vr.filesScanned);
} else console.log('⑤ assertEvidenceReachable error: ' + JSON.stringify(vr));
// proxy presence (non-vacuous)
const allTxt = L.allText(a).map(([, t]) => t).join('\n');
console.log('⑥ proxied dynamic-key present: ' + allTxt.includes(L.fp(S_JS)) + ' | proxied pct key present: ' + allTxt.includes(L.fp(S_PCT)));
// raw read-only
console.log('⑦ raw files: ' + L.allText(path.join(runDir, 'raw')).length + ' (no writes performed)');
console.log('RUNDIR=' + runDir);
