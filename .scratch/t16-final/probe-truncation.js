#!/usr/bin/env node
/** Targeted probe: truncation / multi-layer serialization leak paths against CURRENT sandbox HEAD. */
const fs = require('fs'), os = require('os'), path = require('path');
const SANDBOX = 'D:/development/wb-wt/rev-16e';
const { runOrganize } = require(SANDBOX + '/dist/src/organize/organize-cli.js');
const { createManifest } = require(SANDBOX + '/dist/src/manifest.js');
const { generateRunId } = require(SANDBOX + '/dist/src/run-id.js');

const SECRET = 'REVSECRET_gamma_0003';
const SESS = 'REVSESSION_alpha_0001';
const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev16tr-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(rawDir, { recursive: true });
createManifest(runDir, { mode: 'demo', startedAt: 1, targetUrl: 'https://rev.local/login', tool: {}, capture: { status: 'sealed' } });

// download textHeadSample: JSON truncated mid-string at 256B (capture-side TEXT_HEAD_SAMPLE_BYTES)
const headFull = JSON.stringify({ appsecret: SECRET, jsessionid: SESS, rows: [{ mobile: '13800000000' }], pad: 'y'.repeat(300) });
const headTrunc = headFull.slice(0, 256);
// WS payload: over-200B JSON
const wsPayload = '{"a":"' + 'x'.repeat(120) + '","jsessionid":"' + SESS + '","appsecret":"' + SECRET + '"}';
// multi-layer serialization: value is a JSON string containing escaped JSON
const escaped = JSON.stringify(JSON.stringify({ jsessionid: SESS, appsecret: SECRET }));
// socket.io-like prefix
const prefixed = '42["msg",' + JSON.stringify({ jsessionid: SESS }) + ']';

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: 1, recv: 1, page: { url: 'https://rev.local/', title: '' } },
  { v: 1, seq: 2, kind: 'action.page-open', ts: 2, recv: 3, page: { url: 'https://rev.local/', title: '' } },
  { v: 1, seq: 3, kind: 'action.submit', ts: 4, recv: 5, page: { url: 'https://rev.local/', title: '' },
    target: { tag: 'FORM' },
    fields: [
      { name: 'client_secret', type: 'text', value: SECRET },        // plain
      { name: 'client_secret', type: 'text', value: escaped },       // double-serialized
      { name: 'client_secret', type: 'text', value: prefixed },      // prefixed
      { name: 'client_secret', type: 'text', value: '{' + JSON.stringify({ jsessionid: SESS }).slice(1) }, // truncated
    ] },
  { v: 1, seq: 4, kind: 'net.ws.open', ts: 6, recv: 7, page: { url: 'https://rev.local/', title: '' }, wsUrl: 'wss://rev.local/ws' },
  { v: 1, seq: 5, kind: 'net.ws.frame', ts: 8, recv: 9, page: { url: 'https://rev.local/', title: '' }, wsUrl: 'wss://rev.local/ws', direction: 'recv', opcode: 1, size: wsPayload.length, payload: { text: wsPayload } },
  { v: 1, seq: 6, kind: 'download.record', ts: 10, recv: 11, page: { url: 'https://rev.local/', title: '' }, url: 'https://rev.local/export?token=' + SECRET, downloadId: 'd1', suggestedFilename: 'a.csv', sourceType: 'content-disposition', state: 'finished', textHeadSample: headTrunc, size: 1 },
  { v: 1, seq: 7, kind: 'meta.seal', ts: 20, recv: 21, page: { url: '', title: '' }, reason: 'float-stop', count: 7 },
];
fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

runOrganize(runDir);
const A = path.join(runDir, 'analysis');
const out = [];
for (const f of ['evidence/actions.ndjson', 'evidence/net-ws.ndjson', 'evidence/downloads.ndjson']) {
  out.push('=== ' + f + ' ===\n' + fs.readFileSync(path.join(A, f), 'utf8'));
}
const text = out.join('\n');
console.log(text);
console.log('########## LEAK CHECK (raw originals) ##########');
console.log('  secret  "' + SECRET + '" present in package text? ', text.includes(SECRET));
console.log('  session "' + SESS + '" present in package text? ', text.includes(SESS));
console.log('  phone "13800000000" present? ', text.includes('13800000000'));
console.log('runDir=' + runDir);
