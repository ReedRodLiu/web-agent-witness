#!/usr/bin/env node
/**
 * Dual-engine measurement on a synthetic run containing NAMED credential controls in a struct copy,
 * plus submit.fields credential keys — isolates the effect of the 5-round redaction.ts changes.
 * Usage: node dual-seam.js <engineRoot>
 */
const fs = require('fs'), os = require('os'), path = require('path');
const ENG = process.argv[2];
const { runOrganize } = require(ENG + '/dist/src/organize/organize-cli.js');
const { createManifest } = require(ENG + '/dist/src/manifest.js');
const { generateRunId } = require(ENG + '/dist/src/run-id.js');

const SECRET = 'REVSECRET_gamma_0003';
const SESS = 'REVSESSION_alpha_0001';
const TOK = 'REVTOK_alpha_0002';
const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev16dual-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(rawDir, { recursive: true });
createManifest(runDir, { mode: 'demo', startedAt: 1, targetUrl: 'https://rev.local/login', tool: {}, capture: { status: 'sealed' } });

const tree = { tag: 'body', path: 'body', kids: [
  { tag: 'input', path: 'i#1', name: 'access_token', value: TOK },
  { tag: 'input', path: 'i#2', name: 'jsessionid', value: SESS },
  { tag: 'input', path: 'i#3', name: 'client_secret', value: SECRET },
  { tag: 'input', path: 'i#4', name: 'qty', value: '7' },
] };
const doc = { format: 'struct-v0.1', v: 1, capturedAt: 1, url: 'https://rev.local/list?token=' + TOK, title: '配置页', viewport: { width: 1, height: 1 }, guardrails: {}, legend: { '文本块 {t}': '{t:"…"}' }, tree, landmarks: [], dialogOpen: 0, frames: [], meta: {} };
fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify(doc), 'utf8');
fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'PNG', 'utf8');

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: 1, recv: 1, page: { url: 'https://rev.local/', title: '' } },
  { v: 1, seq: 2, kind: 'action.page-open', ts: 2, recv: 3, page: { url: 'https://rev.local/', title: '' } },
  { v: 1, seq: 3, kind: 'action.submit', ts: 4, recv: 5, page: { url: 'https://rev.local/', title: '' },
    target: { tag: 'FORM' }, fields: [
      { name: 'access_token', type: 'text', value: TOK },
      { name: 'jsessionid', type: 'text', value: SESS },
      { name: 'client_secret', type: 'text', value: SECRET },
      { name: 'qty', type: 'text', value: '7' },
    ] },
  { v: 1, seq: 4, kind: 'snap.mark', ts: 6, recv: 7, page: { url: 'https://rev.local/list?token=' + TOK, title: '配置页' }, snapshotId: 'snap-00001', why: 'nav', important: 1,
    stable: { waitMs: 1, readyState: 'complete' },
    shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
    struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 }, format: 'struct-v0.1', nodes: 4, frames: 0, landmarks: 0 } },
  { v: 1, seq: 5, kind: 'meta.seal', ts: 8, recv: 9, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
];
fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
runOrganize(runDir);
const A = path.join(runDir, 'analysis');
const out = { engine: ENG, runDir };
for (const f of ['index.json', 'pages.json', 'evidence/actions.ndjson', 'evidence/structs/snap-00001.json', 'redaction/log.json']) {
  try { out[f] = fs.readFileSync(path.join(A, f), 'utf8'); } catch { out[f] = null; }
}
const blob = Object.values(out).filter((v) => typeof v === 'string').join('\n');
out.leaks = { secret: blob.includes(SECRET), session: blob.includes(SESS), token: blob.includes(TOK) };
fs.writeFileSync(process.env.OUTFILE, JSON.stringify(out, null, 1));
console.log(ENG + ' => leaks ' + JSON.stringify(out.leaks));
