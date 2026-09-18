const fs = require('fs');
const path = require('path');
const { execSync, spawnSync } = require('child_process');
const FILE = 'D:/development/网页采集/dist/src/organize/redaction.js';
const ROOT = 'D:/development/网页采集';
const orig = fs.readFileSync(FILE, 'utf8');
const MUT = process.argv[2];
if (MUT === 'restore') { fs.writeFileSync(FILE, orig); console.log('restored (no-op; origin from disk)'); process.exit(0); }

const patches = {
  // ① 回退 KR11/12/13 介质面到票 15 前（netBody/netUrl/storage）
  m1_kr11_13_mediums: (s) => {
    const anchor = 'const keyRules = [...builtin.keyRules];';
    const inj = anchor + `
    { const __m={KR11:["netBody","netUrl","storage"],KR12:["netBody","netUrl","storage"],KR13:["netBody","netUrl","storage"]}; for (const r of keyRules) if (__m[r.id]) r.mediums = __m[r.id]; }`;
    return s.replace(anchor, inj);
  },
  // ② 回退 JSON 递归为「仅 userDataKeys 门」
  m2_json_recursion_gate: (s) =>
    s.replace('if (parsed !== undefined && parsed !== null && typeof parsed === 'object')',
              'if (userDataKeys && parsed !== undefined && parsed !== null && typeof parsed === 'object')'),
  // ③ 回退空值守卫（叶节点 + pair 扫描双处）
  m3_empty_guard: (s) => s
    .replace("if (node.trim() === '')\n                    return node;", '')
    .replace("if (valRaw.trim() === '')\n        return null;", ''),
  // ④ 给 KR11 多加 console（应有定向锁识破）
  m4_kr11_console: (s) => {
    const anchor = 'const keyRules = [...builtin.keyRules];';
    const inj = anchor + `
    { for (const r of keyRules) if (r.id === 'KR11') r.mediums = [...r.mediums, 'console']; }`;
    return s.replace(anchor, inj);
  },
  // ⑤ 回退内联扫描的「全部文本」放开（恢复 userDataKeys 门）
  m5_inline_gate: (s) =>
    s.replace('const pairScanned = scanInlineJsonPairs(node, medium, where, evidence);',
              'const pairScanned = userDataKeys ? scanInlineJsonPairs(node, medium, where, evidence) : node;'),
  // ⑥ 去掉 KR03 的 x-app-key（应有黄金快照锁识破？）
  m6_kr03_no_appkey: (s) =>
    s.replace('x-?api-?key|api-?key|x-?app-?key|', 'x-?api-?key|api-?key|'),
};

if (MUT.startsWith('m6')) {
  // 规则模式在 config/default-rules.json（tracked，只读）——改为在装载后按 id 改写 pattern
  const anchor = 'const keyRules = [...builtin.keyRules];';
  const inj = anchor + `
    { for (const r of keyRules) if (r.id === 'KR03') r.pattern = String(r.pattern).replace('x-?app-?key|',''); }`;
  patches.m6_kr03_no_appkey = (s) => s.replace(anchor, inj);
}

const fn = patches[MUT];
if (!fn) { console.error('unknown mutation', MUT); process.exit(2); }
const next = fn(orig);
if (next === orig) { console.error('MUTATION NO-OP (anchor not found): ' + MUT); process.exit(3); }
fs.writeFileSync(FILE, next);

let out = '';
try {
  const r = spawnSync(process.execPath, ['--test', 'dist/tests/organize-redaction.test.js', 'dist/tests/organize-evidence.test.js'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  out = (r.stdout || '') + (r.stderr || '');
} catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); }
fs.writeFileSync(FILE, orig);
const fails = out.split('\n').filter((l) => /^\s*(✖|✗|not ok)/.test(l) || /^✖/.test(l.trim()));
const summary = out.split('\n').filter((l) => /^# (tests|pass|fail)/.test(l.trim()) || /^ℹ (tests|pass|fail)/.test(l.trim()));
console.log('=== MUTATION ' + MUT + ' ===');
console.log(summary.join('\n'));
console.log('FAILED CASES:');
console.log(fails.map((l) => l.trim()).join('\n') || '(none)');
