/**
 * probe-r2d.js — R2 生产入口矩阵：把引擎级确认的名字位向量放进真实 B 类落点
 * （WS 帧 payload.text → evidence/net-ws.ndjson；非 JSON body → body-digests.sampleText），
 * 逐向量核对：B 类零明文 / 日志条目 / bundle 面 / 幂等。
 * 用法：node probe-r2d.js
 */
const { HEAD, fp, mkRun, organize, allText, whereLeaks, readJson, readText, treeHashes, sameTree } = require('./lib');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const T = 1788416000000;
const SEC = 'Rk11Zq7xT2mVp';
const SEC2 = 'Zk9wNb3mQx7V';
const page = (u) => ({ url: u, title: '' });
const U = 'https://fixture.local/x';

const VECTORS = [
  ['multipart filename*=UTF-8', "Content-Disposition: form-data; name=\"file\"; filename*=UTF-8''" + SEC],
  ['multipart name=（无引号）', 'Content-Disposition: form-data; name=' + SEC],
  ['Content-ID 单尖括号', 'Content-ID: <' + SEC + '>'],
  ['YAML 键', 'data:\n  ' + SEC + ': 1'],
  ['TOML 键', '[' + SEC + ']\nkey = 1'],
  ['XML 元素名', '<doc><' + SEC + '>v</' + SEC + '></doc>'],
  ['XML 命名空间前缀', '<p:' + SEC + '>v</p:' + SEC + '>'],
  ['JSON Pointer', '/data/' + SEC + '/sid'],
  ['JSONPath', '$.data[' + SEC + '].sid'],
  ['JS 解构名', 'const { ' + SEC + ' } = obj;'],
  ['JS 模板串名位', 'const p = `a[${"' + SEC + '"}].b`;'],
  ['GraphQL 别名', '{ alias_' + SEC + ': user { id } }'],
  ['GraphQL 指令参数名', 'query Q { user @x(' + SEC + ': 1) { id } }'],
  ['CSS 自定义属性引用', 'x { color: var(--' + SEC + '); }'],
  ['CSS 自定义属性声明', ':root { --' + SEC + ': 1px; }'],
  ['protobuf 字段名', 'message M { string ' + SEC + ' = 1; }'],
  ['gRPC metadata 名', 'grpc-metadata-' + SEC + ': v'],
  // —— 以下为值位（登记边界对照）
  ['[值位] :authority 头值', ':authority: ' + SEC],
  ['[值位] sec-websocket-protocol 值', 'sec-websocket-protocol: ' + SEC],
  ['[值位] 自由文本', 'sess=' + SEC],
];

const META = [
  { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page: page(U), runId: 'x', targetUrl: U, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page: page(U) },
];
const STRUCT = JSON.stringify({ format: 'struct-v0.1', v: 1, capturedAt: T, url: U, title: 'T', viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } });

function wsRow(seq, text) {
  return { v: 1, seq, kind: 'net.ws.frame', ts: T + seq * 10, recv: T + seq * 10 + 1, page: page(U), wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: text.length, payload: { text } };
}
function bodyRow(seq, text) {
  const sha = crypto.createHash('sha256').update(text).digest('hex');
  return { v: 1, seq, kind: 'net.body', ts: T + seq * 10, recv: T + seq * 10 + 1, page: page(U), url: U + '/api', for: 'r' + seq, forSeq: seq - 1, dir: 'response', requestId: 'r' + seq, resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: text.length, declared: null }, ref: { file: 'blobs/b' + seq + '.txt', sha256: sha.slice(0, 8), size: text.length }, sha256: sha.slice(0, 8), mimeType: 'text/plain' };
}
function reqRow(seq, u) {
  return { v: 1, seq, kind: 'net.request', ts: T + seq * 10, recv: T + seq * 10 + 1, page: page(U), requestId: 'r' + seq, url: u, method: 'GET', resourceType: 'xhr', headers: {}, requestCookies: [{ name: SEC2, value: '1' }] };
}

