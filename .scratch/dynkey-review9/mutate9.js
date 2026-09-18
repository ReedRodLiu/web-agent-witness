/**
 * mutate9.js — 第九轮 T2c：自设计变异（15 组，与仓库既有 35 组、第八轮自设计 9 组不重复）。
 * 直接在沙箱 dist 编译产物注入；**逐次 sha256 字节级复原核验**；每次变异同时跑
 *   (a) T15 相关回归套件（redaction-dynamic-key / organize-redaction / redaction-consumer-contract）
 *   (b) 定向可观测向量集（probe-mut-obs.js，与 baseline 逐行 diff）
 * 输出：KILLED = 回归套件有 FAIL；OBSERVABLE = 定向向量与 baseline 有差异（真行为改变）。
 * 用法：REV9_SB=D:/development/dynkey-review9-mut node mutate9.js [name|all]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const SB = process.env.REV9_SB || 'D:/development/dynkey-review9-mut';
const TARGET = path.join(SB, 'dist/src/organize/redaction.js');
const ORIG = fs.readFileSync(TARGET, 'utf8');
const H0 = crypto.createHash('sha256').update(ORIG).digest('hex');
const SUITE = ['dist/tests/redaction-dynamic-key.test.js', 'dist/tests/organize-redaction.test.js', 'dist/tests/redaction-consumer-contract.test.js', 'dist/tests/organize-evidence.test.js'];

const MUTATIONS = {
  v1_digest_exclusion_widen: [[
    `if (isArchiveDigestField(key, valued))\n                return valued;`,
    `if (/(?:hash|digest|checksum|etag|md5|sha1|sha256|sha512)/i.test(key))\n            return valued;`,
  ]],
  v2_split_no_underscore: [[`split(/[-._+]+/)`, `split(/[.-+]+/)`]],
  v3_split_no_plus: [[`[A-Za-z0-9_.+-]{8,}`, `[A-Za-z0-9._-]{8,}`]],
  v4_pathlike_drop_plural: [[
    `/(?:^|_)?(?:path|normpath|paths|selector|pointers?|ref|refs|href|route|url)$/i`,
    `/^(?:path|normPath|selector|\\$ref|ref)$/`,
  ]],
  v5_len_signal_12: [[`return tok.length >= 20 && !tok.includes('_');`, `return tok.length >= 12 && !tok.includes('_');`]],
  v6_no_dot_guard: [[`if (tok.includes('.'))\n            return false;`, `if (false)\n            return false;`]],
  v7_no_long_hex: [[`if (/^[0-9a-fA-F]{24,}$/.test(tok))\n            return true;`, `if (false)\n            return true;`]],
  v8_no_uuid: [[`if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tok))\n            return true;`, `if (false)\n            return true;`]],
  v9_opaque_len8: [[
    `return k.length >= 12 && /[A-Za-z]/.test(k) && /\\d/.test(k) && !/[\\s\\u4e00-\\u9fff]/.test(k);`,
    `return k.length >= 8 && /[A-Za-z]/.test(k) && /\\d/.test(k) && !/[\\s\\u4e00-\\u9fff]/.test(k);`,
  ]],
  v10_opaque_allow_space: [[`!/[\\s\\u4e00-\\u9fff]/.test(k)`, `!/[\\u4e00-\\u9fff]/.test(k)`]],
  v11_no_letterword_exempt: [[`if (objectValue || !isPureLetterWord(k))`, `if (true)`]],
  v12_fallback_no_log: [[`recordKeyRename(medium, where, 'KEY-OPAQUE', m, evidence);`, `;`]],
  v13_scrub_off: [[
    `const scrubOn = userDataKeys || renameMedium != null || PATH_LIKE_KEY_RE.test(key);\n            return scrubOn ? scrubOpaqueTokens(valued, medium, where, evidence) : valued;`,
    `return valued;`,
  ]],
  v14_no_collision_fail: [[
    `throw new Error('redaction: dynamic key surrogate collision（fail closed，禁止静默合并；详情见 schema 追记）');`,
    `continue;`,
  ]],
  v15_no_scope_inherit: [[
    `const childScope = scopeRule ?? matchKeyRule(origKey, renameMedium ?? fallback, ['jsonKey'])?.rule.id ?? null;`,
    `const childScope = null;`,
  ]],
};

const runObs = () => {
  const r = cp.execFileSync(process.execPath, [path.join(__dirname, 'probe-mut-obs.js')], {
    env: Object.assign({}, process.env, { REV9_SB: SB }), encoding: 'utf8',
  });
  const m = new Map();
  for (const line of r.split('\n')) {
    if (!line.includes('\t')) continue;
    const [v, l] = line.split('\t');
    m.set(l.trim(), v.trim());
  }
  return m;
};
const runSuite = () => {
  let o;
  try { o = cp.execSync('node --test ' + SUITE.join(' '), { cwd: SB, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { o = (e.stdout || '') + (e.stderr || ''); }
  const p = /(?:#|ℹ) pass (\d+)/.exec(o), f = /(?:#|ℹ) fail (\d+)/.exec(o);
  return { pass: p ? +p[1] : -1, fail: f ? +f[1] : -1, raw: o };
};
const restore = () => {
  fs.writeFileSync(TARGET, ORIG, 'utf8');
  const h = crypto.createHash('sha256').update(fs.readFileSync(TARGET)).digest('hex');
  if (h !== H0) throw new Error('RESTORE FAILED ' + h);
};

console.log('baseline sha256=' + H0);
console.log('-- baseline observability (' + new Date().toISOString() + ') --');
const BASE_OBS = runObs();
console.log([...BASE_OBS.entries()].map(([k, v]) => '   ' + v + '  ' + k).join('\n'));

const which = process.argv[2] || 'all';
const names = which === 'all' ? Object.keys(MUTATIONS) : [which];
const results = [];
for (const name of names) {
  const edits = MUTATIONS[name];
  let text = ORIG, ok = true;
  for (const [from, to] of edits) {
    if (!text.includes(from)) { console.log('!! ' + name + ' ANCHOR MISS: ' + from.slice(0, 80)); ok = false; break; }
    text = text.split(from).join(to);
  }
  if (!ok) { results.push({ name, status: 'ANCHOR-MISS' }); continue; }
  fs.writeFileSync(TARGET, text, 'utf8');
  const hMut = crypto.createHash('sha256').update(text).digest('hex');
  const suite = runSuite();
  let obs, obsErr = null;
  try { obs = runObs(); } catch (e) { obsErr = String(e && e.message).slice(0, 160); }
  const killed = suite.fail > 0;
  const diffs = [];
  if (obs) for (const [l, v] of obs) if (BASE_OBS.get(l) !== v) diffs.push(l + ': ' + BASE_OBS.get(l) + '→' + v);
  console.log('\n=== ' + name + ' === mut=' + hMut.slice(0, 12) + ' suite=' + suite.pass + '/' + (suite.pass + suite.fail) + ' -> ' + (killed ? 'KILLED' : 'SURVIVED'));
  if (obsErr) console.log('   OBS-ERR: ' + obsErr);
  console.log(diffs.length ? diffs.map((d) => '   OBS-DIFF ' + d).join('\n') : '   (定向向量无差异)');
  if (killed) {
    const lines = suite.raw.split('\n').filter((l) => /^not ok /.test(l)).slice(0, 6);
    console.log(lines.map((l) => '   FAILED-TEST ' + l.replace(/^not ok \d+ - /, '')).join('\n'));
  }
  results.push({ name, mutHash: hMut.slice(0, 12), suite: suite.pass + '/' + (suite.pass + suite.fail), killed, obsDiff: diffs.length, diffs: diffs.slice(0, 4) });
  restore();
}
console.log('\n===== MUTATION SUMMARY (baseline suite on same files: see below) =====');
const baseSuite = runSuite();
console.log('baseline suite (unmutated) = ' + baseSuite.pass + '/' + (baseSuite.pass + baseSuite.fail) + ' fail=' + baseSuite.fail);
for (const r of results) console.log(JSON.stringify(r));
console.log('final restore sha256=' + crypto.createHash('sha256').update(fs.readFileSync(TARGET)).digest('hex') + ' baseline=' + H0 + ' match=' + (crypto.createHash('sha256').update(fs.readFileSync(TARGET)).digest('hex') === H0));
