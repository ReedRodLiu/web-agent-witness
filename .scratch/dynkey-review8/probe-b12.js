/*
 * 定点复现（生产入口）：B1 = 摘要字段名排除的覆盖半径；B2 = 分词字符类（`-` 之外的开放集）。
 * 每个秘密值互不相同，避免口径混淆。输出：capture-gate / analysis 命中 / bundle 命中 / 台账。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { SB, fp } = require('./lib.js');

const organize = require(path.join(SB, 'dist/src/organize/organize-cli.js'));
const manifestMod = require(path.join(SB, 'dist/src/manifest.js'));
const runIdMod = require(path.join(SB, 'dist/src/run-id.js'));
const exportMod = require(path.join(SB, 'dist/src/export/export-bundle.js'));
const suppressMod = require(path.join(SB, 'dist/src/capture/suppress.js'));

const BASE_TS = 1788416000000;
const SEC = {
  'B1 hash 字段名（混合大小写，非 hex）': 'Zq7xK2mVpR4tYw8',
  'B1 etag 字段名（混合大小写）': 'Hm3pLd9wXc2Qv8',
  'B1 fileHash 字段名（混合）': 'Pv2xSf8nQa6Dz1',
  'B1 hashtag 字段名（混合）': 'Tb4rYe9uIo1Px7',
  'B1 md5 字段名（24hex）': 'a1b2c3d4e5f60718293a4b5c',
  'B2 点分隔 token': 'Wq5zNc7m.Lk3Jv9Rt',
  'B2 冒号分隔 token': 'Bn6vRt4y.Ui8Ox2Kq',
  'B2 斜杠分隔 token（AWS 形）': 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  'B2 加号分隔 token': 'Ck8mQw2z.Vn5Lp7Tx',
  'B2 空格分隔 token': 'Dr9nRx3y Us6Mq8Vw',
  'B2 下划线长串（DO token 形）': 'dop_v1_' + 'a1b2c3d4e5f60718'.repeat(4),
  'B2 12-19 小写无下划线': 'f7a8b9c0d1e2f3a4',
};
const ALL = Object.values(SEC);
const labelOf = new Map(Object.entries(SEC).map(([k, v]) => [v, k]));

function mkRaw() {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-r8c-')), runIdMod.generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  manifestMod.createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const url = 'https://fixture.local/app';
  const page = { url, title: 'app' };
  // ① 摘要字段名（B1）：用户 payload 的对象内容副本
  const body = JSON.stringify({
    hash: SEC['B1 hash 字段名（混合大小写，非 hex）'],
    etag: SEC['B1 etag 字段名（混合大小写）'],
    fileHash: SEC['B1 fileHash 字段名（混合）'],
    hashtag: SEC['B1 hashtag 字段名（混合）'],
    md5: SEC['B1 md5 字段名（24hex）'],
  });
  const bodySha = crypto.createHash('sha256').update(body).digest('hex');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'body-b1.json'), body, 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url, title: 'app', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: 'body>div#x', name: 'ok' }] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 1, textChars: 3, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  }), 'utf8');
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, recv: BASE_TS + 11, page },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: BASE_TS + 20, recv: BASE_TS + 21, page,
      snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    {
      v: 1, seq: 4, kind: 'net.body', ts: BASE_TS + 110, recv: BASE_TS + 111, page,
      url: 'https://fixture.local/api/list', for: 'r1', forSeq: 5, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
      ref: { file: 'blobs/body-b1.json', sha256: bodySha.slice(0, 8), size: body.length }, sha256: bodySha.slice(0, 8), mimeType: 'application/json',
    },
    // ② 分词开放集（B2）：裸 token 出现在内容副本文本里（无敏感键名、无值形态命中）
    { v: 1, seq: 5, kind: 'net.ws.frame', ts: BASE_TS + 200, recv: BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: 'a=' + SEC['B2 点分隔 token'] + ' b=' + SEC['B2 冒号分隔 token'] + ' c=' + SEC['B2 加号分隔 token'] + ' d=' + SEC['B2 空格分隔 token'] } },
    { v: 1, seq: 6, kind: 'net.ws.frame', ts: BASE_TS + 210, recv: BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: 'k=' + SEC['B2 斜杠分隔 token（AWS 形）'] + ' m=' + SEC['B2 下划线长串（DO token 形）'] + ' n=' + SEC['B2 12-19 小写无下划线'] } },
    { v: 1, seq: 7, kind: 'download.record', ts: BASE_TS + 300, recv: BASE_TS + 301, page, downloadId: 'd1', url: 'https://fixture.local/dl/x', suggestedFilename: 'r.pdf', state: 'completed' },
    { v: 1, seq: 8, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 8 },
  ];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}
function readAll(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push({ rel: path.relative(dir, p).replace(/\\/g, '/'), text: fs.readFileSync(p, 'utf8') });
    }
  };
  walk(dir);
  return out;
}
const runDir = mkRaw();
organize.runOrganize(runDir);
const analysis = readAll(path.join(runDir, 'analysis'));
let gate = {};
try {
  const se = suppressMod.createSuppressEngine();
  for (const s of ALL) gate[s] = String(se.suppressText('x=' + s)) === 'x=' + s;
} catch (e) { gate = { err: String(e && e.message || e) }; }
console.log('CAPTURE-GATE pass-through all =', Object.values(gate).every((x) => x === true), JSON.stringify(gate.err || ''));
console.log('\n### 生产 analysis 命中（HEAD 沙箱 ' + SB + '）');
for (const s of ALL) {
  const files = analysis.filter((f) => f.text.includes(s)).map((f) => f.rel);
  console.log((files.length ? 'LEAK ' : 'clean') + '  ' + labelOf.get(s).padEnd(30) + '  [' + files.join(', ') + ']');
}
const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8'));
const logText = JSON.stringify(log);
console.log('\nLOG entries =', log.entries.length, '| log 含原值 =', ALL.filter((s) => logText.includes(s)).length);
console.log('KEY-OPAQUE 条目 =', log.entries.filter((e) => e.rule === 'KEY-OPAQUE').length, JSON.stringify(log.entries.map((e) => [e.rule, e.where.slice(-46)])));
const res = exportMod.exportBundle(runDir);
const bt = readAll(res.bundleDir);
console.log('\n### BUNDLE 命中');
for (const s of ALL) {
  const files = bt.filter((f) => f.text.includes(s)).map((f) => f.rel);
  if (files.length) console.log('LEAK  ' + labelOf.get(s).padEnd(30) + '  [' + files.join(', ') + ']');
}
// 键位 vs 文本位「两套标准」对照（对象键位走 isOpaqueKey；文本位走分词）
console.log('\n### 键位 vs 文本位（同一字符串）');
const { mkEngine } = require('./lib.js');
for (const [k, s] of Object.entries(SEC)) {
  const eng1 = mkEngine();
  const d1 = { rows: [{ payload: { text: JSON.stringify({ data: { [s]: 1 } }) } }] };
  eng1.redactDoc(d1, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const keyProxy = JSON.stringify(d1).includes(fp(s));
  const eng2 = mkEngine();
  const d2 = { rows: [{ payload: { text: 'x=' + s } }] };
  eng2.redactDoc(d2, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const textProxy = JSON.stringify(d2).includes(fp(s));
  console.log('  ' + k.padEnd(30) + ' 键位=' + (keyProxy ? 'proxy' : 'no') + '  文本位=' + (textProxy ? 'proxy' : 'NO'));
}
