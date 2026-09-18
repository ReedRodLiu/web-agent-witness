/* 「同一补丁两套标准」复核：同一字符串作 (a) 对象键位 / (b) 文本 token / (c) 路径类字段 / (d) URL 路径段。 */
'use strict';
const { mkEngine, fp } = require('./lib.js');

const FORMS = {
  '混合大小写无分隔': 'Rq41xK2mVpR4t',
  '连字符连接': 'Rq41xK2m-VpR4tYw8',
  'UUID': '550e8400-e29b-41d4-a716-446655440000',
  '点分隔': 'Rq41xK2m.VpR4tYw8',
  '冒号分隔': 'Rq41xK2m:VpR4tYw8',
  '斜杠分隔（AWS 形）': 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  '加号/等号（base64 形）': 'Rq41xK2m+VpR4tYw8/abc9Z=',
  '空格分隔': 'Rq41xK2m VpR4tYw8',
  'CJK 分隔': 'Rq41xK2m配置VpR4tYw8',
  '全小写 16hex': 'a1b2c3d4e5f60718',
  '全小写+下划线 24': 'sess_9f8e7d6c5b4a3f21',
  '机器 token 形（item_）': 'item_9f3ka2mx7q1zb4c8d5e6',
  'DOP 云 token 形': 'dop_v1_' + 'a1b2c3d4e5f60718'.repeat(4),
  '含 %2F（编码秘密）': 'Rq41%2FxK2mVpR4t',
};
const rows = [];
for (const [label, S] of Object.entries(FORMS)) {
  // (a) 对象键位（内容副本对象，map key）
  {
    const eng = mkEngine();
    const doc = { data: { [S]: { x: 1 } } };
    eng.redactDoc(doc, 'evidence/body-digests.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const j = JSON.stringify(doc);
    rows.push({ label, pos: 'a.对象键位', leak: j.includes(S), proxy: j.includes(fp(S)) });
  }
  // (b) 文本 token（内容副本全文）
  {
    const eng = mkEngine();
    const doc = { rows: [{ payload: { text: 'x=' + S } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const j = JSON.stringify(doc);
    rows.push({ label, pos: 'b.文本 token', leak: j.includes(S), proxy: j.includes(fp(S)) });
  }
  // (c) 路径类字段（结构上下文）
  {
    const eng = mkEngine();
    const doc = { discovery: [{ path: 'body>#' + S }] };
    eng.redactDoc(doc, 'coverage.json', {});
    const j = JSON.stringify(doc);
    rows.push({ label, pos: 'c.路径字段', leak: j.includes(S), proxy: j.includes(fp(S)) });
  }
  // (d) URL 路径段（netUrl 通道）
  {
    const eng = mkEngine();
    const doc = { pages: [{ repUrl: 'https://f.local/x/' + encodeURI(S) }] };
    eng.redactDoc(doc, 'pages.json', {});
    const j = JSON.stringify(doc);
    rows.push({ label, pos: 'd.URL 路径段', leak: j.includes(S), proxy: j.includes(fp(S)) });
  }
}
const pad = Math.max(...rows.map((r) => r.label.length));
let cur = null;
for (const r of rows) {
  if (r.label !== cur) { console.log(''); cur = r.label; }
  console.log(r.label.padEnd(pad), '|', r.pos.padEnd(14), '|', r.leak ? 'LEAK ' : 'clean', '| proxy=' + (r.proxy ? 'y' : 'n'));
}
