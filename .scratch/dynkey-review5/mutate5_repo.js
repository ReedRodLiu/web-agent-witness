/**
 * 变异负向证明 v2（dynamic-key 安全轮 BLOCK 收口后，2026-09-17）
 * 只改 dist 编译产物与 config 副本；每次运行后字节级复原。
 * 用法：node .scratch/dynkey/mutate2.js <name|verify|all>
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = 'D:/development/dynkey-review5';
const RED = path.join(ROOT, 'dist/src/organize/redaction.js');
const EVI = path.join(ROOT, 'dist/src/organize/evidence.js');
const RULES = path.join(ROOT, 'config/default-rules.json');
const TESTS = ['dist/tests/redaction-dynamic-key.test.js'];

const M = {
  m1_dynkey_off: { file: RED, patch: (s) => s.replace('const renameDynamicKeysOf = (obj, medium, scopeRule, file, pointer, evidence) => {', 'const renameDynamicKeysOf = (obj, medium, scopeRule, file, pointer, evidence) => { return [];') },
  m2_no_collision_fail: { file: RED, patch: (s) => s.replace("throw new Error('redaction: dynamic key surrogate collision（fail closed，禁止静默合并；详情见 schema 追记）');", 'continue;') },
  m3_no_singlequote: { file: RED, patch: (s) => s.replace("if (text.includes(\"'\")) {", 'if (false) {') },
  m4_no_quoted_key_rename: { file: RED, patch: (s) => s.replace('out = out.replace(/"((?:[^"\\\\]|\\\\.){1,120})"\\s*:/g, (m, k) => {', 'out = out.replace(/(?!x)x/g, (m, k) => {') },
  m5_no_percent: { file: RED, patch: (s) => s.replace('const pct = decodeCanonicalPercent(text);', 'const pct = null;') },
  m6_no_barekey: { file: RULES, patch: (s) => s.replace('"pattern": "^(key)$|x-?api-?key|', '"pattern": "x-?api-?key|') },
  m7_evidence_no_rename: { file: EVI, patch: (s) => s.replace('engine.redactUserDataKeys(parsed, {', 'if (false) engine.redactUserDataKeys(parsed, {') },
  // v2 新增：BLOCK 收口机制的定向变异
  // n1：作用域不继承——**两处**（walk 与声明式深递归）必须同时改，只改一处则另一路径仍兜住
  n1_no_scope_inherit: {
    file: RED,
    patch: (s) => {
      const a = s.replaceAll("const childScope = scopeRule ?? matchKeyRule(origKey, medium, ['jsonKey'])?.rule.id ?? null;", "const childScope = matchKeyRule(origKey, medium, ['jsonKey'])?.rule.id ?? null;");
      return a.replaceAll("const childScope = scopeRule ?? matchKeyRule(origKey, renameMedium ?? fallback, ['jsonKey'])?.rule.id ?? null;", "const childScope = matchKeyRule(origKey, renameMedium ?? fallback, ['jsonKey'])?.rule.id ?? null;");
    },
  },
  // n2：不透明键支关闭（对象路径）
  n2_no_opaque: { file: RED, patch: (s) => s.replace("if (isOpaqueKey(k))\n            return 'KEY-OPAQUE';", "if (false)\n            return 'KEY-OPAQUE';") },
  // n3：文本路径键位改写关闭（三处调用点全改）
  n3_no_text_key_rename: { file: RED, patch: (s) => s.replaceAll('const rule = textDynamicKeyRule(String(k), medium);', 'const rule = null;') },
  // n4：**keyNameRule 整体失效**（名字位判据的中枢——文本键位、URL 参数名、头名、字段名、
  //     paramKeys 全部经它；命中即无名字位保护）
  n4_keyname_rule_off: { file: RED, patch: (s) => s.replace('const keyNameRule = (k, medium) => {', 'const keyNameRule = (k, medium) => { return null;') },
  n5_no_dedup_guard: { file: RED, patch: (s) => s.replace("if (!k || REDACTED_FORM_RE.test(k) || PLACEHOLDER_FORMS.has(k))\n            return null;\n        const vf = valueFormRuleId(k, medium);", "if (!k)\n            return null;\n        const vf = valueFormRuleId(k, medium);") },
  // v3 新增：第二轮 BLOCK（名字位）定向变异
  p1_no_url_param_key: { file: RED, patch: (s) => s.replace("const keyRule = keyNameRule(decodedKey, 'netUrl');", 'const keyRule = null;') },
  p2_no_header_key: { file: RED, patch: (s) => s.replace("keyNameRule(k, 'netHeader')", 'null') },
  // p3：字段名/控件名值位判定关闭（第四轮起由 redactNameValue 承担，见 r1；此处保留同义变异）
  p3_no_field_name: { file: RED, patch: (s) => s.replace('const nv = redactNameValue(v, renameMedium ?? fallback, file, childPointer, ctxEv);', 'const nv = null;') },
  p4_no_paramkeys_list: { file: RED, patch: (s) => s.replace("const rk = keyNameRule(v, 'netUrl');", 'const rk = null;') },
  p6_keyname_no_segments: { file: RED, patch: (s) => s.replace('const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length >= 2);', 'const segs = [];') },
  // v4 新增：第三轮 BLOCK 定向变异（头名 provenance/碰撞 / 分段扩面 / query 分隔符 / 内联语法面）
  // q1：头名改名绕过 renameKeysInObject（回退到「直接改名、无碰撞检测」——BLOCK-A/E 的原始形态）
  q1_header_no_collision_check: {
    file: RED,
    patch: (s) => s.replace(
      'const headerPlans = headerScope ? renameKeysInObject(obj, (k) => keyNameRule(k, \'netHeader\'), \'netHeader\', file, pointer, ctxEv) : [];',
      'const headerPlans = []; if (headerScope) for (const k of Object.keys(obj)) { const rk = keyNameRule(k, \'netHeader\'); if (rk) { const v = obj[k]; delete obj[k]; obj[FP_PREFIX + fingerprint8(k)] = v; headerPlans.push({ from: k, to: FP_PREFIX + fingerprint8(k), rule: rk }); } }'),
  },
  // q2：分段切分集收窄到仅方括号（CJK/空格/连字符/点/`$`/`:` 前缀形态失去保护）
  q2_segments_narrow: { file: RED, patch: (s) => s.replace(/const segs = k\.split\(\/\[\\\[\\\]\\\._\\-\$:\\s\]\+\/\)/, 'const segs = k.split(/[\\[\\]]+/)') },
  // q3：query 分隔符收窄到仅 `&`（第四轮起 query/fragment 共用 redactQueryLike）
  q3_query_sep_narrow: { file: RED, patch: (s) => s.replace('queryPart.slice(1).split(/([&;|~]|%20)/i)', 'queryPart.slice(1).split(/([&])/)') },
  // q4：内联扩展语法面（dataset/计算属性/GraphQL/Content-ID）整体关闭
  q4_inline_extra_off: { file: RED, patch: (s) => s.replace("out = out.replace(/\\[\\s*'([^']{1,200})'\\s*\\]/g,", "out = out.replace(/\\[\\s*'(x{0})'\\s*\\]/g,") },
  // v5 新增：第四轮 BLOCK 定向变异
  // r1：name 值位判定关闭（无 value 兄弟的 name 明文）
  r1_name_value_off: { file: RED, patch: (s) => s.replace('const nv = redactNameValue(v, renameMedium ?? fallback, file, childPointer, ctxEv);', 'const nv = null;') },
  // r2：queryKeys 派生视图关闭（只留 paramKeys）
  r2_querykeys_off: { file: RED, patch: (s) => s.replace("if ((key === 'paramKeys' || key === 'queryKeys') && k === 'key' && typeof v === 'string') {", "if (key === 'paramKeys' && k === 'key' && typeof v === 'string') {") },
  // r3：fragment 处理关闭（回退到显式丢弃）
  r3_fragment_off: { file: RED, patch: (s) => s.replace('const r = redactQueryLike(frag, where, evidence);', 'const r = { out: frag, changed: false };') },
  // r4：文本名字位语法族关闭（整块规则失效）
  r4_syntax_family_off: { file: RED, patch: (s) => s.replace('const genericNameTokenRule = (k, medium) => {', 'const genericNameTokenRule = (k, medium) => { return null;') },
  // r5：语法族误伤守卫（保守判据放宽——整串不透明即可，派生路径串会被误改写）
  r5_generic_widen: { file: RED, patch: (s) => s.replace("if (/^[A-Za-z0-9]+$/.test(k) && isOpaqueKey(k))\n            return 'KEY-OPAQUE';", "if (isOpaqueKey(k))\n            return 'KEY-OPAQUE';") },
};

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
  const failedNames = [...new Set(out.split('\n').filter((l) => /AssertionError/.test(l.trim())).map((l) => l.trim().slice(0, 120)))];
  return { pass: m ? Number(m[1]) : -1, fail: m ? Number(m[2]) : -1, failedNames };
}

const arg = process.argv[2];
if (arg === 'verify') {
  const r = runTests();
  console.log(`[baseline] pass=${r.pass} fail=${r.fail}`);
  process.exit(r.fail === 0 && r.pass === 14 ? 0 : 1);
}
if (arg === 'all') {
  let killed = 0;
  for (const name of Object.keys(M)) {
    const mut = M[name];
    const orig = fs.readFileSync(mut.file, 'utf8');
    const next = mut.patch(orig);
    if (next === orig) { console.log(`[${name}] MUTATION NO-OP (anchor not found)`); process.exit(3); }
    fs.writeFileSync(mut.file, next);
    let r;
    try { r = runTests(); } finally {
      fs.writeFileSync(mut.file, orig);
      if (fs.readFileSync(mut.file, 'utf8') !== orig) { console.log(`[${name}] RESTORE FAILED`); process.exit(4); }
    }
    const ok = r.fail > 0;
    if (ok) killed++;
    console.log(`[${name}] pass=${r.pass} fail=${r.fail} → ${ok ? 'KILLED' : 'SURVIVED (BAD)'}`);
    for (const n of r.failedNames.slice(0, 2)) console.log('    ' + n);
  }
  console.log(`--- killed ${killed}/${Object.keys(M).length}`);
  process.exit(killed === Object.keys(M).length ? 0 : 1);
}
const mut = M[arg];
if (!mut) { console.error('unknown: ' + arg); process.exit(2); }
const orig = fs.readFileSync(mut.file, 'utf8');
const next = mut.patch(orig);
if (next === orig) { console.error('NO-OP'); process.exit(3); }
fs.writeFileSync(mut.file, next);
try { const r = runTests(); console.log(`[${arg}] pass=${r.pass} fail=${r.fail}`); for (const n of r.failedNames) console.log('    ' + n); } finally { fs.writeFileSync(mut.file, orig); }
