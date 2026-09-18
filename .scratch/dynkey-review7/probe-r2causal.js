/**
 * rev7 R2c — causal attribution for the percent-escape hole + audit/bundle surface for the leaks.
 * Temporarily patches sandbox dist/src/organize/redaction.js (byte-restored at the end).
 * Usage: REV7_SB=<sandbox> node probe-r2causal.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');

const RED = path.join(L.DIST, 'src/organize/redaction.js');
const orig = fs.readFileSync(RED);
const origHash = crypto.createHash('sha256').update(orig).digest('hex');
const rel = (p, a, b) => { if (!p.includes(a)) throw new Error('anchor missed: ' + a); return p.split(a).join(b); };

const S = 'Rq81xK2mVpR4t';

function mk(wsText, blobText) {
  const BASE_TS = 1788416000000;
  const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const page = { url: 'https://fixture.local/app', title: 'app' };
  const blobs = { 'blobs/shot/snap-00001-v.png': 'png' };
  const bodyBlobs = {};
  const rows = [];
  let seq = 0;
  const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
  push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
  if (blobText != null) {
    const relp = 'blobs/body.txt'; blobs[relp] = blobText; bodyBlobs[relp] = blobText;
    push({ kind: 'net.body', ts: BASE_TS + 100, page, url: 'https://fixture.local/b', for: 'r1', forSeq: 4, dir: 'response', requestId: 'r1', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: blobText.length, declared: null }, ref: { file: relp, sha256: sha(blobText).slice(0, 8), size: blobText.length }, sha256: sha(blobText).slice(0, 8), mimeType: 'text/plain' });
  }
  if (wsText != null) push({ kind: 'net.ws.frame', ts: BASE_TS + 300, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: wsText.length, payload: { text: wsText } });
  push({ kind: 'meta.seal', ts: BASE_TS + 9000, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
  return L.makeRun('causal', { rows, blobs });
}

function runCase(label, wsText, blobText) {
  const runDir = mk(wsText, blobText);
  L.organize(runDir);
  const a = path.join(runDir, 'analysis');
  const hits = L.scan(a, [S]);
  let logTxt = '';
  try { logTxt = fs.readFileSync(path.join(a, 'redaction/log.json'), 'utf8'); } catch {}
  const logHitsWhere = (() => { try { return JSON.parse(logTxt).entries.filter((e) => JSON.stringify(e).includes(S)).length; } catch { return -1; } })();
  console.log(`${label}\n   leak=${hits.map((h) => h.file).join(',') || 'none'}  logEntriesMentioningSecret=${logHitsWhere}`);
  return hits.length;
}

console.log('== BASELINE (HEAD behaviour) ==');
const b1 = runCase('AR2 body "note=a%20b config <S>"', null, 'note=a%20b config ' + S);
const b2 = runCase('WS frame "pad=a%20b <S>"', 'pad=a%20b ' + S, null);
const b3 = runCase('WS frame "[' + S + ']" (INI section, no %XX) — control', '[' + S + ']', null);

console.log('\n== MUTANT: remove the whole-string percent guard ==');
const mut = rel(orig.toString(), "if (/%[0-9A-Fa-f]{2}/.test(text))\n            return text;", 'if (false)\n            return text;');
fs.writeFileSync(RED, mut);
delete require.cache[require.resolve(RED)];
for (const k of Object.keys(require.cache)) if (k.includes('dynkey-review7')) delete require.cache[k];
const m1 = runCase('AR2 body "note=a%20b config <S>"', null, 'note=a%20b config ' + S);
const m2 = runCase('WS frame "pad=a%20b <S>"', 'pad=a%20b ' + S, null);

fs.writeFileSync(RED, orig);
const back = crypto.createHash('sha256').update(fs.readFileSync(RED)).digest('hex');
console.log('\nrestore: ' + (back === origHash ? 'BYTE-IDENTICAL (' + back.slice(0, 16) + ')' : 'MISMATCH!'));
console.log('causal verdict: ' + ((b1 + b2) > 0 && (m1 + m2) === 0 ? 'CONFIRMED — the percent guard is the sole blocker' : 'not established'));

// ---- bundle surface for the leak vectors ----
console.log('\n== bundle surface ==');
const runDir = mk('pad=a%20b ' + S, null);
L.organize(runDir);
L.bundle(runDir);
const bundleHits = L.scan(path.join(runDir, 'bundle'), [S]);
console.log('bundle copies containing plaintext: ' + (bundleHits.map((h) => h.file).join(',') || 'none'));
