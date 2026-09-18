/**
 * probe-r2e.js — R2 决定性向量：**规则集自身已识别为敏感**的形态（VR01 手机号 / VR02 证件号 / VR05 JWT）
 * 出现在「名字位/键位」时，是否仍在 B 类逐字可见（无「是否算秘密」的争议空间）。
 * 全部 DEMO 假值。
 */
const L = require('./probe-lib.js');
const path = require('path');
const HEAD = process.argv[2] || 'D:/development/dynkey-review2';

const PHONE = '13911112222';
const IDCARD = '110101199001010011';
const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkZW1vIn0.SflKxwRJSMeKKF2QT4f';

function page() { return { url: 'https://f/', title: '' }; }
function baseRows() {
  const pg = page();
  return [
    { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page: pg, runId: 'r', targetUrl: 'https://f/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page: pg },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 3, recv: L.BASE_TS + 4, page: pg,
      snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
  ];
}
const BLOBS = { 'blobs/shot/snap-00001-v.png': 'png' };
const STRUCTS = { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } };

function go(label, rows, extraBlobs) {
  const runDir = L.mkRun(HEAD, { rows, blobs: { ...BLOBS, ...(extraBlobs || {}) }, structs: STRUCTS });
  L.organizeCli(HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  const hits = L.scanSecrets(analysis, [PHONE, IDCARD, JWT]);
  console.log(`\n### ${label}`);
  console.log('  明文落点 = ' + JSON.stringify(hits));
  return { runDir, hits };
}

// E1: 手机号作 URL query 参数名（值位置对照）
go('E1 URL query 名=手机号 + 值=证件号', [
  ...baseRows(),
  { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: page(), requestId: 'rq', url: 'https://f/api/x?' + PHONE + '=1&idcard=' + IDCARD + '&jwt=' + JWT, method: 'GET', resourceType: 'xhr', headers: { 'user-agent': 'd' }, byActionSeq: 2 },
  { v: 1, seq: 5, kind: 'net.response', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page: page(), requestId: 'rq', url: 'https://f/api/x?' + PHONE + '=1', resourceType: 'xhr', status: 200, mimeType: 'application/json', byActionSeq: 2 },
  { v: 1, seq: 6, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 6 },
]);

// E2: 手机号/JWT 作 HTTP 头名
go('E2 头名=手机号 / 头名=JWT（值=证件号）', [
  ...baseRows(),
  { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: page(), requestId: 'rq', url: 'https://f/api', method: 'GET', resourceType: 'xhr', headers: { [PHONE]: 'v', [JWT]: 'v2', 'x-idcard-value': IDCARD }, byActionSeq: 2 },
  { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
]);

// E3: 手机号/JWT 作 submit field 名
go('E3 field 名=手机号 / 名=JWT', [
  ...baseRows(),
  {
    v: 1, seq: 4, kind: 'action.submit', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: page(),
    url: 'https://f/api', target: { tag: 'FORM', name: 'f', path: 'form#a', action: 'https://f/api' },
    fields: [{ name: PHONE, type: 'text', value: 'v' }, { name: JWT, type: 'text', value: 'v' }, { name: 'contact', type: 'text', value: IDCARD }],
  },
  { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
]);

// E4: 手机号/JWT 出现在 text/html 响应体（HTML 属性名/值位）
{
  const html = '<html><form><input name="' + PHONE + '" value="' + IDCARD + '"></form><div ' + JWT + '="1"></div></html>';
  const pg = page();
  go('E4 text/html body：属性名位/值位', [
    ...baseRows(),
    {
      v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: pg,
      url: 'https://f/page', for: 'r0', forSeq: 2, dir: 'response', requestId: 'r0', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: html.length, declared: null }, mimeType: 'text/html',
      ref: { file: 'blobs/b-html.txt', sha256: L.sha8(html), size: html.length }, sha256: L.sha8(html),
    },
    { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
  ], { 'blobs/b-html.txt': html });
}

// E5: form-urlencoded body：键名位=手机号/JWT
{
  const form = 'user=alice&data%5BsessionMap%5D%5B' + PHONE + '%5D=1&' + JWT + '=x';
  const pg = page();
  go('E5 form-urlencoded：键名位=手机号/JWT', [
    ...baseRows(),
    {
      v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: pg,
      url: 'https://f/api/login', for: 'r1', forSeq: 2, dir: 'request', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: form.length, declared: null }, mimeType: 'application/x-www-form-urlencoded',
      ref: { file: 'blobs/b-form.txt', sha256: L.sha8(form), size: form.length }, sha256: L.sha8(form),
    },
    { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
  ], { 'blobs/b-form.txt': form });
}

// E6: JSON body：对照（同一批秘密在键位/值位，验证 JSON 对象路径确实收口）
{
  const json = JSON.stringify({ sessionMap: { [PHONE]: { sid: 1 }, [JWT]: { sid: 2 } }, contact: IDCARD, note: 'call ' + PHONE });
  const pg = page();
  go('E6 JSON body 对照（键位应有代理）', [
    ...baseRows(),
    {
      v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: pg,
      url: 'https://f/api/list', for: 'r1', forSeq: 2, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: json.length, declared: null }, mimeType: 'application/json',
      ref: { file: 'blobs/b-json.txt', sha256: L.sha8(json), size: json.length }, sha256: L.sha8(json),
    },
    { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
  ], { 'blobs/b-json.txt': json });
}
