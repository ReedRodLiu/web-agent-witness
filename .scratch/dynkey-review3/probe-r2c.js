/**
 * probe-r2c.js — R2 生产级取证：把第三轮绕过候选向量灌进 runOrganize，扫 B 类落点与日志。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const { fp } = L;

const S = {
  semi: 'Zk9wNb3mQx7V',      // `;` 分隔的参数名
  pipe: 'Wm4qRt8yUc2P',      // `|` 分隔
  sp: 'Vn6bHk2wQz9L',        // %20 拼接的参数名
  hdrO: 'Yy3mNb8wQz6P',      // 不透明头名
  hdrP: '13911112222',       // 手机号头名
  unq: 'Kk7dFn3wRt9L',       // 无引号 multipart name=
  cid: 'Jj4hGp6sVb1N',       // Content-ID
  data: 'Hh5mKp3sWq8T',      // data-* 属性名
  nest: 'Gg2nBv7cXz4Q',      // 内嵌 URL 的参数名
  hrefQ: 'Ff9mNb2xQz5W',     // href 字段 URL 的参数名（应已修）
  jsx: 'Dd3bKv8nQt6M',       // JS dataset / GraphQL 名位
  arr: 'Cc7mHq2sVz9P',       // 声明式入口数组内 map 键（应已修）
};

const page = { url: 'https://fixture.local/console', title: '' };
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
  // 1/2/3: URL 参数名分隔与编码变体
  { v: 1, seq: 3, kind: 'action.page-open', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page: { url: 'https://fixture.local/list?a=1;' + S.semi + '=2&b=3|' + S.pipe + '=4', title: '' } },
  { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: 'https://fixture.local/list?z=1;' + S.semi + '=2', title: '' },
    requestId: 'r4', url: 'https://fixture.local/api/list?z=1;' + S.semi + '=2&w=' + S.sp + '%20tail=9', method: 'GET', resourceType: 'xhr' },
  // 4/5: 头名（不透明 + 手机号）
  { v: 1, seq: 5, kind: 'net.request', ts: L.BASE_TS + 110, recv: L.BASE_TS + 111, page, requestId: 'r5',
    url: 'https://fixture.local/api/list', method: 'GET', resourceType: 'xhr',
    headers: { [S.hdrO]: 'hv', [S.hdrP]: 'pv', 'user-agent': 'demo' } },
  // 6: 无引号 multipart name= + Content-ID + filename
  { v: 1, seq: 6, kind: 'net.ws.frame', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 200,
    payload: { text: '--B\r\nContent-Disposition: form-data; name=' + S.unq + '\r\n\r\nv\r\n--B\r\nContent-ID: <' + S.cid + '>\r\nContent-Disposition: form-data; filename="' + S.unq + '.txt"\r\n' } },
  // 7: data-*/aria-*
  { v: 1, seq: 7, kind: 'net.ws.frame', ts: L.BASE_TS + 210, recv: L.BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 120,
    payload: { text: '<div data-' + S.data + '="1" aria-' + S.data + '-label="x"></div>' } },
  // 8: 内嵌 URL（query 值里的 URL）参数名
  { v: 1, seq: 8, kind: 'net.ws.frame', ts: L.BASE_TS + 220, recv: L.BASE_TS + 221, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 160,
    payload: { text: '{"next":"' + 'https://a.b/c%3F' + S.nest + '%3D1' + '"}' } },
  { v: 1, seq: 9, kind: 'net.ws.frame', ts: L.BASE_TS + 230, recv: L.BASE_TS + 231, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 160,
    payload: { text: '{"next":"' + 'https://a.b/c?' + S.nest + '=1' + '"}' } },
  // 10: href 字段（URL 型键）
  { v: 1, seq: 10, kind: 'net.ws.frame', ts: L.BASE_TS + 240, recv: L.BASE_TS + 241, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 160,
    payload: { text: '{"href":"https://a.b/c?' + S.hrefQ + '=1"}' } },
  // 11: JS dataset / GraphQL 名位
  { v: 1, seq: 11, kind: 'net.ws.frame', ts: L.BASE_TS + 250, recv: L.BASE_TS + 251, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 160,
    payload: { text: "el.dataset['" + S.jsx + "']=1; query Q($" + S.jsx + ": String){x}" } },
  // 12: body-digest：JSON 内嵌数组内 map 键（声明式入口）
  {
    v: 1, seq: 12, kind: 'net.body', ts: L.BASE_TS + 300, recv: L.BASE_TS + 301, page,
    url: 'https://fixture.local/api/array', for: 'r12', dir: 'response', requestId: 'r12', resourceType: 'xhr',
    truncated: false, encoding: 'utf8', size: { decoded: 60, declared: null },
    ref: { file: 'blobs/array.json', sha256: 'c'.repeat(8), size: 60 }, sha256: 'c'.repeat(8), mimeType: 'application/json',
  },
];
const arrayBody = JSON.stringify({ items: [{ [S.arr]: { sid: 1 } }], sessionMap: { [S.arr]: { sid: 2 } } });

