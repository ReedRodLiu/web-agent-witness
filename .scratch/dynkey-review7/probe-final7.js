/**
 * rev7 final — consolidated BLOCK evidence: production leak + bundle copies + ledger absence.
 * Usage: REV7_SB=<sandbox> node probe-final7.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');

const BASE_TS = 1788416000000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const page = { url: 'https://fixture.local/app', title: 'app' };
const OUT = [];

function build(name, { ws = [], blobs = {}, struct = null, extra = [] }) {
  const b = { 'blobs/shot/snap-00001-v.png': 'png' };
  for (const [k, v] of Object.entries(blobs)) b[k] = v;
  if (struct) b['blobs/struct/snap-00001.json'] = JSON.stringify(struct);
  const rows = []; let seq = 0; const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
  push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/app', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
  if (struct) push({ kind: 'snap.mark', ts: BASE_TS + 8, page, snapshotId: 'snap-00001', why: 'nav', important: 0, shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha(JSON.stringify(struct)).slice(0, 8), size: 9 } } });
  let i = 0;
  for (const [rel, txt] of Object.entries(blobs)) { i++; push({ kind: 'net.body', ts: BASE_TS + 50 + i, page, url: 'https://fixture.local/b/' + path.basename(rel), for: 'r' + i, forSeq: 4, dir: 'response', requestId: 'r' + i, resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: txt.length, declared: null }, ref: { file: rel, sha256: sha(txt).slice(0, 8), size: txt.length }, sha256: sha(txt).slice(0, 8), mimeType: 'text/plain' }); }
  ws.forEach((t, k) => push({ kind: 'net.ws.frame', ts: BASE_TS + 200 + k, page, wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: t.length, payload: { text: t } }));
  for (const r of extra) push(r);
  push({ kind: 'meta.seal', ts: BASE_TS + 900, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
  const runDir = L.makeRun(name, { rows, blobs: b });
  let err = null; try { L.organize(runDir); } catch (e) { err = e.message; }
  let berr = null; try { L.bundle(runDir); } catch (e) { berr = e.message; }
  return { runDir, err, berr };
}

function report(group, sec, built, note) {
  const a = path.join(built.runDir, 'analysis'); const bd = path.join(built.runDir, 'bundle');
  const ha = fs.existsSync(a) ? L.scan(a, [sec]) : [];
  const hb = fs.existsSync(bd) ? L.scan(bd, [sec]) : [];
  let logEntries = null; let logHas = null;
  try {
    const t = fs.readFileSync(path.join(a, 'redaction/log.json'), 'utf8');
    logEntries = (JSON.parse(t).entries || []).length;
    logHas = t.includes(sec);
  } catch {}
  const r = {
    group, secret: sec, note,
    analysisHits: [...new Set(ha.map((h) => h.file))],
    bundleHits: [...new Set(hb.map((h) => h.file))],
    logEntries, logContainsSecret: logHas,
    organizeErr: built.err, bundleErr: built.berr,
    runDir: built.runDir,
  };
  OUT.push(r);
  console.log(`\n### ${group}   secret=${sec}`);
  console.log(`   analysis: ${r.analysisHits.length ? '**LEAK** ' + r.analysisHits.join(', ') : 'clean'}`);
  console.log(`   bundle  : ${r.bundleHits.length ? '**LEAK** ' + r.bundleHits.join(', ') : 'clean'}`);
  console.log(`   ledger  : entries=${logEntries} containsSecret=${logHas}`);
  console.log(`   note    : ${note}`);
  return r;
}

const mkStruct = (p) => ({
  format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: page.url, title: 'app', viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: p, role: 'button', name: 'go' }] },
  landmarks: [], dialogOpen: false, frames: [],
  meta: { visited: 1, nodes: 2, textChars: 2, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
});

// BLOCK-A: percent escape anywhere disables the whole fallback
const A1 = 'RqA1xK2mVpR4t';
report('BLOCK-A1 value-position bare token + one %XX in the same content-copy string', A1,
  build('fa1', { blobs: { 'blobs/b.txt': 'note=a%20b cfg ' + A1 } }),
  'realistic: form-urlencoded fragment or URL-encoded field sharing a body/WS frame with a token');

const A2 = 'RqA2xK2mVpR4t';
report('BLOCK-A2 percent-encoded map-key JSON inside prose (name position, T15 class) in a content copy', A2,
  build('fa2', { blobs: { 'blobs/b.txt': 'log data=' + encodeURIComponent(JSON.stringify({ sessionMap: { [A2]: {} } })) } }),
  'realistic: application/x-www-form-urlencoded body carrying a JSON blob (data=%7B...%7D) — name-position secret, exactly the class T15 exists for');

const A3 = 'RqA3xK2mVpR4t';
report('BLOCK-A3 INI/section name + one %XX elsewhere in the same frame', A3,
  build('fa3', { ws: ['greeting=hello%20world\n[' + A3 + ']\nuser = sa'] }),
  'round-6 BLOCK-D form reopens whenever the frame also carries a percent escape');

const A4 = 'RqA4xK2mVpR4t';
report('BLOCK-A4 downloads.textHeadSample percent-encoded map key (content copy)', A4,
  build('fa4', { extra: [{ kind: 'download.record', ts: BASE_TS + 400, page, downloadId: 'd1', url: 'https://fixture.local/dl', sourceType: 'xhr', state: 'completed', suggestedFilename: 'r.csv', textHeadSample: 'data=%7B%22sessionMap%22%3A%7B%22' + A4 + '%22%3A%7B%7D%7D%7D' }] }),
  'same class as A2 on the downloads surface');

const A5 = 'RqA5xK2mVpR4t';
report('BLOCK-A5 nested URL inner param name inside a body copy (round-5 vector, content-copy surface)', A5,
  build('fa5', { blobs: { 'blobs/b.txt': 'redirect=' + encodeURIComponent('https://in.local/cb?' + A5 + '=1') } }),
  'the netUrl channel covers this shape; the content-copy surface does not (guard bails on %XX)');

// BLOCK-B: separator-bearing secret shapes in path-like fields, same value protected as a key/name
const U = '550e8400-e29b-41d4-a716-446655440000';
report('BLOCK-B1 element id = UUID (dash-separated) via CSS path', U,
  build('fb1', { struct: mkStruct('body>div#' + U) }),
  'the very same UUID is proxied when it is a map key (digest.sample) or a struct `name` — two standards in one patch');

const D2 = 'ZqB2xK2m-VpR4tYw8';
report('BLOCK-B2 element id = dash-pair opaque token via CSS path', D2,
  build('fb2', { struct: mkStruct('body>div#' + D2) }),
  'tokenizer splits on `-`, each fragment <12 or letters-only → predicate never sees a candidate');

// BLOCK-C: whole-leaf hex tokens are excluded wholesale
const H24 = 'f3a7b1c9d2e40586a1b2c3d4';
report('BLOCK-C1 content copy whose whole content is a bare 24-hex token (ASP.NET session-id form)', H24,
  build('fc1', { blobs: { 'blobs/b.txt': H24 } }),
  'the hex-digest guard is whole-leaf: a token endpoint returning a bare hex string is not scrubbed');

const H32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
report('BLOCK-C2 same with a bare 32-hex token', H32,
  build('fc2', { blobs: { 'blobs/b.txt': H32 } }), 'declared guard, unregistered blast radius');

// control
const CTL = 'RqC3xK2mVpR4t';
report('CONTROL plain JSON map key in a content copy (covered class)', CTL,
  build('fctl', { blobs: { 'blobs/b.json': JSON.stringify({ sessionMap: { [CTL]: {} } }) } }),
  'non-vacuity control: the same secret is proxied when the string carries no %XX and no separators');

fs.writeFileSync(path.join(__dirname, 'final7.json'), JSON.stringify(OUT, null, 1), 'utf8');
console.log('\n=== summary: ' + OUT.filter((r) => r.analysisHits.length).length + ' leaking groups / ' + OUT.length + ' ===');
