/*
 * 存活变异的行为可达性判定：对每个 SURVIVED/等价变异，注入沙箱 dist 后跑**本轮自写探针向量**，
 * 看其是否真的改变了可观测行为（若改变→回归套件盲区；若不变→等价变异）。
 * 用法：REV8_SB=<sb> node probe-survivors.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const SB = process.env.REV8_SB || 'D:/development/dynkey-review8';
const RED = path.join(SB, 'dist/src/organize/redaction.js');
const RULES = path.join(SB, 'config/default-rules.json');

const MUTS = {
  m4_no_quoted_key_rename: { file: RED, patch: (s) => s.replace('out = out.replace(/"((?:[^"\\\\]|\\\\.){1,120})"\\s*:/g, (m, k) => {', 'out = out.replace(/(?!x)x/g, (m, k) => {') },
  m6_no_barekey: { file: RULES, patch: (s) => s.replace('"pattern": "^(key)$|x-?api-?key|', '"pattern": "x-?api-?key|') },
  n3_no_text_key_rename: { file: RED, patch: (s) => s.replaceAll('const rule = textDynamicKeyRule(String(k), medium);', 'const rule = null;') },
  t3_percent_guard_off: { file: RED, patch: (s) => s.replace("if (m.startsWith('%'))\n                return m;", 'if (false)\n                return m;') },
  m3_no_singlequote: { file: RED, patch: (s) => s.replace("if (text.includes(\"'\")) {", 'if (false) {') },
  q4_inline_extra_off: { file: RED, patch: (s) => s.replace('out = out.replace(/\\[\\s*\'([^\']{1,200})\'\\s*\\]/g,', 'out = out.replace(/\\[\\s*\'(x{0})\'\\s*\\]/g,') },
};
// 行为探针：每个向量 [name, script]（脚本内用 require('./lib.js')）
const PROBE = path.join(__dirname, 'probe-vectors.js');

function sha(f) { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 12); }
function runProbe() {
  return execFileSync(process.execPath, [PROBE], { env: { ...process.env, REV8_SB: SB }, encoding: 'utf8' });
}
const base = runProbe();
console.log('baseline probe:\n' + base);
for (const [name, mut] of Object.entries(MUTS)) {
  const orig = fs.readFileSync(mut.file, 'utf8');
  const h0 = sha(mut.file);
  const next = mut.patch(orig);
  if (next === orig) { console.log(`[${name}] NO-OP`); continue; }
  fs.writeFileSync(mut.file, next);
  let out = '';
  try { out = runProbe(); } finally {
    fs.writeFileSync(mut.file, orig);
    if (sha(mut.file) !== h0) { console.log(`[${name}] RESTORE FAILED`); process.exit(4); }
  }
  const changed = out !== base;
  console.log(`[${name}] probe changed = ${changed}  restore=${h0}`);
  if (changed) {
    const a = base.split('\n'), b = out.split('\n');
    for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) console.log('   - ' + a[i] + '\n   + ' + b[i]);
  }
}
