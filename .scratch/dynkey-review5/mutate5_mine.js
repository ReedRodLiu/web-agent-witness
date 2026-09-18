/**
 * mutate5_mine.js — R8 reviewer 自设计变异（与仓库 26 组机制不重复）。
 * 期望被回归捕杀组：uA（对象路径分段支）/ uB（name 位与 value 兄弟解耦回退）/ uC（头名靶层切换）
 * 探索组（断言缺口狩猎）：u1（分段长度下限）/ u2（不透明长度阈值）/ u3（canonical 门）/ u7（语法族幂等护栏）
 * 注入沙箱 dist/ 编译产物；逐次 sha256 校验复原。
 * 用法：node mutate5_mine.js <name|verify|all>
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = 'D:/development/dynkey-review5';
const RED = path.join(ROOT, 'dist/src/organize/redaction.js');
const TESTS = ['dist/tests/redaction-dynamic-key.test.js'];

const M = {
  // ---- 期望被回归捕杀（negative proof：断言有牙）
  uA_objectpath_segment_branch_off: {
    file: RED,
    patch: (s) => s.replace('const seg = keySegmentRule(k, medium);\n        if (seg)\n            return seg;', 'const seg = null;\n        if (seg)\n            return seg;'),
  },
  uB_name_position_needs_value_sibling: {
    file: RED,
    patch: (s) => s.replace("if (userDataKeys && k === 'name' && typeof v === 'string') {", "if (userDataKeys && k === 'name' && typeof v === 'string' && 'value' in obj) {"),
  },
  uC_header_target_layer_switch: {
    file: RED,
    patch: (s) => s.replace("const kr = headerScope ? matchKeyRule(key, medium, ['headerKey']) : userDataKeys ? matchKeyRule(key, medium, ['jsonKey']) : null;", "const kr = headerScope ? matchKeyRule(key, medium, ['jsonKey']) : userDataKeys ? matchKeyRule(key, medium, ['jsonKey']) : null;"),
  },
  // ---- 探索组（断言缺口狩猎）
  u1_segment_minlen1: {
    file: RED,
    patch: (s) => s.replaceAll('filter((s) => s.length >= 2)', 'filter((s) => s.length >= 1)'),
  },
  u2_opaque_min11: {
    file: RED,
    patch: (s) => s.replace('return k.length >= 12 &&', 'return k.length >= 11 &&'),
  },
  u3_canonical_gate_off: {
    file: RED,
    patch: (s) => s.replace('return percentNorm(encodeURIComponent(dec)) === percentNorm(s) ? dec : null;', 'return dec;'),
  },
  u7_generic_guard_off: {
    file: RED,
    patch: (s) => s.replace("const genericNameTokenRule = (k, medium) => {\n        if (!k || REDACTED_FORM_RE.test(k) || PLACEHOLDER_FORMS.has(k))\n            return null;", "const genericNameTokenRule = (k, medium) => {\n        if (!k)\n            return null;"),
  },
};

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const out = ((r.stdout || '') + (r.stderr || '')).replace(/ℹ/g, '#');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out);
  const failedNames = [...new Set(out.split('\n').filter((l) => /AssertionError/.test(l.trim())).map((l) => l.trim().slice(0, 130)))];
  return { pass: m ? Number(m[1]) : -1, fail: m ? Number(m[2]) : -1, failedNames };
}

const arg = process.argv[2];
if (arg === 'verify') { const r = runTests(); console.log(`[baseline] pass=${r.pass} fail=${r.fail}`); process.exit(r.fail === 0 && r.pass === 14 ? 0 : 1); }
if (arg === 'all') {
  let killed = 0; const survived = [];
  for (const name of Object.keys(M)) {
    const mut = M[name];
    const orig = fs.readFileSync(mut.file, 'utf8');
    const next = mut.patch(orig);
    if (next === orig) { console.log(`[${name}] MUTATION NO-OP (anchor not found)`); process.exit(3); }
    fs.writeFileSync(mut.file, next);
    let r; try { r = runTests(); } finally {
      fs.writeFileSync(mut.file, orig);
      if (fs.readFileSync(mut.file, 'utf8') !== orig) { console.log(`[${name}] RESTORE FAILED`); process.exit(4); }
    }
    const ok = r.fail > 0;
    if (ok) killed++; else survived.push(name);
    console.log(`[${name}] pass=${r.pass} fail=${r.fail} → ${ok ? 'KILLED' : 'SURVIVED'}`);
    for (const n of r.failedNames.slice(0, 2)) console.log('    ' + n);
  }
  console.log(`--- killed ${killed}/${Object.keys(M).length}；存活（断言缺口候选）= ${JSON.stringify(survived)}`);
  process.exit(0);
}
const mut = M[arg];
if (!mut) { console.error('unknown: ' + arg); process.exit(2); }
const orig = fs.readFileSync(mut.file, 'utf8');
const next = mut.patch(orig);
if (next === orig) { console.error('NO-OP'); process.exit(3); }
fs.writeFileSync(mut.file, next);
try { const r = runTests(); console.log(`[${arg}] pass=${r.pass} fail=${r.fail}`); for (const n of r.failedNames) console.log('    ' + n); } finally { fs.writeFileSync(mut.file, orig); }
