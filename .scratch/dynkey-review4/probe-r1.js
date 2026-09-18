/**
 * probe-r1.js — R1：三轮共 13 类 BLOCK 向量的独立复现（旧构建 39c9332 vs HEAD 913a6d6）。
 * 判据：旧构建必须 LEAK（证明向量真实）、HEAD 必须 B 类零明文 + 代理/修复形态在位。
 * 用法：node probe-r1.js
 */
const { HEAD, OLD, fp, mkRun, organize, whereLeaks, readText, readJson, checker, printCheck } = require('./lib');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const T = 1788416000000;
const URL = 'https://fixture.local/console';
const page = { url: URL, title: '' };

// 角色值（全部不透明高熵串，无值形态规则可命中 → 只有键位通道能兜底）
const S1 = 'Zq7xK2mVpR4t';   // 一类: 嵌套容器链
const S2 = 'Hm3pLd9wXc2Q';   // 一类: 根级 map 键
const S3 = 'Bn6vRt4yUi8O';   // 一类: 截断 / socket.io 前缀帧
const S4 = 'Wq5zNc7mLk3J';   // 一类: 单引号伪 JSON 键位
const S5 = 'Pv2xSf8nQa6D';   // 一类: 无引号键位
const S6 = 'Tb4rYe9uIo1P';   // 一类: canonical 百分号编码键位
const S7 = 'Rk11Zq7xT2mVp';  // 二类: URL 参数名（内嵌 map / 整键）
const S8 = 'Yh4nBp7cWd3L';   // 二类: query 整键
const S9 = 'Jd5wSg2nFt8B';   // 二类: HTTP 头名
const SA = 'Vc3kNq7zWs5L';   // 二类: 字段名 / 文本名字位 / paramKeys
const SB = 'Qm8tZe4vNr7K';   // 三类-B: query 分隔符
const SC = 'Xc2pLd9wHm3J';   // 三类-C: 对象路径分段
const SD = 'Fb5rYe3uIo9P';   // 三类-D: 内联名字位语法面
const PHONE = '13911112222';

const ALL = [S1, S2, S3, S4, S5, S6, S7, S8, S9, SA, SB, SC, SD, PHONE];

function bodyRow(seq, blobRel, sha) {
  return { v: 1, seq, kind: 'net.body', ts: T + seq, recv: T + seq + 1, page,
    url: URL, for: 'r1', forSeq: 2, dir: 'response', requestId: 'r1', resourceType: 'xhr',
    truncated: false, encoding: 'utf8', size: { decoded: 10, declared: null },
    ref: { file: blobRel, sha256: sha, size: 10 }, sha256: sha, mimeType: 'application/json' };
}
function wsRow(seq, text) {
  return { v: 1, seq, kind: 'net.ws.frame', ts: T + seq, recv: T + seq + 1, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: text.length, payload: { text } };
}
const META = [
  { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page },
];

