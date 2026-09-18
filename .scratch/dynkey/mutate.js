/**
 * 变异负向证明（dynamic-key 安全轮，2026-09-17）
 * 只改 dist 编译产物与 config 副本；每次运行后字节级复原；锚点找不到即 NO-OP 报错退出。
 * 用法：node .scratch/dynkey/mutate.js <mutName|restore|verify|all>
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = 'D:/development/网页采集';
const RED = path.join(ROOT, 'dist/src/organize/redaction.js');
const EVI = path.join(ROOT, 'dist/src/organize/evidence.js');
const RULES = path.join(ROOT, 'config/default-rules.json');
const TESTS = ['dist/tests/redaction-dynamic-key.test.js'];

const M = {
  // M1: 禁用动态键重写（判据恒不命中）
  m1_dynkey_off: {
    file: RED,
    patch: (s) => s.replace('const renameDynamicKeysOf = (obj, containerKey, medium, file, pointer, evidence) => {',
      'const renameDynamicKeysOf = (obj, containerKey, medium, file, pointer, evidence) => { return [];'),
  },
  // M2: 禁用碰撞 fail-closed（改静默跳过 → 不抛错）
  m2_no_collision_fail: {
    file: RED,
    patch: (s) => s.replace("throw new Error('redaction: dynamic key surrogate collision（fail closed，禁止静默合并；详情见 schema 追记）');", 'continue;'),
  },
  // M3: 禁用单引号键值对扫描
  m3_no_singlequote: {
    file: RED,
    patch: (s) => s.replace("if (text.includes(\"'\")) {", 'if (false) {'),
  },
  // M4: 禁用无引号键扫描
  m4_no_unquoted: {
    file: RED,
    patch: (s) => s.replace('out = out.replace(/(^|[^A-Za-z0-9_"\'])([A-Za-z_][A-Za-z0-9_]{0,120})\\s*:\\s*("((?:[^"\\\\]|\\\\.){0,4000})"|\'((?:[^\'\\\\]|\\\\.){0,4000})\'|([A-Za-z0-9._~-]{8,}))/g,',
      'out = out.replace(/(?!x)x/g,'),
  },
  // M5: 禁用 canonical 百分号编码解码
  m5_no_percent: {
    file: RED,
    patch: (s) => s.replace('const pct = decodeCanonicalPercent(text);', 'const pct = null;'),
  },
  // M6: KR03 去裸 key（config 副本还原后写回）
  m6_no_barekey: {
    file: RULES,
    patch: (s) => s.replace('"pattern": "^(key)$|x-?api-?key|', '"pattern": "x-?api-?key|'),
  },
  // M7: 证据包 digest.sample 不再预置换名（keys[]/sample 直接派生原文）
  m7_evidence_no_rename: {
    file: EVI,
    patch: (s) => s.replace('engine.redactUserDataKeys(parsed, {', 'if (false) engine.redactUserDataKeys(parsed, {'),
  },
};

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
  const pass = m ? Number(m[1]) : -1;
  const fail = m ? Number(m[2]) : -1;
  const failedNames = [...new Set(out.split('\n').filter((l) => /^✖|AssertionError/.test(l.trim())).map((l) => l.trim().slice(0, 130)))];
  return { pass, fail, failedNames };
}

const arg = process.argv[2];
if (arg === 'verify') {
  const r = runTests();
  console.log(`[baseline] pass=${r.pass} fail=${r.fail}`);
  process.exit(r.fail === 0 && r.pass === 6 ? 0 : 1);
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
    for (const n of r.failedNames.slice(0, 4)) console.log('    ' + n);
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
let r;
try { r = runTests(); } finally { fs.writeFileSync(mut.file, orig); }
console.log(`[${arg}] pass=${r.pass} fail=${r.fail}`);
for (const n of r.failedNames) console.log('    ' + n);
