/**
 * mutate4.js — R8 negative proof：仓库 21 组复跑（重定向到沙箱）+ reviewer 自设计 5 组新变异。
 * 只改沙箱 dist/ 与配置副本；每次注入后字节级复原（sha256 校验）。
 * 用法：node mutate4.js verify | repo | mine | all
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const HEAD = 'D:/development/dynkey-review4';
const RED = path.join(HEAD, 'dist/src/organize/redaction.js');
const EVI = path.join(HEAD, 'dist/src/organize/evidence.js');
const RULES = path.join(HEAD, 'config/default-rules.json');
const TESTS = ['dist/tests/redaction-dynamic-key.test.js'];

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// ---------- 仓库 21 组（逐字复制 .scratch/dynkey/mutate2.js 的 patch 体，仅重定向 ROOT）----------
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
  p3_no_field_name: { file: RED, patch: (s) => s.replace('const rk = keyNameRule(v, renameMedium ?? fallback);', 'const rk = null;') },
  p4_no_paramkeys_list: { file: RED, patch: (s) => s.replace("const rk = keyNameRule(v, 'netUrl');", 'const rk = null;') },
  p6_keyname_no_segments: { file: RED, patch: (s) => s.replace('const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length >= 2);', 'const segs = [];') },
  q1_header_no_collision_check: {
    file: RED,
    patch: (s) => s.replace(
      'const headerPlans = headerScope ? renameKeysInObject(obj, (k) => keyNameRule(k, \'netHeader\'), \'netHeader\', file, pointer, ctxEv) : [];',
      'const headerPlans = []; if (headerScope) for (const k of Object.keys(obj)) { const rk = keyNameRule(k, \'netHeader\'); if (rk) { const v = obj[k]; delete obj[k]; obj[FP_PREFIX + fingerprint8(k)] = v; headerPlans.push({ from: k, to: FP_PREFIX + fingerprint8(k), rule: rk }); } }'),
  },
  q2_segments_narrow: { file: RED, patch: (s) => s.replace(/const segs = k\.split\(\/\[\\\[\\\]\\\._\\-\$:\\s\]\+\/\)/, 'const segs = k.split(/[\\[\\]]+/)') },
  q3_query_sep_narrow: { file: RED, patch: (s) => s.replace('query.slice(1).split(/([&;|~]|%20)/i)', 'query.slice(1).split(/([&])/)') },
  q4_inline_extra_off: { file: RED, patch: (s) => s.replace("out = out.replace(/\\[\\s*'([^']{1,200})'\\s*\\]/g,", "out = out.replace(/\\[\\s*'(x{0})'\\s*\\]/g,") },
};

// ---------- reviewer 自设计 5 组（机制与仓库 21 组不重复）----------
const MINE = {
  // z1：凭证作用域内「非纯字母词 + 标量值」的映射键不再按 map 键处理（作用域豁免面收窄）
  z1_scope_exempt_narrow: {
    file: RED,
    patch: (s) => s.replace("if (objectValue || !isPureLetterWord(k))\n                return scopeRule;", "if (objectValue)\n                return scopeRule;"),
  },
  // z2：URL query「无 = 的整项」分支去掉 percent 解码（编码形态整键失去判定）
  z2_url_noeq_no_decode: {
    file: RED,
    patch: (s) => s.replace('const rk = keyNameRule(decodeSafe(kv), \'netUrl\');', 'const rk = keyNameRule(kv, \'netUrl\');'),
  },
  // z3：isOpaqueKey 取消 CJK 排除（分段判据的独立性被不透明支吸收）
  z3_opaque_cjk_allowed: {
    file: RED,
    patch: (s) => s.replace('!/[\\s\\u4e00-\\u9fff]/.test(k)', '!/\\s/.test(k)'),
  },
  // z4：碰撞检测「保留集」退化为空白集（改名计划之间不再互检）
  z4_collision_reserve_dropped: {
    file: RED,
    patch: (s) => s.replace('const reserved = new Set(entries.map(([k]) => k));', 'const reserved = new Set();'),
  },
  // z5：resolveRedactionWhere 的「字符串内下钻」整体关闭（三类形态回查全部失效）
  z5_where_no_string_descent: {
    file: RED,
    patch: (s) => s.replace('if (typeof cur === \'string\') {', 'if (false) {'),
  },
};

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: HEAD, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
  const failedNames = [...new Set(out.split('\n').filter((l) => /AssertionError/.test(l.trim())).map((l) => l.trim().slice(0, 110)))];
  return { pass: m ? Number(m[1]) : -1, fail: m ? Number(m[2]) : -1, failedNames };
}

function runSet(name, set) {
  let killed = 0;
  const rows = [];
  for (const key of Object.keys(set)) {
    const mut = set[key];
    const orig = fs.readFileSync(mut.file, 'utf8');
    const origSha = sha(mut.file);
    const next = mut.patch(orig);
    if (next === orig) { console.log(`[${key}] MUTATION NO-OP (anchor not found)`); process.exit(3); }
    fs.writeFileSync(mut.file, next);
    let r;
    try { r = runTests(); } finally {
      fs.writeFileSync(mut.file, orig);
      if (sha(mut.file) !== origSha) { console.log(`[${key}] RESTORE FAILED`); process.exit(4); }
    }
    const ok = r.fail > 0;
    if (ok) killed++;
    rows.push({ key, ok, pass: r.pass, fail: r.fail, failedNames: r.failedNames });
    console.log(`[${key}] pass=${r.pass} fail=${r.fail} → ${ok ? 'KILLED' : 'SURVIVED'}`);
    for (const n of r.failedNames.slice(0, 2)) console.log('    ' + n);
  }
  console.log(`--- ${name}: killed ${killed}/${Object.keys(set).length}`);
  return { killed, total: Object.keys(set).length, rows };
}

const arg = process.argv[2];
if (arg === 'verify') {
  const r = runTests();
  console.log(`[baseline] pass=${r.pass} fail=${r.fail}`);
  process.exit(r.fail === 0 && r.pass === 13 ? 0 : 1);
}
if (arg === 'repo' || arg === 'all') runSet('repo-21', REPO);
if (arg === 'mine' || arg === 'all') runSet('reviewer-5', MINE);
