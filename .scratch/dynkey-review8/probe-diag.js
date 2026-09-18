/* 诊断：打印每例的输出 + 台账（定位改写来源与残留）。 */
'use strict';
const { mkEngine, fp } = require('./lib.js');

const cases = {
  'E4-double-encoded': 'pad=' + encodeURIComponent(encodeURIComponent(JSON.stringify({ token: 'Rq41xK2mVpR4t' }))),
  'E6-%中缀': 'pad=Rq41%xK2mVpR4t',
  'E7-%ZZ': 'pad=%ZZRq41xK2mVpR4t',
  'E8-半截%E0%A4': 'pad=%E0%A4Rq41xK2mVpR4t',
  'E9-转义在token内': 'pad=abc%2Fdefghijklm1',
  'E11-secret含%2F': 'pad=Rq41%2FxK2mVpR4t',
  'AWS-秘密键': 'a=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  'base64+': 'a=Rq41xK2m+VpR4tYw8/abc9Z=',
  'Basic-头': 'Authorization: Basic dXNlcjpwYXNzd29yZA==',
  '点分隔': 'a=Rq41xK2m.VpR4tYw8',
  '冒号分隔': 'a=Rq41xK2m:VpR4tYw8',
  '空格分隔': 'a=Rq41xK2m VpR4tYw8',
  'CJK分隔': 'a=Rq41xK2m配置VpR4tYw8',
  'at分隔': 'a=Rq41xK2m@VpR4tYw8',
  '波浪分隔': 'a=Rq41xK2m~VpR4tYw8',
  '斜杠分隔': 'a=Rq41xK2m/VpR4tYw8',
  '下划线长全小写': 'a=dop_v1_9f3ka2mx7q1zb4c8d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6',
};
for (const [label, text] of Object.entries(cases)) {
  const eng = mkEngine();
  const doc = { rows: [{ payload: { text } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = doc.rows[0].payload.text;
  console.log(label, '\n  in :', JSON.stringify(text), '\n  out:', JSON.stringify(out), '\n  log:', JSON.stringify(eng.log().map((e) => [e.rule, e.action, e.where.slice(-40), e.valueFp])));
}
