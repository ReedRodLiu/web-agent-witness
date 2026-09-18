/**
 * Independent fixture builder for reviewer probe (read-only against repo src).
 * Builds a raw run dir; caller mutates snap.mark rows / blobs to trigger the
 * omittedInBundle.reason branches, then calls runOrganize.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = 1788416000000;
const LOGIN = 'https://fx.local/login';
const LIST = 'https://fx.local/list?token=DEMOTOKEN12345678';

function sha8(s) { return crypto.createHash('sha256').update(s).digest('hex').slice(0, 8); }

function structDoc(url, title, tree) {
  return {
    format: 'struct-v0.1', v: 1, capturedAt: BASE, url, title,
    viewport: { width: 1280, height: 720 }, guardrails: {}, legend: { x: 'demo' },
    tree, landmarks: [], dialogOpen: 0, frames: [],
    meta: { visited: 1, nodes: 9, textChars: 40, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
}

/**
 * @param {object} o
 * @param {boolean} [o.withWs]  add WS frames (for payloadTruncated probe)
 * @param {number}  [o.wsLen]   text frame length
 */
function makeRun(o = {}) {
  const manifest = require(path.join(__dirname, '..', '..', 'dist', 'src', 'manifest.js'));
  const runIdMod = require(path.join(__dirname, '..', '..', 'dist', 'src', 'run-id.js'));
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev16f-')), runIdMod.generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  manifest.createManifest(runDir, {
    mode: 'demo', startedAt: BASE, targetUrl: LOGIN, tool: { capture: 'v0.1.0' },
    capture: { status: 'sealed', sealReason: 'float-stop' },
  });

  const tree = { tag: 'body', path: 'body', kids: [{ t: 'hello' }] };
  // three snapshots: 1 important, 2 identity-rep, 3 neither
  const snaps = [
    { seq: 3, snapshotId: 'snap-00001', url: LOGIN, title: 'login', why: 'nav', important: 1 },
    { seq: 7, snapshotId: 'snap-00002', url: LIST, title: 'list', why: 'nav', important: 1 },
    { seq: 11, snapshotId: 'snap-00003', url: LIST, title: 'list', why: 'dom-change', important: 0 },
  ];

  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE, recv: BASE + 1, page: { url: LOGIN, title: '' } },
    { v: 1, seq: 2, kind: 'action.page-open', ts: BASE + 10, recv: BASE + 11, page: { url: LOGIN, title: '' } },
  ];

  for (const s of snaps) {
    const json = JSON.stringify(structDoc(s.url, s.title, tree));
    fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', s.snapshotId + '.json'), json, 'utf8');
    fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', s.snapshotId + '-v.png'), 'PNG-' + s.snapshotId, 'utf8');
    rows.push({
      v: 1, seq: s.seq, kind: 'snap.mark', ts: BASE + s.seq * 100, recv: BASE + s.seq * 100 + 1,
      page: { url: s.url, title: s.title }, url: s.url,
      snapshotId: s.snapshotId, why: s.why, important: s.important,
      shot: { ref: { file: 'blobs/shot/' + s.snapshotId + '-v.png', sha256: 'a'.repeat(8), size: 10 } },
      struct: { ref: { file: 'blobs/struct/' + s.snapshotId + '.json', sha256: sha8(json), size: json.length }, format: 'struct-v0.1', budgetHit: false, nodes: 9, frames: 0, landmarks: 0 },
    });
  }
  // long-shot on snap-00002 (non-rep for shots is snap-00003 only) -> keep detection simple: attach to snap-00001
  const longFile = 'blobs/shot/snap-00001-full.jpg';
  fs.writeFileSync(path.join(rawDir, longFile), 'JPG-FULL', 'utf8');
  const s1 = rows.find((r) => r.snapshotId === 'snap-00001');
  s1.longShot = { chunkCount: 1, chunks: [{ index: 0, y: 0, heightPx: 2000, ref: { file: longFile, sha256: 'b'.repeat(8), size: 10 } }], pageHeightPx: 2000, pageWidthPx: 1280, chunkPx: 16384, reminderBytes: 10485760, oversize: false };

  if (o.withWs) {
    const txt = 'A'.repeat(o.wsLen);
    rows.push({
      v: 1, seq: 20, kind: 'net.ws.frame', ts: BASE + 2000, recv: BASE + 2001, page: { url: LIST, title: '' },
      url: LIST, cdpRequestId: 'w1', wsUrl: 'wss://fx.local/ws', direction: 'received', opcode: 1, size: txt.length,
      payload: { text: txt }, src: 'ws', tsSrc: 'cdp-mono',
    });
  }
  const next = 100;
  rows.push({ v: 1, seq: next, kind: 'meta.seal', ts: BASE + 9000, recv: BASE + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: rows.length + 1 });
  rows.sort((a, b) => a.seq - b.seq);
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return { runDir, rawDir };
}

function readTimeline(rawDir) {
  const p = path.join(rawDir, 'timeline.ndjson');
  return fs.readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}
function writeTimeline(rawDir, rows) {
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
}
function pageStates(runDir) {
  const p = path.join(runDir, 'analysis', 'evidence', 'page-states.ndjson');
  return fs.readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}

module.exports = { makeRun, readTimeline, writeTimeline, pageStates, BASE, LOGIN, LIST };
