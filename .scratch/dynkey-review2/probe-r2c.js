/**
 * probe-r2c.js — R2 补充：**值形态可识别的秘密**（手机号/证件号/JWT）出现在键位/名字位时是否泄漏。
 * 这比不透明串更强：规则集已明确把该形态判为敏感，却只作用于值。
 * 用法：node probe-r2c.js <HEAD沙箱>
 */
const L = require('./probe-lib.js');
const path = require('path');
const HEAD = process.argv[2] || 'D:/development/dynkey-review2';

const PHONE = '13900001111';
const IDCARD = '110101199001010011';
const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkZW1vIn0.SflKxwRJSMeKKF2QT4f';

console.log('=== 引擎级：值形态秘密作键位/名字位 ===');
{
  const W = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };
  const cases = [
    ['C1 URL query 值位置（对照，应 masked）', { rows: [{ url: 'https://h/a?mobile=' + PHONE }] }, PHONE],
    ['C2 URL query **键名**位置', { rows: [{ url: 'https://h/a?' + PHONE + '=1' }] }, PHONE],
    ['C3 URL query 嵌入 JSON 值的键位', { rows: [{ url: 'https://h/a?data=' + encodeURIComponent('{"sessionMap":{"' + PHONE + '":{}}}') }] }, PHONE],
    ['C4 头名位置（手机号）', { rows: [{ headers: { [PHONE]: 'v' } }] }, PHONE],
    ['C5 头名位置（JWT）', { rows: [{ headers: { [JWT]: 'v' } }] }, JWT],
    ['C6 JSON 对象键位（对照：应改写/掩码）', { rows: [{ payload: { text: '{"sessionMap":{"' + PHONE + '":{}}}' } }] }, PHONE],
    ['C7 身份证号作键位（根级）', { rows: [{ payload: { text: '{"' + IDCARD + '":{}}' } }] }, IDCARD],
    ['C8 身份证号作 URL 键名', { rows: [{ url: 'https://h/a?' + IDCARD + '=1' }] }, IDCARD],
  ];
  for (const [label, doc, sec] of cases) {
    const eng = L.newEngine(HEAD).eng;
    const before = JSON.stringify(doc).includes(sec);
    eng.redactDoc(doc, 'g', W);
    const out = JSON.stringify(doc);
    console.log(`  ${label}: 前提=${before} 输出含秘密=${out.includes(sec)}`);
    console.log(`      out=${out.slice(0, 200)}`);
    console.log(`      log=${JSON.stringify(eng.log()).slice(0, 300)}`);
  }
}

console.log('\n=== 生产级：手机号作 query 键名 / field 名 ===');
{
  const page = { url: 'https://f/', title: '' };
  const url = 'https://f/api/x?' + PHONE + '=1';
  const runDir = L.mkRun(HEAD, {
    rows: [
      { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'r', targetUrl: 'https://f/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
      { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 1, recv: L.BASE_TS + 2, page },
      {
        v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 3, recv: L.BASE_TS + 4, page,
        snapshotId: 'snap-00001', why: 'nav', important: 0,
        shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
        struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
      },
      { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page, requestId: 'rq', url, method: 'GET', resourceType: 'xhr', headers: { 'user-agent': 'd' }, byActionSeq: 2 },
      {
        v: 1, seq: 5, kind: 'action.submit', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page,
        url: 'https://f/api', target: { tag: 'FORM', name: 'f', path: 'form#a', action: 'https://f/api' },
        fields: [{ name: PHONE, type: 'text', value: 'v' }, { name: 'contact', type: 'text', value: PHONE }],
      },
      { v: 1, seq: 6, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 6 },
    ],
    blobs: { 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  console.log('  落点 = ' + JSON.stringify(L.scanSecrets(analysis, [PHONE])));
  const ep = L.readJson(path.join(analysis, 'endpoints.json'));
  console.log('  endpoints.paramKeys = ' + JSON.stringify(ep.endpoints?.[0]?.paramKeys));
  const acts = L.ndjson(runDir, 'evidence/actions.ndjson');
  console.log('  actions.fields = ' + JSON.stringify(acts.map((r) => r.fields).filter(Boolean)));
  const net = L.ndjson(runDir, 'evidence/network.ndjson');
  console.log('  network.url = ' + JSON.stringify(net.map((r) => r.url)));
}
