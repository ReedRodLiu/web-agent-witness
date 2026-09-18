/**
 * rev7 R2h — consolidated attack table (>=15 groups) with production verdicts.
 * Each group is a distinct field/position/shape; one run per group.
 * Usage: REV7_SB=<sandbox> node probe-attacktable.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');

const BASE_TS = 1788416000000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const page = { url: 'https://fixture.local/app', title: 'app' };
const sha256like = (i) => crypto.createHash('sha256').update('seed' + i).digest('hex').slice(0, 16);

const T = [];   // attack rows
function row(group, secret, file, extra) { T.push({ group, secret, file, extra }); }

function build(name, { ws = [], blobs = {}, struct = null, extra = [], downloads = [] }) {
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
  for (const d of downloads) push(Object.assign({ kind: 'download.record', ts: BASE_TS + 400, page, downloadId: 'd1', url: 'https://fixture.local/dl' }, d));
  for (const r of extra) push(r);
  push({ kind: 'meta.seal', ts: BASE_TS + 900, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
  const runDir = L.makeRun(name, { rows, blobs: b });
  let err = null; try { L.organize(runDir); } catch (e) { err = e.message; }
  return { runDir, err };
}

function verdict(label, runDir, err, secrets) {
  const a = path.join(runDir, 'analysis');
  if (!fs.existsSync(a)) return { label, v: 'NO-ANALYSIS(' + (err || '') + ')', files: [] };
  const hits = L.scan(a, secrets);
  return { label, v: hits.length ? 'LEAK' : 'clean', files: [...new Set(hits.map((h) => h.file))] };
}

const R = [];
function G(label, args, secrets) {
  const { runDir, err } = build('at' + R.length, args);
  const r = verdict(label, runDir, err, secrets);
  R.push(r);
  console.log((r.v === 'LEAK' ? 'LEAK ' : 'clean') + '  ' + label + (r.files.length ? '  [' + r.files.join(', ') + ']' : ''));
}

const P = 'Rq01xK2mVpR4t';  // opaque mixed alnum
const U = '550e8400-e29b-41d4-a716-446655440000';
const HB = 'f3a7b1c9d2e40586a1b2c3d4';                 // 24-hex (session-id form)
const H32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const DASH = 'Zq02xK2m-VpR4tYw8';
const LOWER = 'abcdefgh1234_5678';

console.log('== attack table (production runOrganize) ==');
G('G01 field=path, value=opaque token (struct/CSS path id)', { ws: ['<div id="' + P + '">'], struct: mkStruct('body>div#' + P) }, [P]);
G('G02 field=path, value=uuid (analytics/UAID form)', { struct: mkStruct('body>div#' + U) }, [U]);
G('G03 field=path, value=dash-pair token', { struct: mkStruct('body>div#' + DASH) }, [DASH]);
G('G04 field=path, value=24-hex session id', { struct: mkStruct('body>div#' + HB) }, [HB]);
G('G05 netBody leaf = bare 24-hex (whole-string hex guard)', { blobs: { 'blobs/b.txt': HB } }, [HB]);
G('G06 netBody leaf = bare 32-hex', { blobs: { 'blobs/b.txt': H32 } }, [H32]);
G('G07 netBody text: opaque token + %XX in same string', { blobs: { 'blobs/b.txt': 'note=a%20b cfg ' + P } }, [P]);
G('G08 netBody text: percent-encoded map key in prose', { blobs: { 'blobs/b.txt': 'log data=' + encodeURIComponent(JSON.stringify({ sessionMap: { [P]: {} } })) } }, [P]);
G('G09 netBody text: form-urlencoded bracket map key (no %XX)', { blobs: { 'blobs/b.txt': 'a=1&data[sessionMap][' + P + ']=2' } }, [P]);
G('G10 netBody text: form-urlencoded bracket map key + %XX elsewhere', { blobs: { 'blobs/b.txt': 'a=1&data[sessionMap][' + P + ']=2&x=a%20b' } }, [P]);
G('G11 ws frame: INI section name + %XX elsewhere', { ws: ['cfg=hello%20world\n[' + P + ']\nu=sa'] }, [P]);
G('G12 ws frame: INI section name (no %XX)', { ws: ['cfg=hello world\n[' + P + ']\nu=sa'] }, [P]);
G('G13 ws frame: JSON pointer segment + %XX elsewhere', { ws: ['{"$ref":"#/defs/' + P + '","pad":"a%20b"}'] }, [P]);
G('G14 ws frame: JSON pointer segment (no %XX)', { ws: ['{"$ref":"#/defs/' + P + '","pad":"a b"}'] }, [P]);
G('G15 ws frame: plain JSON map key + %XX in same string', { ws: ['{"sessionMap":{"' + P + '":{}},"pad":"a%20b"}'] }, [P]);
G('G16 ws frame: plain JSON map key (control)', { ws: ['{"sessionMap":{"' + P + '":{}},"pad":"a b"}'] }, [P]);
G('G17 ws frame: opaque token in value position + %XX', { ws: ['cfg ' + P + ' note=x%2Fy'] }, [P]);
G('G18 ws frame: opaque token in value position (control)', { ws: ['cfg ' + P + ' note=x y'] }, [P]);
G('G19 downloads.textHeadSample percent-encoded map key', { downloads: [{ textHeadSample: 'data=%7B%22sessionMap%22%3A%7B%22' + P + '%22%3A%7B%7D%7D%7D', sourceType: 'xhr', state: 'completed', suggestedFilename: 'r.csv' }] }, [P]);
G('G20 lower+underscore random token in path field (registered residual)', { struct: mkStruct('body>div#' + LOWER) }, [LOWER]);
G('G21 netBody JSON with object-key secret (control, covered class)', { blobs: { 'blobs/b.json': JSON.stringify({ sessionMap: { [P]: {} } }) } }, [P]);
G('G22 queryKeys[] string[] form (round-5 class)', { extra: [{ kind: 'net.request', ts: BASE_TS + 500, page, requestId: 'rq', url: 'https://fixture.local/q?' + P + '=1', method: 'GET', resourceType: 'xhr' }] }, [P]);
G('G23 coverage/discovery path with opaque element id through action target.path', { struct: mkStruct('body>div#' + P) }, [P]);
G('G24 hex-ish 16-char string used as whole netBody leaf (sha256-like)', { blobs: { 'blobs/b.txt': sha256like(1) } }, [sha256like(1)]);

function mkStruct(p) {
  return {
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: page.url, title: 'app', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: p, role: 'button', name: 'go' }] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 2, textChars: 2, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
}

console.log('\nleaks: ' + R.filter((r) => r.v === 'LEAK').length + ' / ' + R.length);
fs.writeFileSync(path.join(__dirname, 'attacktable.out.txt'), R.map((r) => `${r.v}\t${r.label}\t${r.files.join(',')}`).join('\n'), 'utf8');
