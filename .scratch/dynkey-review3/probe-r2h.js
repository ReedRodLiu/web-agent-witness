/**
 * probe-r2h.js — R2 生产级补证（clean dist 重跑）：片段/fragment、`;` 名位（值形态可识别）、
 * JS/GraphQL、multipart filename/Content-ID 的实际 B 类落点。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');

const P = '13911112222';             // 值形态可识别（VR01）——证明「连规则集已识别为敏感者都穿透」
const O = 'Zk9wNb3mQx7V';            // 不透明
const page = { url: 'https://fixture.local/console', title: '' };
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
  // 1: `;` 分隔 + 值形态（手机号）参数名 → network.url / actions.page.url
  { v: 1, seq: 3, kind: 'net.request', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page, requestId: 'r3',
    url: 'https://fixture.local/api/list?a=1;' + P + '=2', method: 'GET', resourceType: 'xhr' },
  { v: 1, seq: 4, kind: 'action.click', ts: L.BASE_TS + 110, recv: L.BASE_TS + 111, page: { url: 'https://fixture.local/list;' + O + '=1', title: '' },
    target: { tag: 'a', name: '明细', path: 'a#i < body' } },
  // 2: fragment 名位/值位
  { v: 1, seq: 5, kind: 'net.request', ts: L.BASE_TS + 120, recv: L.BASE_TS + 121, page, requestId: 'r5',
    url: 'https://fixture.local/x#a=1&' + O + '=2', method: 'GET', resourceType: 'xhr' },
  { v: 1, seq: 6, kind: 'net.request', ts: L.BASE_TS + 130, recv: L.BASE_TS + 131, page, requestId: 'r6',
    url: 'https://fixture.local/x#phone=' + P, method: 'GET', resourceType: 'xhr' },
  // 3: multipart filename / Content-ID（文本名位）
  { v: 1, seq: 7, kind: 'net.ws.frame', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 200,
    payload: { text: 'Content-Disposition: form-data; name="file"; filename="' + O + '.txt"\r\nContent-ID: <' + O + '>\r\n' } },
  // 4: JS dataset / GraphQL 名字位
  { v: 1, seq: 8, kind: 'net.ws.frame', ts: L.BASE_TS + 210, recv: L.BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 200,
    payload: { text: "el.dataset['" + O + "']=1; query Q($" + O + ": String){x}" } },
];
const runDir = L.mkRun(L.HEAD, { rows });
L.organizeCli(L.HEAD).runOrganize(runDir);
const analysis = path.join(runDir, 'analysis');
const hits = L.scan(analysis, [P, O]);
console.log('B 类明文落点 = ' + JSON.stringify(hits, null, 1));
const log = L.readJson(path.join(analysis, 'redaction', 'log.json'));
console.log('日志条目 = ' + log.entries.length);
const net = L.allText(analysis).find((f) => f.rel === 'evidence/network.ndjson');
net.text.split('\n').filter((l) => l.trim()).forEach((l) => console.log('  network.url = ' + JSON.parse(l).url));
const act = L.allText(analysis).find((f) => f.rel === 'evidence/actions.ndjson');
act.text.split('\n').filter((l) => l.trim()).forEach((l) => console.log('  actions.page.url = ' + JSON.parse(l).page.url));
const ws = L.allText(analysis).find((f) => f.rel === 'evidence/net-ws.ndjson');
ws.text.split('\n').filter((l) => l.trim()).forEach((l) => console.log('  ws.text = ' + JSON.parse(l).payload.text));
console.log('runDir=' + runDir);
