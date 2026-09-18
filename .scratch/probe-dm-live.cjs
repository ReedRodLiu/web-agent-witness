/* 探针5：验证 DM01/DM02 声明在生产路径真正生效（fileHint 接线修复的独立证据） */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const { runOrganize } = require('../dist/src/organize/organize-cli.js');
const { createManifest } = require('../dist/src/manifest.js');
const { generateRunId } = require('../dist/src/run-id.js');

const BASE_TS = 1788416000000;
// 纯字母 + 对象值 —— 只有 DM 作用域生效才能覆盖（旧 isOpaqueKey 猜不到）
const PLAIN = 'sessionidentifier';

const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-dmprobe-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(path.join(rawDir, 'blobs'), { recursive: true });
createManifest(runDir, {
  mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
  tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
});

const body = JSON.stringify({ sessionMap: { [PLAIN]: { sid: 1 } } });
const bodySha = crypto.createHash('sha256').update(body).digest('hex');
fs.writeFileSync(path.join(rawDir, 'blobs', 'body.json'), body, 'utf8');

const page = { url: 'https://fixture.local/x', title: '' };
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'net.request', ts: BASE_TS + 10, recv: BASE_TS + 11, page, requestId: 'r1', url: 'https://fixture.local/api', method: 'GET', resourceType: 'xhr', headers: {} },
  {
    v: 1, seq: 3, kind: 'net.body', ts: BASE_TS + 20, recv: BASE_TS + 21, page,
    url: 'https://fixture.local/api', for: 'r1', forSeq: 2, dir: 'response', requestId: 'r1', resourceType: 'xhr',
    truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
    ref: { file: 'blobs/body.json', sha256: bodySha.slice(0, 8), size: body.length }, sha256: bodySha.slice(0, 8), mimeType: 'application/json',
  },
  { v: 1, seq: 4, kind: 'meta.seal', ts: BASE_TS + 900, recv: BASE_TS + 901, page: { url: '', title: '' }, reason: 'float-stop', count: 4 },
];
fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

runOrganize(runDir);

const enc = (v) => 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 16);
const digests = JSON.parse(
  fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson'), 'utf8').split('\n').filter((l) => l.trim())[0],
);
const sample = digests.digest.sample;
console.log('digest.sample       :', JSON.stringify(sample));
console.log('digest.keys[]       :', JSON.stringify(digests.digest.keys));
console.log();
console.log('纯字母键是否被代理   :', JSON.stringify(Object.keys(sample.sessionMap)) === JSON.stringify([enc(PLAIN)]) ? '✅ 是（DM 作用域生效）' : '❌ 否（DM 未生效）');
console.log('明文（原键）是否残留 :', JSON.stringify(sample).includes(PLAIN) ? '❌ 是（泄漏）' : '✅ 否（零明文）');
console.log('容器键 sessionMap   :', 'sessionMap' in sample ? '✅ 保留（未过度代理）' : '❌ 被代理（过度改写）');
console.log('runDir              :', runDir);
