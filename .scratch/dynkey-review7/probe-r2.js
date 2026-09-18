/**
 * rev7 R2 — attack matrix against scrubOpaqueTokens surface & predicate.
 * Engine-level sweep (breadth) — no production run needed; deterministic, fast.
 *
 * Usage: REV7_SB=<sandbox> node probe-r2.js
 */
'use strict';
const L = require('./lib.js');

const eng = L.engine();

// helper: run redactDoc on a doc and return the value at a path (JSON stringify scan)
function run(doc, file, opts) {
  eng.redactDoc(doc, file, opts || { userDataKeys: true, fallbackMedium: 'netBody' });
  return JSON.stringify(doc);
}
const has = (s, v) => s.includes(v);

// ---- secret shapes (each is "random-looking" but of a distinct syntactic form) ----
const SH = {
  opaque_plain: 'Zq41xK2mVpR4t',                                  // baseline: 12, mixed, no underscore
  mixed_short: 'Zq41xK2m',                                        // 8 chars (below 12)
  lower_underscore: 'abcdefgh1234_5678',                          // all lower + underscore
  lower_only_12: 'abcdefghijkl',                                  // 12 pure letters
  digits_only_12: '123456789012',                                 // 12 pure digits
  uuid: '550e8400-e29b-41d4-a716-446655440000',                   // dash-separated
  uuid_upper: '550E8400-E29B-41D4-A716-446655440000',
  hyphen_pair: 'Zq41xK2m-VpR4tYw8',                               // two 8-char halves
  dotted: 'Zq41xK2m.VpR4tYw8',
  at_sign: 'Zq41xK2m@VpR4tYw8',
  plus: 'Zq41xK2m+VpR4tYw8',
  slash: 'Zq41xK2mVpR4t/Yw8Nq3',
  colon: 'Zq41xK2m:VpR4tYw8',
  hex32: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',                     // 32 hex, mixed letters+digits
  hex24_aspnet: 'f3a7b1c9d2e40586a1b2c3d4',                      // 24 hex (ASP.NET session id form)
  hex40: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
  hex_with_underscore: 'deadbeef_deadbeef_deadbeef',
  cjk_tail: 'Zq41xK2mVpR4t密钥',
  cjk_prefix: '密钥Zq41xK2mVpR4t',
  space_inside: 'Zq41x K2mVpR4t',
  pct_encoded_token: '%5BZq41xK2mVpR4t%5D',
  long_id_descriptive: 'item_1_title_link_variant',
  mixed_long_desc: 'Item_1_Title_Link',                           // descriptive but mixed case + underscore
  jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
  phone: '13911112222',
  email: 'alice@example.com',
  jwt_like_opaque: 'eyJhbGciOiJIUzI1NiJ9Zq41xK2mVpR4t',
};

const rows = [];
function probe(group, where, text, opts, secrets) {
  const doc = { payload: {}, rows: [{ [where]: text }] };
  // place into representative shapes
  const out = run({ x: text }, 'evidence/net-ws.ndjson', opts);
  const leaked = secrets.filter((s) => has(out, s));
  rows.push({ group, where, text: text.length > 60 ? text.slice(0, 57) + '...' : text, opts: JSON.stringify(opts), leaked: leaked.join(',') || '-' });
  return out;
}

// ============ Part 1: field-name surface sweep (same opaque secret in different field names) ============
console.log('## Part 1 — field-name surface sweep (secret ' + SH.opaque_plain + ', medium=netBody fallback)');
const NAME_FIELDS = ['path', 'normPath', 'selector', 'pointer', '$ref', 'ref',
  'pagePath', 'targetPath', 'cssPath', 'xpath', 'filePath', 'structPath', 'Path', 'paths', 'pathSegments',
  'note', 'ctxText', 'text', 'title', 'label', 'reason', 'error', 'errorText', 'failureText', 'statusText',
  'mimeType', 'tag', 'name', 'role', 'value', 'key', 'how', 'zone', 'kind', 'sourceType', 'state', 'ext',
  'suggestedFilenameRedacted', 'textHeadSample', 'sampleText', 'url', 'href', 'endpoint'];
