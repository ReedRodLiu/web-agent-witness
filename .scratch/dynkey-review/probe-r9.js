/**
 * R9 编码变体与「不成为通用 decode 引擎」负例（reviewer 自写）
 */
const path = require('path');
const L = require('./probe-lib.js');
const BUILD = process.argv[2];
const R = require(path.join(BUILD, 'dist/src/organize/redaction.js'));
const fp = L.fp;
const J = JSON.stringify;
const eng = () => R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
const OPTS = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };
const SEC = 'RkDDZq7xT2mVp';

function rd(text, opts) {
  const e = eng();
  const doc = { rows: [{ payload: { text } }] };
  let err = null;
  try { e.redactDoc(doc, 'evidence/net-ws.ndjson', opts ?? OPTS); } catch (ex) { err = String(ex.message); }
  return { out: doc, s: J(doc), log: e.log(), err };
}
const line = (label, r, sec) => console.log((r.s.includes(sec) ? 'LEAK ' : 'ok   ') + '| ' + label.padEnd(46) + '| proxy=' + r.s.includes(fp(sec)) + (r.err ? ' ERR ' + r.err : ''));

console.log('===== A. 三类编码变体的键锚定（应为零明文） =====');
const V = 'RkEEZq7xT2mVp';
line('single-quote pseudo JSON {"token"}', rd("{'token':'" + V + "'}"), V);
line('single-quote dynamic key container', rd("{'sessionMap':{'" + SEC + "':{}}}"), SEC);
line('unquoted key + dquote value', rd('{token:"' + V + '"}'), V);
line('unquoted key + squote value', rd("{token:'" + V + "'}"), V);
line('unquoted key + bare value', rd('{token:' + V + '}'), V);
line('unquoted dynamic-key container', rd('{sessionMap:{"' + SEC + '":{}}}'), SEC);
line('canonical percent-encoded JSON (key-anchored)', rd(encodeURIComponent(J({ token: V }))), V);
line('canonical percent-encoded JSON (value-form phone)', rd(encodeURIComponent(J({ mobile: '13800000000' }))), '13800000000');
line('canonical percent-encoded dynamic key', rd(encodeURIComponent(J({ sessionMap: { [SEC]: {} } }))), SEC);
line('bare key header', rd({ rows: [{ headers: { key: V } }] }), V);

console.log('\n===== B. 反例：不应当被过度解码/改写 =====');
const NEG = [
  ['mixed prose + percent escapes (non-canonical)', 'see https%3A%2F%2Fx/%20and more'],
  ['double-encoded JSON (两层编码)', encodeURIComponent(encodeURIComponent(J({ token: V })))],
  ['partial percent (only some escapes)', '{"token":"%41%42"}', true],
  ['prose with percent + real key=value', 'note %20 token=' + V],
  ['percent body inside larger JSON string', J({ note: encodeURIComponent(J({ token: V })) })],
  ['percent-encoded but key NOT sensitive', encodeURIComponent(J({ color: 'blue value' }))],
  ['single-quote prose apostrophe (no key)', "it's a nice day"],
  ['unquoted key but key NOT sensitive', '{color:"blue"}'],
  ['unquoted key + short bare value (len<8)', '{color:bluegreen}'],
  ['percent-encoded only digits/letters (no escapes)', 'abcdef0123'],
  ['plain text with % not escape', '100% done'],
  ['canonical encoding of plain word', encodeURIComponent('hello world')],
];
for (const [label, text] of NEG) {
  const e = eng();
  const doc = { rows: [{ payload: { text } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', OPTS);
  const after = doc.rows[0].payload.text;
  console.log((after === text ? 'UNCHANGED ' : 'CHANGED   ') + '| ' + label.padEnd(44) + '| before=' + J(text).slice(0, 60) + ' after=' + J(after).slice(0, 60));
}
console.log('  (注意：UNCHANGED = 未过度处理；CHANGED 但语义等价需人工判读)');

console.log('\n===== C. 敏感键在非编码文本中的过度改写检查 =====');
const OVER = [
  ['"token" 值含百分号散文', J({ token: 'a%b%20c' })],
  ['键 session 但值为普通英文词', J({ session: 'the meeting is at noon' })],
  ['键 key 在 netBody（非 header）', J({ key: 'not-a-secret-short' })],
];
for (const [label, text] of OVER) {
  const r = rd(text);
  console.log('  ' + label.padEnd(34) + ' → ' + r.s.slice(22, 170));
}
console.log('\ndone');
