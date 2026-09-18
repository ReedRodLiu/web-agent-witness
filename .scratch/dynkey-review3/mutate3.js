/**
 * mutate3.js — 第三轮复审：reviewer 自设计变异（与仓库 17 组机制不重复；定向名字位与分段判据）。
 * 只改沙箱 dist 编译产物/配置副本，逐次字节级复原；主仓零触碰。
 * 用法：node mutate3.js <name|verify|all> [suite]
 *   suite = dynkey（默认，dist/tests/redaction-dynamic-key.test.js）
 *         | red4（4 个脱敏相关测试文件）
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = 'D:/development/dynkey-review3';
const RED = path.join(ROOT, 'dist/src/organize/redaction.js');
const RULES = path.join(ROOT, 'config/default-rules.json');
const SUITES = {
  dynkey: ['dist/tests/redaction-dynamic-key.test.js'],
  red4: ['dist/tests/redaction-dynamic-key.test.js', 'dist/tests/organize-redaction.test.js', 'dist/tests/redaction-consumer-contract.test.js', 'dist/tests/organize-evidence.test.js'],
};

const M = {
  // y1：分段连接符收窄——只按括号切分（丢掉 `.` / `_` 形态；代码注释声称三形态均支持）
  y1_seg_separators_narrow: {
    file: RED,
    patch: (s) => s.replace('const segs = k.split(/[\\[\\]\\._]+/).filter((s) => s.length >= 2);', 'const segs = k.split(/[[\\]]+/).filter((s) => s.length >= 2);'),
  },
  // y2：URL query 无 `=` 整项分支关闭
  y2_url_noequals_off: {
    file: RED,
    patch: (s) => s.replace("const rk = keyNameRule(decodeSafe(kv), 'netUrl');", 'const rk = null;'),
  },
  // y3：文本 name="…" 名字位改名关闭（multipart / HTML name 位）
  y3_text_name_attr_off: {
    file: RED,
    patch: (s) => s.replace('out = out.replace(/name\\s*=\\s*"([^"]{1,200})"/gi, (m, k) => {', 'out = out.replace(/(?!x)x/g, (m, k) => {'),
  },
  // y4：分段最小长度 2 → 100（分段支实质失效）
  y4_seg_minlen_up: {
    file: RED,
    patch: (s) => s.replace('const segs = k.split(/[\\[\\]\\._]+/).filter((s) => s.length >= 2);', 'const segs = k.split(/[\\[\\]\\._]+/).filter((s) => s.length >= 100);'),
  },
  // y5：keyNameRule 的值形态支关闭（仅留不透明 + 分段；手机号形名字位失效）
  y5_keyname_valueform_off: {
    file: RED,
    patch: (s) => s.replace('        const vf = valueFormRuleId(k, medium);\n        if (vf)\n            return vf;\n        if (isOpaqueKey(k))\n            return \'KEY-OPAQUE\';\n        // 分段判定：', '        if (isOpaqueKey(k))\n            return \'KEY-OPAQUE\';\n        // 分段判定：'),
  },
};

function runTests(suite) {
  const r = spawnSync(process.execPath, ['--test', ...SUITES[suite || 'dynkey']], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
  const failedNames = [...new Set(out.split('\n').filter((l) => /AssertionError/.test(l.trim())).map((l) => l.trim().slice(0, 110)))];
  return { pass: m ? Number(m[1]) : -1, fail: m ? Number(m[2]) : -1, failedNames };
}

const arg = process.argv[2];
const suite = process.argv[3] || 'dynkey';
if (arg === 'verify') { const r = runTests(suite); console.log('[baseline] suite=' + suite + ' pass=' + r.pass + ' fail=' + r.fail); process.exit(r.fail === 0 ? 0 : 1); }
if (arg === 'all') {
  let killed = 0;
  const results = [];
  for (const name of Object.keys(M)) {
    const mut = M[name];
    const orig = fs.readFileSync(mut.file, 'utf8');
    const next = mut.patch(orig);
    if (next === orig) { console.log('[' + name + '] MUTATION NO-OP (anchor not found)'); results.push([name, 'NO-OP']); continue; }
    fs.writeFileSync(mut.file, next);
    let r;
    try { r = runTests(suite); } finally {
      fs.writeFileSync(mut.file, orig);
      if (fs.readFileSync(mut.file, 'utf8') !== orig) { console.log('[' + name + '] RESTORE FAILED'); process.exit(4); }
    }
    const ok = r.fail > 0;
    if (ok) killed++;
    console.log('[' + name + '] pass=' + r.pass + ' fail=' + r.fail + ' → ' + (ok ? 'KILLED' : 'SURVIVED (BAD)'));
    for (const n of r.failedNames.slice(0, 2)) console.log('    ' + n);
    results.push([name, ok ? 'KILLED' : 'SURVIVED']);
  }
  console.log('--- killed ' + killed + '/' + Object.keys(M).length + '  suite=' + suite);
  process.exit(killed === Object.keys(M).length ? 0 : 1);
}
const mut = M[arg];
if (!mut) { console.error('unknown: ' + arg); process.exit(2); }
const orig = fs.readFileSync(mut.file, 'utf8');
const next = mut.patch(orig);
if (next === orig) { console.error('NO-OP anchor not found'); process.exit(3); }
fs.writeFileSync(mut.file, next);
try { const r = runTests(suite); console.log('[' + arg + '] pass=' + r.pass + ' fail=' + r.fail); for (const n of r.failedNames) console.log('    ' + n); }
finally { fs.writeFileSync(mut.file, orig); }