const p1 = [];
for (const f of NAME_FIELDS) {
  const out = run({ [f]: SH.opaque_plain }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  p1.push([f, has(out, SH.opaque_plain) ? 'LEAK' : (has(out, L.fp(SH.opaque_plain)) ? 'proxy' : 'changed-other')]);
}
console.log(p1.map(([f, r]) => `${f}=${r}`).join('  '));

// same sweep with medium=struct fallback (the six lists / structs copies channel)
console.log('\n## Part 1b — same sweep with fallbackMedium=struct');
const p1b = [];
for (const f of NAME_FIELDS) {
  const out = run({ [f]: SH.opaque_plain }, 'coverage.json', { fallbackMedium: 'struct' });
  p1b.push([f, has(out, SH.opaque_plain) ? 'LEAK' : (has(out, L.fp(SH.opaque_plain)) ? 'proxy' : 'changed-other')]);
}
console.log(p1b.map(([f, r]) => `${f}=${r}`).join('  '));

// ============ Part 2: whole-string guards ============
console.log('\n## Part 2 — whole-string guards disabling the scrub');
const p2 = [];
const CASES2 = [
  ['plain baseline in netBody', 'prefix ' + SH.opaque_plain + ' suffix', { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['any %XX anywhere in same string', 'pad=a%20b prefix ' + SH.opaque_plain, { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['%XX after secret', 'prefix ' + SH.opaque_plain + ' pad=a%20b', { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['pct-encoded nested url in body', 'redirect=https%3A%2F%2Fin.local%2Fcb%3F' + SH.opaque_plain + '%3D1', { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['JSON pointer + pct elsewhere', '{"$ref":"#/defs/' + SH.opaque_plain + '","pad":"a%20b"}', { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['all-hex 32 as whole string', SH.hex32, { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['all-hex 24 as whole string', SH.hex24_aspnet, { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['all-hex 40 as whole string', SH.hex40, { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['all-hex 32 in path field', SH.hex32, { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['hex in CSS path (path field)', 'body>div#' + SH.hex32, { userDataKeys: true, fallbackMedium: 'struct' }],
  ['all-hex with leading text', 'token=' + SH.hex32, { userDataKeys: true, fallbackMedium: 'netBody' }],
  ['hex inside longer prose', 'id ' + SH.hex32 + ' end', { userDataKeys: true, fallbackMedium: 'netBody' }],
];
for (const [label, text, opts] of CASES2) {
  const out = run({ x: text }, 'evidence/net-ws.ndjson', opts);
  const which = [SH.opaque_plain, SH.hex32, SH.hex24_aspnet, SH.hex40].filter((s) => has(out, s));
  p2.push([label, which.length ? 'LEAK ' + which.join(',') : 'clean', out.slice(0, 110)]);
}
for (const [l, r, s] of p2) console.log(`- ${l}: ${r}  :: ${s}`);

// ============ Part 3: token-shape sweep in a PATH_LIKE field (netBody off) ============
console.log('\n## Part 3 — secret SHAPE sweep in `path` field (fallbackMedium=struct, PATH_LIKE_KEYS applies)');
const p3 = [];
for (const [k, v] of Object.entries(SH)) {
  const out = run({ path: 'body>div#' + v }, 'coverage.json', { fallbackMedium: 'struct' });
  const out2 = run({ x: v }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  p3.push([k, v, has(out, v) ? 'LEAK' : 'clean', has(out2, v) ? 'LEAK' : 'clean']);
}
for (const [k, v, a, b] of p3) console.log(`- ${k.padEnd(22)} path=${a.padEnd(5)} netBody-text=${b.padEnd(5)} (${v.slice(0, 44)})`);

// ============ Part 4: value-form-covered secrets vs fallback (double rewrite / duplicate ledger) ============
console.log('\n## Part 4 — value-form secrets in path/text fields (conflict check)');
const before = eng.log().length;
const p4 = [];
for (const [k, v] of [['phone', SH.phone], ['jwt', SH.jwt], ['email', SH.email]]) {
  const outPath = run({ path: 'body>div#' + v }, 'coverage.json', { fallbackMedium: 'struct' });
  const outText = run({ x: v }, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  p4.push([k, !has(outPath, v), !has(outText, v), outPath.slice(0, 80), outText.slice(0, 80)]);
}
for (const [k, a, b, oa, ob] of p4) console.log(`- ${k}: path-redacted=${a} text-redacted=${b}\n     path: ${oa}\n     text: ${ob}`);
const afterLog = eng.log();
console.log(`   log entries added in part4: ${afterLog.length - before}`);
console.log('   last 8 log entries: ' + JSON.stringify(afterLog.slice(-8).map((e) => [e.rule, e.action, e.where.slice(-40)])));

// ============ Part 5: descriptive-id false-positive guard (over-redaction) ============
console.log('\n## Part 5 — descriptive ids in path fields (false-positive guard behaviour)');
const p5 = [];
for (const v of [SH.long_id_descriptive, SH.mixed_long_desc, 'user_profile_avatar_2', 'item_1_title_link']) {
  const out = run({ path: 'body>div#' + v }, 'coverage.json', { fallbackMedium: 'struct' });
  p5.push([v, has(out, v) ? 'kept' : 'REWRITTEN']);
}
for (const [v, r] of p5) console.log(`- ${v.padEnd(28)} ${r}`);

console.log('\nDONE');