// --------- 13 类向量：每类一个 run ---------
function vectors() {
  const V = [];
  // 类①-1 嵌套容器链（net.body → digest.keys/sample）
  {
    const body = JSON.stringify({ data: { sessionMap: { 'user-1001': { [S1]: { sid: 1 } } } } });
    V.push({ id: 'R1-C1 嵌套容器链（对象键位）', secrets: [S1], proxy: fp(S1), files: ['evidence/body-digests.ndjson'],
      run: () => mkRun(HEAD, { rows: [...META, bodyRow(3, 'blobs/body1.json', 'a'.repeat(8)), { v: 1, seq: 4, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 4 }], blobs: { 'blobs/body1.json': body } }) });
  }
  // 类①-2 根级 map 键（无容器信号）
  {
    const body = JSON.stringify({ [S2]: { sid: 1 }, keep: 'ok' });
    V.push({ id: 'R1-C2 根级 map 键', secrets: [S2], proxy: fp(S2), files: ['evidence/body-digests.ndjson'],
      run: () => mkRun(HEAD, { rows: [...META, bodyRow(3, 'blobs/body2.json', 'b'.repeat(8)), { v: 1, seq: 4, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 4 }], blobs: { 'blobs/body2.json': body } }) });
  }
  // 类①-3 截断副本 + socket.io 前缀帧（文本键位）
  {
    const full = JSON.stringify({ sessionMap: { [S3]: { sid: 1 }, filler: 'x'.repeat(400) } });
    V.push({ id: 'R1-C3 截断副本 + socket.io 前缀帧', secrets: [S3], proxy: fp('sessionMap') === null ? null : null, files: ['evidence/net-ws.ndjson'],
      run: () => mkRun(HEAD, { rows: [...META, wsRow(3, full.slice(0, 200)), wsRow(4, '42' + JSON.stringify([{ sessionMap: { [S3]: {} } }])), { v: 1, seq: 5, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 5 }] }) });
  }
  // 类①-4 三类编码变体的键位
  {
    const sq = "{'sessionMap':{'" + S4 + "':{}}}";
    const uq = '{sessionMap:{' + S5 + ':{}}}';
    const pct = encodeURIComponent(JSON.stringify({ sessionMap: { [S6]: {} } }));
    V.push({ id: 'R1-C4 编码变体键位（单引号/无引号/百分号）', secrets: [S4, S5, S6], proxyList: [fp(S4), fp(S5), fp(S6)], files: ['evidence/net-ws.ndjson'],
      run: () => mkRun(HEAD, { rows: [...META, wsRow(3, sq), wsRow(4, uq), wsRow(5, pct), { v: 1, seq: 6, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 6 }] }) });
  }
  // 类②-1 URL query 参数名（内嵌 map 形态，编码 + 未编码）
  {
    const u1 = 'https://fixture.local/api?data[sessionMap][' + S7 + ']=1';
    const u2 = 'https://fixture.local/api?data%5BsessionMap%5D%5B' + S7 + '%5D=1';
    V.push({ id: 'R2-C1 URL 参数名（内嵌 map 两态）', secrets: [S7], files: ['evidence/network.ndjson'],
      run: () => mkRun(HEAD, { rows: [...META,
        { v: 1, seq: 3, kind: 'net.request', ts: T + 100, recv: T + 101, page, requestId: 'r1', url: u1, method: 'GET', resourceType: 'xhr', headers: {} },
        { v: 1, seq: 4, kind: 'net.request', ts: T + 110, recv: T + 111, page, requestId: 'r2', url: u2, method: 'GET', resourceType: 'xhr', headers: {} },
        { v: 1, seq: 5, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 5 }] }) });
  }
  // 类②-2 query 整键（不透明串 + 手机号形）
  {
    V.push({ id: 'R2-C2 query 整键（不透明 + 手机号）', secrets: [S8, PHONE], files: ['evidence/network.ndjson'],
      run: () => mkRun(HEAD, { rows: [...META,
        { v: 1, seq: 3, kind: 'net.request', ts: T + 100, recv: T + 101, page, requestId: 'r1', url: 'https://fixture.local/api?' + S8 + '=1', method: 'GET', resourceType: 'xhr', headers: {} },
        { v: 1, seq: 4, kind: 'net.request', ts: T + 110, recv: T + 111, page, requestId: 'r2', url: 'https://fixture.local/api?' + PHONE + '=1', method: 'GET', resourceType: 'xhr', headers: {} },
        { v: 1, seq: 5, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 5 }] }) });
  }
  // 类②-3 HTTP 头名（含 provenance：日志/清单不得含原键）
  {
    V.push({ id: 'R2-C3 HTTP 头名（+日志 provenance）', secrets: [S9], proxy: fp(S9), files: ['evidence/network.ndjson', 'redaction/log.json'],
      run: () => mkRun(HEAD, { rows: [...META,
        { v: 1, seq: 3, kind: 'net.request', ts: T + 100, recv: T + 101, page, requestId: 'r1', url: URL + '/api', method: 'GET', resourceType: 'xhr', headers: { [S9]: 'v', 'user-agent': 'demo' } },
        { v: 1, seq: 4, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 4 }] }) });
  }
  // 类②-4 字段名 / paramKeys / 文本名字位（form-urlencoded / multipart / HTML 属性）
  {
    const enc = 'data%5BsessionMap%5D%5B' + SA + '%5D=2';
    V.push({ id: 'R2-C4 字段名 + paramKeys + 文本名字位', secrets: [SA], files: ['evidence/actions.ndjson', 'evidence/net-ws.ndjson', 'endpoints.json'],
      run: () => mkRun(HEAD, { rows: [...META,
        { v: 1, seq: 3, kind: 'action.submit', ts: T + 30, recv: T + 31, page, target: { tag: 'form', name: 'f', path: 'body > form' }, fields: [{ name: SA, value: 'ordinary' }] },
        wsRow(4, 'a=1&' + enc),
        wsRow(5, 'Content-Disposition: form-data; name="data[sessionMap][' + SA + ']"'),
        wsRow(6, '<div ' + SA + '="v">x</div>'),
        { v: 1, seq: 7, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 7 }] }) });
  }
  // 类③-A 头名 provenance（log/review-checklist 零原键 + where 可解析）
  {
    V.push({ id: 'R3-A 头名 provenance（log 零原键）', secrets: [S9], files: ['redaction/log.json', 'redaction/review-checklist.md'],
      run: () => mkRun(HEAD, { rows: [...META,
        { v: 1, seq: 3, kind: 'net.request', ts: T + 100, recv: T + 101, page, requestId: 'r1', url: URL + '/api', method: 'GET', resourceType: 'xhr', headers: { [S9]: 'v' } },
        { v: 1, seq: 4, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 4 }] }) });
  }
  // 类③-B query 分隔符（; | ~ %20）
  {
    V.push({ id: 'R3-B query 分隔符扩面（; | ~ %20）', secrets: [SB], files: ['evidence/network.ndjson'],
      run: () => mkRun(HEAD, { rows: [...META,
        ...[[';', 3], ['|', 4], ['~', 5]].map(([sep, seq]) => ({ v: 1, seq, kind: 'net.request', ts: T + 100 + seq, recv: T + 101 + seq, page, requestId: 'r' + seq, url: 'https://fixture.local/api?a=1' + sep + SB + '=2', method: 'GET', resourceType: 'xhr', headers: {} })),
        { v: 1, seq: 6, kind: 'net.request', ts: T + 106, recv: T + 107, page, requestId: 'r6', url: 'https://fixture.local/api?' + SB + '%20tail=9', method: 'GET', resourceType: 'xhr', headers: {} },
        { v: 1, seq: 7, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 7 }] }) });
  }
  // 类③-C 对象路径分段（CJK / 空格 / 连字符前缀）
  {
    const body = JSON.stringify({ 配置: { ['配置[' + SC + ']']: { a: 1 }, ['user map[' + SC + ']']: { b: 2 }, ['x-' + SC]: { c: 3 } } });
    V.push({ id: 'R3-C 对象路径分段（CJK/空格/连字符前缀）', secrets: [SC], files: ['evidence/body-digests.ndjson'],
      run: () => mkRun(HEAD, { rows: [...META, bodyRow(3, 'blobs/body3.json', 'c'.repeat(8)), { v: 1, seq: 4, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 4 }], blobs: { 'blobs/body3.json': body } }) });
  }
  // 类③-D 内联名字位语法面
  {
    const cases = [
      '{sessionMap:{9' + SD + ':{}}}',
      '{' + SD + '[a]:{}}',
      "el.dataset['" + SD + "']=1",
      "{['" + SD + "']:1}",
      'query($' + SD + ':String){x}',
      'Content-ID: <<' + SD + '>>',
    ];
    V.push({ id: 'R3-D 内联名字位语法面（6 形态）', secrets: [SD], files: ['evidence/net-ws.ndjson'],
      run: () => mkRun(HEAD, { rows: [...META, ...cases.map((t, i) => wsRow(3 + i, t)), { v: 1, seq: 12, kind: 'meta.seal', ts: T + 9000, recv: T + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 12 }] }) });
  }
  return V;
}

