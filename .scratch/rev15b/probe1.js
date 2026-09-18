const { createRedactionEngine, loadRedactionRules, resolveRedactionWhere } = require('D:/development/网页采集/dist/src/organize/redaction.js');

const loaded = loadRedactionRules({ env: {} });
const S = 'PROBE_SECRET_abcdef123456';
function run(label, makeDoc, file, opts) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = makeDoc();
  try { eng.redactDoc(doc, file, opts); } catch (e) { console.log(label, 'THROW', e.message); return; }
  const out = JSON.stringify(doc);
  const leaked = out.includes(S);
  console.log((leaked ? 'LEAK  ' : 'ok    ') + label + ' :: ' + out.slice(0, 220));
}
// baseline coverage
run('inline plain', () => ({ rows: [{ note: 'x {"jsessionid":"' + S + '"}' }] }), 'evidence/actions.ndjson', { userDataKeys: true });
run('inline no-gate seven list', () => ({ pages: [{ title: 'x {"jsessionid":"' + S + '"}' }] }), 'pages.json');
run('whole json', () => ({ rows: [{ payload: { text: JSON.stringify({ jsessionid: S }) } }] }), 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
// attack surfaces
run('key>120', () => ({ pages: [{ title: '{"' + 'k'.repeat(121) + 'token":"' + S + '"}' }] }), 'pages.json');
run('value>4000', () => ({ pages: [{ title: '{"token":"' + S + 'x'.repeat(4100) + '"}' }] }), 'pages.json');
run('single-quote', () => ({ pages: [{ title: "{'token':'" + S + "'}" }] }), 'pages.json');
run('unquoted key', () => ({ pages: [{ title: '{token:"' + S + '"}' }] }), 'pages.json');
run('urlencoded', () => ({ pages: [{ title: encodeURIComponent('{"token":"' + S + '"}') }] }), 'pages.json');
run('key with backslash escape in key', () => ({ pages: [{ title: '{"to\u006ben":"' + S + '"}' }] }), 'pages.json');
run('space between quotes', () => ({ pages: [{ title: '{"token" : "' + S + '"}' }] }), 'pages.json');
run('escaped value inside', () => ({ pages: [{ title: '{"token":"' + S.replace('_','\u005f') + '"}' }] }), 'pages.json');
run('json in array no key', () => ({ pages: [{ title: '["' + S + '"]' }] }), 'pages.json');
// header check
run('headers authorization', () => ({ rows: [{ headers: { authorization: 'Bearer ' + S, cookie: 'sid=' + S } }] }), 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
run('headers nested object', () => ({ rows: [{ headers: { 'x-token': { inner: S } } }] }), 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
// struct pair
run('struct pair name', () => ({ tree: { kids: [{ name: 'jsessionid', value: S }] } }), 'evidence/structs/s.json', { userDataKeys: true });
// console medium reachability (engine direct)
run('console medium key rule', () => ({ rows: [{ level: 'log', text: 'jsessionid=' + S }] }), 'console.json', { userDataKeys: true });