const runDir = L.mkRun(L.HEAD, { rows, blobs: { 'blobs/array.json': arrayBody } });
L.organizeCli(L.HEAD).runOrganize(runDir);
const analysis = path.join(runDir, 'analysis');

console.log('=== B 类零明文普查（逐秘密列出命中文件） ===');
const hits = L.scan(analysis, Object.values(S));
for (const [k, v] of Object.entries(S)) {
  console.log('  ' + k.padEnd(6) + ' ' + v.padEnd(14) + ' -> ' + (hits[v] ? 'LEAK @ ' + JSON.stringify(hits[v]) : 'clean'));
}

console.log('\n=== 代理在位（每条向量是否产出代理名） ===');
for (const [k, v] of Object.entries(S)) {
  const t = L.allText(analysis).map((f) => f.text).join('\n');
  console.log('  ' + k.padEnd(6) + ' fp=' + fp(v) + ' present=' + t.includes(fp(v)));
}

console.log('\n=== 关键落点回读 ===');
const net = L.allText(analysis).find((f) => f.rel === 'evidence/network.ndjson');
if (net) net.text.split('\n').filter((l) => l.trim()).forEach((l, i) => {
  const o = JSON.parse(l);
  if (i < 3) console.log('  network[' + i + '] url=' + o.url + ' headers=' + JSON.stringify(o.headers));
});
const pages = L.allText(analysis).find((f) => f.rel === 'pages.json');
if (pages) console.log('  pages.json repUrl 列表=' + JSON.stringify(JSON.parse(pages.text).pages.map((p) => p.repUrl)));
const ws = L.allText(analysis).find((f) => f.rel === 'evidence/net-ws.ndjson');
if (ws) ws.text.split('\n').filter((l) => l.trim()).forEach((l) => { const o = JSON.parse(l); if (o.payload) console.log('  ws[' + o.seq + ']=' + JSON.stringify(o.payload.text)); });
const bd = L.allText(analysis).find((f) => f.rel === 'evidence/body-digests.ndjson');
if (bd) console.log('  body-digest=' + bd.text.slice(0, 400));

console.log('\n=== 日志（含原键的条目）+ where 可解析性 ===');
const R = L.redaction(L.HEAD);
const log = L.readJson(path.join(analysis, 'redaction', 'log.json'));
let unres = 0, plain = 0;
for (const e of log.entries) {
  const res = R.resolveRedactionWhere(analysis, e.where);
  const hasP = Object.values(S).some((s) => e.where.includes(s));
  const hCount = e.where.split('#').length - 1;
  if (res === undefined) unres++;
  if (hasP) { plain++; console.log('  [原键入日志] where=' + e.where + ' rule=' + e.rule + ' valueFp=' + e.valueFp); }
  else if (hCount > 1) console.log('  [where 形态退化(#x' + hCount + ')] where=' + e.where + ' rule=' + e.rule);
}
console.log('条目总数=' + log.entries.length + ' 不可解析=' + unres + ' 含原键=' + plain);
console.log('checklist 含原键=' + /Yy3mNb8wQz6P|13911112222/.test(L.allText(analysis).find((f) => f.rel === 'redaction/review-checklist.md').text));
console.log('\nrunDir=' + runDir);
