/* R2d: production E2E (runOrganize) for round-6 candidate BLOCKs — key-position leaks */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');
const fp = L.fp;
const BASE = 1788416000000;

// Each vector: secret + the carrier text (key position)
const V = {
  escKey:     { s: 'Aq6xK2mVpR4t', text: '42{"jses\\u0073ionid":"Aq6xK2mVpR4t"}',  note: 'JSON-escaped credential key in text (truncated/non-parseable frame)' },
  iniSection: { s: 'Cd8pLd9wXc2Q', text: '[Cd8pLd9wXc2Q]\nuser = sa',             note: 'INI/TOML section header = key position' },
  tomlQuoted: { s: 'Ef2rNy4yUi8O', text: '"Ef2rNy4yUi8O" = 1',                    note: 'TOML quoted key' },
  ptrMulti:   { s: 'Gh5zNc7mLk3J', text: '{"$ref":"#/defs/Gh5zNc7mLk3J"}',        note: 'JSON Pointer multi-segment' },
  nameStar:   { s: 'Ij8xSf8nQa6D', text: "Content-Disposition: form-data; name*=UTF-8''Ij8xSf8nQa6D", note: 'RFC2231 name*= multipart param' },
  nestedTwice:{ s: 'Kl4rYe9uIo1P', text: 'https://f.local/redir?u=' + encodeURIComponent(encodeURIComponent('https://i.local/a?Kl4rYe9uIo1P=1')), note: 'doubly-encoded nested URL inner param name' },
  hdrSession: { s: 'Mn7kNq7zWs5L', text: 'Set-Cookie: jsessionid=Mn7kNq7zWs5L; Path=/', note: 'raw header block, credential header name + opaque value' },
};
const ALL = Object.values(V).map((v) => v.s);

const url = 'https://fixture.local/console';
const rows = [];
let seq = 1;
rows.push({ v: 1, seq: seq++, kind: 'meta.session', ts: BASE, recv: BASE, page: { url, title: 'console' }, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE, tool: { capture: 'v0.1.0' }, mode: 'demo' });
rows.push({ v: 1, seq: seq++, kind: 'action.page-open', ts: BASE + 10, recv: BASE + 11, page: { url, title: 'console' } });
let t = 100;
for (const [name, v] of Object.entries(V)) {
  rows.push({ v: 1, seq: seq++, kind: 'net.ws.frame', ts: BASE + (t += 10), recv: BASE + (t + 1), page: { url, title: 'console' }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: v.text } });
}
rows.push({ v: 1, seq: seq++, kind: 'meta.seal', ts: BASE + 9000, recv: BASE + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: seq });

const runDir = L.makeRun('r2d', { rows });
L.organize(runDir);

console.log('=== production runOrganize: B 类 analysis/ 全量文本泄漏扫描 ===');
const p = path.join(runDir, 'analysis');
let bad = 0;
for (const [name, v] of Object.entries(V)) {
  const hits = L.scan(p, [v.s]);
  const proxied = L.scan(p, [fp(v.s)]).length > 0;
  if (hits.length) bad++;
  console.log((hits.length ? 'LEAK ' : 'ok   ') + name.padEnd(12) + ' ' + (hits.length ? hits.map((h) => h.file).join(',') : '(clean)') + (proxied ? '  [proxy present]' : ''));
  if (hits.length) console.log('        ' + v.note);
}
console.log('\nleaked vectors:', bad, '/', Object.keys(V).length);

// bundle check
const { exportBundle } = require(path.join(L.SB, 'dist/src/export/export-bundle.js'));
exportBundle(runDir);
console.log('\n=== bundle 副本扫描 ===');
for (const [name, v] of Object.entries(V)) {
  const hits = L.scan(path.join(runDir, 'bundle'), [v.s]);
  if (hits.length) console.log('LEAK ' + name + ' -> ' + hits.map((h) => h.file).join(','));
}
fs.writeFileSync(path.join(__dirname, 'r2d-rundir.txt'), runDir);

// assertEvidenceReachable
const { assertEvidenceReachable } = require(path.join(L.SB, 'dist/src/verify/evidence-reachability.js'));
const r = assertEvidenceReachable(path.join(runDir, 'analysis'));
console.log('\nassertEvidenceReachable:', JSON.stringify({ ok: r.ok, failures: r.failures ? r.failures.length : undefined, checks: Object.keys(r).slice(0, 15) }));
