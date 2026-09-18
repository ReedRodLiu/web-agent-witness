/**
 * mutate-r2.js — R8 负向证明（reviewer 自写，全部在**隔离沙箱**内注入，主仓零触碰）。
 *
 *  1) 复刻仓库 12 组（.scratch/dynkey/mutate2.js）到沙箱路径，核对「全杀」声称；
 *  2) reviewer 自设计新变异 ≥3 组（机制与仓库 12 组不重复）→ 必须 FAIL；
 * 3) 每组注入前记录 sha256，复原后复核字节一致。
 *
 * 用法：node mutate-r2.js <sandboxRoot> <name|repo12|new|all|verify>
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = process.argv[2] || 'D:/development/dynkey-review2';
const RED = path.join(ROOT, 'dist/src/organize/redaction.js');
const EVI = path.join(ROOT, 'dist/src/organize/evidence.js');
const RULES = path.join(ROOT, 'config/default-rules.json');
const TESTS = ['dist/tests/redaction-dynamic-key.test.js'];
const TESTS_WIDE = [
  'dist/tests/redaction-dynamic-key.test.js',
  'dist/tests/organize-redaction.test.js',
  'dist/tests/redaction-consumer-contract.test.js',
  'dist/tests/organize-evidence.test.js',
];

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------------- 仓库 12 组（逐字复刻，路径改沙箱） ----------------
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
  n4_text_opaque_off: { file: RED, patch: (s) => s.replace("return isOpaqueKey(k) ? 'KEY-OPAQUE' : null;", 'return null;') },
  n5_no_dedup_guard: { file: RED, patch: (s) => s.replace("if (!k || REDACTED_FORM_RE.test(k) || PLACEHOLDER_FORMS.has(k))\n            return null;\n        const vf = valueFormRuleId(k, medium);", "if (!k)\n            return null;\n        const vf = valueFormRuleId(k, medium);") },
};

// ---------------- reviewer 新变异（机制与仓库 12 组不重复） ----------------
const NEW = {
  // X1：百分号分支不再跑值形态兜底（撤掉 94c47c1 的修复）
  x1_pct_value_fallback_off: {
    file: RED,
    patch: (s) => {
      const from = `            const scanned = scanTextDeep(pct, medium, where, evidence, depth + 1);
            const valued = applyValueRules(scanned, medium, where, evidence);
            return valued !== pct ? encodeURIComponent(valued) : text;`;
      const to = `            const scanned = scanTextDeep(pct, medium, where, evidence, depth + 1);
            return scanned !== pct ? encodeURIComponent(scanned) : text;`;
      return s.replace(from, to);
    },
  },
  // X2：不透明键长度阈值抬高（12 → 99）——12 字符秘密不再识别
  x2_opaque_min_len_up: { file: RED, patch: (s) => s.replace('return k.length >= 12 && /[A-Za-z]/.test(k)', 'return k.length >= 99 && /[A-Za-z]/.test(k)') },
  // X3：证据包声明式入口的 where 指针前缀改写（→ where 不可回查）
  x3_evidence_pointer_shifts: {
    file: EVI,
    patch: (s) => s.replace("pointer: '/rows/' + String(bodyDigests.length) + '/digest/sample',", "pointer: '/rows/' + String(bodyDigests.length) + '/digest',"),
  },
  // X4：作用域支取消「纯字母词+标量」豁免（→ 过度改写）
  x4_scope_no_exemption: {
    file: RED,
    patch: (s) => s.replace("const objectValue = value !== null && typeof value === 'object';", 'const objectValue = true;'),
  },
  // X5：键代理指纹改为计数器（破坏确定性/同键同代理）
  x5_key_proxy_nondeterministic: {
    file: RED,
    patch: (s) => s.replace('const proxy = suppress_1.FP_PREFIX + (0, suppress_1.fingerprint8)(k);', 'const proxy = suppress_1.FP_PREFIX + String(globalThis.__kctr = (globalThis.__kctr || 0) + 1).padStart(8, "0");'),
  },
  // X6：声明式深递归的 where 指针改用**原键**（→ 日志含原键、where 不可回查）
  x6_deep_pointer_uses_orig: {
    file: RED,
    patch: (s) => s.replace("      renameDynamicKeysDeep(v, medium, childScope, file, pointer + '/' + k.replace(/~/g, '~0').replace(/\\//g, '~1'), evidence);", "      renameDynamicKeysDeep(v, medium, childScope, file, pointer + '/' + origKey.replace(/~/g, '~0').replace(/\\//g, '~1'), evidence);"),
  },
};

function runTests(tests) {
  const r = spawnSync(process.execPath, ['--test', ...tests], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const norm = out.replace(/ℹ/g, '#');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(norm);
  const failed = [...new Set(norm.split('\n').filter((l) => /AssertionError|Error:/.test(l) && !/at /.test(l)).map((l) => l.trim().slice(0, 150)))];
  return { pass: m ? Number(m[1]) : -1, fail: m ? Number(m[2]) : -1, failed, raw: out };
}

const only = process.argv[3] || 'all';
const base = runTests(TESTS);
console.log(`[baseline dynamic-key 套件] pass=${base.pass} fail=${base.fail}`);

function applyOne(name, mut, tests) {
  const orig = fs.readFileSync(mut.file, 'utf8');
  const before = sha(orig);
  const next = mut.patch(orig);
  if (next === orig) { console.log(`[${name}] MUTATION NO-OP (anchor not found) → 视为无效，须修锚点`); return { noop: true }; }
  fs.writeFileSync(mut.file, next);
  let r;
  try { r = runTests(tests); } finally {
    fs.writeFileSync(mut.file, orig);
    const after = sha(fs.readFileSync(mut.file, 'utf8'));
    if (after !== before) { console.log(`[${name}] !! RESTORE FAILED`); process.exit(4); }
  }
  const killed = r.fail > 0;
  console.log(`[${name}] pass=${r.pass} fail=${r.fail} → ${killed ? 'KILLED' : 'SURVIVED (BAD)'} [restore ok sha=${before.slice(0, 12)}]`);
  for (const f of r.failed.slice(0, 3)) console.log('     ' + f);
  return { killed, r, noop: false };
}

const results = {};
const list = only === 'repo12' ? REPO : only === 'new' ? NEW : { ...REPO, ...NEW };
for (const [name, mut] of Object.entries(list)) results[name] = applyOne(name, mut, TESTS);
const killed = Object.values(results).filter((x) => x.killed).length;
console.log(`\n--- killed ${killed}/${Object.keys(results).length} (dynamic-key 套件) ---`);
