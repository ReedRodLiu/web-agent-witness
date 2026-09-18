/**
 * probe-log.js — 名字位命中（URL 参数名 / 头名 / 文本名位）的 where / valueFp / 可解析性 / 零明文取证。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');

const H = 'Yy3mNb8wQz6P';   // 头名秘密
const Q = 'Uq7xK2mVpR4t';   // URL 参数名秘密
const QN = 'Rk11Zq7xT2mVp'; // URL 嵌套 map 参数名
const F2 = 'Mm5nBv2cXz8Q';  // form-urlencoded 名位
const F3 = 'Kk7dFn3wRt9L';  // multipart name=
const F4 = 'Jj4hGp6sVb1N';  // HTML 裸属性名

const rows = () => {
  const page = { url: 'https://fixture.local/console', title: '' };
  return [
    { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
    { v: 1, seq: 3, kind: 'net.request', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page, requestId: 'r3',
      url: 'https://fixture.local/list?' + Q + '=1&data%5BsessionMap%5D%5B' + QN + '%5D=2', method: 'GET', resourceType: 'document',
      headers: { [H]: 'hedval', 'user-agent': 'demo' } },
    { v: 1, seq: 4, kind: 'net.ws.frame', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 80,
      payload: { text: 'user=alice&data%5BsessionMap%5D%5B' + F2 + '%5D=1' } },
    { v: 1, seq: 5, kind: 'net.ws.frame', ts: L.BASE_TS + 210, recv: L.BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 80,
      payload: { text: 'Content-Disposition: form-data; name="data[sessionMap][' + F3 + ']"' } },
    { v: 1, seq: 6, kind: 'net.ws.frame', ts: L.BASE_TS + 220, recv: L.BASE_TS + 221, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 80,
      payload: { text: '<div ' + F4 + '="v">x</div>' } },
  ];
};

const runDir = L.mkRun(L.HEAD, { rows: rows() });
L.organizeCli(L.HEAD).runOrganize(runDir);
const analysis = path.join(runDir, 'analysis');
const log = L.readJson(path.join(analysis, 'redaction', 'log.json'));
const R = L.redaction(L.HEAD);

console.log('=== 全部日志条目 ===');
log.entries.forEach((e, i) => {
  const resolved = R.resolveRedactionWhere(analysis, e.where);
  let leaks = [];
  for (const s of [H, Q, QN, F2, F3, F4]) if (e.where.includes(s) || e.valueFp.includes(s) || JSON.stringify(e).includes(s)) leaks.push(s);
  console.log(`[${i}] medium=${e.medium} rule=${e.rule} action=${e.action} seq=${e.seq}`);
  console.log(`     where=${e.where}`);
  console.log(`     resolvable=${resolved !== undefined}${resolved !== undefined ? ' value=' + JSON.stringify(resolved) : ''}  PLAINTEXT_IN_ENTRY=${leaks.length ? leaks.join(',') : 'none'}`);
});

console.log('\n=== B 类文本零明文普查（针对本 run 的每个秘密）===');
const hits = L.scan(analysis, [H, Q, QN, F2, F3, F4]);
console.log(JSON.stringify(hits, null, 1));

console.log('\n=== review-checklist.md 上下文（含原键的段落） ===');
const cl = L.allText(analysis).find((f) => f.rel === 'redaction/review-checklist.md');
const lines = cl.text.split('\n');
lines.forEach((ln, i) => {
  for (const s of [H, Q, QN, F2, F3, F4]) if (ln.includes(s)) { console.log(`  L${i + 1}: ${ln}`); break; }
});
console.log('\nrunDir=' + runDir);
