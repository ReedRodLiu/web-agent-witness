/**
 * probe-r2d.js — R2 剩余向量：GraphQL 别名位、XML/HTML 属性名位、console/storage 介质可达性、
 * 121 字符键（量词边界）、以及 a17「GraphQL CLEAN」的机制核对。
 */
const L = require('./probe-lib.js');
const path = require('path');
const HEAD = process.argv[2] || 'D:/development/dynkey-review2';

const S_GQL = 'Wq7xK2mVpR4t';
const S_XML = 'Xq7xK2mVpR4t';
const S_CONSOLE = 'Yq7xK2mVpR4t';
const S_STORAGE = 'Zq7xK2mVpR4t';

console.log('=== D1 GraphQL 别名位（复核 a17）===');
{
  const { eng } = L.newEngine(HEAD);
  const W = { userDataKeys: true, fallbackMedium: 'netBody' };
  const variants = [
    ['query { sessionMap { ' + S_GQL + ': sid } }', S_GQL],
    ['{ sessionMap { ' + S_GQL + ': sid } }', S_GQL],
    ['{"query":"{ sessionMap { ' + S_GQL + ': sid } }"}', S_GQL],
    ['query{ sessionMap{ ' + S_GQL + ':sid } }', S_GQL],
    ['{"sessionMap":{"' + S_GQL + '":{sid:1}}}', S_GQL],   // 非合法 JSON（裸值）→ 走文本键位
  ];
  for (const [text, sec] of variants) {
    const doc = { rows: [{ payload: { text } }] };
    eng.redactDoc(doc, 'f', W);
    const out = JSON.stringify(doc.rows[0].payload.text);
    console.log(`  in =${JSON.stringify(text).slice(0, 80)}`);
    console.log(`  out=${out.slice(0, 100)} leak=${out.includes(sec)}`);
    console.log(`  log=${JSON.stringify(eng.log().slice(-2)).slice(0, 220)}`);
  }
}

console.log('\n=== D2 XML/HTML：秘密作属性名位 / 属性值位 ===');
{
  const { eng } = L.newEngine(HEAD);
  const W = { userDataKeys: true, fallbackMedium: 'html' };
  const variants = [
    ['<div ' + S_XML + '="v">x</div>', 'html', S_XML],
    ['<div data-x="' + S_XML + '">x</div>', 'html', S_XML],
    ['<input name="data[sessionMap][' + S_XML + ']" value="v">', 'html', S_XML],
    ['<input name="' + S_XML + '" value="v">', 'html', S_XML],
    ['<a href="https://h/x?' + S_XML + '=1">l</a>', 'html', S_XML],
  ];
  for (const [text, medium, sec] of variants) {
    const doc = { rows: [{ payload: { text } }] };
    eng.redactDoc(doc, 'f', W, medium);
    const out = JSON.stringify(doc.rows[0].payload.text);
    console.log(`  in =${text.slice(0, 70)}`);
    console.log(`     leak=${out.includes(sec)} out=${out.slice(0, 110)}`);
  }
}

console.log('\n=== D3 121 字符键（量词 {1,120} 边界）在「完整可解析 JSON」与「非可解析」两侧 ===');
{
  const { eng } = L.newEngine(HEAD);
  const W = { userDataKeys: true, fallbackMedium: 'netBody' };
  const k120 = ('Aq7xK2mVpR4t'.repeat(10)).slice(0, 120);
  const k121 = ('Aq7xK2mVpR4t'.repeat(11)).slice(0, 121);
  const cases = [
    ['120 字符键 + 合法 JSON', JSON.stringify({ sessionMap: { [k120]: { sid: 1 } } }), k120],
    ['121 字符键 + 合法 JSON', JSON.stringify({ sessionMap: { [k121]: { sid: 1 } } }), k121],
    ['121 字符键 + 截断文本', (JSON.stringify({ sessionMap: { [k121]: { sid: 1 }, pad: 'p'.repeat(400) } })).slice(0, 260), k121],
    ['120 字符键 + 截断文本', (JSON.stringify({ sessionMap: { [k120]: { sid: 1 }, pad: 'p'.repeat(400) } })).slice(0, 260), k120],
  ];
  for (const [label, text, sec] of cases) {
    const doc = { rows: [{ payload: { text } }] };
    eng.redactDoc(doc, 'f', W);
    const out = JSON.stringify(doc.rows[0].payload.text);
    console.log(`  ${label}: leak=${out.includes(sec)}`);
  }
}

console.log('\n=== D4 console / storage 介质在 B 类的可达性（生产级）===');
{
  const page = { url: 'https://f/', title: '' };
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
      { v: 1, seq: 4, kind: 'console.entry', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page, level: 'log', text: 'token=' + S_CONSOLE, args: [{ type: 'string', value: S_CONSOLE }] },
      { v: 1, seq: 5, kind: 'storage.snapshot', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page, storage: 'local', items: { ['auth_' + S_STORAGE]: S_STORAGE } },
      { v: 1, seq: 6, kind: 'storage.cookies', ts: L.BASE_TS + 30, recv: L.BASE_TS + 31, page, cookies: [{ name: 'a', value: S_STORAGE }] },
      { v: 1, seq: 7, kind: 'meta.seal', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page: { url: '', title: '' }, reason: 'float-stop', count: 7 },
    ],
    blobs: { 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://f/', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  L.organizeCli(HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  console.log('  console 秘密落点 = ' + JSON.stringify(L.scanSecrets(analysis, [S_CONSOLE])));
  console.log('  storage 秘密落点 = ' + JSON.stringify(L.scanSecrets(analysis, [S_STORAGE])));
  const idx = L.readJson(path.join(analysis, 'index.json'));
  console.log('  index.redaction.mediaCoverage = ' + JSON.stringify(idx.redaction?.mediaCoverage));
  const notInc = L.readJson(path.join(analysis, 'evidence/index.json')).notIncluded.map((x) => x.kind);
  console.log('  evidence notIncluded = ' + JSON.stringify(notInc));
}

console.log('\n=== D5 「名字位」系统模式汇总（键位泄漏 = 值被保护、名字被发布）===');
{
  const { eng } = L.newEngine(HEAD);
  const W = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };
  // 对照实验：同一个秘密串同时出现在「键位」与「值位」
  const S = 'Cq7xK2mVpR4t';
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S]: { sid: 1 }, note: S } }) } }] };
  eng.redactDoc(doc, 'f', W);
  console.log('  对象路径 text = ' + doc.rows[0].payload.text);
  const doc2 = { rows: [{ headers: { [S]: 'v', 'x-token': S } }] };
  const eng2 = L.newEngine(HEAD).eng;
  eng2.redactDoc(doc2, 'f', W);
  console.log('  headers 键位=' + JSON.stringify(doc2.rows[0].headers) + ' log=' + JSON.stringify(eng2.log()));
  const doc3 = { rows: [{ fields: [{ name: S, type: 'text', value: S }] }] };
  const eng3 = L.newEngine(HEAD).eng;
  eng3.redactDoc(doc3, 'f', W);
  console.log('  fields name/value=' + JSON.stringify(doc3.rows[0].fields) + ' log=' + JSON.stringify(eng3.log()));
}
