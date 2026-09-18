/**
 * rev7 R2f — production confirmation of the NAME-POSITION percent-guard bypass
 * (the T15 defect class reopening) + other content-copy surfaces.
 * One run per vector so a fail-closed throw cannot mask others.
 * Usage: REV7_SB=<sandbox> node probe-r2prod2.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');

const BASE_TS = 1788416000000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const page = { url: 'https://fixture.local/app', title: 'app' };

function buildRun(name, { wsTexts = [], blobTexts = {}, structDoc = null, extraRows = [] }) {
  const blobs = { 'blobs/shot/snap-00001-v.png': 'png' };
  for (const [rel, t] of Object.entries(blobTexts)) blobs[rel] = t;
  if (structDoc) blobs['blobs/struct/snap-00001.json'] = JSON.stringify(structDoc);
  const rows = [];
  let seq = 0;
  const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
  push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
  if (structDoc) push({ kind: 'snap.mark', ts: BASE_TS + 10, page, snapshotId: 'snap-00001', why: 'nav', important: 0, shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha(JSON.stringify(structDoc)).slice(0, 8), size: 100 } } });
  let i = 0;
  for (const [rel, t] of Object.entries(blobTexts)) {
    i++;
    push({ kind: 'net.body', ts: BASE_TS + 100 + i, page, url: 'https://fixture.local/b/' + path.basename(rel), for: 'r' + i, forSeq: 4, dir: 'response', requestId: 'r' + i, resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: t.length, declared: null }, ref: { file: rel, sha256: sha(t).slice(0, 8), size: t.length }, sha256: sha(t).slice(0, 8), mimeType: 'text/plain' });
  }
  wsTexts.forEach((t, k) => push({ kind: 'net.ws.frame', ts: BASE_TS + 300 + k, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: t.length, payload: { text: t } }));
  for (const r of extraRows) push(r);
  push({ kind: 'meta.seal', ts: BASE_TS + 9000, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
  const runDir = L.makeRun(name, { rows, blobs });
  let err = null;
  try { L.organize(runDir); } catch (e) { err = String(e && e.message); }
  return { runDir, err };
}

function judge(label, runDir, err, secrets) {
  const a = path.join(runDir, 'analysis');
  const hits = fs.existsSync(a) ? L.scan(a, secrets) : [];
  let logRules = '';
  try {
    const log = JSON.parse(fs.readFileSync(path.join(a, 'redaction/log.json'), 'utf8'));
    logRules = 'entries=' + (log.entries || []).length + ' rules=' + [...new Set((log.entries || []).map((e) => e.rule))].join('/');
  } catch { logRules = 'log unreadable'; }
  console.log(`- ${hits.length ? '**LEAK**  ' : 'clean    '} ${label}  ${hits.length ? '[' + [...new Set(hits.map((h) => h.file))].join(' , ') + ']' : '(err=' + (err || 'none') + ')'}  ${logRules}`);
  return hits.length;
}

let leaks = 0;
const S1 = 'RqA1xK2mVpR4t';   // name-position: INI section
const S2 = 'RqA2xK2mVpR4t';   // name-position: percent-encoded map key
const S3 = 'RqA3xK2mVpR4t';   // name-position: JSON pointer segment
const S4 = 'RqA4xK2mVpR4t';   // raw JSON map key + %XX in same leaf (prose wrapper)
const S5 = 'RqA5xK2mVpR4t';   // value-position bare token + %XX
const U1 = '550e8400-e29b-41d4-a716-446655440000';
const H32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

console.log('## R2f-1 name-position forms + one percent escape in the same string (WS frame)');
{
  const { runDir, err } = buildRun('n1', {
    wsTexts: [
      'greeting=hello%20world\n[' + S1 + ']\nuser = sa\n',
      'log data=' + encodeURIComponent(JSON.stringify({ sessionMap: { [S2]: {} } })),
      'see #/defs/' + S3 + '?q=a%20b',
      'prefix a%20b ' + JSON.stringify({ sessionMap: { [S4]: {} } }),
      'cfg ' + S5 + ' note=x%2Fy',
    ],
  });
  leaks += judge('INI section name + %XX elsewhere in the same frame', runDir, err, [S1]);
  leaks += judge('percent-encoded JSON map key inside prose (%XX in same string)', runDir, err, [S2]);
  leaks += judge('JSON-pointer segment + %XX elsewhere', runDir, err, [S3]);
  leaks += judge('prose-wrapped JSON map key + %XX (pair scanner cannot reach it)', runDir, err, [S4]);
  leaks += judge('bare opaque token (value position) + %XX', runDir, err, [S5]);
}

console.log('\n## R2f-2 the same forms WITHOUT any percent escape (control: fixed)');
{
  const { runDir, err } = buildRun('n2', {
    wsTexts: [
      'greeting=hello world\n[' + S1 + ']\nuser = sa\n',
      'log data=' + JSON.stringify({ sessionMap: { [S2]: {} } }),
      'see #/defs/' + S3 + '?q=a b',
      JSON.stringify({ sessionMap: { [S4]: {} } }),
      'cfg ' + S5 + ' note=x y',
    ],
  });
  leaks += judge('INI section name, no %XX (control)', runDir, err, [S1]);
  leaks += judge('plain JSON map key in prose, no %XX (control)', runDir, err, [S2]);
  leaks += judge('JSON-pointer segment, no %XX (control)', runDir, err, [S3]);
  leaks += judge('plain JSON map key, no %XX (control)', runDir, err, [S4]);
  leaks += judge('bare opaque token, no %XX (control)', runDir, err, [S5]);
}

console.log('\n## R2f-3 identifier shapes: UUID / hex element id in CSS path (structs + coverage + actions)');
{
  const sd = {
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: 'https://fixture.local/app', title: 'app',
    viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [
      { tag: 'div', path: 'body>div#' + U1, role: 'button', name: 'go' },
      { tag: 'div', path: 'body>div#' + H32, role: 'button', name: 'stop' },
    ] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 3, textChars: 2, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
  const { runDir, err } = buildRun('n3', { structDoc: sd });
  leaks += judge('element id = UUID (dash-separated) via CSS path', runDir, err, [U1]);
  leaks += judge('element id = 32-hex via CSS path', runDir, err, [H32]);
  // ledger reality for the path field
  try {
    const cov = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis/coverage.json'), 'utf8'));
    console.log('   coverage.discovery[0].path = ' + JSON.stringify(cov.discovery.map((d) => d.path)));
    console.log('   coverage.discovery[0].normPath = ' + JSON.stringify(cov.discovery.map((d) => d.normPath)));
  } catch (e) { console.log('   coverage read err ' + e.message); }
}

console.log('\n## R2f-4 downloads textHeadSample (content copy) with percent-encoded map key');
{
  const { runDir, err } = buildRun('n4', {
    extraRows: [{ kind: 'download.record', ts: BASE_TS + 600, page, downloadId: 'd1', url: 'https://fixture.local/dl', sourceType: 'xhr', state: 'completed', suggestedFilename: 'report.csv', textHeadSample: 'data=%7B%22sessionMap%22%3A%7B%22' + S2 + '%22%3A%7B%7D%7D%7D' }],
  });
  leaks += judge('downloads.textHeadSample pct-encoded map key', runDir, err, [S2]);
  try {
    const d = L.readNdjson(path.join(runDir, 'analysis/evidence/downloads.ndjson'));
    console.log('   textHeadSample = ' + JSON.stringify(d[0].textHeadSample));
  } catch {}
}

console.log('\n## R2f-5 index.json / rules.json / log.json / review-checklist self-content');
{
  const { runDir, err } = buildRun('n5', { wsTexts: ['[' + S1 + '] pad=a%20b'] });
  const a = path.join(runDir, 'analysis');
  const secrets = [S1];
  for (const f of ['index.json', 'redaction/rules.json', 'redaction/log.json', 'redaction/review-checklist.md', 'evidence/index.json']) {
    let t = '';
    try { t = fs.readFileSync(path.join(a, f), 'utf8'); } catch { continue; }
    const hit = secrets.filter((s) => t.includes(s));
    console.log(`   ${f}: ${hit.length ? '**CONTAINS SECRET**' : 'clean'} (${t.length} bytes)`);
  }
}

console.log('\n==== R2f leak total: ' + leaks + ' ====');
