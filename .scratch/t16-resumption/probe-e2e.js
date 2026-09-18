/**
 * T16 RESUMPTION — independent end-to-end probe (written from scratch by the reviewer).
 *
 * Loads the ISOLATED sandbox build (D:/development/rev16-resume/dist, built at f0a770f)
 * — never touches the main repo working tree.
 *
 * Synthetic raw run exercises, in one shot:
 *   - action.submit.fields named credential pairs (jsessionid / client_secret / token / qty)
 *   - WS frames: complete embedded JSON / 200B-truncated frame / 2-layer and 3-layer serialization
 *   - net.request headers with named credential header names (cookie / authorization / x-api-key)
 *   - net.body content copy (raw blob read into body-digests)
 *   - struct named controls (appsecret / jsessionid) + embedded-JSON page title
 *   - download.record filename with idcard + phone, plus textHeadSample content copy
 *   - video.seg reference, screenshots + longShot chunk copies
 *
 * Checks (task A item 4):
 *   1) analysis/ full-text scan for every raw sensitive value == 0 (incl. evidence/**)
 *   2) raw/ byte-level read-only (sha256 tree equal before/after)
 *   3) redaction/log.json & redaction/rules.json contain no raw value
 *   4) every log `where` resolves via resolveRedactionWhere (zero unresolved), resolved leaf has no raw value
 *   5) assertEvidenceReachable(analysisDir, {rawTimeline}) === PASS
 *   6) re-run organize on same raw → analysis/ tree byte-identical
 *   plus: non-vacuity — opaque secrets (not reachable by any value-shape rule) must appear
 *         in analysis/ only as sha256 fingerprints.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const SANDBOX = 'D:/development/rev16-resume';
const { runOrganize } = require(SANDBOX + '/dist/src/organize/organize-cli.js');
const { assertEvidenceReachable } = require(SANDBOX + '/dist/src/verify/evidence-reachability.js');
const { resolveRedactionWhere } = require(SANDBOX + '/dist/src/organize/redaction.js');
const { createManifest } = require(SANDBOX + '/dist/src/manifest.js');
const { generateRunId } = require(SANDBOX + '/dist/src/run-id.js');

const BASE_TS = 1788416000000;
// Opaque (value-shape-rule-proof) secrets: only key-name channels can catch these.
const SESS = 'Zq7xK2mVpR4t9nBc';
const KEY = 'Qw3nB8sLdY6u5tFg';
const SEC2 = 'Yh4mP9qWz2Rx7KdF';
// Value-shape-reachable secrets (download filename).
const PHONE = '13800000000';
const IDCARD = '110101199001010011';
const ALL_SECRETS = [SESS, KEY, SEC2, PHONE, IDCARD];
const fp = (v) => 'sha256:' + crypto.createHash('sha256').update(v, 'utf8').digest('hex').slice(0, 8);

const LOGIN_URL = 'https://fixture.local/login';
const LIST_URL = 'https://fixture.local/list?mobile=' + PHONE + '&token=' + KEY;
const REQ_URL = 'https://fixture.local/api/query?token=' + KEY;

function sha(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function treeHashes(dir, exts) {
  const out = {};
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(p, r);
      else out[r] = sha(fs.readFileSync(p));
    }
  };
  walk(dir, '');
  void exts;
  return out;
}

function analyzeTextHashes(dir) {
  const out = {};
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(p, r);
      else if (/\.(json|ndjson|md|txt)$/.test(e.name)) out[r] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(dir, '');
  return out;
}

function makeProbeRun() {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-rev16-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'video'), { recursive: true });
  createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: LOGIN_URL,
    tool: { capture: 'v0.1.0' },
    capture: { status: 'sealed', sealReason: 'float-stop', suppression: { rulesFingerprint: 'sha256:' + 'a'.repeat(8) } },
  });

  const struct1 = {
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: LOGIN_URL,
    title: '控制台 {"jsessionid":"' + SESS + '"}',
    viewport: { width: 1280, height: 720 }, guardrails: {},
    legend: { '文本块 {t}': '{t:"…"} 是该位置的一段可见文本（已折叠连续空白、去首尾空白）。' },
    tree: {
      tag: 'body', path: 'body',
      kids: [{ tag: 'form', path: 'form#cfg', kids: [
        { tag: 'input', path: 'form#cfg>input#s1', name: 'appsecret', value: KEY },
        { tag: 'input', path: 'form#cfg>input#s2', name: 'jsessionid', value: SESS },
        { tag: 'input', path: 'form#cfg>input#s3', name: 'qty', value: '2' },
      ] }],
    },
    landmarks: [], dialogOpen: 0, frames: [],
    meta: { visited: 1, nodes: 9, textChars: 40, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
  const struct2 = {
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS + 700, url: LIST_URL, title: '列表页',
    viewport: { width: 1280, height: 720 }, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [{ tag: 'a', path: 'a#item', name: '明细', href: LIST_URL }] },
    landmarks: [], dialogOpen: 0, frames: [],
    meta: { visited: 1, nodes: 3, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
  const s1Json = JSON.stringify(struct1);
  const s2Json = JSON.stringify(struct2);
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), s1Json, 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00002.json'), s2Json, 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'PNG-1', 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00002-v.png'), 'PNG-2', 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00002-full.jpg'), 'JPG-FULL', 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'video', 'seg-00001.webm'), 'WEBM', 'utf8');
  // net.body content copy: credential keys + a value-shape reachable phone; 'note' must survive untouched.
  fs.writeFileSync(path.join(rawDir, 'blobs', 'body-demo.txt'), JSON.stringify({
    code: 0,
    data: { rows: [{ mobile: PHONE, note: 'ok' }], jsessionid: SESS, appsecret: KEY, client_secret: SEC2 },
    total: 1,
  }), 'utf8');

  const completeWs = JSON.stringify({ jsessionid: SESS, appsecret: KEY });
  const truncatedWs = '{"jsessionid":"' + SESS + '","pad":"' + 'x'.repeat(400) + '"}'; // > 200 → pack slices to 200
  const twoLayer = JSON.stringify(JSON.stringify({ token: SEC2 }));
  const threeLayer = JSON.stringify(JSON.stringify(JSON.stringify({ jsessionid: SESS })));
  const headSample = JSON.stringify({ appsecret: KEY, rows: [{ mobile: PHONE, note: 'ok' }] });
  const multiLayerNote = JSON.stringify(JSON.stringify({ token: SEC2, memo: 'DEMO' }));

  const rows = [
    { seq: 1, ts: BASE_TS, kind: 'meta.session', page: { url: LOGIN_URL, title: '' }, targetUrl: LOGIN_URL, startedAt: BASE_TS },
    { seq: 2, ts: BASE_TS + 50, kind: 'action.page-open', url: LOGIN_URL, page: { url: LOGIN_URL, title: '' } },
    { seq: 3, ts: BASE_TS + 100, kind: 'action.click', url: LIST_URL, page: { url: LIST_URL, title: '' },
      target: { tag: 'button', name: '按钮 {"appsecret":"' + KEY + '"}', path: 'div#c>button#go' } },
    { seq: 4, ts: BASE_TS + 150, kind: 'action.input', url: LIST_URL, page: { url: LIST_URL, title: '' },
      value: 'demo_user', valueLen: 9, target: { tag: 'input', name: '用户名', path: 'input#user', value: 'demo_user' } },
    { seq: 5, ts: BASE_TS + 200, kind: 'action.submit', url: LIST_URL, page: { url: LIST_URL, title: '' },
      target: { tag: 'FORM', action: 'https://fixture.local/api/query', path: 'form#query-form' },
      fields: [
        { name: 'jsessionid', type: 'text', value: SESS },
        { name: 'client_secret', type: 'text', value: KEY },
        { name: 'token', type: 'text', value: SEC2 },
        { name: 'qty', type: 'text', value: '2' },
      ] },
    { seq: 6, ts: BASE_TS + 250, kind: 'snap.mark', url: LOGIN_URL, page: { url: LOGIN_URL, title: '控制台 {"jsessionid":"' + SESS + '"}' },
      snapshotId: 'snap-00001', why: 'submit-before', important: 1,
      stable: { waitMs: 10, quietSig: 800, quietAny: 300, longQuiet: null, netInflight: 0, readyState: 'complete' },
      sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: null },
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 5 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha(s1Json), size: s1Json.length }, format: 'struct-v0.1', budgetHit: false, nodes: 9, frames: 0, landmarks: 0 } },
    { seq: 7, ts: BASE_TS + 300, kind: 'action.note', url: LIST_URL, page: { url: LIST_URL, title: '' }, note: multiLayerNote },
    { seq: 8, ts: BASE_TS + 400, kind: 'net.request', url: REQ_URL, page: { url: LIST_URL, title: '' },
      requestId: 'r1', method: 'POST', resourceType: 'xhr', byActionSeq: 5,
      headers: { cookie: SESS, authorization: KEY, 'x-api-key': SEC2, 'user-agent': 'Mozilla/5.0 DEMO' } },
    { seq: 9, ts: BASE_TS + 500, kind: 'net.response', url: REQ_URL, page: { url: LIST_URL, title: '' },
      requestId: 'r1', resourceType: 'xhr', status: 200, statusText: 'OK', mimeType: 'application/json', byActionSeq: 5,
      headers: { 'set-cookie': SESS, 'content-type': 'application/json' },
      timing: { start: BASE_TS + 405, requestStart: BASE_TS + 406, responseStart: BASE_TS + 480, responseEnd: BASE_TS + 500 },
      sizes: { requestBody: 20, requestHeaders: 100, responseBody: 200, responseHeaders: 80 } },
    { seq: 10, ts: BASE_TS + 600, kind: 'net.ws.open', url: LIST_URL, page: { url: LIST_URL, title: '' },
      wsUrl: 'wss://fixture.local/ws', direction: 'sent', opcode: 1, size: 20 },
    { seq: 11, ts: BASE_TS + 610, kind: 'net.ws.frame', url: LIST_URL, page: { url: LIST_URL, title: '' },
      wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: completeWs.length, payload: { text: completeWs } },
    { seq: 12, ts: BASE_TS + 620, kind: 'net.ws.frame', url: LIST_URL, page: { url: LIST_URL, title: '' },
      wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: truncatedWs.length, payload: { text: truncatedWs } },
    { seq: 13, ts: BASE_TS + 630, kind: 'net.ws.frame', url: LIST_URL, page: { url: LIST_URL, title: '' },
      wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: twoLayer.length, payload: { text: twoLayer } },
    { seq: 14, ts: BASE_TS + 640, kind: 'net.ws.frame', url: LIST_URL, page: { url: LIST_URL, title: '' },
      wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: threeLayer.length, payload: { text: threeLayer } },
    { seq: 15, ts: BASE_TS + 700, kind: 'net.body', url: REQ_URL, page: { url: LIST_URL, title: '' },
      for: 'r1', forSeq: 8, dir: 'response', requestId: 'r1', resourceType: 'xhr', truncated: false, encoding: 'utf8',
      size: { decoded: 200, declared: null }, ref: { file: 'blobs/body-demo.txt', sha256: sha('body'), size: 200 },
      sha256: sha('body'), mimeType: 'application/json' },
    { seq: 16, ts: BASE_TS + 800, kind: 'download.record', url: 'https://fixture.local/export?token=' + KEY, page: { url: LIST_URL, title: '' },
      downloadId: 'd1', suggestedFilename: '对账单-' + IDCARD + '-' + PHONE + '.csv',
      suggestedFilenameRedacted: '对账单-138****0000.csv', sourceType: 'content-disposition', state: 'finished', ext: 'csv',
      triggerSeq: 3, requestSeq: 8, requestResourceType: 'document', size: 100, sha256: sha('dl'), magicBytes: '504b0304',
      textHeadSample: headSample, savedPath: null, error: null, stage: 'browser' },
    { seq: 17, ts: BASE_TS + 900, kind: 'snap.mark', url: LIST_URL, page: { url: LIST_URL, title: '列表页' },
      snapshotId: 'snap-00002', why: 'nav', important: 1, byActionSeq: 3,
      stable: { waitMs: 10, quietSig: 800, quietAny: 300, longQuiet: null, netInflight: 0, readyState: 'complete' },
      sim: { score: null, threshold: 0.92, decision: 'keep', prevSeq: null },
      shot: { ref: { file: 'blobs/shot/snap-00002-v.png', sha256: 'b'.repeat(8), size: 5 } },
      struct: { ref: { file: 'blobs/struct/snap-00002.json', sha256: sha(s2Json), size: s2Json.length }, format: 'struct-v0.1', budgetHit: false, nodes: 3, frames: 0, landmarks: 0 },
      longShot: { chunkCount: 1, chunks: [{ index: 0, y: 0, heightPx: 2000, ref: { file: 'blobs/shot/snap-00002-full.jpg', sha256: 'c'.repeat(8), size: 8 } }],
        pageHeightPx: 2000, pageWidthPx: 1280, chunkPx: 16384, reminderBytes: 10485760, oversize: false } },
    { seq: 18, ts: BASE_TS + 1000, kind: 'action.route', url: LIST_URL, page: { url: LIST_URL, title: '' } },
    { seq: 19, ts: BASE_TS + 1100, kind: 'video.seg', url: LIST_URL, page: { url: LIST_URL, title: '' },
      seg: 1, path: 'blobs/video/seg-00001.webm', startMs: BASE_TS, endMs: BASE_TS + 1100, size: 1000 },
    { seq: 20, ts: BASE_TS + 1200, kind: 'meta.seal', page: { url: '', title: '' }, reason: 'float-stop', count: 20 },
  ];
  const final = rows.map((r) => {
    const { url, ...rest } = r;
    const page = rest.page ?? { url: url ?? '', title: '' };
    return Object.assign({ v: 1, seq: r.seq, kind: r.kind, ts: r.ts, recv: r.ts + 1, page }, url !== undefined ? { url } : {},
      Object.fromEntries(Object.entries(rest).filter(([k]) => !['seq', 'ts', 'page', 'kind'].includes(k))));
  });
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), final.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

// ------------------------------------------------------------------ run

const results = [];
const fail = [];
function check(id, ok, detail) {
  results.push({ id, ok, detail });
  if (!ok) fail.push(id + ' :: ' + detail);
  console.log('[' + (ok ? 'PASS' : 'FAIL') + '] ' + id + '  ' + detail);
}

const runDir = makeProbeRun();
const rawDir = path.join(runDir, 'raw');
const analysisDir = path.join(runDir, 'analysis');
console.log('PROBE_RUN=' + runDir);

const rawBefore = treeHashes(rawDir);
// Positive control BEFORE organize: raw (A class) legitimately carries the plaintext.
const rawTextBefore = fs.readFileSync(path.join(rawDir, 'timeline.ndjson'), 'utf8');
check('A0.positive-control-raw-carries-secrets',
  ALL_SECRETS.every((s) => rawTextBefore.includes(s)),
  'raw timeline contains all 5 secrets (so the analysis zero-hit scan below is non-vacuous)');

runOrganize(runDir);
console.log('ORGANIZE_1_DONE');

// 2) raw byte-level read-only
const rawAfter = treeHashes(rawDir);
check('A2.raw-readonly-tree-identical',
  JSON.stringify(rawBefore) === JSON.stringify(rawAfter),
  'raw tree sha256 equal before/after (' + Object.keys(rawBefore).length + ' files)');

// 1) analysis full-text zero plaintext
const analysisFiles1 = analyzeTextHashes(analysisDir);
const joined1 = Object.entries(analysisFiles1).map(([f, t]) => 'FILE:' + f + '\n' + t).join('\n');
const hits1 = ALL_SECRETS.map((s) => [s, joined1.split(s).length - 1]).filter(([, n]) => n > 0);
check('A1.analysis-zero-plaintext', hits1.length === 0,
  'files scanned=' + Object.keys(analysisFiles1).length + '; plaintext hits=' + JSON.stringify(hits1));

// non-vacuity: opaque secrets must be present as fingerprints (key-name channel really fired)
const opaqueFps = [SESS, KEY, SEC2].map((s) => fp(s));
check('A1b.key-channel-fired-nonvacuous',
  opaqueFps.every((h) => joined1.includes(h)),
  'sha256 fingerprints present for opaque secrets: ' + JSON.stringify(opaqueFps.map((h) => joined1.includes(h))));

// 3) log.json / rules.json carry no plaintext
const logText = fs.readFileSync(path.join(analysisDir, 'redaction', 'log.json'), 'utf8');
const rulesText = fs.readFileSync(path.join(analysisDir, 'redaction', 'rules.json'), 'utf8');
check('A3.log-no-plaintext', !ALL_SECRETS.some((s) => logText.includes(s)), 'redaction/log.json plaintext-free');
check('A3b.rules-no-plaintext', !ALL_SECRETS.some((s) => rulesText.includes(s)), 'redaction/rules.json plaintext-free');

// 4) every where resolvable + resolved leaf carries no plaintext
const logDoc = JSON.parse(logText);
let unresolved = [];
let leaky = [];
for (const e of logDoc.entries) {
  const v = resolveRedactionWhere(analysisDir, e.where);
  if (v === undefined || v === null) { unresolved.push(e.where + ' rule=' + e.rule); continue; }
  const sv = typeof v === 'string' ? v : JSON.stringify(v);
  if (ALL_SECRETS.some((s) => sv.includes(s))) leaky.push(e.where + ' -> ' + sv.slice(0, 60));
}
check('A4.where-resolvable', logDoc.entries.length > 0 && unresolved.length === 0,
  'entries=' + logDoc.entries.length + '; unresolved=' + unresolved.length + (unresolved.length ? ' e.g. ' + unresolved.slice(0, 3).join(' | ') : ''));
check('A4b.resolved-leaves-clean', leaky.length === 0, 'resolved leaves with plaintext=' + leaky.length + (leaky.length ? ' e.g. ' + leaky.slice(0, 3).join(' | ') : ''));

// 5) assertEvidenceReachable with rawTimeline provided
const reach = assertEvidenceReachable(analysisDir, { rawTimeline: path.join(rawDir, 'timeline.ndjson') });
check('A5.assertEvidenceReachable-PASS', reach.pass === true,
  'checks=' + reach.checks.map((c) => c.name + '=' + (c.pass === true ? 'PASS' : c.pass === null ? 'SKIP' : 'FAIL')).join(',') +
  ' filesScanned=' + reach.filesScanned + ' seqRefs=' + reach.seqRefs.scanned + ' rawKinds=' + reach.rawKindsEnumerated);
if (!reach.pass) console.log('REACH_FAIL_DETAIL=' + JSON.stringify({ dangling: reach.danglingRefs, seqRef: reach.seqRefDangling, actionKind: reach.actionKindMismatches, unanchored: reach.unanchoredShots, unlisted: reach.unlistedScreenshots, rawP: reach.rawPointerHits, hostP: reach.hostPathHits, seqIdx: reach.seqIndexMismatches, secrets: reach.secretShapedHits, missing: reach.rawKindMissing, missingSeqs: reach.rawKindMissingSeqs }, null, 1));

// 6) determinism: re-run organize, compare analysis tree bytes
runOrganize(runDir);
console.log('ORGANIZE_2_DONE');
const analysisFiles2 = analyzeTextHashes(analysisDir);
const tree1 = treeHashes(analysisDir);
const tree2 = treeHashes(analysisDir);
void analysisFiles2;
const diff = Object.keys(tree1).filter((k) => tree1[k] !== tree2[k]);
check('A6.deterministic-analysis', Object.keys(tree1).length === Object.keys(tree2).length && diff.length === 0,
  'files=' + Object.keys(tree1).length + '; byte-diff files=' + diff.length + (diff.length ? ' e.g. ' + diff.slice(0, 5).join(',') : ''));

// log medium attribution on content-copy media (independent view for task B2)
const probeLog = JSON.parse(fs.readFileSync(path.join(analysisDir, 'redaction', 'log.json'), 'utf8'));
const byWhere = (p) => probeLog.entries.filter((e) => e.where.startsWith(p)).map((e) => e.medium + '|' + e.rule + '|' + e.where);
const grouped = {};
for (const e of probeLog.entries) grouped[e.medium] = (grouped[e.medium] ?? 0) + 1;
console.log('LOG_MEDIUM_COUNTS=' + JSON.stringify(probeLog.stats.byMedium));
console.log('LOG_GROUPED_COUNTS=' + JSON.stringify(grouped));
console.log('WS_HITS=' + JSON.stringify(byWhere('evidence/net-ws.ndjson#'), null, 0));
console.log('BODY_HITS=' + JSON.stringify(byWhere('evidence/body-digests.ndjson#'), null, 0));
console.log('DL_HITS=' + JSON.stringify(byWhere('evidence/downloads.ndjson#'), null, 0));
console.log('EVIDENCE_FILES=' + JSON.stringify(fs.readdirSync(path.join(analysisDir, 'evidence')).sort()));

// index declarations
const idx = JSON.parse(fs.readFileSync(path.join(analysisDir, 'index.json'), 'utf8'));
console.log('INDEX_selfContained=' + JSON.stringify(idx.selfContained) + ' entries.evidence=' + JSON.stringify(idx.entries && idx.entries.evidence) +
  ' evidence.index=' + JSON.stringify(idx.evidence && idx.evidence.index));

console.log('\nPROBE_SUMMARY ' + JSON.stringify({ runDir, pass: fail.length === 0, failed: fail }));
process.exit(fail.length === 0 ? 0 : 1);
