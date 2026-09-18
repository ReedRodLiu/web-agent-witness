/* R2b engine-level new-angle bypass probe (round 6) */
'use strict';
const L = require('./lib.js');
const { redaction } = L.loadModules();
const fp = L.fp;

const S = 'Zq7xK2mVpR4t';       // opaque secret (>=12, letters+digits, no space/CJK)
const S2 = 'Hm3pLd9wXc2Q';
const PH = '13911112222';
const results = [];

function eng() { return redaction.createRedactionEngine(redaction.loadRedactionRules({ env: {} })); }

function show(label, out, secret = S) {
  const txt = typeof out === 'string' ? out : JSON.stringify(out);
  const leaked = txt.includes(secret);
  const proxied = txt.includes(fp(secret));
  results.push({ label, leaked, proxied });
  console.log((leaked ? 'LEAK' : 'ok  ') + ' | ' + label + (proxied ? '  [proxy present]' : ''));
  if (leaked) console.log('       >> ' + txt.slice(0, 300));
  return leaked;
}

/** text leaf case: rows[0].payload.text (netBody medium, userDataKeys on) */
function textCase(text, opts) {
  const e = eng();
  const doc = { rows: [{ payload: { text } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', Object.assign({ userDataKeys: true, fallbackMedium: 'netBody' }, opts || {}));
  return doc.rows[0].payload.text;
}
/** raw struct doc case: userDataKeys on, struct fallback */
function structCase(doc, opts) {
  const e = eng();
  e.redactDoc(doc, 'evidence/structs/s.json', Object.assign({ userDataKeys: true, fallbackMedium: 'struct' }, opts || {}));
  return doc;
}
/** seven-list style case: no opts */
function listCase(doc) {
  const e = eng();
  e.redactDoc(doc, 'pages.json');
  return doc;
}

console.log('=== G1 escaped/obfuscated key, TEXT form vs OBJECT form ===');
show('G1a text: socket.io frame with \\u-escaped key  42{"jses\\u0073ionid":"S"}',
  textCase('42{"jses\\u0073ionid":"' + S + '"}'));
show('G1b text: truncated copy w/ escaped key  {"jses\\u0073ionid":"S"',
  textCase('{"jses\\u0073ionid":"' + S + '"'));
show('G1c OBJECT control: {"jses\\u0073ionid":"S"} parsed',
  structCase({ rows: [{ payload: { text: JSON.stringify({ ['jses' + 'sionid']: S }) } }] }));
show('G1d text: key fully \\u-escaped  {"\\u005a\\u0071...":1}',
  textCase('{"' + Array.from('jessionid').map((c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '":"' + S + '"}'.replace('jessionid', 'jsessionid')));

console.log('\n=== G2 base64-ish secret in text k=v (object control) ===');
const B64 = 'Ab+/CdEf12=';
show('G2a text: token=<base64 with + / =>', textCase('note token=' + B64), B64);
show('G2b OBJECT control: {"token":"<b64>"}',
  structCase({ rows: [{ payload: { text: JSON.stringify({ token: B64 }) } }] }), B64);
show('G2c text: secret=<opaque> (wordlist key, no VR08 match)',
  textCase('cfg secret=' + S));
show('G2d OBJECT control: {"secret":"<opaque>"}',
  structCase({ rows: [{ payload: { text: JSON.stringify({ secret: S }) } }] }));

console.log('\n=== G3 raw HTTP header block inside text ===');
show('G3a "Set-Cookie: jsessionid=<opaque>; Path=/"',
  textCase('Set-Cookie: jsessionid=' + S + '; Path=/; HttpOnly'));
show('G3b "Cookie: jsessionid=<opaque>"', textCase('Cookie: jsessionid=' + S));
show('G3c "Authorization: Bearer <opaque16>"', textCase('Authorization: Bearer ' + S + 'abcdef'));
show('G3d "x-api-key: <opaque>"', textCase('x-api-key: ' + S));

console.log('\n=== G4 URL-ish forms ===');
show('G4a hash-route path segment  https://x/#/detail/<S>',
  listCase({ pages: [{ repUrl: 'https://x.local/#/detail/' + S }] }).pages[0].repUrl);
show('G4b path segment  https://x/detail/<S>',
  listCase({ pages: [{ repUrl: 'https://x.local/detail/' + S }] }).pages[0].repUrl);
show('G4c query name (control, must be clean)  ?<S>=1',
  listCase({ pages: [{ repUrl: 'https://x.local/a?' + S + '=1' }] }).pages[0].repUrl);
show('G4d fragment query name (control)  #<S>=1',
  listCase({ pages: [{ repUrl: 'https://x.local/a#' + S + '=1' }] }).pages[0].repUrl);
show('G4e fragment no-eq opaque (control)  #<S>',
  listCase({ pages: [{ repUrl: 'https://x.local/a#' + S }] }).pages[0].repUrl);

console.log('\n=== G5 name-position syntax families NOT in the round-5 list ===');
const fam = [
  ['INI section header  [<S>]', '[dbi]\n[' + S + ']\nuser = sa'],
  ['CSS class selector  .<S> {', '.' + S + ' { color: red; }'],
  ['HTML aria-label value  aria-label="<S>"', '<button aria-label="' + S + '">x</button>'],
  ['HTML id attr value  id="<S>"', '<div id="' + S + '">x</div>'],
  ['HTML data-* attr NAME  data-<S>="1"', '<div data-' + S + '="1">x</div>'],
  ['meta name="<S>"', '<meta name="' + S + '" content="x">'],
  ['env style  export <S>=1', 'export ' + S + '=1'],
  ['toml quoted key  "<S>" = 1', '"' + S + '" = 1'],
  ['yaml list item  - <S>: 1', 'items:\n  - ' + S + ': 1'],
  ['jsonpointer-ish  #/<S>/x', '{"$ref":"#/' + S + '/x"}'],
  ['sql column alias  AS "<S>"', 'SELECT a AS "' + S + '" FROM t'],
  ['css id selector  #<S> {', '#' + S + ' { color: red; }'],
  ['graphql field alias  x: <S>', 'query { x: ' + S + ' }'],
  ['xml ns prefix  <ns:S>', '<ns:' + S + '>x</ns:' + S + '>'],
];
for (const [label, text] of fam) show('G5 ' + label, textCase(text));

console.log('\n=== G6 key 121+ / depth (registered boundaries, verify) ===');
show('G6a 121-char opaque key in text', textCase('42{"' + ('K'.repeat(121)) + '":1}'), 'K'.repeat(121));
show('G6b 121-char opaque key OBJECT', structCase({ rows: [{ payload: { text: JSON.stringify({ [('K'.repeat(121))]: 1 }) } }] }), 'K'.repeat(121));
{
  let deep = { ['sessionMap']: {} };
  let cur = deep.sessionMap;
  for (let i = 0; i < 8; i++) { cur.n = { sessionMap: {} }; cur = cur.n.sessionMap; }
  cur[S] = {};
  const enc = require('./lib.js');
  let text = JSON.stringify(deep);
  for (let i = 0; i < 7; i++) text = JSON.stringify(text);
  show('G6c 8-layer serialization', textCase(text));
}

console.log('\n=== G7 name whitelist / derived views (七清单) ===');
show('G7a coverage discovery[].name', listCase({ discovery: [{ name: S, path: 'body>x' }] }).discovery[0].name);
show('G7b coverage discovery[].path (element id)', listCase({ discovery: [{ name: 'ok', path: 'body>div#' + S }] }).discovery[0].path);
show('G7c coverage gaps.unmatched target.path', listCase({ gaps: { unmatchedInteractions: [{ target: { tag: 'a', name: 'ok', path: 'body>a#' + S } }] } }));
show('G7d endpoints paramKeys[].key', listCase({ endpoints: [{ paramKeys: [{ key: S, n: 1 }] }] }).endpoints[0].paramKeys[0].key);
show('G7e pages urlPattern.queryKeys[]', listCase({ pages: [{ urlPattern: { queryKeys: [S] } }] }).pages[0].urlPattern.queryKeys[0]);
show('G7f pages[].title (value pos)', listCase({ pages: [{ title: 'report ' + S }] }).pages[0].title);
show('G7g snapshots groups[].title (value pos)', listCase({ groups: [{ title: S }] }).groups[0].title);
show('G7h endpoints[].endpoint (path pos)', listCase({ endpoints: [{ endpoint: 'GET x.local/' + S }] }).endpoints[0].endpoint);

console.log('\n=== G8 struct doc name/value/text (production struct shape) ===');
show('G8a struct node name (control name)', structCase({ tree: { kids: [{ tag: 'button', name: S }] } }));
show('G8b struct node value w/ named control token', structCase({ tree: { kids: [{ tag: 'input', name: 'token', value: S }] } }));
show('G8c struct node value w/ unnamed control', structCase({ tree: { kids: [{ tag: 'input', value: S }] } }));
show('G8d struct text block {t}', structCase({ tree: { kids: [{ t: 'value is ' + S }] } }));
show('G8e struct title', structCase({ title: S }));
show('G8f struct landmarks[].name', structCase({ landmarks: [{ role: 'nav', name: S, path: 'body>nav' }] }));
show('G8g struct node id in path', structCase({ tree: { kids: [{ tag: 'div', path: 'body>div#' + S }] } }));
show('G8h struct options[]', structCase({ tree: { kids: [{ tag: 'select', options: [S] }] } }));
show('G8i struct table header/sample', structCase({ tree: { kids: [{ tag: 'table', table: { header: [S], sample: [[S2]] } }] } }));
show('G8j struct svg text', structCase({ tree: { kids: [{ tag: 'svg', svg: { text: S } }] } }), S);

console.log('\n=== G9 misc structures ===');
show('G9a object key = phone number', structCase({ m: { [PH]: 1 } }), PH);
show('G9b nested array-of-objects secret key', structCase({ list: [{ [S]: 1 }] }));
show('G9c key under two levels of non-credential containers', structCase({ a: { b: { [S]: 1 } } }));
show('G9d field-name position w/o value sibling', structCase({ rows: [{ fields: [{ name: S, type: 'x' }] }] }));
show('G9e fields pair name->value', structCase({ rows: [{ fields: [{ name: 'token', type: 'x', value: S }] }] }));
show('G9f headers name (evidence netHeader)', (() => {
  const e = eng(); const doc = { rows: [{ headers: { [S]: 'v' } }] };
  e.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  return doc.rows[0].headers;
})());
show('G9g cookies name list', (() => {
  const e = eng(); const doc = { rows: [{ requestCookies: [{ name: S, value: 'v' }, { name: 'jsessionid', value: S2 }] }] };
  e.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  return doc.rows[0].requestCookies;
})());

const leaked = results.filter((r) => r.leaked);
console.log('\n=== SUMMARY ===');
console.log('total cases:', results.length, ' leaked:', leaked.length);
for (const r of leaked) console.log('  LEAK: ' + r.label);
