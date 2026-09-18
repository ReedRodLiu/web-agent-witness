const fs = require('fs');
const { spawnSync } = require('child_process');
const FILE = 'D:/development/网页采集/dist/src/organize/redaction.js';
const ROOT = 'D:/development/网页采集';
const orig = fs.readFileSync(FILE, 'utf8');
const MUT = process.argv[2];

const KEYRULES_ANCHOR = "const keyRules = [...builtin.keyRules];";

const patches = {
  // ① 回退 KR11/12/13 介质面（默认库里的 mediums 已含 struct/action/html，装载后按 id 收窄）
  m1_kr11_13_mediums: (s) => s.replace(KEYRULES_ANCHOR, KEYRULES_ANCHOR +
    "\n    { const __m={KR11:['netBody','netUrl','storage'],KR12:['netBody','netUrl','storage'],KR13:['netBody','netUrl','storage']}; for (const r of keyRules) if (__m[r.id]) r.mediums = __m[r.id]; }"),
  // ② 回退 JSON 递归为「仅 userDataKeys 门」
  m2_json_recursion_gate: (s) => s.replace(
    "if (parsed !== undefined && parsed !== null && typeof parsed === 'object') {",
    "if (userDataKeys && parsed !== undefined && parsed !== null && typeof parsed === 'object') {"),
  // ③ 回退空值守卫（叶节点 + pair 扫描两处）
  m3_empty_guard: (s) => s
    .replace("if (node.trim() === '')\n                    return node;", "")
    .replace("if (valRaw.trim() === '')\n            return null;", ""),
  // ④ 给 KR11 多加 console
  m4_kr11_console: (s) => s.replace(KEYRULES_ANCHOR, KEYRULES_ANCHOR +
    "\n    { for (const r of keyRules) if (r.id === 'KR11') r.mediums = [...r.mediums, 'console']; }"),
  // ⑤ 回退内联扫描「全部文本」放开（恢复 userDataKeys 门）
  m5_inline_gate: (s) => s.replace(
    "const pairScanned = scanInlineJsonPairs(node, medium, where, evidence);",
    "const pairScanned = userDataKeys ? scanInlineJsonPairs(node, medium, where, evidence) : node;"),
  // ⑥ 去掉 KR03 的 x-app-key
  m6_kr03_no_appkey: (s) => s.replace(KEYRULES_ANCHOR, KEYRULES_ANCHOR +
    "\n    { for (const r of keyRules) if (r.id === 'KR03') r.pattern = String(r.pattern).replace('x-?app-?key|',''); }"),
  // ⑧ 去掉 headerKey 靶层（回退 headerScope）
  m8_no_headerkeys: (s) => s.replace(
    "const kr = headerScope ? matchKeyRule(key, medium, ['headerKey']) : userDataKeys ? matchKeyRule(key, medium, ['jsonKey']) : null;",
    "const kr = userDataKeys ? matchKeyRule(key, medium, ['jsonKey']) : null;"),
  // ⑨ 去掉 pair-aware
  m9_no_pairaware: (s) => s.replace(
    "const pairName = userDataKeys && typeof obj.name === 'string' && obj.name && 'value' in obj ? obj.name : null;",
    "const pairName = null;"),
  // ⑩ 去掉 fallbackMedium 传递（证据包回落 struct）
  m10_no_fallback: (s) => s.replace(
    "const fallback = opts?.fallbackMedium ?? 'struct';",
    "const fallback = 'struct';"),
  // ⑦ 禁用 descendValue（值内部递归）
  m7_no_descend: (s) => s.replace(
    "const r = scanTextDeep(dec.value, medium, where, evidence, depth + 1);",
    "const r = dec.value;"),
};

if (MUT === 'restore') { fs.writeFileSync(FILE, orig); console.log('restored'); process.exit(0); }
const fn = patches[MUT];
if (!fn) { console.error('unknown mutation ' + MUT); process.exit(2); }
const next = fn(orig);
if (next === orig) { console.error('NO-OP anchor missing: ' + MUT); process.exit(3); }
fs.writeFileSync(FILE, next);
let out = '';
try {
  const r = spawnSync(process.execPath, ['--test', 'dist/tests/organize-redaction.test.js', 'dist/tests/organize-evidence.test.js'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
  out = (r.stdout || '') + (r.stderr || '');
} catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); }
fs.writeFileSync(FILE, orig);
const lines = out.split('\n');
const fails = lines.filter((l) => /^not ok /.test(l.trim()) || /^\u2716 /.test(l.trim()) || /^\u2718 /.test(l.trim()));
const summary = lines.filter((l) => /^(\u2139|#) (tests|pass|fail)/.test(l.trim()));
console.log('=== MUTATION ' + MUT + ' ===');
console.log(summary.join('\n'));
console.log('FAILED:');
console.log(fails.map((l) => l.trim()).join('\n') || '(none)');
