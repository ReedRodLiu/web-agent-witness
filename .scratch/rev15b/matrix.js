const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { runOrganize } = require('D:/development/网页采集/dist/src/organize/organize-cli.js');
const { createManifest } = require('D:/development/网页采集/dist/src/manifest.js');
const { generateRunId } = require('D:/development/网页采集/dist/src/run-id.js');

const BASE = 1788416000000;
const SEC = 'REVPACK_SECRET_zzz999';
const SESSION = 'REVPACK_SESSION_yyy888';
const PHONE = '13800000000';
const LOGIN = 'https://fixture.local/login';
const LIST = 'https://fixture.local/list?mobile=' + PHONE + '&token=' + SEC;
const sha8 = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);

function writeStruct(rawDir, sid, url, title, tree) {
  const dir = path.join(rawDir, 'blobs', 'struct');
  fs.mkdirSync(dir, { recursive: true });
  const doc = { format: 'struct-v0.1', v: 1, capturedAt: BASE, url, title, viewport: null, guardrails: {}, legend: {}, tree, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 3, textChars: 40, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } };
  fs.writeFileSync(path.join(dir, sid + '.json'), JSON.stringify(doc), 'utf8');
  return JSON.stringify(doc);
}

const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev15-pack-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(rawDir, { recursive: true });
createManifest(runDir, { mode: 'demo', startedAt: BASE, targetUrl: LOGIN, tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });

const tree = {
  tag: 'body', path: 'body',
  kids: [{ tag: 'form', path: 'form#cfg', kids: [
    { tag: 'input', path: 'form#cfg>input#s1', name: 'appsecret', value: SEC },
    { tag: 'input', path: 'form#cfg>input#s2', name: 'jsessionid', value: SESSION },
  ] }],
};
const structJson = writeStruct(rawDir, 'snap-00001', LIST, '配置页', tree);
fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'PNG');
// raw body blob (JSON) for net.body row
fs.mkdirSync(path.join(rawDir, 'blobs', 'body'), { recursive: true });
const bodyText = JSON.stringify({ jsessionid: SESSION, appsecret: SEC, plain: 'ok' });
fs.writeFileSync(path.join(rawDir, 'blobs', 'body', 'b1.json'), bodyText, 'utf8');
const wsPayload = JSON.stringify({ jsessionid: SESSION, appsecret: SEC });
const headSample = JSON.stringify({ client_secret: SEC, rows: [{ mobile: PHONE }] });

const rows = [
  { seq: 1, kind: 'meta.session', ts: BASE, page: { url: LOGIN, title: '' } },
  { seq: 2, kind: 'action.page-open', ts: BASE + 10, url: LOGIN },
  { seq: 3, kind: 'action.submit', ts: BASE + 100, url: LIST,
    target: { tag: 'FORM', action: 'https://fixture.local/api/cfg', path: 'form#cfg' },
    fields: [{ name: 'jsessionid', type: 'text', value: SESSION }, { name: 'client_secret', type: 'text', value: SEC }, { name: 'plain', type: 'text', value: PHONE }] },
  { seq: 4, kind: 'snap.mark', ts: BASE + 200, url: LIST, page: { url: LIST, title: '配置页' },
    snapshotId: 'snap-00001', why: 'submit-before', important: 1,
    stable: { waitMs: 10, quietSig: 800, quietAny: 300, longQuiet: null, netInflight: 0, readyState: 'complete' },
    sim: { score: null, threshold: 0.92, decision: 'bypass-important', prevSeq: null },
    shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 10 } },
    struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha8(structJson), size: structJson.length }, format: 'struct-v0.1', budgetHit: false, nodes: 9, frames: 0, landmarks: 0 } },
  { seq: 5, kind: 'net.request', ts: BASE + 300, url: LIST, requestId: 'r1', method: 'POST', resourceType: 'xhr',
    headers: { authorization: 'Bearer ' + SEC, cookie: 'sid=' + SESSION, 'x-app-key': SEC, 'x-forwarded-for': '192.168.3.9', 'x-custom': 'ok' } },
  { seq: 6, kind: 'net.ws.frame', ts: BASE + 350, url: LIST, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: wsPayload.length, payload: { text: wsPayload } },
  { seq: 7, kind: 'net.body', ts: BASE + 370, url: 'https://fixture.local/api/cfg', forSeq: 5, dir: 'response', resourceType: 'xhr', mimeType: 'application/json', ref: { file: 'blobs/body/b1.json' }, size: { decoded: bodyText.length }, truncated: false },
  { seq: 8, kind: 'download.record', ts: BASE + 400, url: 'https://fixture.local/export?token=' + SEC,
    downloadId: 'd1', suggestedFilename: 'x.csv', sourceType: 'content-disposition', state: 'finished', ext: 'csv',
    size: 100, sha256: sha8('dl'), magicBytes: '504b0304', textHeadSample: headSample, savedPath: null, error: null, stage: 'browser' },
  { seq: 9, kind: 'meta.seal', ts: BASE + 5000, page: { url: '', title: '' }, reason: 'float-stop', count: 9 },
];
const final = rows.map((r) => {
  const { url, ...rest } = r;
  const page = rest.page ?? { url: url ?? '', title: '' };
  return { v: 1, seq: r.seq, kind: r.kind, ts: r.ts, recv: r.ts + 1, page, ...(url !== undefined ? { url } : {}), ...Object.fromEntries(Object.entries(rest).filter(([k]) => !['seq', 'ts', 'page', 'kind'].includes(k))) };
});
fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), final.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

runOrganize(runDir);
const A = path.join(runDir, 'analysis');
const rd = (rel) => fs.readFileSync(path.join(A, rel), 'utf8');
const rdj = (rel) => JSON.parse(rd(rel));
const rowsOf = (rel) => rd(rel).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

const net = rowsOf('evidence/network.ndjson').find((r) => r.kind === 'net.request');
console.log('[netHeader] authorization=', net.headers.authorization, '| cookie=', net.headers.cookie, '| x-app-key=', net.headers['x-app-key'], '| xff=', net.headers['x-forwarded-for'], '| x-custom=', net.headers['x-custom']);
console.log('[netUrl] url=', net.url);
const act = rowsOf('evidence/actions.ndjson').find((r) => r.kind === 'action.submit');
console.log('[action] fields=', JSON.stringify(act.fields));
const st = JSON.parse(rd('evidence/structs/snap-00001.json'));
console.log('[struct] controls=', JSON.stringify(st.tree.kids[0].kids));
const ws = rowsOf('evidence/net-ws.ndjson')[0];
console.log('[netBody/ws] payload=', JSON.stringify(ws.payload));
const bd = rowsOf('evidence/body-digests.ndjson')[0];
console.log('[netBody/body] sample=', JSON.stringify(bd.digest && bd.digest.sample));
const dl = rowsOf('evidence/downloads.ndjson')[0];
console.log('[netBody/download] textHeadSample=', dl.textHeadSample);
const idx = rdj('index.json');
console.log('[textAuto]=', JSON.stringify(idx.redaction.mediaCoverage.textAuto));
console.log('[byMedium]=', JSON.stringify(rdj('redaction/log.json').stats.byMedium));
// leak scan whole analysis
const all = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else all.push(fs.readFileSync(p, 'utf8')); } })(A);
const text = all.join('\n');
console.log('[LEAK SEC]=', text.includes(SEC), '[LEAK SESSION]=', text.includes(SESSION), '[LEAK PHONE]=', text.includes(PHONE));
console.log('runDir=', runDir);
