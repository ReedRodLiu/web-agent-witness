const { createRedactionEngine, loadRedactionRules } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const S = 'PROBE_SECRET_abcdef123456';
function run(label, makeDoc, file, opts) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = makeDoc();
  try { eng.redactDoc(doc, file, opts); } catch (e) { console.log('THROW ', label, e.message); return; }
  const out = JSON.stringify(doc);
  console.log((out.includes(S) ? 'LEAK  ' : 'ok    ') + label + ' :: ' + out.slice(0, 180));
}
// key = 'token' + long suffix (token at start, >120 chars key) -- inline truncated-context
run('key token+121x', () => ({ rows: [{ note: 'x {"token' + 'k'.repeat(121) + '":"' + S + '"}' }] }), 'evidence/actions.ndjson', { userDataKeys: true });
// value >4000 in embedded prose (inline path only, not whole-JSON)
run('embedded value 4100', () => ({ rows: [{ note: 'prose {"token":"' + S + 'x'.repeat(4100) + '"}' }] }), 'evidence/actions.ndjson', { userDataKeys: true });
// value len exactly 4001 truncated
run('trunc value 4100 no close', () => ({ rows: [{ note: 'prose {"token":"' + S + 'x'.repeat(4100) }] }), 'evidence/actions.ndjson', { userDataKeys: true });
// long key in whole-JSON recursion (JSON.parse path) 
run('wholejson key token+121x', () => ({ rows: [{ payload: { text: JSON.stringify({ ['token' + 'k'.repeat(121)]: S }) } }] }), 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
// headers with array value
run('headers array value', () => ({ rows: [{ headers: { authorization: [S] } }] }), 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
// headers nested under deeper object (real row shape? headers inside nested)
run('headers deep nested', () => ({ rows: [{ a: { headers: { authorization: S } } }] }), 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
// cookies (storage.cookies not in pack) - value form only
run('cookie header value-form only phone', () => ({ rows: [{ headers: { 'x-custom': 'sid=13800000000' } }] }), 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
// KR03 x-app-key
run('x-app-key header', () => ({ rows: [{ headers: { 'x-app-key': S } }] }), 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
// empty value skip
run('empty token value', () => ({ pages: [{ title: '{"token":""}' }] }), 'pages.json');
// whitespace value
run('ws token value', () => ({ pages: [{ title: '{"token":"   "}' }] }), 'pages.json');
// idempotent guard pre-hashed
run('pre-hashed', () => ({ pages: [{ title: '{"token":"sha256:deadbeef"}' }] }), 'pages.json');
// numeric value for token
run('numeric token value', () => ({ pages: [{ title: '{"token":123456789}' }] }), 'pages.json');
// bool/null
run('null token value', () => ({ pages: [{ title: '{"token":null}' }] }), 'pages.json');
// deeply nested 7 layers bare
let bare = JSON.stringify({token:S});
for (let i=0;i<7;i++) bare = JSON.stringify(bare);
run('bare re-encode L7', () => ({ pages: [{ title: bare }] }), 'pages.json');
let bare6 = JSON.stringify({token:S});
for (let i=0;i<6;i++) bare6 = JSON.stringify(bare6);
run('bare re-encode L6', () => ({ pages: [{ title: bare6 }] }), 'pages.json');
