/**
 * probe-r6b.js — 生产级：bare（裸转义体）串内键改名 → 日志条目是否可解析（文档声称三形态下钻）。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const S = 'Zq7xK2mVpR4t';

const page = { url: 'https://fixture.local/console', title: '' };
// bare 形态：文本本身是「一层转义」的 JSON 对象（无外层引号），如 {\"sessionMap\":{\"<S>\":{\"sid\":9}}}
const bareText = JSON.stringify(JSON.stringify({ sessionMap: { [S]: { sid: 9 } } })).slice(1, -1);
console.log('bare 文本 = ' + bareText);

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
  { v: 1, seq: 3, kind: 'net.ws.frame', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 80, payload: { text: bareText } },
  { v: 1, seq: 4, kind: 'net.ws.frame', ts: L.BASE_TS + 30, recv: L.BASE_TS + 31, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 80, payload: { text: JSON.stringify({ sessionMap: { [S]: { sid: 8 } } }) } },
];
const runDir = L.mkRun(L.HEAD, { rows });
L.organizeCli(L.HEAD).runOrganize(runDir);
const analysis = path.join(runDir, 'analysis');
const hits = L.scan(analysis, [S]);
console.log('零明文 = ' + (Object.keys(hits).length === 0) + ' ' + JSON.stringify(hits));
const log = L.readJson(path.join(analysis, 'redaction', 'log.json'));
const R = L.redaction(L.HEAD);
console.log('日志条目：');
let bad = 0;
for (const e of log.entries) {
  const v = R.resolveRedactionWhere(analysis, e.where);
  if (v === undefined) bad++;
  console.log('  ' + (v !== undefined ? '[OK]   ' : '[FAIL] ') + e.where + '  → ' + JSON.stringify(v));
}
console.log('不可解析 = ' + bad + '/' + log.entries.length);
const ws = L.allText(analysis).find((f) => f.rel === 'evidence/net-ws.ndjson');
console.log('net-ws 内容：');
ws.text.split('\n').filter((l) => l.trim()).forEach((l) => console.log('  ' + l.slice(0, 220)));
console.log('runDir=' + runDir);
