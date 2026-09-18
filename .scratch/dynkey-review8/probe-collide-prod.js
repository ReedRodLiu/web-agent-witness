/* R4 补：生产入口的**头名碰撞** fail-closed（runOrganize 是否抛错、是否有半成品落盘）。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { SB, fp } = require('./lib.js');
const organize = require(path.join(SB, 'dist/src/organize/organize-cli.js'));
const manifestMod = require(path.join(SB, 'dist/src/manifest.js'));
const runIdMod = require(path.join(SB, 'dist/src/run-id.js'));

const A = 'K00000061514', B = 'K00000064653';
console.log('collision pair same fp =', fp(A) === fp(B), fp(A));
const BASE_TS = 1788416000000;
const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-coll-')), runIdMod.generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(path.join(rawDir, 'blobs'), { recursive: true });
manifestMod.createManifest(runDir, { mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://f.local/', tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });
const page = { url: 'https://f.local/', title: 't' };
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://f.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'net.request', ts: BASE_TS + 10, recv: BASE_TS + 11, page, requestId: 'r1', url: 'https://f.local/api', method: 'GET', resourceType: 'xhr', headers: { [A]: 'vA', [B]: 'vB' } },
  { v: 1, seq: 3, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 3 },
];
fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
let threw = null;
try { organize.runOrganize(runDir); } catch (e) { threw = String(e && e.message || e).slice(0, 120); }
const analysisDir = path.join(runDir, 'analysis');
const produced = fs.existsSync(analysisDir) ? fs.readdirSync(analysisDir).length : 0;
console.log('organize THREW =', threw !== null, '| msg =', threw);
console.log('analysis/ 文件数 =', produced, '（0 = 无半成品落盘）');
