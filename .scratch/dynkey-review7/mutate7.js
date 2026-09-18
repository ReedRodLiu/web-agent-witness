/**
 * rev7 R8 — negative proof.
 * (a) repo mutation script (.scratch/dynkey/mutate2.js, 35 groups) re-run redirected into THIS sandbox.
 * (b) 6 reviewer-designed novel mutations targeting scrubOpaqueTokens surface & predicate.
 * Byte-level restore enforced throughout.
 * Usage: REV7_SB=<sandbox> node mutate7.js [repo|mine|<name>|verify]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const L = require('./lib.js');

const RED = path.join(L.DIST, 'src/organize/redaction.js');
const EVI = path.join(L.DIST, 'src/organize/evidence.js');
const RULES = path.join(L.SB, 'config/default-rules.json');
const TESTS = [path.join(L.DIST, 'tests/redaction-dynamic-key.test.js')];
const HASH = (b) => crypto.createHash('sha256').update(b).digest('hex');

const MINE = {
  // ---- surface / recursion of the new fallback ----
  y1_scrub_surface_netbody_off: {
    file: RED,
    what: 'surface: drop the netBody text surface, keep only PATH_LIKE_KEYS (i.e. claim over-broad surface)',
    patch: (s) => s.replace("const scrubOn = medium === 'netBody' || PATH_LIKE_KEYS.has(key);", "const scrubOn = PATH_LIKE_KEYS.has(key);"),
    expect: 'kills the guards that rely on the netBody surface (percent/INI/pointer etc. — if the suite has any)',
  },
  y2_scrub_min_len_20: {
    file: RED,
    what: 'predicate: raise the candidate quantifier 12 -> 20 (silent narrowing of the fallback)',
    patch: (s) => s.replace("if (!/[A-Za-z0-9_]{12,}/.test(text))", 'if (!/[A-Za-z0-9_]{20,}/.test(text))').replace("return text.replace(/[A-Za-z0-9_]{12,}/g,", 'return text.replace(/[A-Za-z0-9_]{20,}/g,'),
    expect: 'kills 12..19-char secrets (e.g. the 12-char TEST secrets in the suite)',
  },
  y3_scrub_requires_underscore: {
    file: RED,
    what: 'predicate: invert the underscore branch (only all-lower+underscore secrets scrubbed)',
    patch: (s) => s.replace('return !tok.includes(\'_\');', 'return false;').replace('if (/[A-Z]/.test(tok) && /[a-z]/.test(tok))\n            return true;', 'if (/[A-Z]/.test(tok) && /[a-z]/.test(tok))\n            return false;'),
    expect: 'kills every fallback vector (mixed-case tokens no longer scrubbed)',
  },
  y4_hex_guard_off: {
    file: RED,
    what: 'guard: remove the hex-digest guard (wrong direction – archive self-check values get rewritten)',
    patch: (s) => s.replace('if (HEX_DIGEST_RE.test(text.trim()))\n            return text;', 'if (false)\n            return text;'),
    expect: 'should kill the over-redaction guard lock (if the suite locks sha256-like digests)',
  },
  y5_pct_guard_scoped: {
    file: RED,
    what: 'guard: replace the whole-string percent bail-out with a token-level one (the FIX direction for the round-7 finding)',
    patch: (s) => s.replace('if (/%[0-9A-Fa-f]{2}/.test(text))\n            return text;', 'if (false)\n            return text;').replace('return text.replace(/[A-Za-z0-9_]{12,}/g, (tok) => (isPathSecretToken(tok) ? (() => {', "return text.replace(/[A-Za-z0-9_]{12,}/g, (tok) => (!/%[0-9A-Fa-f]{2}/.test(tok) && isPathSecretToken(tok) ? (() => {"),
    expect: 'SUITE-BLIND expected: the fix direction has no regression input (proves the suite cannot observe it)',
  },
  y6_scrub_off_for_verbs: {
    file: RED,
    what: 'predicate: treat tokens ending in a lowercase verb-ish suffix as non-secret (a plausible future “guard”)',
    patch: (s) => s.replace('const isPathSecretToken = (tok) => {', "const isPathSecretToken = (tok) => { if (/[a-z]{4}$/.test(tok)) return false;"),
    expect: 'kills fallback vectors with lowercase tail',
  },
};

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: L.SB, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: Object.assign({}, process.env, { AC_REDACTION_OVERRIDES_JSON: '' }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
  const failures = [...new Set(out.split('\n').filter((l) => /AssertionError|Error:/.test(l)).map((l) => l.trim().slice(0, 160)))];
  const notOk = [...new Set(out.split('\n').filter((l) => /^not ok /.test(l.trim())).map((l) => l.trim().slice(0, 120)))];
  return { pass: m ? Number(m[1]) : -1, fail: m ? Number(m[2]) : -1, failures, notOk, exit: r.status, raw: out };
}

function applyAndTest(name, spec) {
  const orig = fs.readFileSync(spec.file);
  const h = HASH(orig);
  const patched = spec.patch(orig.toString());
  if (patched === orig.toString()) return { name, verdict: 'ANCHOR-MISS', pass: -1, fail: -1, failures: [] };
  fs.writeFileSync(spec.file, patched);
  for (const k of Object.keys(require.cache)) if (k.includes('dynkey-review7') || k.includes(L.SB.replace(/\\/g, '/'))) delete require.cache[k];
  const before = runTests();
  fs.writeFileSync(spec.file, orig);
  const after = HASH(fs.readFileSync(spec.file));
  const restored = after === h;
  return { name, verdict: before.fail > 0 ? 'KILLED' : 'SURVIVED', pass: before.pass, fail: before.fail, failures: before.failures, restored };
}

const arg = process.argv[2] || 'mine';
if (arg === 'verify') {
  const r = runTests();
  console.log('baseline: pass=' + r.pass + ' fail=' + r.fail + ' exit=' + r.exit);
} else if (arg === 'mine') {
  const base = runTests();
  console.log('baseline: pass=' + base.pass + ' fail=' + base.fail + ' exit=' + base.exit);
  const results = [];
  for (const [name, spec] of Object.entries(MINE)) {
    const r = applyAndTest(name, spec);
    results.push(r);
    console.log(`\n### ${name} -> ${r.verdict} (pass=${r.pass} fail=${r.fail}) restore=${r.restored}`);
    console.log('    what: ' + spec.what);
    console.log('    expect: ' + spec.expect);
    for (const f of r.failures.slice(0, 6)) console.log('    fail: ' + f);
  }
  fs.writeFileSync(path.join(__dirname, 'mutate7-mine.out.txt'), JSON.stringify(results, null, 1), 'utf8');
  console.log('\nrestore all: ' + results.every((r) => r.restored));
} else if (arg === 'repo') {
  // (a) repo script re-run against THIS sandbox: copy it and redirect ROOT
  const src = 'D:/development/网页采集/.scratch/dynkey/mutate2.js';
  const txt = fs.readFileSync(src, 'utf8').replace("const ROOT = 'D:/development/网页采集';", "const ROOT = '" + L.SB + "';");
  const dst = path.join(__dirname, 'mutate2-rev7.js');
  fs.writeFileSync(dst, txt, 'utf8');
  const r = spawnSync(process.execPath, [dst, 'verify'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  console.log('repo mutation verify: ' + ((r.stdout || '') + (r.stderr || '')).trim());
  const r2 = spawnSync(process.execPath, [dst, 'all'], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
  const out = (r2.stdout || '') + (r2.stderr || '');
  console.log(out);
  fs.writeFileSync(path.join(__dirname, 'mutate7-repo.out.txt'), out, 'utf8');
} else {
  const spec = MINE[arg];
  if (!spec) { console.log('unknown: ' + arg); process.exit(2); }
  console.log(JSON.stringify(applyAndTest(arg, spec), null, 1));
}
