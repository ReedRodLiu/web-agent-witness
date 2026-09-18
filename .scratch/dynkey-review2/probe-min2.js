/**
 * probe-min2.js — R2 最小反例收敛（对每个「仍泄漏」形态给出最小可复现命令与落点）。
 * 用法：node probe-min2.js <HEAD沙箱>
 */
const L = require('./probe-lib.js');
const path = require('path');
const HEAD = process.argv[2] || 'D:/development/dynkey-review2';
const { fp } = L;

// 秘密（DEMO 假值，全部高熵不透明）
const S_FORM = 'Qq7xK2mVpR4t';     // form-urlencoded 的嵌套键名
const S_MP = 'Rq7xK2mVpR4t';       // multipart 字段名
const S_URL = 'Tq7xK2mVpR4t';      // URL query 的嵌套键名（endpoints 参数键名）
const S_HDR = 'Uq7xK2mVpR4t';      // 头名
const S_NAME = 'Vq7xK2mVpR4t';     // 具名控件 name
const S_CJK = '\u4ee4\u724cWq7xK2mVpR4t';
const S_LONG = ('Yq7xK2mVpR4t'.repeat(11)).slice(0, 128);
const S_DIGIT = '9q7xK2mVpR4t';
const S_PROXY = 'sha256:deadbeef';
const S_ROOT = 'Zq7xK2mVpR4t';

