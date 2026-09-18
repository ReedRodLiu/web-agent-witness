/**
 * T16 RESUMPTION — focused edge probe: opaque secret used as a JSON property NAME
 * inside a raw body copy (keys[] + truncated sample). Determines whether this is a live
 * B-class leak path through evidence/body-digests.ndjson.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const SANDBOX = 'D:/development/rev16-resume';
const { runOrganize } = require(SANDBOX + '/dist/src/organize/organize-cli.js');
const { createManifest } = require(SANDBOX + '/dist/src/manifest.js');
const { generateRunId } = require(SANDBOX + '/dist/src/run-id.js');

const BASE_TS = 1788416000000;
const SECRET_AS_KEY = 'Zq7xK2mVpR4t9nBc'; // opaque: no value-shape rule can catch it

const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-rev16-edge-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(path.join(rawDir, 'blobs'), { recursive: true });
createManifest(runDir, {
  mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/', tool: { capture: 'v0.1.0' },
  capture: { status: 'sealed', sealReason: 'float-stop' },
});
// raw body: the opaque secret appears as a PROPERTY NAME (not a value)
const body = { code: 0, data: { [SECRET_AS_KEY]: { role: 'admin' }, note: 'ok' } };
fs.writeFileSync(path.join(rawDir, 'blobs', 'body-edge.txt'), JSON.stringify(body), 'utf8');
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS + 1, page: { url: 'https://fixture.local/', title: '' } },
  { v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, recv: BASE_TS + 11, page: { url: 'https://fixture.local/', title: '' }, url: 'https://fixture.local/' },
  { v: 1, seq: 3, kind: 'net.request', ts: BASE_TS + 20, recv: BASE_TS + 21, page: { url: 'https://fixture.local/', title: '' }, url: 'https://fixture.local/api', requestId: 'r1', method: 'POST', resourceType: 'xhr' },
  { v: 1, seq: 4, kind: 'net.body', ts: BASE_TS + 30, recv: BASE_TS + 31, page: { url: 'https://fixture.local/', title: '' }, url: 'https://fixture.local/api', for: 'r1', forSeq: 3, dir: 'response', requestId: 'r1', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: 100, declared: null }, ref: { file: 'blobs/body-edge.txt', sha256: 'a'.repeat(8), size: 100 }, sha256: 'a'.repeat(8), mimeType: 'application/json' },
  { v: 1, seq: 5, kind: 'meta.seal', ts: BASE_TS + 100, recv: BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
];
fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

runOrganize(runDir);
const base = path.join(runDir, 'analysis');
const bd = fs.readFileSync(path.join(base, 'evidence', 'body-digests.ndjson'), 'utf8');
const all = (function () {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(json|ndjson|md|txt)$/.test(e.name)) out.push(p + ':' + fs.readFileSync(p, 'utf8'));
    }
  };
  walk(base);
  return out.join('\n');
})();
console.log('RUN=' + runDir);
console.log('BODY_DIGEST_ROW=' + bd.trim());
console.log('SECRET_AS_KEY_LEAKS_IN_ANALYSIS=' + all.includes(SECRET_AS_KEY));
const log = JSON.parse(fs.readFileSync(path.join(base, 'redaction', 'log.json'), 'utf8'));
console.log('LOG_HITS=' + JSON.stringify(log.entries.map((e) => e.medium + '|' + e.rule + '|' + e.where)));
