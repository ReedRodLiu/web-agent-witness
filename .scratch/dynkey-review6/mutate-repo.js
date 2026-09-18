/* R8b: re-run the repository's own 32-mutation negative proof against the SANDBOX build.
   Patch bodies are copied verbatim from D:/development/网页采集/.scratch/dynkey/mutate2.js;
   only ROOT is redirected to the sandbox. Byte-level restore after each run. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = 'D:/development/dynkey-review6';
const RED = path.join(ROOT, 'dist/src/organize/redaction.js');
const EVI = path.join(ROOT, 'dist/src/organize/evidence.js');
const RULES = path.join(ROOT, 'config/default-rules.json');
const TESTS = ['dist/tests/redaction-dynamic-key.test.js'];

// --- verbatim copy of the repo's patch bodies (target lines re-read from the sandbox build) ---
const M = {
  m1_dynkey_off: { file: RED, patch: (s) => s.replace('const renameDynamicKeysOf = (obj, medium, scopeRule, file, pointer, evidence) => {', 'const renameDynamicKeysOf = (obj, medium, scopeRule, file, pointer, evidence) => { return [];') },
  m2_no_collision_fail: { file: RED, patch: (s) => s.replace("throw new Error('redaction: dynamic key surrogate collision（fail closed，禁止静默合并；详情见 schema 追记）');", 'continue;') },
  m3_no_singlequote: { file: RED, patch: (s) => s.replace("if (text.includes(\"'\")) {", 'if (false) {') },
  m4_no_quoted_key_rename: { file: RED, patch: (s) => s.replace('out = out.replace(/"((?:[^"\\\\]|\\\\.){1,120})"\\s*:/g, (m, k) => {', 'out = out.replace(/(?!x)x/g, (m, k) => {') },
  m5_no_percent: { file: RED, patch: (s) => s.replace('const pct = decodeCanonicalPercent(text);', 'const pct = null;') },
  m6_no_barekey: { file: RULES, patch: (s) => s.replace('"pattern": "^(key)$|x-?api-?key|', '"pattern": "x-?api-?key|') },
  m7_evidence_no_rename: { file: EVI, patch: (s) => s.replace('engine.redactUserDataKeys(parsed, {', 'if (false) engine.redactUserDataKeys(parsed, {') },
  n1_no_scope_inherit: {
    file: RED,
    patch: (s) => {
      const a = s.replaceAll("const childScope = scopeRule ?? matchKeyRule(origKey, medium, ['jsonKey'])?.rule.id ?? null;", "const childScope = matchKeyRule(origKey, medium, ['jsonKey'])?.rule.id ?? null;");
      return a.replaceAll("const childScope = scopeRule ?? matchKeyRule(origKey, renameMedium ?? fallback, ['jsonKey'])?.rule.id ?? null;", "const childScope = matchKeyRule(origKey, renameMedium ?? fallback, ['jsonKey'])?.rule.id ?? null;");
    },
  },
  n2_no_opaque: { file: RED, patch: (s) => s.replace("if (isOpaqueKey(k))\n            return 'KEY-OPAQUE';", "if (false)\n            return 'KEY-OPAQUE';") },
  n3_no_text_key_rename: { file: RED, patch: (s) => s.replaceAll('const rule = textDynamicKeyRule(String(k), medium);', 'const rule = null;') },
  n4_keyname_rule_off: { file: RED, patch: (s) => s.replace('const keyNameRule = (k, medium) => {', 'const keyNameRule = (k, medium) => { return null;') },
  n5_no_dedup_guard: { file: RED, patch: (s) => s.replace("if (!k || REDACTED_FORM_RE.test(k) || PLACEHOLDER_FORMS.has(k))\n            return null;\n        const vf = valueFormRuleId(k, medium);", "if (!k)\n            return null;\n        const vf = valueFormRuleId(k, medium);") },
  p1_no_url_param_key: { file: RED, patch: (s) => s.replace("const keyRule = keyNameRule(decodedKey, 'netUrl');", 'const keyRule = null;') },
  p2_no_header_key: { file: RED, patch: (s) => s.replace("keyNameRule(k, 'netHeader')", 'null') },
  p3_no_field_name: { file: RED, patch: (s) => s.replace('const nv = redactNameValue(v, renameMedium ?? fallback, file, childPointer, ctxEv);', 'const nv = null;') },
  p4_no_paramkeys_list: { file: RED, patch: (s) => s.replace("const rk = keyNameRule(v, 'netUrl');", 'const rk = null;') },
  p6_keyname_no_segments: { file: RED, patch: (s) => s.replace("const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length > 0);", 'const segs = [];').replace('for (const seg of segs) {\n            if (seg === k)\n                continue;', 'for (const seg of []) {\n            if (seg === k)\n                continue;') },
  q1_header_no_collision_check: {
    file: RED,
    patch: (s) => s.replace(
      'const headerPlans = headerScope ? renameKeysInObject(obj, (k) => keyNameRule(k, \'netHeader\'), \'netHeader\', file, pointer, ctxEv) : [];',
      'const headerPlans = []; if (headerScope) for (const k of Object.keys(obj)) { const rk = keyNameRule(k, \'netHeader\'); if (rk) { const v = obj[k]; delete obj[k]; obj[FP_PREFIX + fingerprint8(k)] = v; headerPlans.push({ from: k, to: FP_PREFIX + fingerprint8(k), rule: rk }); } }'),
  },
  q2_segments_narrow: { file: RED, patch: (s) => s.replace(/const segs = k\.split\(\/\[\\\[\\\]\\\._\\-\$:\\s\]\+\/\)/, 'const segs = k.split(/[\\[\\]]+/)') },
  q3_query_sep_narrow: { file: RED, patch: (s) => s.replace('queryPart.slice(1).split(/([&;|~]|%20)/i)', 'queryPart.slice(1).split(/([&])/)') },
  q4_inline_extra_off: { file: RED, patch: (s) => s.replace("out = out.replace(/\\[\\s*'([^']{1,200})'\\s*\\]/g,", "out = out.replace(/\\[\\s*'(x{0})'\\s*\\]/g,") },
  r1_name_value_off: { file: RED, patch: (s) => s.replace('const nv = redactNameValue(v, renameMedium ?? fallback, file, childPointer, ctxEv);', 'const nv = null;') },
  r2_querykeys_off: { file: RED, patch: (s) => s.replace("if (k === 'queryKeys' && Array.isArray(v)) {", 'if (false) {') },
  r3_fragment_off: { file: RED, patch: (s) => s.replace('const r = redactQueryLike(frag, where, evidence);', 'const r = { out: frag, changed: false };') },
  r4_syntax_family_off: { file: RED, patch: (s) => s.replace('const genericNameTokenRule = (k, medium) => {', 'const genericNameTokenRule = (k, medium) => { return null;') },
  r5_generic_widen: { file: RED, patch: (s) => s.replace("if (/^[A-Za-z0-9]+$/.test(k) && isOpaqueKey(k))\n            return 'KEY-OPAQUE';", "if (isOpaqueKey(k))\n            return 'KEY-OPAQUE';") },
  s1_name_allowlist_off: { file: RED, patch: (s) => s.replace("const NAME_BEARING_KEYS = new Set(['name', 'actionName']);", "const NAME_BEARING_KEYS = new Set([]);") },
  s2_action_channel_name_off: { file: RED, patch: (s) => s.replace("if (medium === 'action' && typeof node === 'string' && node !== '') {", 'if (false) {') },
  s3_querykeys_array_off: { file: RED, patch: (s) => s.replace("if (k === 'queryKeys' && Array.isArray(v)) {", 'if (false) {') },
  s4_nested_url_off: { file: RED, patch: (s) => s.replace('query = nestedPass(query);', 'query = query;') },
  s5_segment_len_guard: { file: RED, patch: (s) => s.replace("const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length > 0);", "const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length >= 2);") },
  s6_adjacent_family_off: {
    file: RED,
    patch: (s) => s.replace(
      "out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\\s+[A-Za-z_:][-A-Za-z0-9_:.]*\\s*=)/g, (m, k, rest) => {\n            const r = genericNameTokenRule(k, medium);",
      "out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\\s+[A-Za-z_:][-A-Za-z0-9_:.]*\\s*=)/g, (m, k, rest) => {\n            const r = null;"),
  },
};

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
  const failedNames = [...new Set(out.split('\n').filter((l) => /AssertionError/.test(l.trim())).map((l) => l.trim().slice(0, 140)))];
  return { pass: m ? Number(m[1]) : -1, fail: m ? Number(m[2]) : -1, failedNames };
}

const arg = process.argv[2] || 'verify';
if (arg === 'verify') {
  const r = runTests();
  console.log(`[baseline] pass=${r.pass} fail=${r.fail}`);
  process.exit(r.fail === 0 && r.pass === 15 ? 0 : 1);
}
const results = [];
let killed = 0;
for (const name of Object.keys(M)) {
  const mut = M[name];
  const orig = fs.readFileSync(mut.file, 'utf8');
  const next = mut.patch(orig);
  if (next === orig) { console.log(`[${name}] MUTATION NO-OP (anchor not found)`); results.push({ name, status: 'NO-OP' }); continue; }
  fs.writeFileSync(mut.file, next);
  let r;
  try { r = runTests(); } finally {
    fs.writeFileSync(mut.file, orig);
    if (fs.readFileSync(mut.file, 'utf8') !== orig) { console.log(`[${name}] RESTORE FAILED`); process.exit(4); }
  }
  const ok = r.fail > 0;
  if (ok) killed++;
  console.log(`[${name}] pass=${r.pass} fail=${r.fail} → ${ok ? 'KILLED' : 'SURVIVED'}`);
  for (const n of r.failedNames.slice(0, 2)) console.log('    ' + n);
  results.push({ name, pass: r.pass, fail: r.fail, status: ok ? 'KILLED' : 'SURVIVED', failed: r.failedNames.slice(0, 2) });
}
console.log(`--- killed ${killed}/${Object.keys(M).length}`);
fs.writeFileSync(path.join(__dirname, 'repo-mutations.json'), JSON.stringify(results, null, 1));
