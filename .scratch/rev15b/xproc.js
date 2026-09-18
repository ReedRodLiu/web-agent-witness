const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { runOrganize } = require('D:/development/网页采集/dist/src/organize/organize-cli.js');
const { createManifest } = require('D:/development/网页采集/dist/src/manifest.js');
const { generateRunId } = require('D:/development/网页采集/dist/src/run-id.js');
const BASE = 1788416000000;
const action = process.argv[2];
let runDir = process.argv[3];

function make() {
  runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev15-xp-')), generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  createManifest(runDir, { mode: 'demo', startedAt: BASE, targetUrl: 'https://x.local/', tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  const doc = { format: 'struct-v0.1', v: 1, capturedAt: BASE, url: 'https://x.local/a?token=ABCDEFGHIJKLMNOP', title: '联系 13800000000', viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [{ t: 'x' }] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } };
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify(doc), 'utf8');
  const rows = [
    { seq: 1, kind: 'meta.session', ts: BASE, page: { url: 'https://x.local/', title: '' } },
    { seq: 2, kind: 'action.page-open', ts: BASE + 10, url: 'https://x.local/a' },
    { seq: 3, kind: 'snap.mark', ts: BASE + 100, page: { url: 'https://x.local/a', title: '' }, snapshotId: 'snap-00001', why: 'nav', important: 1, shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 1 } }, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 1 } } },
    { seq: 4, kind: 'meta.seal', ts: BASE + 900, page: { url: '', title: '' }, reason: 'float-stop', count: 4 },
  ];
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 's.png'), 'PNG');
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  console.log(runDir);
}
function hash() {
  const out = {};
  (function walk(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) { const rp = rel ? rel + '/' + e.name : e.name; const p = path.join(d, e.name); if (e.isDirectory()) walk(p, rp); else out[rp] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); } })(path.join(runDir, 'analysis'), '');
  // strip nothing; compare structurally
  console.log(JSON.stringify(out, null, 1));
}
if (action === 'make') make();
else if (action === 'organize') { runOrganize(runDir); }
else if (action === 'hash') hash();
