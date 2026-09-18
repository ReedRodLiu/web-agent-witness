/**
 * 变异负向证明（T15→T16 Contract Recovery，2026-09-17）
 *
 * 纪律：只改 dist 编译产物与 config 副本；每次运行后字节级复原；锚点找不到即 NO-OP 报错退出。
 * 用法：node .scratch/recov15/mutate.js <mutName|restore|verify>
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = 'D:/development/网页采集';
const REDACTION_JS = path.join(ROOT, 'dist/src/organize/redaction.js');
const RULES_JSON = path.join(ROOT, 'config/default-rules.json');
const TESTS = [
  'dist/tests/organize-redaction.test.js',
  'dist/tests/redaction-consumer-contract.test.js',
];
/** 本轮的修复机制 → 变异（每个变异精确移除一个机制）。 */
const mutations = {
  // M1: 移除 pair-aware 路由（{name,value} 的 value 不再由兄弟 name 决定）
  m1_pair_aware: {
    file: REDACTION_JS,
    patch: (s) => s.replace(
      "const pairName = userDataKeys && typeof obj.name === 'string' && obj.name && 'value' in obj ? obj.name : null;",
      'const pairName = null;'),
  },
  // M2: 移除④内联键值对扫描（截断/散文内嵌/多层形态全失效）
  m2_inline_scan: {
    file: REDACTION_JS,
    patch: (s) => s.replace(
      'const pairScanned = scanInlineJsonPairs(node, medium, where, evidence);',
      'const pairScanned = node;'),
  },
  // M3: 移除③JSON 感知递归（字符串内 JSON 不再解析）
  m3_json_recursion: {
    file: REDACTION_JS,
    patch: (s) => s.replace(
      "if (head.startsWith('{') || head.startsWith('[')) {",
      'if (false && (head.startsWith(\'{\') || head.startsWith(\'[\'))) {'),
  },
  // M4: KR12 介质面回退（struct 被移除 → pair 通道失效）
  m4_kr12_mediums: {
    file: RULES_JSON,
    patch: (s) => s.replace(
      '"mediums": ["netBody", "netUrl", "storage", "struct", "action", "html"], "note": "会话标识键（struct/action/html 介质为票 16 修复补齐，见 meta.deviations）"',
      '"mediums": ["netBody", "netUrl", "storage"], "note": "会话标识键（变异）"'),
  },
  // M5: KR03 去 x-app-key
  m5_kr03_appkey: {
    file: RULES_JSON,
    patch: (s) => s.replace('x-?api-?key|api-?key|x-?app-?key|', 'x-?api-?key|api-?key|'),
  },
  // M6: where 回查去 JSON 字符串下钻（内联命中的 where 不可解析）
  m6_where_descent: {
    file: REDACTION_JS,
    patch: (s) => s.replace(
      "if (typeof cur === 'string') {",
      "if (false && typeof cur === 'string') {"),
  },
};

function runTests(label) {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
  const pass = m ? Number(m[1]) : -1;
  const fail = m ? Number(m[2]) : -1;
  const failedNames = out.split('\n').filter((l) => /✖/.test(l)).map((l) => l.replace(/\s*\(\d+(\.\d+)?ms\)\s*$/, '').trim());
  console.log(`[${label}] pass=${pass} fail=${fail}`);
  for (const n of failedNames) console.log('   FAIL: ' + n);
  return { pass, fail };
}

if (process.argv[2] === 'verify') {
  const r = runTests('baseline');
  process.exit(r.fail === 0 && r.pass > 0 ? 0 : 1);
}

const name = process.argv[2];
if (!name || !mutations[name]) { console.error('unknown mutation: ' + name); process.exit(2); }
const mut = mutations[name];
const orig = fs.readFileSync(mut.file, 'utf8');
const next = mut.patch(orig);
if (next === orig) { console.error('MUTATION NO-OP (anchor not found): ' + name); process.exit(3); }
fs.writeFileSync(mut.file, next);
let result;
try {
  result = runTests(name);
} finally {
  fs.writeFileSync(mut.file, orig);
  const restored = fs.readFileSync(mut.file, 'utf8');
  console.log('restored byte-identical: ' + (restored === orig));
}
process.exit(result.fail > 0 ? 0 : 1);
