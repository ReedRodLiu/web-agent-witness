#!/usr/bin/env node
/**
 * Reviewer-authored probe. Uses SANDBOX production build (rev-16e/dist) to organize a synthetic run
 * and then makes HANDS-ON observations of the three mandatory seams + ADR-0003 + honesty.
 * No production assertion helpers are used for the verdicts below (raw JSON is inspected directly).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const SANDBOX = 'D:/development/wb-wt/rev-16e';
const { runOrganize } = require(SANDBOX + '/dist/src/organize/organize-cli.js');
const { createManifest } = require(SANDBOX + '/dist/src/manifest.js');
const { generateRunId } = require(SANDBOX + '/dist/src/run-id.js');
const { resolveRedactionWhere } = require(SANDBOX + '/dist/src/organize/redaction.js');

const BASE_TS = 1788416000000;
const DEMO = {
  phone: '13800000000',
  idcard: '110101199001010011',
  token: 'DEMOtoken12345678',
  session: 'DEMO_SESSION_ABC',
  stalePreview: '对账单-138****0000.csv',
  filenameIdcard: '对账单-110101199001010011.csv',
  plain: 'zhangsanfeng',
};
const LOGIN = 'https://fixture.local/login';
const LIST = 'https://fixture.local/list?mobile=' + DEMO.phone + '&token=' + DEMO.token;

const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev16-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(rawDir, { recursive: true });
createManifest(runDir, { mode: 'demo', startedAt: BASE_TS, targetUrl: LOGIN, tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });

function structDoc(url, title, tree) {
  return { format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url, title, viewport: { width: 1280, height: 720 }, guardrails: {}, legend: { '文本块 {t}': '{t:"…"} 是该位置的一段可见文本。' }, tree, landmarks: [], dialogOpen: 0, frames: [], meta: { visited: 1, nodes: 9, textChars: 40, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } };
}
// struct with a NAMED control whose value is a live credential -> pair-aware must catch it
const LOGIN_TREE = { tag: 'body', path: 'body', kids: [
  { tag: 'input', path: 'form#login>input#pw', name: 'password', value: 'PLAINTEXT_PW_ZZZ' },
  { tag: 'input', path: 'form#login>input#tk', name: 'access_token', value: 'PLAINTEXT_TOKEN_ZZZ' },
  { tag: 'input', path: 'form#login>input#plain', name: 'qty', value: '42' },
] };
fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify(structDoc(LOGIN, '登录页', LOGIN_TREE)), 'utf8');
fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'PNG', 'utf8');
fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-full.jpg'), 'JPG', 'utf8');
fs.mkdirSync(path.join(rawDir, 'blobs', 'video'), { recursive: true });
fs.writeFileSync(path.join(rawDir, 'blobs', 'video', 'seg-00001.webm'), 'WEBM', 'utf8');
// body blob: nested JSON containing netBody-scoped credential keys
fs.writeFileSync(path.join(rawDir, 'blobs', 'body-demo.txt'), JSON.stringify({ code: 0, data: { jsessionid: DEMO.session, appsecret: DEMO.token, rows: [{ mobile: DEMO.phone }] } }), 'utf8');

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page: { url: LOGIN, title: '' } },
  { v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, recv: BASE_TS + 11, page: { url: LOGIN, title: '' } },
  // ---- SEAM 1: submit.fields four states ----
  // (a) sensitive name + sensitive value  (b) sensitive name + benign value
  // (c) benign name + sensitive-SHAPED value (value rule fallback)  (d) benign name + benign value
  { v: 1, seq: 3, kind: 'action.submit', ts: BASE_TS + 20, recv: BASE_TS + 21, page: { url: LOGIN, title: '' },
    target: { tag: 'FORM', action: 'https://fixture.local/api/query', path: 'form#query' },
    fields: [
      { name: 'password', type: 'password', value: 'PLAINTEXT_PW_STATE_A' },
      { name: 'access_token', type: 'text', value: 'PLAINTEXT_TOKEN_STATE_B' },
      { name: 'contact', type: 'text', value: DEMO.phone },
      { name: 'qty', type: 'text', value: '2' },
    ] },
  { v: 1, seq: 4, kind: 'action.note', ts: BASE_TS + 30, recv: BASE_TS + 31, page: { url: LOGIN, title: '' }, note: '备注 {"jsessionid":"EMBEDDED_SESSION_ZZZ"}' },
  { v: 1, seq: 5, kind: 'net.request', ts: BASE_TS + 40, recv: BASE_TS + 41, page: { url: LOGIN, title: '' }, url: LIST, requestId: 'r1', method: 'POST', resourceType: 'xhr', headers: { cookie: DEMO.session, authorization: 'Bearer ' + DEMO.token, 'x-amz-security-token': 'AWS_SECRET_ZZZ' }, byActionSeq: 3 },
  { v: 1, seq: 6, kind: 'net.response', ts: BASE_TS + 50, recv: BASE_TS + 51, page: { url: LOGIN, title: '' }, url: LIST, requestId: 'r1', resourceType: 'xhr', status: 200, mimeType: 'application/json', headers: { 'set-cookie': DEMO.session } },
  // WS frame carrying an over-200B JSON payload with credential keys (truncation path)
  { v: 1, seq: 7, kind: 'net.ws.open', ts: BASE_TS + 60, recv: BASE_TS + 61, page: { url: LOGIN, title: '' }, wsUrl: 'wss://fixture.local/ws', direction: 'recv' },
  { v: 1, seq: 8, kind: 'net.ws.frame', ts: BASE_TS + 70, recv: BASE_TS + 71, page: { url: LOGIN, title: '' }, wsUrl: 'wss://fixture.local/ws', direction: 'recv', opcode: 1, size: 400, payload: { text: '{"a":"' + 'x'.repeat(120) + '","jsessionid":"WS_SESSION_LEAK_ZZZ","appsecret":"WS_SECRET_LEAK_ZZZ"}' } },
  { v: 1, seq: 9, kind: 'net.body', ts: BASE_TS + 80, recv: BASE_TS + 81, page: { url: LOGIN, title: '' }, url: LIST, for: 'r1', forSeq: 5, dir: 'response', resourceType: 'xhr', truncated: false, size: { decoded: 200, declared: null }, ref: { file: 'blobs/body-demo.txt' }, mimeType: 'application/json' },
  // ---- SEAM 2: download.record with a STALE capture-era preview ----
  { v: 1, seq: 10, kind: 'download.record', ts: BASE_TS + 90, recv: BASE_TS + 91, page: { url: LOGIN, title: '' }, url: 'https://fixture.local/export?token=' + DEMO.token, downloadId: 'd1', suggestedFilename: DEMO.filenameIdcard, suggestedFilenameRedacted: DEMO.stalePreview, sourceType: 'content-disposition', state: 'finished', ext: 'csv', triggerSeq: 3, requestSeq: 5, size: 10, textHeadSample: '表头 ' + DEMO.phone },
  { v: 1, seq: 11, kind: 'video.seg', ts: BASE_TS + 100, recv: BASE_TS + 101, page: { url: LOGIN, title: '' }, seg: 1, path: 'blobs/video/seg-00001.webm', startMs: BASE_TS, endMs: BASE_TS + 100, size: 4 },
  { v: 1, seq: 12, kind: 'snap.mark', ts: BASE_TS + 110, recv: BASE_TS + 111, page: { url: LOGIN, title: '登录页 ' + DEMO.plain }, snapshotId: 'snap-00001', why: 'nav', important: 1,
    stable: { waitMs: 10, readyState: 'complete' }, sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: null },
    shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
    struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 }, format: 'struct-v0.1', nodes: 3, frames: 0, landmarks: 0 },
    longShot: { chunkCount: 1, chunks: [{ index: 0, y: 0, heightPx: 1321, ref: { file: 'blobs/shot/snap-00001-full.jpg', sha256: 'c'.repeat(8), size: 3 } }] } },
  { v: 1, seq: 13, kind: 'meta.seal', ts: BASE_TS + 200, recv: BASE_TS + 201, page: { url: '', title: '' }, reason: 'float-stop', count: 13 },
].sort((a, b) => a.seq - b.seq);

fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

const res = runOrganize(runDir);
const A = path.join(runDir, 'analysis');

console.log('########## SEAM 1: submit.fields pair-aware (four states) ##########');
const actions = fs.readFileSync(path.join(A, 'evidence/actions.ndjson'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
const submit = actions.find((r) => r.kind === 'action.submit');
console.log(JSON.stringify(submit.fields, null, 1));

console.log('\n########## SEAM 2: suggestedFilenameRedacted authority ##########');
const dl = fs.readFileSync(path.join(A, 'evidence/downloads.ndjson'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
console.log('raw capture preview value   :', DEMO.stalePreview);
console.log('raw authoritative filename  :', DEMO.filenameIdcard);
console.log('package value               :', JSON.stringify(dl[0].suggestedFilenameRedacted));
console.log('package source tag          :', JSON.stringify(dl[0].suggestedFilenameRedactedSource));
console.log('package contentIncluded     :', JSON.stringify(dl[0].contentIncluded));
console.log('== value is stale preview?  :', dl[0].suggestedFilenameRedacted === DEMO.stalePreview);

console.log('\n########## SEAM 3: rulesFingerprint same-source ##########');
const evIdx = JSON.parse(fs.readFileSync(path.join(A, 'evidence/index.json'), 'utf8'));
const listIdx = JSON.parse(fs.readFileSync(path.join(A, 'index.json'), 'utf8'));
const rulesSnap = JSON.parse(fs.readFileSync(path.join(A, 'redaction/rules.json'), 'utf8'));
const fp = {
  'evidence/index.json.redaction.rulesFingerprint': evIdx.redaction.rulesFingerprint,
  'index.json.redaction.fingerprint': listIdx.redaction.fingerprint,
  'index.json.evidence.rulesFingerprint': listIdx.evidence.rulesFingerprint,
  'index.json.evidence.redaction.rulesFingerprint': listIdx.redaction && listIdx.redaction.evidence ? listIdx.redaction.evidence.rulesFingerprint : '(n/a)',
  'redaction/rules.json.rulesFingerprint': rulesSnap.rulesFingerprint,
};
for (const [k, v] of Object.entries(fp)) console.log(' ', k, '=', v);
const vals = Object.values(fp).filter((v) => typeof v === 'string');
console.log('== all identical?', new Set(vals).size === 1);

console.log('\n########## credential leakage scan (package text vs raw originals) ##########');
const secrets = { password: 'PLAINTEXT_PW_STATE_A', token: 'PLAINTEXT_TOKEN_STATE_B', structPw: 'PLAINTEXT_PW_ZZZ', structTok: 'PLAINTEXT_TOKEN_ZZZ', embedded: 'EMBEDDED_SESSION_ZZZ', wsSession: 'WS_SESSION_LEAK_ZZZ', wsSecret: 'WS_SECRET_LEAK_ZZZ', awsHeader: 'AWS_SECRET_ZZZ', bodySession: DEMO.session, bodySecret: DEMO.token, phone: DEMO.phone, idcard: DEMO.idcard };
function walkFiles(d, out = []) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'screenshots') walkFiles(p, out); } else out.push(p); } return out; }
const allText = walkFiles(A).filter((f) => /\.(json|ndjson|md|txt)$/.test(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
for (const [k, v] of Object.entries(secrets)) {
  const hit = allText.includes(v);
  console.log('  ' + (hit ? 'LEAK  ' : 'clean ') + k + ' (' + v + ')');
}

console.log('\n########## ADR-0003: resolveRedactionWhere round-trip on EVERY log entry ##########');
const log = JSON.parse(fs.readFileSync(path.join(A, 'redaction/log.json'), 'utf8'));
let resolved = 0, unresolved = [];
for (const e of log.entries) {
  const v = resolveRedactionWhere(A, e.where);
  if (v === undefined) unresolved.push(e.where);
  else resolved++;
}
console.log('  log entries: ' + log.entries.length + ', resolvable: ' + resolved + ', unresolved: ' + unresolved.length);
if (unresolved.length) console.log('  unresolved: ' + JSON.stringify(unresolved.slice(0, 10), null, 1));
console.log('  (sample where -> value)');
for (const e of log.entries.slice(0, 6)) console.log('    ' + e.where + '  =>  ' + JSON.stringify(resolveRedactionWhere(A, e.where)));

console.log('\n########## HONESTY: media[].produced + notIncluded + declared file list ##########');
console.log('  evidence media =>', JSON.stringify(evIdx.media, null, 1));
console.log('  index.evidence.mediaSummary =>', JSON.stringify(listIdx.evidence.mediaSummary));
console.log('  redaction.stats.files =>', JSON.stringify(listIdx.redaction.stats.files));
const evDir = path.join(A, 'evidence');
console.log('  files actually in evidence/ =>', fs.readdirSync(evDir).sort().join(', '));
console.log('  produced=false entries =>', Object.entries(evIdx.media).filter(([, v]) => v.produced === false).map(([k]) => k).join(', ') || '(none)');

console.log('\n########## RUN DIR for reuse ##########');
console.log(runDir);
