/**
 * rev7 R2b — production confirmation of the R2 engine-level holes.
 * Each vector gets its own run so a fail-closed throw cannot mask others.
 * Usage: REV7_SB=<sandbox> node probe-r2prod.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');

const BASE_TS = 1788416000000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const RES = [];

function buildRun(name, { bodyBlobs = {}, wsTexts = [], structDoc = null, downloadRow = null, extraRows = [] }) {
  const page = { url: 'https://fixture.local/app', title: 'app' };
  const blobs = { 'blobs/shot/snap-00001-v.png': 'png' };
  for (const [rel, txt] of Object.entries(bodyBlobs)) blobs[rel] = txt;
  if (structDoc) blobs['blobs/struct/snap-00001.json'] = JSON.stringify(structDoc);

  const rows = [];
  let seq = 0;
  const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
  push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
  if (structDoc) {
    push({
      kind: 'snap.mark', ts: BASE_TS + 10, page, snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha(JSON.stringify(structDoc)).slice(0, 8), size: 100 } },
    });
  }
  let i = 0;
  for (const [rel, txt] of Object.entries(bodyBlobs)) {
    i++;
    push({
      kind: 'net.body', ts: BASE_TS + 100 + i, page, url: 'https://fixture.local/b/' + path.basename(rel), for: 'r' + i, forSeq: 4, dir: 'response',
      requestId: 'r' + i, resourceType: 'xhr', truncated: false, encoding: 'utf8',
      size: { decoded: txt.length, declared: null },
      ref: { file: rel, sha256: sha(txt).slice(0, 8), size: txt.length },
      sha256: sha(txt).slice(0, 8), mimeType: 'application/json',
    });
  }
  wsTexts.forEach((text, k) => {
    push({ kind: 'net.ws.frame', ts: BASE_TS + 300 + k, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: text.length, payload: { text } });
  });
  if (downloadRow) push(Object.assign({ kind: 'download.record', ts: BASE_TS + 600, page, downloadId: 'd1', url: 'https://fixture.local/dl' }, downloadRow));
  for (const r of extraRows) push(r);
  // action rows (paths / names in actions.ndjson)
  if (structDoc) {
    push({
      kind: 'action.click', ts: BASE_TS + 700, page, key: 'k1',
      target: { tag: 'button', name: 'go', path: structDoc.tree.kids[0].path, role: 'button', href: null },
      clickCount: 1,
    });
  }
  push({ kind: 'meta.seal', ts: BASE_TS + 9000, page: { url: '', title: '' }, reason: 'float-stop', count: seq });

  const runDir = L.makeRun(name, { rows, blobs });
  let err = null;
  try { L.organize(runDir); } catch (e) { err = String(e && e.message); }
  return { runDir, err };
}

function judge(name, runDir, err, secrets) {
  const analysisDir = path.join(runDir, 'analysis');
  const hits = fs.existsSync(analysisDir) ? L.scan(analysisDir, secrets) : [];
  const files = fs.existsSync(analysisDir) ? L.allText(analysisDir).map(([f]) => f) : [];
  RES.push({ name, err, leak: hits, files: files.length });
  console.log(`\n### ${name}  (organize=${err ? 'THREW: ' + err : 'ok'}, files=${files.length})`);
  if (hits.length) for (const h of hits) console.log(`   ** LEAK ${h.secret} -> ${h.file}`);
  else console.log('   clean (no plaintext)');
  return hits;
}

// ================= Vector AR: percent escape anywhere disables whole scrub =================
{
  const S = 'Rq71xK2mVpR4t';
  const encJson = encodeURIComponent(JSON.stringify({ sessionMap: { [S]: { sid: 1 } } }));
  const { runDir, err } = buildRun('ar', { bodyBlobs: {
    'blobs/body-formed-encoded.json': 'data=' + encJson + '&lang=zh%2DCN',
    'blobs/body-pct-pad.txt': 'note=a%20b config ' + S,
  } });
  judge('AR1 form-urlencoded body wrapping percent-encoded JSON with dynamic secret key', runDir, err, [S]);
  judge('AR2 form-urlencoded body with a single %XX + bare secret token (same string)', runDir, err, [S]);
}

// ================= Vector BX: all-hex whole-string token =================
{
  const H32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const H24 = 'f3a7b1c9d2e40586a1b2c3d4';
  const { runDir, err } = buildRun('bx', {
    bodyBlobs: { 'blobs/body-hex.txt': H32, 'blobs/body-hex24.txt': H24 },
    structDoc: {
      format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: 'https://fixture.local/app', title: 'app',
      viewport: null, guardrails: {}, legend: {},
      tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: 'body>div#' + H32, role: 'button', name: 'go' }] },
      landmarks: [], dialogOpen: false, frames: [],
      meta: { visited: 1, nodes: 2, textChars: 2, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
    },
  });
  judge('BX1 raw text body = bare 32-hex token (netBody sampleText)', runDir, err, [H32]);
  judge('BX2 raw text body = bare 24-hex token (ASP.NET session-id form)', runDir, err, [H24]);
  judge('BX3 element id = 32-hex inside struct path (path field, whole string not all-hex)', runDir, err, [H32]);
}

// ================= Vector UD: dash-separated (UUID) secret in path field =================
{
  const U = '550e8400-e29b-41d4-a716-446655440000';
  const UU = '550E8400-E29B-41D4-A716-446655440000';
  const { runDir, err } = buildRun('ud', {
    structDoc: {
      format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: 'https://fixture.local/app', title: 'app',
      viewport: null, guardrails: {}, legend: {},
      tree: { tag: 'body', path: 'body', kids: [
        { tag: 'div', path: 'body>div#' + U, role: 'button', name: 'go' },
        { tag: 'span', path: 'body>span#' + UU, role: 'button', name: 'stop' },
      ] },
      landmarks: [], dialogOpen: false, frames: [],
      meta: { visited: 1, nodes: 3, textChars: 2, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
    },
  });
  judge('UD1 element id = UUID (lower) inside struct path -> coverage.discovery[].path/normPath/actions.target.path', runDir, err, [U]);
  judge('UD2 element id = UUID (upper) inside struct path', runDir, err, [UU]);
}

// ================= Vector CN: control — same secrets in forms that ARE covered =================
{
  const S = 'Rq72xK2mVpR4t';
  const { runDir, err } = buildRun('cn', {
    bodyBlobs: { 'blobs/body-plain.json': JSON.stringify({ sessionMap: { [S]: { sid: 1 } } }) },
    wsTexts: ['{"sessionMap":{"' + S + '":{"sid":1}}}'],
  });
  judge('CN control: percent-free JSON body + WS frame with same dynamic key secret', runDir, err, [S]);
}

// ================= Vector DL: download textHeadSample with percent escape =================
{
  const S = 'Rq73xK2mVpR4t';
  const { runDir, err } = buildRun('dl', {
    downloadRow: { sourceType: 'xhr', state: 'completed', suggestedFilename: 'report.csv', textHeadSample: 'data=%7B%22sessionMap%22%3A%7B%22' + S + '%22%3A%7B%7D%7D%7D' },
  });
  judge('DL1 downloads.textHeadSample percent-encoded JSON with dynamic secret key', runDir, err, [S]);
}

// ================= Vector PF: other name-position fields still open? =================
{
  const S = 'Rq74xK2mVpR4t';
  const { runDir, err } = buildRun('pf', {
    structDoc: {
      format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: 'https://fixture.local/app', title: 'app',
      viewport: null, guardrails: {}, legend: {},
      tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', path: 'body>button#b1', role: 'button', name: S }] },
      landmarks: [{ role: 'navigation', name: S }], dialogOpen: false, frames: [],
      meta: { visited: 1, nodes: 2, textChars: 2, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
    },
    extraRows: [
      { kind: 'action.input', ts: BASE_TS + 800, page: { url: 'https://fixture.local/app' }, key: 'k9', target: { tag: 'input', name: S, path: 'body>input#i', role: 'textbox' }, fields: [{ name: S, type: 'text', value: 'v' }], value: 'v' },
    ],
  });
  judge('PF control: name-position secret (struct name/landmark name/field name)', runDir, err, [S]);
}

fs.writeFileSync(path.join(__dirname, 'r2prod.out.txt'), JSON.stringify(RES, null, 1), 'utf8');
console.log('\n==== summary ====');
for (const r of RES) console.log(`${r.leak.length ? 'LEAK ' : 'clean'}  ${r.name}  ${[...new Set(r.leak.map((h) => h.file))].join(',')}`);
