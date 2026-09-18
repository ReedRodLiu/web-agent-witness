/**
 * 泄漏内容取证 + 生产截断路径（reviewer 自写）
 * 用法：node probe-evidence.js <buildRoot>
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const L = require('./probe-lib.js');
const BUILD = process.argv[2];
const dist = path.join(BUILD, 'dist');
const { runOrganize } = require(path.join(dist, 'src/organize/organize-cli.js'));
const { createManifest } = require(path.join(dist, 'src/manifest.js'));
const { generateRunId } = require(path.join(dist, 'src/run-id.js'));
const R = require(path.join(dist, 'src/organize/redaction.js'));
const J = JSON.stringify, fp = L.fp;
const BASE_TS = 1789000000000;

// S1..S4 各形态独立秘密
const S1 = 'Rk11Zq7xT2mVp';  // 深一层映射（生产 net.body 内容副本）
const S2 = 'Rk12Zq7xT2mVp';  // 中间键被改名后失context（生产 net.body）
const S3 = 'Rk13Zq7xT2mVp';  // WS 帧 200 字截断（秘密在前 200 内）
const S4 = 'Rk14Zq7xT2mVp';  // WS 帧 socket.io 前缀（未截断）
const S5 = 'Rk15Zq7xT2mVp';  // 单引号伪 JSON 动态键（未截断）

const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-rev-ev-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
createManifest(runDir, { mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://ev.local/', tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });
const page = { url: 'https://ev.local/a', title: 't' };
fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), J({ format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: page.url, title: 'p', viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } }));

// body1: sessionMap.user-1001.S1  （两层映射：秘密在第三层）
const body1 = J({ sessionMap: { 'user-1001': { [S1]: { sid: 1 } } } });
// body2: sessionMap.data.S2 （中间键 'data' 被当作凭证容器映射键改名 → 下一层失 context）
const body2 = J({ sessionMap: { data: { [S2]: { sid: 2 } } } });
fs.writeFileSync(path.join(rawDir, 'blobs', 'b1.json'), body1, 'utf8');
fs.writeFileSync(path.join(rawDir, 'blobs', 'b2.json'), body2, 'utf8');
const sha1 = crypto.createHash('sha256').update(body1).digest('hex');
const sha2 = crypto.createHash('sha256').update(body2).digest('hex');

// ws3：前缀 + 填充，秘密在前 200 内（生产 slice(0,200) 后仍在）
const ws3 = J({ sessionMap: { [S3]: { sid: 3 } }, pad: 'P'.repeat(240) });
const ws3cut = ws3.slice(0, 200);
// ws4：socket.io 前缀（秘密在前 200 内，且前缀使 JSON.parse 失败）
const ws4 = '42' + J({ sessionMap: { [S4]: { sid: 4 } } });
// ws5：单引号伪 JSON 动态键
const ws5 = "{'sessionMap':{'" + S5 + "':{'sid':5}}}";

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://ev.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'snap.mark', ts: BASE_TS + 20, recv: BASE_TS + 21, page, snapshotId: 'snap-00001', why: 'nav', important: 0, shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } } },
  { v: 1, seq: 3, kind: 'net.request', ts: BASE_TS + 30, recv: BASE_TS + 31, page, requestId: 'r1', url: 'https://ev.local/api1', method: 'GET', resourceType: 'xhr', headers: {} },
  { v: 1, seq: 4, kind: 'net.body', ts: BASE_TS + 32, recv: BASE_TS + 33, page, url: 'https://ev.local/api1', for: 'r1', forSeq: 3, dir: 'response', requestId: 'r1', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body1.length, declared: null }, ref: { file: 'blobs/b1.json', sha256: sha1.slice(0, 8), size: body1.length }, sha256: sha1.slice(0, 8), mimeType: 'application/json' },
  { v: 1, seq: 5, kind: 'net.request', ts: BASE_TS + 40, recv: BASE_TS + 41, page, requestId: 'r2', url: 'https://ev.local/api2', method: 'GET', resourceType: 'xhr', headers: {} },
  { v: 1, seq: 6, kind: 'net.body', ts: BASE_TS + 42, recv: BASE_TS + 43, page, url: 'https://ev.local/api2', for: 'r2', forSeq: 5, dir: 'response', requestId: 'r2', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body2.length, declared: null }, ref: { file: 'blobs/b2.json', sha256: sha2.slice(0, 8), size: body2.length }, sha256: sha2.slice(0, 8), mimeType: 'application/json' },
  { v: 1, seq: 7, kind: 'net.ws.frame', ts: BASE_TS + 50, recv: BASE_TS + 51, page, wsUrl: 'wss://ev.local/ws', direction: 'received', opcode: 1, size: ws3.length, payload: { text: ws3 } },
  { v: 1, seq: 8, kind: 'net.ws.frame', ts: BASE_TS + 60, recv: BASE_TS + 61, page, wsUrl: 'wss://ev.local/ws', direction: 'received', opcode: 1, size: ws4.length, payload: { text: ws4 } },
  { v: 1, seq: 9, kind: 'net.ws.frame', ts: BASE_TS + 70, recv: BASE_TS + 71, page, wsUrl: 'wss://ev.local/ws', direction: 'received', opcode: 1, size: ws5.length, payload: { text: ws5 } },
  { v: 1, seq: 10, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 10 },
];
fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => J(r)).join('\n') + '\n', 'utf8');
runOrganize(runDir);
const analysisDir = path.join(runDir, 'analysis');

console.log('runDir =', runDir);
console.log('ws3 生产截断后前 200 含秘密 =', ws3cut.includes(S3), ' | ws3cut tail =', J(ws3cut.slice(-70)));
for (const [name, s] of [['S1 两层映射', S1], ['S2 中间键失context', S2], ['S3 截断', S3], ['S4 socket.io 前缀', S4], ['S5 单引号动态键', S5]]) {
  const hits = L.allText(analysisDir).filter((f) => f.t.includes(s));
  console.log('\n[' + name + '] secret=' + s + ' leakedFiles=' + J(hits.map((h) => h.p)) + ' proxyAnywhere=' + L.allText(analysisDir).some((f) => f.t.includes(fp(s))));
  for (const h of hits) {
    const i = h.t.indexOf(s);
    console.log('   ' + h.p + ' ...' + J(h.t.slice(Math.max(0, i - 90), i + 60)) + '...');
  }
}
const log = JSON.parse(fs.readFileSync(path.join(analysisDir, 'redaction', 'log.json'), 'utf8'));
console.log('\nlog entries=' + log.entries.length + ' 含原键=' + [S1, S2, S3, S4, S5].some((s) => J(log).includes(s)));
console.log('log 中与这些秘密相关的条目:');
for (const e of log.entries) if ([S1, S2, S3, S4, S5].some((s) => e.where.includes(s) || e.valueFp === L.fp(s))) console.log('  ', J(e));
const bd = fs.readFileSync(path.join(analysisDir, 'evidence', 'body-digests.ndjson'), 'utf8').split('\n').filter((l) => l.trim());
for (const l of bd) {
  const r = JSON.parse(l);
  console.log('\nbody-digests row seq=' + r.seq + ' keys=' + J(r.digest.keys) + ' sample=' + J(r.digest.sample).slice(0, 220));
}
