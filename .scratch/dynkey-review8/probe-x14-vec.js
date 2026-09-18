/* 轮 7 向量：x1（%XX 同串）与 x4（pagePath 后缀判据）定向观测。 */
'use strict';
const { mkEngine } = require('./lib.js');
const S = 'Rk11Zq7xT2mVp';
const U = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const out = [];
{
  const d = { rows: [{ payload: { text: 'a%20b ' + S } }] };
  const e = mkEngine(); e.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  out.push('pct:' + (JSON.stringify(d).includes(S) ? 'LEAK' : 'clean') + ':log' + e.log().length);
}
{
  const d = { discovery: [{ pagePath: 'body>#' + S }] };
  const e = mkEngine(); e.redactDoc(d, 'coverage.json', {});
  out.push('pagePath:' + (JSON.stringify(d).includes(S) ? 'LEAK' : 'clean'));
}
{
  const d = { pages: [{ urlPattern: { path: '/' + U } }] };
  const e = mkEngine(); e.redactDoc(d, 'pages.json', {});
  out.push('uuid:' + (JSON.stringify(d).includes(U) ? 'LEAK' : 'clean'));
}
process.stdout.write(out.join(' ') + '\n');
