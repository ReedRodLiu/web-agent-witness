/**
 * probe-e2e-inspect.js — 回读 A 组（补丁声称已覆盖）运行的 analysis 内容，核对代理表示与落点。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const { fp } = L;
const FIX = { obj: 'Zq7xK2mVpR4t', q1: 'Rk11Zq7xT2mVp', q2: 'Uq7xK2mVpR4t', h1: 'Yy3mNb8wQz6P', f1: 'Vv9bNc4xLm2K', f2: 'Mm5nBv2cXz8Q', f3: 'Kk7dFn3wRt9L', f4: 'Jj4hGp6sVb1N' };

// 复用 probe-e2e 的 buildRun（避免重复代码：直接 require 其导出不可得，改为内联最小复刻）
const url = 'https://fixture.local/console';
const page = { url, title: '' };
const body = JSON.stringify({ data: { sessionMap: { [FIX.obj]: { sid: 1 } } } });
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
  { v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page, snapshotId: 'snap-00001', why: 'nav', important: 1,
    shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
    struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } } },
  { v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page,
    url: 'https://fixture.local/api/list', for: 'r1', forSeq: 5, dir: 'response', requestId: 'r1', resourceType: 'xhr',
    truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
    ref: { file: 'blobs/body.json', sha256: 'c'.repeat(8), size: body.length }, sha256: 'c'.repeat(8), mimeType: 'application/json' },
  { v: 1, seq: 5, kind: 'net.request', ts: L.BASE_TS + 110, recv: L.BASE_TS + 111, page, requestId: 'r1',
    url: 'https://fixture.local/api/list?' + FIX.q2 + '=1&data%5BsessionMap%5D%5B' + FIX.q1 + '%5D=2',
    method: 'GET', resourceType: 'xhr', headers: { [FIX.h1]: 'hv', 'user-agent': 'demo' } },
  { v: 1, seq: 6, kind: 'action.submit', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page, url: 'https://fixture.local/list',
    target: { tag: 'FORM', name: '提交', path: 'form#f' }, fields: [{ name: FIX.f1, type: 'text', value: '2' }] },
  { v: 1, seq: 7, kind: 'net.ws.frame', ts: L.BASE_TS + 300, recv: L.BASE_TS + 301, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 90,
    payload: { text: 'user=alice&data%5BsessionMap%5D%5B' + FIX.f2 + '%5D=1' } },
  { v: 1, seq: 8, kind: 'net.ws.frame', ts: L.BASE_TS + 310, recv: L.BASE_TS + 311, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 90,
    payload: { text: 'Content-Disposition: form-data; name="data[sessionMap][' + FIX.f3 + ']"' } },
  { v: 1, seq: 9, kind: 'net.ws.frame', ts: L.BASE_TS + 320, recv: L.BASE_TS + 321, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 90,
    payload: { text: '<div ' + FIX.f4 + '="v">x</div>' } },
  { v: 1, seq: 10, kind: 'meta.seal', ts: L.BASE_TS + 9000, recv: L.BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 10 },
];
const struct = JSON.stringify({ format: 'struct-v0.1', v: 1, capturedAt: L.BASE_TS, url, title: '控制台', viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: [{ tag: 'input', path: 'body>input#t', name: 'jsessionid', value: 'x'.repeat(20) }] },
  landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 2, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } });
const runDir = L.mkRun(L.HEAD, { rows, blobs: { 'blobs/body.json': body, 'blobs/struct/snap-00001.json': struct, 'blobs/shot/snap-00001-v.png': 'png' } });
L.organizeCli(L.HEAD).runOrganize(runDir);
const analysis = path.join(runDir, 'analysis');
const txt = L.allText(analysis).map((f) => f.text).join('\n');

console.log('=== 逐秘密的代理表示（原形 / 百分号编码形） ===');
for (const [k, v] of Object.entries(FIX)) {
  console.log('  ' + k.padEnd(4) + ' raw fp=' + txt.includes(fp(v)) + '  enc fp=' + txt.includes(encodeURIComponent(fp(v))) + '  明文残留=' + txt.includes(v));
}
console.log('\n=== 落点回读 ===');
for (const rel of ['evidence/network.ndjson', 'endpoints.json', 'evidence/actions.ndjson', 'evidence/net-ws.ndjson', 'evidence/body-digests.ndjson']) {
  const f = L.allText(analysis).find((x) => x.rel === rel);
  if (!f) { console.log('  ' + rel + ' (缺)'); continue; }
  console.log('-- ' + rel + ' --');
  f.text.split('\n').filter((l) => l.trim()).slice(0, 4).forEach((l) => console.log('   ' + l.slice(0, 330)));
}
console.log('\n=== 日志 ===');
const log = L.readJson(path.join(analysis, 'redaction', 'log.json'));
log.entries.forEach((e, i) => {
  const R = L.redaction(L.HEAD);
  console.log('  [' + i + '] ' + e.medium + ' ' + e.rule + ' seq=' + e.seq + ' valueFp=' + e.valueFp + ' resolvable=' + (R.resolveRedactionWhere(analysis, e.where) !== undefined));
  console.log('       ' + e.where);
});
console.log('\nrunDir=' + runDir);
