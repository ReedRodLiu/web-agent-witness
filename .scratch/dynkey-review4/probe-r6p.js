/**
 * probe-r6p.js — R6 生产面 provenance 核验：头名 / URL 名位 / 文本名位 / 串内键 的 where 是否真可解析（生产 run 落盘）。
 * 用法：node probe-r6p.js
 */
const { HEAD, fp, mkRun, organize, readJson, readText } = require('./lib');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const T = 1788416000000;
const S = 'Rk11Zq7xT2mVp';
const S2 = 'Zk9wNb3mQx7V';
const U = 'https://fixture.local/console';
const page = { url: U, title: '' };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const WRAPPED = 'data[sessionMap][' + S2 + ']';

const struct = JSON.stringify({ format: 'struct-v0.1', v: 1, capturedAt: T, url: U, title: 'T', viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } });

const wsText = "{'sessionMap':{'" + S + "':{}}}";
const mp = 'Content-Disposition: form-data; name="data[sessionMap][' + S2 + ']"';
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page, runId: 'x', targetUrl: U, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page },
  { v: 1, seq: 3, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: { url: U, title: 'T' }, snapshotId: 'snap-00001', why: 'nav', important: 1, shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } } },
  // ① 头名 = 秘密（netHeader where 段）
  { v: 1, seq: 4, kind: 'net.request', ts: T + 100, recv: T + 101, page, requestId: 'r1', url: U + '/api', method: 'GET', resourceType: 'xhr', headers: { [S]: 'v' } },
  // ② URL 参数名 = 秘密（netUrl where）
  { v: 1, seq: 5, kind: 'net.request', ts: T + 110, recv: T + 111, page, requestId: 'r2', url: U + '/api?' + S + '=1', method: 'GET', resourceType: 'xhr', headers: {} },
  // ③ 文本名位（WS 帧内 multipart name="…" 与单引号伪 JSON）
  { v: 1, seq: 6, kind: 'net.ws.frame', ts: T + 200, recv: T + 201, page, wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: mp.length, payload: { text: mp } },
  { v: 1, seq: 7, kind: 'net.ws.frame', ts: T + 210, recv: T + 211, page, wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: wsText.length, payload: { text: wsText } },
  { v: 1, seq: 8, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: { url: '', title: '' }, reason: 'float-stop', count: 8 },
];

const runDir = mkRun(HEAD, { rows, blobs: { 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': struct } });
organize(HEAD, runDir);
const analysisDir = path.join(runDir, 'analysis');
const log = readJson(path.join(analysisDir, 'redaction', 'log.json'));
const { resolveRedactionWhere } = require(path.join(HEAD, 'dist/src/organize/redaction.js'));
let ok = 0;
const fails = [];
for (const e of log.entries) {
  const v = resolveRedactionWhere(analysisDir, e.where);
  const res = v !== undefined;
  if (res) ok++; else fails.push(e.where);
}
console.log(`生产 run 日志条目 = ${log.entries.length}；where 可解析 = ${ok}/${log.entries.length}`);
if (fails.length) console.log('不可解析: ' + JSON.stringify(fails));
console.log('日志含原键(S/S2) = ' + (JSON.stringify(log).includes(S) || JSON.stringify(log).includes(S2)));
// 头名条目形态
const hdrEntry = log.entries.find((e) => /headers\//.test(e.where));
console.log('头名条目: ' + JSON.stringify(hdrEntry));
console.log('valueFp 是否 = 原头名指纹: ' + (hdrEntry && hdrEntry.valueFp === fp(S)));
// 文本名位条目
console.log('文本名位条目: ' + JSON.stringify(log.entries.filter((e) => /payload\/text/.test(e.where)).map((e) => e.where)));
// review-checklist 零原键
const ck = readText(path.join(analysisDir, 'redaction', 'review-checklist.md'));
console.log('review-checklist 含原键 = ' + (ck.includes(S) || ck.includes(S2)));