const blobs = { 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': STRUCT };
const rows = [...META];
let seq = 3;
const wsSeqs = [];
for (const [label, text] of VECTORS) { rows.push(wsRow(seq, text)); wsSeqs.push([label, seq]); seq++; }
// 两类 body 采样（非 JSON）：multipart / XML
const bodyCases = [
  ['body: multipart（filename*）', "Content-Disposition: form-data; name=\"file\"; filename*=UTF-8''" + SEC],
  ['body: XML', '<doc><' + SEC + '>v</' + SEC + '></doc>'],
  ['body: YAML', 'data:\n  ' + SEC + ': 1\n'],
];
const bodySeqs = [];
for (const [label, text] of bodyCases) { rows.push(reqRow(seq, U + '/api'), bodyRow(seq + 1, text)); blobs['blobs/b' + (seq + 1) + '.txt'] = text; bodySeqs.push([label, seq + 1]); seq += 2; }
rows.push({ v: 1, seq: seq, kind: 'meta.seal', ts: T + 900000, recv: T + 900001, page: page(''), reason: 'float-stop', count: seq });

const runDir = mkRun(HEAD, { rows, blobs });
const rawBefore = treeHashes(path.join(runDir, 'raw'));
organize(HEAD, runDir);
const rawAfter = treeHashes(path.join(runDir, 'raw'));
const leaks = whereLeaks(path.join(runDir, 'analysis'), [SEC, SEC2]);
console.log('泄漏落点: ' + JSON.stringify(leaks, null, 1));

const log = readJson(path.join(runDir, 'analysis', 'redaction', 'log.json'));
console.log(`日志条目总数=${log.entries.length}`);
const wsText = readText(path.join(runDir, 'analysis', 'evidence', 'net-ws.ndjson'));
const wsLines = wsText.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const digestText = readText(path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson'));
const digestLines = digestText.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));

console.log('\n--- WS 帧逐向量 ---');
let leakCount = 0;
const wsBySeq = new Map(wsLines.map((r) => [r.seq, r]));
for (const [label, s] of wsSeqs) {
  const row = wsBySeq.get(s);
  const out = row ? JSON.stringify(row.payload) : '(缺行)';
  const bad = out.includes(SEC);
  if (bad) leakCount++;
  console.log(`${bad ? 'LEAK ' : 'clean'}  ${label}`);
  console.log(`        ${out}`);
}
console.log('\n--- body-digests 逐向量 ---');
const digestBySeq = new Map(digestLines.map((r) => [r.seq, r]));
for (const [label, s] of bodySeqs) {
  const row = digestBySeq.get(s);
  const out = row ? JSON.stringify(row.digest) : '(缺行)';
  const bad = out.includes(SEC);
  if (bad) leakCount++;
  console.log(`${bad ? 'LEAK ' : 'clean'}  ${label}`);
  console.log(`        ${out.slice(0, 300)}`);
}
console.log('\n--- requestCookies（真实形态 name/value 对）---');
const netText = readText(path.join(runDir, 'analysis', 'evidence', 'network.ndjson'));
console.log(netText.split('\n').filter((l) => /requestCookies/.test(l))[0] || '(无)');

// 相关日志条目
const hits = log.entries.filter((e) => e.valueFp === fp(SEC) || e.valueFp === fp(SEC2));
console.log(`\n与两个秘密相关的日志条目=${hits.length}: ` + JSON.stringify(hits.slice(0, 12).map((e) => ({ where: e.where, rule: e.rule }))));
console.log(`raw 只读=${sameTree(rawBefore, rawAfter)}`);
// bundle
const bundleMod = require(path.join(HEAD, 'dist/src/export/export-bundle.js'));
try { bundleMod.exportBundle(runDir); } catch (e) { console.log('bundle err: ' + e.message); }
const bLeaks = whereLeaks(path.join(runDir, 'bundle'), [SEC, SEC2]);
console.log('bundle 泄漏: ' + JSON.stringify(bLeaks));
// 幂等：二次 organize
const first = treeHashes(path.join(runDir, 'analysis'));
organize(HEAD, runDir);
const second = treeHashes(path.join(runDir, 'analysis'));
console.log('二次 organize 字节一致=' + sameTree(first, second));
const log2 = readJson(path.join(runDir, 'analysis', 'redaction', 'log.json'));
console.log('二次日志条目数=' + log2.entries.length + '（首轮 ' + log.entries.length + '）');

console.log(`\n=== probe-r2d: 明文向量 ${leakCount} 个 ===`);
