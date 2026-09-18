/*
 * 存活变异可观测性判定（第八轮自设计组）：对这些变异，用**专为其设计的向量**验证
 * 是否真的改变行为。改变 → 回归套件盲区（NOTE）；不改变 → 等价变异（逻辑冗余）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const SB = process.env.REV8_SB || 'D:/development/dynkey-review8';
const RED = path.join(SB, 'dist/src/organize/redaction.js');
const MUTS = {
  x2_split_no_dash: { patch: (s) => s.replace("const segs = m.split('-').filter((x) => x.length > 0);", 'const segs = [];') },
  x3_uuid_signal_off: { patch: (s) => s.replace("if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tok))\n            return true;", 'if (false)\n            return true;') },
  x5_digest_key_exclusion_off: { patch: (s) => s.replace('if (renameMedium == null && HEX_DIGEST_KEY_RE.test(key))\n                return valued;', 'if (false)\n                return valued;') },
  x9_fallback_no_log: { patch: (s) => s.replace("recordKeyRename(medium, where, 'KEY-OPAQUE', m, evidence);\n            return suppress_1.FP_PREFIX + (0, suppress_1.fingerprint8)(m);", 'return suppress_1.FP_PREFIX + (0, suppress_1.fingerprint8)(m);') },
};
const PROBE = path.join(__dirname, 'probe-vectors2.js');
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 12);
const run = () => execFileSync(process.execPath, [PROBE], { env: { ...process.env, REV8_SB: SB }, encoding: 'utf8' });
const base = run();
console.log('baseline:\n' + base);
for (const [name, m] of Object.entries(MUTS)) {
  const orig = fs.readFileSync(RED, 'utf8');
  const h0 = sha(RED);
  const next = m.patch(orig);
  if (next === orig) { console.log(`[${name}] NO-OP`); continue; }
  fs.writeFileSync(RED, next);
  let out = '';
  try { out = run(); } finally {
    fs.writeFileSync(RED, orig);
    if (sha(RED) !== h0) { console.log(`[${name}] RESTORE FAILED`); process.exit(4); }
  }
  console.log(`[${name}] observable=${out !== base} restore=${h0}`);
  if (out !== base) {
    const a = base.split('\n'), b = out.split('\n');
    for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) console.log('   - ' + a[i] + '\n   + ' + b[i]);
  }
}
