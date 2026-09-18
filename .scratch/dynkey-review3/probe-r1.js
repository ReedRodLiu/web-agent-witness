/**
 * probe-r1.js — R1：两轮 BLOCK 的 8 类向量，独立复现（OLD 39c9332 vs HEAD 6e9ad68 生产入口对照）。
 * 全部值 = 高熵不透明串（无值形态规则可命中）→ 只有键位/名字位通道能兜底。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');

const S = {
  b1: 'Zq7xK2mVpR4t',    // BLOCK-1 嵌套容器链 sessionMap.user-1001.<S>
  b2: 'Hm3pLd9wXc2Q',    // BLOCK-2 根级
  b3: 'Bn6vRt4yUi8O',    // BLOCK-3 截断副本
  b3b: 'Wq5zNc7mLk3J',   // BLOCK-3b socket.io 前缀
  b4a: 'Pv2xSf8nQa6D',   // BLOCK-4a 单引号伪 JSON 键位
  b4b: 'Tb4rYe9uIo1P',   // BLOCK-4b 无引号键位
  b4c: 'Vc3kNq7zWs5L',   // BLOCK-4c canonical 百分号编码键位
  q1: 'Rk11Zq7xT2mVp',   // 二轮 BLOCK-1 URL 参数名（嵌套 map 序列化，编码态）
  q2: 'Uq7xK2mVpR4t',    // 二轮 BLOCK-2 URL 参数名（整键）
  h1: 'Yy3mNb8wQz6P',    // 二轮 BLOCK-3 HTTP 头名
  f1: 'Vv9bNc4xLm2K',    // 二轮 BLOCK-4a submit.fields[].name
  f2: 'Mm5nBv2cXz8Q',    // 二轮 BLOCK-4b form-urlencoded 键名
  f3: 'Kk7dFn3wRt9L',    // 二轮 BLOCK-4c multipart name=
  f4: 'Jj4hGp6sVb1N',    // 二轮 BLOCK-4d HTML 属性名
};
const ALL = Object.values(S);

function rows() {
  const url = 'https://fixture.local/console';
  const page = { url, title: '' };
  const nestedBody = JSON.stringify({ data: { sessionMap: { 'user-1001': { [S.b1]: { sid: 1 } } } } });
  const rootBody = JSON.stringify({ [S.b2]: { a: 1 } });
  const wsTrunc = JSON.stringify({ sessionMap: { [S.b3]: { sid: 1 }, filler: 'x'.repeat(400) } }).slice(0, 200);
  return [
    { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
    // ① 嵌套容器链 body（对象键位）
    {
      v: 1, seq: 3, kind: 'net.body', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page,
      url: 'https://fixture.local/api/nested', for: 'r3', dir: 'response', requestId: 'r3', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: nestedBody.length, declared: null },
      ref: { file: 'blobs/body-nested.json', sha256: 'a'.repeat(8), size: nestedBody.length }, sha256: 'a'.repeat(8), mimeType: 'application/json',
    },
    // ② 根级对象键位
    {
      v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 110, recv: L.BASE_TS + 111, page,
      url: 'https://fixture.local/api/root', for: 'r4', dir: 'response', requestId: 'r4', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: rootBody.length, declared: null },
      ref: { file: 'blobs/body-root.json', sha256: 'b'.repeat(8), size: rootBody.length }, sha256: 'b'.repeat(8), mimeType: 'application/json',
    },
    // ③ 截断副本 + ④ socket.io 前缀帧 + ⑤⑥⑦ 编码变体（WS 文本键位）
    { v: 1, seq: 5, kind: 'net.ws.frame', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsTrunc } },
    { v: 1, seq: 6, kind: 'net.ws.frame', ts: L.BASE_TS + 210, recv: L.BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '42' + JSON.stringify([{ sessionMap: { [S.b3b]: {} } }]) } },
    { v: 1, seq: 7, kind: 'net.ws.frame', ts: L.BASE_TS + 220, recv: L.BASE_TS + 221, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "{'sessionMap':{'" + S.b4a + "':{}}}" } },
    { v: 1, seq: 8, kind: 'net.ws.frame', ts: L.BASE_TS + 230, recv: L.BASE_TS + 231, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{sessionMap:{' + S.b4b + ':{}}}' } },
    { v: 1, seq: 9, kind: 'net.ws.frame', ts: L.BASE_TS + 240, recv: L.BASE_TS + 241, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: encodeURIComponent(JSON.stringify({ sessionMap: { [S.b4c]: {} } })) } },
    // ⑧ 名字位四类（第二轮 BLOCK）
    // URL 参数名（嵌套 map 编码态 + 整键）→ endpoints.paramKeys / network.url / pages.repUrl
    { v: 1, seq: 10, kind: 'net.request', ts: L.BASE_TS + 300, recv: L.BASE_TS + 301, page,
      requestId: 'r10', url: 'https://fixture.local/api/list?data%5BsessionMap%5D%5B' + S.q1 + '%5D=1&page=2', method: 'GET', resourceType: 'xhr' },
    { v: 1, seq: 11, kind: 'net.request', ts: L.BASE_TS + 310, recv: L.BASE_TS + 311, page,
      requestId: 'r11', url: 'https://fixture.local/list?' + S.q2 + '=1', method: 'GET', resourceType: 'document',
      headers: { [S.h1]: 'hedval', 'user-agent': 'demo' } },
    // 字段名 / form-urlencoded / multipart / HTML 属性名
    { v: 1, seq: 12, kind: 'action.submit', ts: L.BASE_TS + 400, recv: L.BASE_TS + 401, page,
      target: { tag: 'FORM', name: '提交' }, url: 'https://fixture.local/list',
      fields: [{ name: S.f1, type: 'text', value: 'ordinary' }, { name: 'qty', type: 'text', value: '2' }] },
    { v: 1, seq: 13, kind: 'net.ws.frame', ts: L.BASE_TS + 500, recv: L.BASE_TS + 501, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 80,
      payload: { text: 'user=alice&data%5BsessionMap%5D%5B' + S.f2 + '%5D=1' } },
    { v: 1, seq: 14, kind: 'net.ws.frame', ts: L.BASE_TS + 510, recv: L.BASE_TS + 511, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 80,
      payload: { text: 'Content-Disposition: form-data; name="data[sessionMap][' + S.f3 + ']"' } },
    { v: 1, seq: 15, kind: 'net.ws.frame', ts: L.BASE_TS + 520, recv: L.BASE_TS + 521, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 80,
      payload: { text: '<div ' + S.f4 + '="v">x</div>' } },
    { v: 1, seq: 16, kind: 'meta.seal', ts: L.BASE_TS + 9000, recv: L.BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 16 },
  ];
}

function blobs() {
  return {
    'blobs/body-nested.json': JSON.stringify({ data: { sessionMap: { 'user-1001': { [S.b1]: { sid: 1 } } } } }),
    'blobs/body-root.json': JSON.stringify({ [S.b2]: { a: 1 } }),
  };
}

function runOne(root, tag) {
  const runDir = L.mkRun(root, { rows: rows(), blobs: blobs() });
  const res = L.organizeCli(root).runOrganize(runDir);
  const hits = L.scan(path.join(runDir, 'analysis'), ALL);
  const proxies = {};
  for (const [k, v] of Object.entries(S)) proxies[k] = L.allText(path.join(runDir, 'analysis')).some((f) => f.text.includes(L.fp(v)));
  const logPath = path.join(runDir, 'analysis', 'redaction', 'log.json');
  const log = fs.existsSync(logPath) ? L.readJson(logPath) : { entries: [] };
  console.log('--- ' + tag + ' (' + root + ') ---');
  for (const [k, v] of Object.entries(S)) {
    const where = hits[v];
    console.log('  ' + k.padEnd(4) + ' ' + (where ? 'LEAK ' + JSON.stringify(where) : 'clean') + (proxies[k] ? '  [proxy in place]' : ''));
  }
  console.log('  log entries=' + log.entries.length + ' keyRenameEntries=' + log.entries.filter((e) => e.action === 'hash' && e.where).length);
  return { hits, proxies, runDir, log };
}

const which = process.argv[2] || 'both';
let oldRes = null, headRes = null;
if (which === 'both' || which === 'old') oldRes = runOne(L.OLD, 'OLD 39c9332');
if (which === 'both' || which === 'head') headRes = runOne(L.HEAD, 'HEAD 6e9ad68');
if (oldRes && headRes) {
  console.log('\n=== 对照裁决 ===');
  let fixed = 0, still = 0;
  for (const [k, v] of Object.entries(S)) {
    const o = !!oldRes.hits[v], h = !!headRes.hits[v];
    const verdict = o && !h ? 'FIXED' : !o && !h ? 'clean-both(须看前提)' : h ? 'STILL-LEAK' : 'odd';
    if (verdict === 'FIXED') fixed++;
    if (verdict === 'STILL-LEAK') still++;
    console.log('  ' + k.padEnd(4) + ' old=' + (o ? 'LEAK' : 'clean') + ' head=' + (h ? 'LEAK' : 'clean') + '  => ' + verdict);
  }
  console.log('FIXED=' + fixed + ' STILL=' + still);
}
