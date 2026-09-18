/**
 * probe-causal.js — 第九轮：残余面因果归属（临时注入 → 观测 → 复原）。
 * 用法：REV9_SB=D:/development/dynkey-review9-mut node probe-causal.js <id>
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
const id = process.argv[2] || 'all';

const PROBES = {
  c1_opaque_allow_space_and_nodigit: [[
    `return k.length >= 12 && /[A-Za-z]/.test(k) && /\\d/.test(k) && !/[\\s\\u4e00-\\u9fff]/.test(k);`,
    `return k.length >= 12 && /[A-Za-z]/.test(k) && !/[\\u4e00-\\u9fff]/.test(k);`,
  ]],
  c2_plus_equals_in_class: [[`[A-Za-z0-9_.+-]{8,}`, `[A-Za-z0-9_.+=/+-]{8,}`]],
  c3_pathlike_broad_suffix: [[`/(?:^|_)?(?:path|normpath|paths|selector|pointers?|ref|refs|href|route|url)$/i`, `/(?:^|_)?(?:path\\w*|selector\\w*|pointer\\w*|ref\\w*|href\\w*|route\\w*|url\\w*|locator\\w*|xpath\\w*)$/i`]],
  c4_digest_exclusion_off: [[`if (isArchiveDigestField(key, valued))\n                return valued;`, `if (false)\n                return valued;`]],
  c5_pathlike_before_digest: [[
    `if (isArchiveDigestField(key, valued))\n                return valued;`,
    `if (isArchiveDigestField(key, valued) && !PATH_LIKE_KEY_RE.test(key))\n                return valued;`,
  ]],
};

const results = {};
for (const [k, edits] of Object.entries(PROBES)) {
  if (id !== 'all' && id !== k) continue;
  let text = ORIG;
  for (const [from, to] of edits) {
    if (!text.includes(from)) { results[k] = 'ANCHOR-MISS'; text = null; break; }
    text = text.split(from).join(to);
  }
  if (!text) continue;
  fs.writeFileSync(TARGET, text, 'utf8');
  const r = cp.execFileSync(process.execPath, [path.join(__dirname, 'probe-mut-obs.js')], { env: Object.assign({}, process.env, { REV9_SB: SB }), encoding: 'utf8' });
  results[k] = { out: r };
  fs.writeFileSync(TARGET, ORIG, 'utf8');
}
const base = cp.execFileSync(process.execPath, [path.join(__dirname, 'probe-mut-obs.js')], { env: Object.assign({}, process.env, { REV9_SB: SB }), encoding: 'utf8' });
const bm = new Map(base.split('\n').filter((l) => l.includes('\t')).map((l) => l.split('\t')));
for (const [k, v] of Object.entries(results)) {
  console.log('\n### ' + k + '  (sha-restore=' + (crypto.createHash('sha256').update(fs.readFileSync(TARGET)).digest('hex') === H0) + ')');
  if (typeof v === 'string') { console.log('  ' + v); continue; }
  const m = new Map(v.out.split('\n').filter((l) => l.includes('\t')).map((l) => l.split('\t')));
  const diffs = [];
  for (const [l, val] of m) if (bm.get(l) !== val) diffs.push(bm.get(l) + ' → ' + val + '   [' + l + ']');
  console.log(diffs.length ? diffs.map((d) => '  OBS-DIFF ' + d).join('\n') : '  (no diff)');
}
