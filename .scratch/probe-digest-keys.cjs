/**
 * 最小探针（只读核验用，非交付物）：验证 digest.keys[] 派生视图是否明文穿透。
 * 手法 = 直接驱动生产导出 runOrganize，读真实产物。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runOrganize } = require('../dist/src/organize/organize-cli');
const { generateRunId } = require('../dist/src/run-id');

const BASE = 1788416000000;
const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-probe-')), generateRunId());
fs.mkdirSync(path.join(runDir, 'raw'), { recursive: true });

const SECRET = 'K00000061514';            // 无信号短键（旧 isOpaqueKey 逃逸面）
const SECRET2 = 'AKIAIOSFODNN7EXAMPLE';   // AWS 形（第九轮 BLOCK 形态）
const LONGALPHA = 'abcdefghijklmnop';     // 纯字母 ≥12（第九轮 BLOCK 形态）
const body = JSON.stringify({
  sessionMap: { [SECRET]: { sid: 1 }, [SECRET2]: { sid: 2 }, [LONGALPHA]: { sid: 3 } },
});
const page = { url: 'https://fx.local/app', title: 'T' };
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE, recv: BASE, runId: path.basename(runDir), targetUrl: 'https://fx.local/app', startedAt: BASE, tool: 'probe' },
  { v: 1, seq: 2, kind: 'page.nav', ts: BASE + 10, page },
  { v: 1, seq: 3, kind: 'net.body', ts: BASE + 20, recv: BASE + 21, page, url: 'https://fx.local/api/x', for: 'r1', forSeq: 4, dir: 'response', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, ref: { file: 'blobs/bd.json', sha256: 'a'.repeat(16), size: body.length }, sha256: 'a'.repeat(16), mimeType: 'application/json' },
  { v: 1, seq: 4, kind: 'net.request', ts: BASE + 19, recv: BASE + 20, page, requestId: 'r1', url: 'https://fx.local/api/x', method: 'GET', resourceType: 'xhr' },
  { v: 1, seq: 9, kind: 'meta.seal', ts: BASE + 9000, recv: BASE + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 4 },
];
fs.writeFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.mkdirSync(path.join(runDir, 'raw', 'blobs'), { recursive: true });
fs.writeFileSync(path.join(runDir, 'raw', 'blobs', 'bd.json'), body);

runOrganize(runDir);

const p = path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson');
const line = JSON.parse(fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim())[0]);
const keysText = line.digest.keys.join('\n');
const sampleText = JSON.stringify(line.digest.sample);

console.log('--- digest.keys ---');
console.log(keysText);
console.log('--- digest.sample ---');
console.log(sampleText.slice(0, 320));

for (const [n, s] of [['无信号短键', SECRET], ['AWS形', SECRET2], ['纯字母>=12', LONGALPHA]]) {
  console.log(n.padEnd(14), '| keys[] 明文:', keysText.includes(s) ? 'LEAK' : 'clean', '| sample 明文:', sampleText.includes(s) ? 'LEAK' : 'clean');
}

const all = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const q = path.join(d, e.name);
    if (e.isDirectory()) walk(q);
    else all.push(fs.readFileSync(q, 'utf8'));
  }
};
walk(path.join(runDir, 'analysis'));
const whole = all.join('\n');
console.log('--- 整个 analysis/ 全文字节扫描 ---');
for (const [n, s] of [['无信号短键', SECRET], ['AWS形', SECRET2], ['纯字母>=12', LONGALPHA]]) {
  console.log(n.padEnd(14), '| analysis/ 明文:', whole.includes(s) ? 'LEAK' : 'clean');
}
console.log('--- runDir ---', runDir);
