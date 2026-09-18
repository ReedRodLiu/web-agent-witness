/* R8: reviewer-designed mutations (new mechanisms, distinct from the repo's 32) + fix-direction
   probes proving the regression suite is blind to the round-6 leaks.
   All injections target the SANDBOX compiled dist/ and are byte-level restored. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const L = require('./lib.js');

const SB = 'D:/development/dynkey-review6';
const TARGET = path.join(SB, 'dist/src/organize/redaction.js');
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const ORIG = fs.readFileSync(TARGET);
const ORIG_SHA = sha(ORIG);

const NAME = 'rev6-mutations';

/** run the repo suite (dist) and return {tests, pass, fail, firstFails[]} */
function runTests() {
  let out = '';
  try {
    out = execFileSync(process.execPath, ['--test', 'dist/tests/*.test.js'], { cwd: SB, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    out = String(e.stdout || '') + String(e.stderr || '');
  }
  // node --test does not expand globs; use the resolved list instead
  const m = out.match(/ℹ tests (\d+)[\s\S]*?ℹ pass (\d+)[\s\S]*?ℹ fail (\d+)/);
  const fails = [...out.matchAll(/^✖ (.+)$/gm)].map((x) => x[1].trim());
  return { tests: m ? +m[1] : -1, pass: m ? +m[2] : -1, fail: m ? +m[3] : -1, fails: fails.slice(0, 8), raw: out };
}

function runTestsGlobExpanded() {
  const files = fs.readdirSync(path.join(SB, 'dist/tests')).filter((f) => f.endsWith('.test.js')).map((f) => 'dist/tests/' + f);
  let out = '';
  try {
    out = execFileSync(process.execPath, ['--test', ...files], { cwd: SB, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
  } catch (e) {
    out = String(e.stdout || '') + String(e.stderr || '');
  }
  const m = out.match(/ℹ tests (\d+)[\s\S]*?ℹ pass (\d+)[\s\S]*?ℹ fail (\d+)/);
  const fails = [...out.matchAll(/^✖ (.+)$/gm)].map((x) => x[1].trim());
  return { tests: m ? +m[1] : -1, pass: m ? +m[2] : -1, fail: m ? +m[3] : -1, fails: fails.slice(0, 8), raw: out };
}

const MUT = [
  // ---- A. reviewer-designed defect injections (new mechanisms) ----
  { id: 'r6_1_inline_key_rename_drop_quote_prefix', kind: 'defect',
    desc: 'inline key-rename rule prefix `(^|[{,]\\s*)` → `(^|\\s)` (broaden last-resort key rename)',
    from: `out = out.replace(/(^|[{,]\\s*)([A-Za-z_][A-Za-z0-9_]{0,120})\\s*:/g, (m, pre, k) => {`,
    to: `out = out.replace(/(^|\\s)([A-Za-z_][A-Za-z0-9_]{0,120})\\s*:/g, (m, pre, k) => {` },
  { id: 'r6_2_field_key_rename_drop_prefix', kind: 'defect',
    desc: 'field-key rename rule prefix `([{,])` → `(^|\\s)` (over-redaction direction)',
    from: `out = out.replace(/([{,]\\s*)([^"'\\s,{}:]{6,200})\\s*:/g, (m, pre, k) => {`,
    to: `out = out.replace(/(^|\\s)([^"'\\s,{}:]{6,200})\\s*:/g, (m, pre, k) => {` },
  { id: 'r6_3_name_value_uses_keyname_not_valueform', kind: 'defect',
    desc: 'redactNameValue: replace value-form-first with keyNameRule-first (phone name → proxy instead of mask)',
    from: `    const after = applyValueRules(v, medium, where, evidence);
        if (after !== before)
            return after;`,
    to: `    if (false) { const after2 = applyValueRules(v, medium, where, evidence); if (after2 !== before) return after2; }` },
  { id: 'r6_4_header_scope_off_for_json_docs', kind: 'defect',
    desc: 'headerKeys: stop flagging `headers` containers (header name layer disabled)',
    from: `const childHeaderScope = headerKeys && k === 'headers' && v != null && typeof v === 'object' && !Array.isArray(v);`,
    to: `const childHeaderScope = headerKeys && k === 'headers__DISABLED' && v != null && typeof v === 'object' && !Array.isArray(v);` },
  { id: 'r6_5_querykeys_branch_off', kind: 'defect',
    desc: 'disable the queryKeys[] derived-view branch',
    from: `if (k === 'queryKeys' && Array.isArray(v)) {`,
    to: `if (k === 'queryKeys' && Array.isArray(v) && false) {` },
  { id: 'r6_6_opaque_threshold_13', kind: 'defect',
    desc: 'isOpaqueKey threshold 12 → 13 (silent narrowing; over/under-redaction guard question)',
    from: `return k.length >= 12 && /[A-Za-z]/.test(k)`,
    to: `return k.length >= 13 && /[A-Za-z]/.test(k)` },
  { id: 'r6_7_scope_inherit_text_path_off', kind: 'defect',
    desc: 'jsonKey credential-scope inheritance disabled in the deep/key path',
    from: `const childScope = scopeRule !== null && scopeRule !== void 0 ? scopeRule : (_a = matchKeyRule(origKey, medium, ['jsonKey'])) === null || _a === void 0 ? void 0 : _a.rule.id;`,
    to: `const childScope = scopeRule;` },

  // ---- B. fix-direction probes for the round-6 leaks (no test should notice) ----
  { id: 'r6_F1_fix_jsonpointer_multiseg', kind: 'fix',
    desc: 'FIX for BLOCK-1 (JSON Pointer multi-segment): split the pointer body and judge each segment',
    from: `out = out.replace(/(#\\/)([A-Za-z0-9_.~/-]{5,200})/g, (m, pre, k) => {
            const r = genericNameTokenRule(k, medium);
            return r ? pre + renameKeyAt(k, medium, where, r, evidence) : m;
        });`,
    to: `out = out.replace(/(#\\/)([A-Za-z0-9_.~/-]{5,200})/g, (m, pre, k) => {
            for (const seg of String(k).split('/')) {
                const r0 = genericNameTokenRule(seg, medium);
                if (r0) return pre + renameKeyAt(seg, medium, where, r0, evidence) + String(k).slice(seg.length);
            }
            const r = genericNameTokenRule(k, medium);
            return r ? pre + renameKeyAt(k, medium, where, r, evidence) : m;
        });` },
  { id: 'r6_F2_fix_toml_quoted_and_ini_section', kind: 'fix',
    desc: 'FIX for BLOCK-2 (TOML quoted key / INI section header)',
    from: `out = out.replace(/(^|\\n)([ \\t-]*)([A-Za-z0-9_"'$][^\\s:=\\n]{5,200})(\\s*[:=])/g, (m, pre, indent, k, sep) => {`,
    to: `out = out.replace(/"([^"\\n]{5,200})"(\\s*=)/g, (m, k, sep) => {
            const r = genericNameTokenRule(String(k), medium);
            return r ? '"' + renameKeyAt(String(k), medium, where, r, evidence) + '"' + sep : m;
        });
        out = out.replace(/(^|\\n)\\[([A-Za-z0-9_.$-]{5,200})\\]/g, (m, pre, k) => {
            const r = genericNameTokenRule(String(k), medium);
            return r ? pre + '[' + renameKeyAt(String(k), medium, where, r, evidence) + ']' : m;
        });
        out = out.replace(/(^|\\n)([ \\t-]*)([A-Za-z0-9_"'$][^\\s:=\\n]{5,200})(\\s*[:=])/g, (m, pre, indent, k, sep) => {` },
  { id: 'r6_F3_fix_nested_url_double_encoded', kind: 'fix',
    desc: 'FIX for BLOCK-4 (doubly-encoded nested URL inner param name)',
    from: `const nestedValue = (rawVal) => {
            const dec = decodeSafe(rawVal);
            if (!/^(?:https?|wss?):\\/\\//i.test(dec))
                return rawVal;`,
    to: `const nestedValue = (rawVal) => {
            let dec = decodeSafe(rawVal);
            if (!/^(?:https?|wss?):\\/\\//i.test(dec)) {
                const dec2 = decodeSafe(dec);
                if (/^(?:https?|wss?):\\/\\//i.test(dec2)) { const inner2 = redactUrlString(dec2, where, evidence); return inner2 !== dec2 ? encodeURIComponent(encodeURIComponent(inner2)) : rawVal; }
                return rawVal;
            }` },
  { id: 'r6_F4_fix_multipart_name_star', kind: 'fix',
    desc: 'FIX for BLOCK-3 (RFC2231 name*= param name)',
    from: `out = out.replace(/\\b(name|filename|filename\\*|boundary|Content-ID|Content-Type|Content-Disposition)\\s*=\\s*([^\\s;,"]{6,200})/gi, (m, attr, val) => {`,
    to: `out = out.replace(/\\b(name|filename|filename\\*|name\\*|boundary|Content-ID|Content-Type|Content-Disposition)\\s*=\\s*([^\\s;,"]{6,200})/gi, (m, attr, val) => {` },
];

function inject(m) {
  const src = fs.readFileSync(TARGET, 'utf8');
  if (!src.includes(m.from)) return { ok: false, why: 'anchor not found' };
  const next = src.replace(m.from, m.to);
  if (next === src) return { ok: false, why: 'no change' };
  fs.writeFileSync(TARGET, next, 'utf8');
  return { ok: true };
}

function restore() {
  fs.writeFileSync(TARGET, ORIG);
  const now = sha(fs.readFileSync(TARGET));
  return now === ORIG_SHA;
}

const mode = process.argv[2] || 'all';
if (mode === 'verify') {
  console.log('target =', TARGET);
  console.log('sha256 =', ORIG_SHA);
  console.log('self-restore check:', restore());
  process.exit(0);
}

console.log('baseline (unmutated dist):', JSON.stringify(runTestsGlobExpanded()));
const results = [];
for (const m of MUT) {
  const inj = inject(m);
  if (!inj.ok) { console.log('SKIP  ' + m.id + ' (' + inj.why + ')'); results.push({ id: m.id, status: 'SKIP', why: inj.why }); continue; }
  const r = runTestsGlobExpanded();
  const restored = restore();
  const status = m.kind === 'defect' ? (r.fail > 0 ? 'KILLED' : 'SURVIVED') : (r.fail > 0 ? 'SUITE-NOTICES' : 'SUITE-BLIND');
  console.log(status.padEnd(14) + m.id + '  tests=' + r.tests + ' fail=' + r.fail + '  restore=' + restored);
  if (r.fail > 0) console.log('     first fails: ' + r.fails.join(' | '));
  console.log('     ' + m.desc);
  results.push({ id: m.id, kind: m.kind, status, tests: r.tests, fail: r.fail, fails: r.fails, restored, desc: m.desc });
}
console.log('\nfinal restore check:', restore(), 'sha=', sha(fs.readFileSync(TARGET)));
fs.writeFileSync(path.join(__dirname, 'mutations.json'), JSON.stringify(results, null, 1));
const killed = results.filter((r) => r.status === 'KILLED').length;
const surv = results.filter((r) => r.status === 'SURVIVED').length;
const blind = results.filter((r) => r.status === 'SUITE-BLIND').length;
console.log('defect mutations: KILLED=' + killed + ' SURVIVED=' + surv + ' ; fix-direction: SUITE-BLIND=' + blind);
