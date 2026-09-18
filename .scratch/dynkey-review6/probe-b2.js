/* R2c: claimed-family adjacency + key-position variants (round 6) */
'use strict';
const L = require('./lib.js');
const { redaction } = L.loadModules();
const fp = L.fp;
const S = 'Zq7xK2mVpR4t';
const S2 = 'Hm3pLd9wXc2Q';
const results = [];

function eng() { return redaction.createRedactionEngine(redaction.loadRedactionRules({ env: {} })); }
function rec(label, out, secret) {
  const txt = typeof out === 'string' ? out : JSON.stringify(out);
  const leaked = txt.includes(secret || S);
  const proxied = txt.includes(fp(secret || S));
  results.push({ label, leaked, proxied });
  console.log((leaked ? 'LEAK' : 'ok  ') + ' | ' + label + (proxied ? '  [proxy]' : ''));
  if (leaked) console.log('       >> ' + txt.slice(0, 220));
  return leaked;
}
function textCase(text) {
  const e = eng();
  const doc = { rows: [{ payload: { text } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  return doc.rows[0].payload.text;
}
function listCase(doc) { const e = eng(); e.redactDoc(doc, 'pages.json'); return doc; }

console.log('=== A. quoted key + `=` (TOML/INI claimed family) ===');
rec('A1 TOML quoted key  "<S>" = 1', textCase('"' + S + '" = 1'));
rec('A2 TOML quoted key w/ [table]  [t]\n"<S>" = 1', textCase('[t]\n"' + S + '" = 1'));
rec('A3 TOML unquoted (claimed, control)  <S> = 1', textCase(S + ' = 1'));
rec('A4 YAML quoted key  "<S>": 1', textCase('"' + S + '": 1'));
rec('A5 INI section  [<S>]', textCase('[' + S + ']'));
rec('A6 INI section + key  [<S>]\nuser = sa', textCase('[' + S + ']\nuser = sa'));
rec('A7 TOML table header  [<S>] = 1', textCase('[' + S + '] = 1'));
rec('A8 INI k=v under secret section w/ opaque value', textCase('[' + S + ']\npass = ' + S2), S2);

console.log('\n=== B. JSON Pointer / JSONPath claimed family ===');
rec('B1 single-seg (claimed, control)  #/<S>', textCase('{"$ref":"#/' + S + '"}'));
rec('B2 two-seg  #/defs/<S>', textCase('{"$ref":"#/defs/' + S + '"}'));
rec('B3 secret then seg  #/<S>/x', textCase('{"$ref":"#/' + S + '/x"}'));
rec('B4 JSONPath multi  $.a.b.<S>', textCase('$.a.b.' + S));
rec('B5 JSONPath bracket  $["<S>"]', textCase('$["' + S + '"]'));
rec('B6 JSONPath bracket single  $[\'<S>\']', textCase("$['" + S + "']"));

console.log('\n=== C. escaped-key variants (encoding-family adjacency) ===');
rec('C1 text \\u-escaped credential key w/ opaque value', textCase('42{"jses\\u0073ionid":"' + S + '"}'));
rec('C2 text \\u-escaped key (fully escaped)', textCase('42{"' + Array.from('jsessionid').map((c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '":"' + S + '"}'));
rec('C3 object path: real escape in parseable JSON',
  (() => { const e = eng(); const doc = { rows: [{ payload: { text: '{"jses\\u0073ionid":"' + S + '"}' } }] }; e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }); return doc.rows[0].payload.text; })());
rec('C4 text \\n-escaped key  "jses\\u0073ionid" w/ CRLF line', textCase('x\r\n{"jses\\u0073ionid":"' + S + '"}\r\n'));
rec('C5 text hex-escaped key \\x6a...', textCase('{"\\x6a\\x73\\x65\\x73\\x73\\x69\\x6f\\x6e\\x69\\x64":"' + S + '"}'));
rec('C6 text \\u-escaped value of plain credential key (value pos)', textCase('{"jsessionid":"jses\\u0073' + S + '"}'));
rec('C7 text \\u-escaped key where key itself is the secret', textCase('{"' + Array.from(S).map((c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '":1}'));

console.log('\n=== D. derived views & path-as-name ===');
rec('D1 coverage discovery[].path w/ id', listCase({ discovery: [{ name: 'ok', path: 'body>div#' + S, normPath: 'body>div#' + S }] }));
rec('D2 coverage gaps.unmatched target.path', listCase({ gaps: { unmatchedInteractions: [{ target: { path: 'body>a#' + S } }] } }));
rec('D3 correlation actionName = target.path fallback', listCase({ forward: [{ actionName: 'body < div#' + S }] }));
rec('D4 correlation actionName = name (control)', listCase({ forward: [{ actionName: S }] }));
rec('D5 endpoints[].endpoint path', listCase({ endpoints: [{ endpoint: 'GET x.local/' + S }] }));
rec('D6 pages[].path (URL pathname)', listCase({ pages: [{ path: '/' + S }] }));
rec('D7 snapshots groups[].repUrl path seg', listCase({ groups: [{ repUrl: 'https://x/' + S }] }));
rec('D8 evidence/index.json navigation (static)', listCase({ navigation: ['evidence/page-states.ndjson#' + S] }));
rec('D9 review-checklist row (prose md) - simulated analysis doc key', listCase({ rows: [{ shotFile: 'blobs/shot/' + S + '.png' }] }));
rec('D10 urlPattern.path segment', listCase({ pages: [{ urlPattern: { path: '/' + S, queryKeys: [] } }] }));
rec('D11 flows steps identity/enterVia (enum, control)', listCase({ flows: [{ steps: [{ identity: S, enterVia: 'nav' }] }] }));

console.log('\n=== E. nested-URL inner name (claimed) + variants ===');
rec('E1 inner url param name (claimed, control)', textCase('https://f.local/redir?u=' + encodeURIComponent('https://i.local/a?' + S + '=1')));
rec('E2 inner url param name, NOT encoded', textCase('https://f.local/redir?u=https://i.local/a?' + S + '=1'));
rec('E3 inner url in PATH position of outer  https://f.local/x/https://i.local/?<S>=1', textCase('https://f.local/x/https://i.local/?u=1&' + S + '=2'));
rec('E4 nested twice encoded', textCase('https://f.local/redir?u=' + encodeURIComponent(encodeURIComponent('https://i.local/a?' + S + '=1'))));
rec('E5 inner url in fragment value', textCase('https://f.local/p#u=' + encodeURIComponent('https://i.local/a?' + S + '=1')));

console.log('\n=== F. multipart / MIME adjacent ===');
rec('F1 multipart name= (claimed, control)', textCase('Content-Disposition: form-data; name="' + S + '"'));
rec('F2 multipart name= unquoted (claimed)', textCase('Content-Disposition: form-data; name=' + S));
rec('F3 multipart name* (not in claimed list)', textCase("Content-Disposition: form-data; name*=UTF-8''" + S));
rec('F4 multipart form-data name with space after =', textCase('Content-Disposition: form-data; name= "' + S + '"'));
rec('F5 Content-Type boundary (claimed)', textCase('Content-Type: multipart/form-data; boundary=' + S));

const leaked = results.filter((r) => r.leaked);
console.log('\n=== SUMMARY ===  cases=' + results.length + '  leaked=' + leaked.length);
leaked.forEach((r) => console.log('  LEAK: ' + r.label));