console.log('===== A. form-urlencoded body（net.body → digest.sampleText）=====');
{
  const text = 'user=alice&data%5BsessionMap%5D%5B' + S_FORM + '%5D=1';
  const runDir = L.mkRun(HEAD, {
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page: { url: 'https://f/', title: '' }, runId: 'r', targetUrl: 'https://f/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
      { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page: { url: 'https://f/', title: '' } },
      {
        v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 3, recv: L.BASE_TS + 4, page: { url: 'https://f/', title: '' },
        snapshotId: 'snap-00001', why: 'nav', important: 0,
        shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
        struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
      },
      {
        v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 5, recv: L.BASE_TS + 6, page: { url: 'https://f/', title: '' },
        url: 'https://f/api/login', for: 'r1', forSeq: 2, dir: 'request', requestId: 'r1', resourceType: 'xhr',
        truncated: false, encoding: 'utf8', size: { decoded: text.length, declared: null }, mimeType: 'application/x-www-form-urlencoded',
        ref: { file: 'blobs/b-form.txt', sha256: L.sha8(text), size: text.length }, sha256: L.sha8(text),
      },
      { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
    ],
    blobs: { 'blobs/b-form.txt': text, 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const hits = L.scanSecrets(path.join(runDir, 'analysis'), [S_FORM]);
  console.log('  raw 原始 body =', text);
  console.log('  落点 =', JSON.stringify(hits));
  const bd = L.ndjson(runDir, 'evidence/body-digests.ndjson');
  console.log('  digest 行 =', JSON.stringify(bd[0].digest).slice(0, 400));
}

console.log('\n===== B. multipart 字段名（引擎级；生产可达性另判）=====');
{
  const { eng } = L.newEngine(HEAD);
  const text = '--B\r\nContent-Disposition: form-data; name="data[sessionMap][' + S_MP + ']"\r\n\r\n1\r\n--B--';
  const doc = { rows: [{ digest: { sampleText: text } }] };
  eng.redactDoc(doc, 'evidence/body-digests.ndjson', { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  console.log('  out =', JSON.stringify(doc).slice(0, 220));
  console.log('  leak =', JSON.stringify(doc).includes(S_MP));
}

console.log('\n===== C. URL query 嵌套 map 键（net.request → network.ndjson + endpoints.json 参数键名）=====');
{
  const url = 'https://f/api/list?data%5BsessionMap%5D%5B' + S_URL + '%5D=1&page=2';
  const runDir = L.mkRun(HEAD, {
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page: { url: 'https://f/', title: '' }, runId: 'r', targetUrl: 'https://f/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
      { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page: { url: 'https://f/', title: '' } },
      {
        v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 3, recv: L.BASE_TS + 4, page: { url: 'https://f/', title: '' },
        snapshotId: 'snap-00001', why: 'nav', important: 0,
        shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
        struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
      },
      { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: { url: 'https://f/', title: '' }, requestId: 'rq', url, method: 'GET', resourceType: 'xhr', headers: { 'user-agent': 'd' }, byActionSeq: 2 },
      { v: 1, seq: 5, kind: 'net.response', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page: { url: 'https://f/', title: '' }, requestId: 'rq', url, resourceType: 'xhr', status: 200, mimeType: 'application/json', byActionSeq: 2 },
      { v: 1, seq: 6, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 6 },
    ],
    blobs: { 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const hits = L.scanSecrets(path.join(runDir, 'analysis'), [S_URL]);
  console.log('  raw url =', url);
  console.log('  落点 =', JSON.stringify(hits));
  const ep = L.readJson(path.join(runDir, 'analysis', 'endpoints.json'));
  console.log('  endpoints 条目 =', JSON.stringify((ep.endpoints || []).map((e) => ({ path: e.path, params: e.params }))).slice(0, 400));
  const net = L.ndjson(runDir, 'evidence/network.ndjson');
  console.log('  network 行 url =', net.map((r) => r.url));
}

console.log('\n===== D. 秘密作头名（net.request headers → network.ndjson）=====');
{
  const runDir = L.mkRun(HEAD, {
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page: { url: 'https://f/', title: '' }, runId: 'r', targetUrl: 'https://f/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
      { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page: { url: 'https://f/', title: '' } },
      {
        v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 3, recv: L.BASE_TS + 4, page: { url: 'https://f/', title: '' },
        snapshotId: 'snap-00001', why: 'nav', important: 0,
        shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
        struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
      },
      { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page: { url: 'https://f/', title: '' }, requestId: 'rq', url: 'https://f/api', method: 'GET', resourceType: 'xhr', headers: { [S_HDR]: 'v', 'user-agent': 'd' }, byActionSeq: 2 },
      { v: 1, seq: 5, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 5 },
    ],
    blobs: { 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  console.log('  落点 =', JSON.stringify(L.scanSecrets(path.join(runDir, 'analysis'), [S_HDR])));
}

console.log('\n===== E. 具名控件 name = 秘密（struct → coverage.json/structs 副本）=====');
{
  const runDir = L.mkRun(HEAD, {
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page: { url: 'https://f/', title: '' }, runId: 'r', targetUrl: 'https://f/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
      { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page: { url: 'https://f/', title: '' } },
      {
        v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 3, recv: L.BASE_TS + 4, page: { url: 'https://f/', title: '' },
        snapshotId: 'snap-00001', why: 'nav', important: 1,
        shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
        struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
      },
      { v: 1, seq: 4, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 4 },
    ],
    blobs: { 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [{ tag: 'input', path: 'input#a', name: S_NAME, value: 'v' }] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  console.log('  落点 =', JSON.stringify(L.scanSecrets(path.join(runDir, 'analysis'), [S_NAME])));
}

console.log('\n===== F. 长键（128）在截断副本内 + 数字开头无引号键 + CJK 键 + 代理名伪装 =====');
{
  const { eng } = L.newEngine(HEAD);
  const W = { userDataKeys: true, fallbackMedium: 'netBody' };
  const cases = [
    ['F1 128字符键（截断文本）', { rows: [{ payload: { text: (JSON.stringify({ sessionMap: { [S_LONG]: { sid: 1 }, pad: 'p'.repeat(400) } })).slice(0, 200) } }] }, S_LONG],
    ['F2 128字符键（完整对象路径，对照）', { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S_LONG]: { sid: 1 } } }) } }] }, S_LONG],
    ['F3 数字开头无引号键', { rows: [{ payload: { text: '{sessionMap:{' + S_DIGIT + ':{}}}' } }] }, S_DIGIT],
    ['F4 CJK 根级键', { rows: [{ payload: { text: JSON.stringify({ [S_CJK]: {} }) } }] }, S_CJK],
    ['F5 CJK 容器内键（对照）', { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S_CJK]: {} } }) } }] }, S_CJK],
    ['F6 代理名伪装（值位置）', { rows: [{ payload: { text: '{"sessionMap":{"k":"' + S_PROXY + '"}}' } }] }, S_PROXY],
    ['F7 代理名伪装（键位置）', { rows: [{ payload: { text: '{"sessionMap":{"' + S_PROXY + '":{}}}' } }] }, S_PROXY],
    ['F8 根级不透明键（对照，应 CLEAN）', { rows: [{ payload: { text: JSON.stringify({ [S_ROOT]: {} }) } }] }, S_ROOT],
  ];
  for (const [label, doc, sec] of cases) {
    const before = JSON.stringify(doc).includes(sec);
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', W);
    console.log(`  ${label}: 前提含秘密=${before} 输出含秘密=${JSON.stringify(doc).includes(sec)} out=${JSON.stringify(doc).slice(0, 170)}`);
  }
}
