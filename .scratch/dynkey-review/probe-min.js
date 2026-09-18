/**
 * 最小反例收敛（reviewer 自写）：一维变量法钉住每个泄漏的边界与机制。
 */
const path = require('path');
const L = require('./probe-lib.js');
const BUILD = process.argv[2];
const R = require(path.join(BUILD, 'dist/src/organize/redaction.js'));
const fp = L.fp;
const eng = () => R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
const OPTS = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };
const J = JSON.stringify;
const SEC = 'Rk00Zq7xT2mVp';

function t(name, text, opts) {
  const e = eng();
  const doc = { rows: [{ payload: { text } }] };
  let err = null;
  try { e.redactDoc(doc, 'evidence/net-ws.ndjson', opts ?? OPTS); } catch (ex) { err = String(ex.message); }
  const out = J(doc);
  return { name, leaked: out.includes(SEC), proxy: out.includes(fp(SEC)), err, out };
}

console.log('== A. 深度斜率（container 深度） ==');
// 深度 d：{a:{a:...{sessionMap:{SEC:{}}}}} —— 统计泄漏从哪一层开始
for (const d of [1, 2, 3, 4, 10, 20, 30, 40, 50, 55, 58, 59, 60, 61, 62, 63, 64]) {
  let o = { sessionMap: { [SEC]: {} } };
  for (let i = 0; i < d - 1; i++) o = { a: o };
  const r = t('depth=' + d, J(o));
  console.log('  ' + r.name.padEnd(9) + ' leaked=' + r.leaked + ' proxy=' + r.proxy);
}

console.log('\n== B. 二层映射（容器内中间键） ==');
const shapes = [
  ['sessionMap.u1.SEC (2-level map)', J({ sessionMap: { u1: { [SEC]: {} } } })],
  ['sessionMap.SEC1.SEC2 (secret chains)', J({ sessionMap: { S1_SECRET: { [SEC]: {} } } })],
  ['tokenMap.u1.SEC', J({ tokenMap: { u1: { [SEC]: {} } } })],
  ['sessionMap.data.SEC', J({ sessionMap: { data: { [SEC]: {} } } })],
  ['sessionMap.SEC (1-level control)', J({ sessionMap: { [SEC]: {} } })],
  ['nested: sessionMap only at depth1 then SEC at depth2', J({ sessionMap: { [SEC]: { deep: {} } } })],
];
for (const [n, s] of shapes) { const r = t(n, s); console.log('  ' + (r.leaked ? 'LEAK' : 'ok  ') + ' ' + n.padEnd(40) + ' proxy=' + r.proxy + ' out=' + r.out.slice(0, 150)); }

console.log('\n== C. 前缀/后缀/截断 ==');
const base = J({ sessionMap: { [SEC]: { sid: 1 } } });
const variants = [
  ['pure JSON', base],
  ['"42" prefix (socket.io)', '42' + base],
  ['1-char prefix "["', '[' + base],
  ['whitespace prefix " "', ' ' + base],
  ['trailing "!"', base + '!'],
  ['trailing space', base + ' '],
  ['json array of one', '[' + base + ']'],
  ['jsonp callback()', 'cb(' + base + ')'],
  ['XSSI prefix )]}\'', ')]}\'' + base],
  ['two JSON objects concatenated', base + base],
  ['valid JSON w/ wrapper array', J([{ sessionMap: { [SEC]: { sid: 1 } } }])],
];
for (const [n, s] of variants) { const r = t(n, s); console.log('  ' + (r.leaked ? 'LEAK' : 'ok  ') + ' ' + n.padEnd(30) + ' proxy=' + r.proxy); }

console.log('\n== D. 截断（模拟证据包 slice(0,200)） ==');
const longPrefix = 'x'.repeat(220);
const longJson = J({ pad: longPrefix, sessionMap: { [SEC]: { sid: 1 } } });
for (const cut of [200, 400, longJson.length]) {
  const r = t('slice(0,' + cut + ') of ' + longJson.length, longJson.slice(0, cut));
  console.log('  ' + (r.leaked ? 'LEAK' : 'ok  ') + ' slice=' + cut + ' proxy=' + r.proxy);
}
// 截断在密钥之前
const preSecret = J({ pad: longPrefix, sessionMap: {} });
console.log('  control: pad-only truncated, secret absent =', !t('x', preSecret.slice(0, 200)).leaked);

console.log('\n== E. 编码变体的 dynamic key ==');
const enc = [
  ['percent-encoded JSON', encodeURIComponent(base)],
  ['single-quote pseudo JSON', "{'sessionMap':{'" + SEC + "':{}}}"],
  ['unquoted key + quoted dynkey', '{sessionMap:{"' + SEC + '":{}}}'],
  ['unquoted key + bare dynkey', '{sessionMap:{' + SEC + ':1}}'],
  ['bare-escaped JSON (as in pair values)', JSON.stringify(base).slice(1, -1)],
  ['2-layer serialized', J(J({ sessionMap: { [SEC]: {} } }))],
];
for (const [n, s] of enc) { const r = t(n, s); console.log('  ' + (r.leaked ? 'LEAK' : 'ok  ') + ' ' + n.padEnd(40) + ' proxy=' + r.proxy); }

console.log('\n== F. 声明式入口（redactUserDataKeys）对照 ==');
const decl = [
  ['flat sessionMap map', { sessionMap: { [SEC]: {} } }],
  ['2-level map', { sessionMap: { u1: { [SEC]: {} } } }],
  ['2-level benign middle', { sessionMap: { data: { [SEC]: {} } } }],
];
for (const [n, o] of decl) {
  const e = eng();
  let err = null;
  try { e.redactUserDataKeys(o, { file: 'f', pointer: '/rows/0/digest/sample', medium: 'netBody' }); } catch (ex) { err = String(ex.message); }
  const s = J(o);
  console.log('  ' + (s.includes(SEC) ? 'LEAK' : 'ok  ') + ' ' + n.padEnd(30) + ' proxy=' + s.includes(fp(SEC)) + ' ' + s.slice(0, 130) + (err ? ' ERR ' + err : ''));
}
