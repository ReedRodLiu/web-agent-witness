/* R1b：对 probe-r1 中「无整串代理」的 7 例做**代理名精确核验**（整键代理 = 原整键的 fp）。 */
'use strict';
const { mkEngine, fp } = require('./lib.js');
const S = 'Rk11Zq7xT2mVp';
const W = { userDataKeys: true, fallbackMedium: 'netBody' };
const cases = {
  r2b: [{ rows: [{ url: 'https://f.local/api?data%5BsessionMap%5D%5B' + S + '%5D=1' }] }, 'evidence/network.ndjson', { userDataKeys: true }, ['data[sessionMap][' + S + ']']],
  r2c: [{ endpoints: [{ paramKeys: [{ key: 'data[sessionMap][' + S + ']', n: 1 }] }] }, 'endpoints.json', {}, ['data[sessionMap][' + S + ']']],
  r3b: [{ rows: [{ payload: { text: JSON.stringify({ c: { ['配置[' + S + ']']: { a: 1 }, ['x-' + S]: { b: 2 } } }) } }] }, 'evidence/net-ws.ndjson', W, ['配置[' + S + ']', 'x-' + S]],
  r4b: [{ pages: [{ urlPattern: { queryKeys: ['data[sessionMap][' + S + ']'] } }] }, 'pages.json', {}, ['data[sessionMap][' + S + ']']],
  r5b: [{ rows: [{ url: 'https://f.local/redir?u=' + encodeURIComponent('https://f.local/api?data[sessionMap][' + S + ']=1') }] }, 'evidence/network.ndjson', { userDataKeys: true }, ['data[sessionMap][' + S + ']']],
  r5c: [{ rows: [{ payload: { text: JSON.stringify({ map: { ['配.' + S]: { a: 1 } } }) } }] }, 'evidence/net-ws.ndjson', W, ['配.' + S]],
  r7e: [{ rows: [{ payload: { text: encodeURIComponent(JSON.stringify({ sessionMap: { [S]: { a: 1 } } })) } }] }, 'evidence/net-ws.ndjson', W, [S]],
};
for (const [id, [doc0, file, opts, wholeKeys]] of Object.entries(cases)) {
  const doc = JSON.parse(JSON.stringify(doc0));
  const eng = mkEngine();
  eng.redactDoc(doc, file, opts);
  const j = JSON.stringify(doc);
  const parts = wholeKeys.map((k) => {
    const decoded = j.includes(k);
    const proxied = j.includes(fp(k));
    return `${k.slice(0, 24)}: plaintext=${decoded} proxy(fp(whole))=${proxied}`;
  });
  console.log(id, '| secretRaw=', j.includes(S), '|', parts.join(' | '), '| log=', eng.log().length);
  if (j.includes(S) || parts.some((p) => p.includes('plaintext=true') && p.includes('proxy(fp(whole))=false'))) {
    console.log('   OUT=', j.slice(0, 220));
  }
}
