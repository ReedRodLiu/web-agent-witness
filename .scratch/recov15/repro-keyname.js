/**
 * 亲手复现 NOTE-1：不透明秘密值出现在 JSON 属性名位置 → B 类证据包 keys[] / sample 穿透。
 * 全生产路径（runOrganize），非引擎单测。
 */
const fs = require('fs'); const os = require('os'); const path = require('path');
const { runOrganize } = require('D:/development/网页采集/dist/src/organize/organize-cli.js');
const { createManifest } = require('D:/development/网页采集/dist/src/manifest.js');
const { generateRunId } = require('D:/development/网页采集/dist/src/run-id.js');

const TS = 1788416000000;
const OPAQUE = 'Zq7xK2mVpR4t';             // 不透明随机串（无值形态规则命中）
const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'recov-keyname-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(path.join(rawDir, 'blobs'), { recursive: true });
createManifest(runDir, { mode: 'demo', startedAt: TS, targetUrl: 'https://fixture.local/', tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });

// body：秘密作**属性名**（map 键控语义，如按 token 索引的会话表）；同值也出现在值位置作对照
const body = JSON.stringify({ data: { sessionMap: { [OPAQUE]: { sid: 1 } }, plainTokenValue: OPAQUE } });
fs.writeFileSync(path.join(rawDir, 'blobs', 'body-keyname.txt'), body, 'utf8');
const sha = require('crypto').createHash('sha256').update(body).digest('hex');

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: TS, recv: TS, page: { url: 'https://fixture.local/', title: '' }, runId: path.basename(runDir), targetUrl: 'https://fixture.local/', startedAt: TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: TS + 10, recv: TS + 11, page: { url: 'https://fixture.local/', title: '' } },
  {
    v: 1, seq: 3, kind: 'net.request', ts: TS + 20, recv: TS + 21, page: { url: 'https://fixture.local/', title: '' },
    requestId: 'r1', url: 'https://fixture.local/api/sessions', method: 'GET', resourceType: 'xhr', requestId: 'r1',
  },
  {
    v: 1, seq: 4, kind: 'net.body', ts: TS + 30, recv: TS + 31, page: { url: 'https://fixture.local/', title: '' },
    url: 'https://fixture.local/api/sessions', for: 'r1', forSeq: 3, dir: 'response', requestId: 'r1', resourceType: 'xhr',
    truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
    ref: { file: 'blobs/body-keyname.txt', sha256: sha.slice(0, 8), size: body.length }, sha256: sha.slice(0, 8), mimeType: 'application/json',
  },
  { v: 1, seq: 5, kind: 'meta.seal', ts: TS + 1000, recv: TS + 1001, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
];
fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

runOrganize(runDir);

const digests = fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson'), 'utf8');
console.log('--- body-digests.ndjson ---');
console.log(digests.trim().slice(0, 600));
console.log('OPAQUE in body-digests?', digests.includes(OPAQUE));
const all = (function walk(d, acc) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, acc); else acc.push(fs.readFileSync(p, 'utf8')); } return acc; })(path.join(runDir, 'analysis'), []).join('\n');
console.log('OPAQUE anywhere in analysis/?', all.includes(OPAQUE));
const log = fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8');
console.log('OPAQUE in log.json?', log.includes(OPAQUE), '| log entries:', (JSON.parse(log).entries || []).length);
