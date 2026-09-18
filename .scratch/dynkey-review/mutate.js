/**
 * R8 变异负向证明（reviewer 自写；沙箱内运行，绝不触碰主仓）。
 *  用法：node mutate.js <buildRoot> <name|all|verify>
 *  仓库 7 组（m1..m7，按实现方脚本语义独立复刻）+ 3 组 reviewer 新变异（n1..n3）。
 *  每组：写入 → 跑 dist/tests/redaction-dynamic-key.test.js → 复原 → 校验 sha256 逐字节复原。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const BUILD = process.argv[2];
if (!BUILD) { console.error('usage: node mutate.js <buildRoot> <name|all|verify>'); process.exit(2); }
const RED = path.join(BUILD, 'dist/src/organize/redaction.js');
const EVI = path.join(BUILD, 'dist/src/organize/evidence.js');
const RULES = path.join(BUILD, 'config/default-rules.json');
const TESTS = [path.join(BUILD, 'dist/tests/redaction-dynamic-key.test.js')];

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const NL = String.fromCharCode(10);
const killLine = (marker) => (s) => s.split(NL).map((l) => (l.includes(marker) ? '            void (v, orig);' : l)).join(NL);

const M = {
  m1_dynkey_off: { file: RED, patch: (s) => s.replace('const renameDynamicKeysOf = (obj, containerKey, medium, file, pointer, evidence) => {', 'const renameDynamicKeysOf = (obj, containerKey, medium, file, pointer, evidence) => { return [];') },
  m2_no_collision_fail: { file: RED, patch: (s) => s.replace("throw new Error('redaction: dynamic key surrogate collision（fail closed，禁止静默合并；详情见 schema 追记）');", 'continue;') },
  m3_no_singlequote: { file: RED, patch: (s) => s.replace('if (text.includes("\'")) {', 'if (false) {') },
  m4_no_unquoted: { file: RED, patch: (s) => s.replace('out = out.replace(/(^|[^A-Za-z0-9_"\'])([A-Za-z_][A-Za-z0-9_]{0,120})\\s*:\\s*("((?:[^"\\\\]|\\\\.){0,4000})"|\'((?:[^\'\\\\]|\\\\.){0,4000})\'|([A-Za-z0-9._~-]{8,}))/g,', 'out = out.replace(/(?!x)x/g,') },
  m5_no_percent: { file: RED, patch: (s) => s.replace('const pct = decodeCanonicalPercent(text);', 'const pct = null;') },
  m6_no_barekey: { file: RULES, patch: (s) => s.replace('"pattern": "^(key)$|x-?api-?key|', '"pattern": "x-?api-?key|') },
  m7_evidence_no_rename: { file: EVI, patch: (s) => s.replace('engine.redactUserDataKeys(parsed, {', 'if (false) engine.redactUserDataKeys(parsed, {') },
  n1_container_branch_off: { file: RED, patch: (s) => s.replace('        if (parentKey) {', '        if (false) {') },
  n2_where_uses_origkey: { file: RED, patch: (s) => s.replace("p.to.replace(/~/g, '~0')", "p.from.replace(/~/g, '~0')") },
  n3_deep_no_recurse: { file: RED, patch: killLine('renameDynamicKeysDeep(v, orig, medium, file,') },
};

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: BUILD, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
  const failed = [...new Set(out.split(NL).filter((l) => /^✖/.test(l.trim())).map((l) => l.trim().slice(0, 110)))];
  return { pass: m ? Number(m[1]) : -1, fail: m ? Number(m[2]) : -1, failed };
}
const arg = process.argv[3];
const baseline = Object.fromEntries([RED, EVI, RULES].map((f) => [f, sha(f)]));

if (arg === 'verify') { const r = runTests(); console.log('[baseline] pass=' + r.pass + ' fail=' + r.fail); process.exit(r.fail === 0 ? 0 : 1); }
if (arg === 'all') {
  let killed = 0;
  for (const name of Object.keys(M)) {
    const mut = M[name];
    const orig = fs.readFileSync(mut.file, 'utf8');
    const next = mut.patch(orig);
    if (next === orig) { console.log('[' + name + '] MUTATION NO-OP (anchor not found) → abort'); process.exit(3); }
    fs.writeFileSync(mut.file, next);
    let r;
    try { r = runTests(); } finally {
      fs.writeFileSync(mut.file, orig);
      const h = sha(mut.file);
      if (h !== baseline[mut.file]) { console.log('[' + name + '] RESTORE FAILED (' + h + ')'); process.exit(4); }
      console.log('    [restore ok sha=' + h.slice(0, 12) + ']');
    }
    const k = r.fail > 0;
    if (k) killed++;
    console.log('[' + name + '] pass=' + r.pass + ' fail=' + r.fail + ' → ' + (k ? 'KILLED' : 'SURVIVED (BAD)'));
    for (const f of r.failed.slice(0, 3)) console.log('    fail: ' + f);
  }
  console.log('--- killed ' + killed + '/' + Object.keys(M).length);
  process.exit(0);
}
const mut = M[arg];
if (!mut) { console.error('unknown mutation: ' + arg); process.exit(2); }
const orig = fs.readFileSync(mut.file, 'utf8');
const next = mut.patch(orig);
if (next === orig) { console.error('NO-OP'); process.exit(3); }
fs.writeFileSync(mut.file, next);
let r;
try { r = runTests(); } finally {
  fs.writeFileSync(mut.file, orig);
  if (sha(mut.file) !== baseline[mut.file]) { console.log('RESTORE FAILED'); process.exit(4); }
  console.log('[restore ok]');
}
console.log('[' + arg + '] pass=' + r.pass + ' fail=' + r.fail);
for (const f of r.failed) console.log('    fail: ' + f);