const R = require('./lib');
let pass = true;
for (const v of vectors()) {
  const c = checker(v.id);
  const runOld = v.run();
  const runNew = v.run();
  let oldLeak = {}, newLeak = {};
  try { organize(OLD, runOld); } catch (e) { c.ok(false, 'OLD organize 抛错: ' + e.message); }
  try { organize(HEAD, runNew); } catch (e) { c.ok(false, 'HEAD organize 抛错: ' + e.message); }
  oldLeak = whereLeaks(path.join(runOld, 'analysis'), v.secrets);
  newLeak = whereLeaks(path.join(runNew, 'analysis'), v.secrets);
  const oldLeaked = v.secrets.filter((s) => oldLeak[s].length > 0);
  const newLeaked = v.secrets.filter((s) => newLeak[s].length > 0);
  const relOld = Object.entries(oldLeak).filter(([, f]) => f.length).map(([s, f]) => `${s}@${f.join(',')}`).join(' | ');
  const relNew = Object.entries(newLeak).filter(([, f]) => f.length).map(([s, f]) => `${s}@${f.join(',')}`).join(' | ');
  console.log(`\n### ${v.id}`);
  console.log(`  OLD leaks: ${oldLeaked.length}/${v.secrets.length} ${relOld}`);
  console.log(`  HEAD leaks: ${newLeaked.length}/${v.secrets.length} ${relNew}`);
  c.ok(oldLeaked.length > 0, '旧构建确证泄漏（向量真实）');
  c.ok(newLeaked.length === 0, 'HEAD B 类零明文');
  // 代理在位（不真空）
  const analysisText = R.allText(path.join(runNew, 'analysis'));
  if (v.proxy) c.ok(analysisText.includes(v.proxy), `代理在位 ${v.proxy}`);
  if (v.proxyList) for (const p of v.proxyList) c.ok(analysisText.includes(p), `代理在位 ${p}`);
  const ok = printCheck(c);
  pass = pass && ok;
}
console.log('\n=== R1 ' + (pass ? 'ALL PASS' : 'FAIL') + ' ===');
process.exit(pass ? 0 : 1);
