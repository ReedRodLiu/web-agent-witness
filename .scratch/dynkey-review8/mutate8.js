/**
 * 第八轮复审变异负向证明（自写；仓库 35 组移植 + 本轮新设计）。
 * 运行对象 = 本沙箱 dist（REV8_SB 指定）；每次运行后 sha256 字节级复原校验。
 * 用法：REV8_SB=<sb> node mutate8.js <name|verify|all|repo|mine>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const SB = process.env.REV8_SB || 'D:/development/dynkey-review8';
const RED = path.join(SB, 'dist/src/organize/redaction.js');
const EVI = path.join(SB, 'dist/src/organize/evidence.js');
const RULES = path.join(SB, 'config/default-rules.json');
const TESTS = ['dist/tests/redaction-dynamic-key.test.js'];
const FULL = ['--test', 'dist/tests/*.test.js'];

// ---------------------------------------------------------------- 仓库 35 组（锚点按 HEAD 代码逐条核对）
const REPO = {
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
  s1_name_allowlist_off: { file: RED, patch: (s) => s.replace("const NAME_BEARING_KEYS = new Set(['name', 'actionName']);", 'const NAME_BEARING_KEYS = new Set([]);') },
  s2_action_channel_name_off: { file: RED, patch: (s) => s.replace("if (medium === 'action' && typeof node === 'string' && node !== '') {", 'if (false) {') },
  s3_querykeys_array_off: { file: RED, patch: (s) => s.replace("if (k === 'queryKeys' && Array.isArray(v)) {", 'if (false) {') },
  s4_nested_url_off: { file: RED, patch: (s) => s.replace('query = nestedPass(query);', 'query = query;') },
  s5_segment_len_guard: { file: RED, patch: (s) => s.replace("const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length > 0);", 'const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length >= 2);') },
  s6_adjacent_family_off: {
    file: RED, patch: (s) => s.replace(
      "out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\\s+[A-Za-z_:][-A-Za-z0-9_:.]*\\s*=)/g, (m, k, rest) => {\n            const r = genericNameTokenRule(k, medium);",
      "out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\\s+[A-Za-z_:][-A-Za-z0-9_:.]*\\s*=)/g, (m, k, rest) => {\n            const r = null;") },
  // t1/t3：锚点随第七轮改动迁移（原锚点 `PATH_LIKE_KEYS`/整串百分号守卫已删除），
  // 按**语义等价**重新锚定到 HEAD 的对应语句。
  t1_token_scrub_off: { file: RED, patch: (s) => s.replace('const scrubOn = userDataKeys || renameMedium != null || PATH_LIKE_KEY_RE.test(key);', 'const scrubOn = false;') },
  t2_token_rule_widen: { file: RED, patch: (s) => s.replace('if (!isOpaqueKey(tok))\n            return false;', 'if (false)\n            return false;') },
  t3_percent_guard_off: { file: RED, patch: (s) => s.replace("if (m.startsWith('%'))\n                return m;", 'if (false)\n                return m;') },
};

// ---------------------------------------------------------------- 本轮新设计（攻击第七轮新机制；与仓库 35 组不重复）
const MINE = {
  // x1：**整串先行否决回归**——把「按 token 让路」退回「同串任何 %XX 即整串放弃」（第七轮 BLOCK-A 原形态）
  x1_whole_string_pct_veto: {
    file: RED,
    patch: (s) => s.replace("const scrubOpaqueTokens = (text, medium, where, evidence) => {\n        if (!mediumOn(medium))\n            return text;", "const scrubOpaqueTokens = (text, medium, where, evidence) => {\n        if (!mediumOn(medium))\n            return text;\n        if (/%[0-9A-Fa-f]{2}/.test(text))\n            return text;"),
  },
  // x2：**分词回退**（去掉 `-`）——第七轮 BLOCK-B 原形态
  x2_split_no_dash: { file: RED, patch: (s) => s.replace("const segs = m.split('-').filter((x) => x.length > 0);", 'const segs = [];') },
  // x3：**UUID 支关闭**（验证该支是否被其它支冗余覆盖）
  x3_uuid_signal_off: { file: RED, patch: (s) => s.replace("if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tok))\n            return true;", 'if (false)\n            return true;') },
  // x4：**作用面判据回退为 6 键枚举**——第七轮 BLOCK-C 原形态
  x4_pathlike_back_to_enum: { file: RED, patch: (s) => s.replace('const scrubOn = userDataKeys || renameMedium != null || PATH_LIKE_KEY_RE.test(key);', "const scrubOn = userDataKeys || renameMedium != null || ['path', 'normPath', 'selector', 'pointer', '$ref', 'ref'].includes(key);") },
  // x5：**摘要字段排除去掉**（HEX_DIGEST_KEY_RE 关闭）——反向（可能重引入「归档自校验值被改写」）
  x5_digest_key_exclusion_off: { file: RED, patch: (s) => s.replace('if (renameMedium == null && HEX_DIGEST_KEY_RE.test(key))\n                return valued;', 'if (false)\n                return valued;') },
  // x6：**摘要字段排除放宽**（任意键都排除——模拟「字段名判据被租用」的放大形态）
  x6_digest_key_exclusion_widen: { file: RED, patch: (s) => s.replace('if (renameMedium == null && HEX_DIGEST_KEY_RE.test(key))\n                return valued;', 'if (renameMedium == null)\n                return valued;') },
  // x7：**长度支阈值放宽到 12**（机器 token 误伤方向）
  x7_len_signal_12: { file: RED, patch: (s) => s.replace("return tok.length >= 20 && !tok.includes('_');", "return tok.length >= 12 && !tok.includes('_');") },
  // x8：**大小写混合支反转**（只有纯小写才扫——判据反转）
  x8_case_signal_inverted: { file: RED, patch: (s) => s.replace("if (/[A-Z]/.test(tok) && /[a-z]/.test(tok))\n            return true;", "if (/[A-Z]/.test(tok) && /[a-z]/.test(tok))\n            return false;") },
  // x9：兜底记账关闭（代理但无台账——provenance 断裂）
  x9_fallback_no_log: { file: RED, patch: (s) => s.replace("recordKeyRename(medium, where, 'KEY-OPAQUE', m, evidence);\n            return suppress_1.FP_PREFIX + (0, suppress_1.fingerprint8)(m);", 'return suppress_1.FP_PREFIX + (0, suppress_1.fingerprint8)(m);') },
};

function sha(f) { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16); }
function runTests(files) {
  const r = spawnSync(process.execPath, ['--test', ...files], { cwd: SB, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = ((r.stdout || '') + (r.stderr || '')).replace(/ℹ/g, '#');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out);
  const failedNames = [...new Set(out.split('\n').filter((l) => /not ok /.test(l)).map((l) => l.trim().slice(0, 110)))];
  return { pass: m ? Number(m[1]) : -1, fail: m ? Number(m[2]) : -1, failedNames };
}
function baseline() {
  const r = runTests(TESTS);
  console.log(`[baseline] ${TESTS[0]} pass=${r.pass} fail=${r.fail}`);
  return r;
}
function applyAll(set, only) {
  const names = only ? only : Object.keys(set);
  let killed = 0, survived = [];
  for (const name of names) {
    const mut = set[name];
    if (!mut) { console.log(`[${name}] UNKNOWN`); continue; }
    const orig = fs.readFileSync(mut.file, 'utf8');
    const h0 = sha(mut.file);
    const next = mut.patch(orig);
    if (next === orig) { console.log(`[${name}] MUTATION NO-OP（锚点未命中——代码已变，须重新锚定）`); continue; }
    fs.writeFileSync(mut.file, next);
    let r;
    try { r = runTests(TESTS); } finally {
      fs.writeFileSync(mut.file, orig);
      const h1 = sha(mut.file);
      if (h1 !== h0) { console.log(`[${name}] RESTORE FAILED ${h0}->${h1}`); process.exit(4); }
    }
    const ok = r.fail > 0;
    if (ok) killed++; else survived.push(name);
    console.log(`[${name}] pass=${r.pass} fail=${r.fail} → ${ok ? 'KILLED' : 'SURVIVED'}   restore=${h0}`);
    for (const n of r.failedNames.slice(0, 2)) console.log('    ' + n);
  }
  console.log(`--- killed ${killed}/${names.length}; survived=[${survived.join(', ')}]`);
}

const arg = process.argv[2] || 'verify';
if (arg === 'verify') { const r = baseline(); process.exit(r.fail === 0 ? 0 : 1); }
if (arg === 'repo') applyAll(REPO);
else if (arg === 'mine') applyAll(MINE);
else if (arg === 'all') applyAll(REPO), applyAll(MINE);
else if (MINE[arg] || REPO[arg]) applyAll({ [arg]: (MINE[arg] || REPO[arg]) });
else { console.error('unknown: ' + arg); process.exit(2); }
