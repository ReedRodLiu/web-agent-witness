/**
 * 边界补充探针（reviewer 自写）：截断早秘密 / 多层序列化上限 / 数组 / 过度脱敏观察 / schema 键保护
 */
const path = require('path');
const L = require('./probe-lib.js');
const BUILD = process.argv[2];
const R = require(path.join(BUILD, 'dist/src/organize/redaction.js'));
const fp = L.fp;
const SEC = 'RkCCZq7xT2mVp';
const J = JSON.stringify;
const eng = () => R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
const OPTS = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };
const t = (text, opts) => {
  const e = eng();
  const doc = { rows: [{ payload: { text } }] };
  let err = null;
  try { e.redactDoc(doc, 'evidence/net-ws.ndjson', opts ?? OPTS); } catch (ex) { err = String(ex.message); }
  const out = J(doc);
  return { leaked: out.includes(SEC), proxy: out.includes(fp(SEC)), err, out };
};

console.log('== 截断（生产 slice(0,200)）==');
const early = J({ sessionMap: { [SEC]: { sid: 1 } }, pad: 'y'.repeat(400) });
for (const cut of [200, 250]) {
  const r = t(early.slice(0, cut));
  console.log('  secret early, total=' + early.length + ' cut=' + cut + ' → ' + (r.leaked ? 'LEAK' : 'ok') + ' proxy=' + r.proxy + ' tail=' + J(early.slice(0, cut).slice(-60)));
}
const exact = J({ sessionMap: { [SEC]: { sid: 1 } } });
const rExact = t(exact.slice(0, exact.length - 3));
console.log('  cut mid-object (no pad) → ' + (rExact.leaked ? 'LEAK' : 'ok') + ' ' + rExact.out.slice(0, 120));

console.log('\n== 多层序列化上限 ==');
for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 10]) {
  let s = J({ sessionMap: { [SEC]: {} } });
  for (let i = 0; i < n - 1; i++) s = J(s);
  const r = t(s);
  console.log('  layers=' + n + ' → ' + (r.leaked ? 'LEAK' : 'ok') + ' proxy=' + r.proxy);
}

console.log('\n== 数组形态 ==');
const arrs = [
  ['array of maps', J({ sessionMap: [{ [SEC]: {} }] })],
  ['map inside array element', J({ list: [{ sessionMap: { [SEC]: {} } }] })],
  ['top-level array of maps with container-like key', J([{ sessionMap: { [SEC]: {} } }])],
  ['array of two maps', J({ sessionMap: [{ [SEC]: {} }, { [SEC]: {} }] })],
];
for (const [n, s] of arrs) { const r = t(s); console.log('  ' + (r.leaked ? 'LEAK' : 'ok  ') + ' ' + n.padEnd(42) + ' proxy=' + r.proxy); }

console.log('\n== 过度脱敏观察（键改名面） ==');
const over = [
  ['{"token":{"type":"bearer","expires_in":3600}}', J({ token: { type: 'bearer', expires_in: 3600 } })],
  ['{"session":{"storage":"local"}}', J({ session: { storage: 'local' } })],
  ['{"apikey":{"v":1}}', J({ apikey: { v: 1 } })],
  ['{"regionMap":{"session":1}}', J({ regionMap: { session: 1 } })],
  ['{"password":{"policy":"strict"}}', J({ password: { policy: 'strict' } })],
];
for (const [n, s] of over) {
  const e = eng();
  const doc = { rows: [{ payload: { text: s } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', OPTS);
  console.log('  ' + n.padEnd(46) + ' → ' + J(doc).slice(10, 150));
}

console.log('\n== schema 结构键在真实证据行的保护（含 string-JSON 递归旁路） ==');
{
  const e = eng();
  const doc = {
    seq: 5, ts: 1, kind: 'net.body', for: 'r1', dir: 'response', resourceType: 'xhr',
    digest: { truncated: false, origBytes: 9, keys: ['x'], sample: {} },
    payload: { text: J({ token: SEC, kind: 'k', seq: 9, ts: 8 }) },  // 内层用户对象里的 schema 同名键
  };
  e.redactDoc(doc, 'evidence/network.ndjson', OPTS);
  const inner = JSON.parse(doc.payload.text);
  console.log('  inner keys after =', Object.keys(inner), ' (期望 kind/seq/ts 保留，token 值处理)');
  console.log('  row keys =', Object.keys(doc));
}
