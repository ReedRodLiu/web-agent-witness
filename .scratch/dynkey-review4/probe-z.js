/**
 * probe-z.js — 验证三组 SURVIVED 变异是否为「断言强度缺口」而非活体缺陷：
 * 逐个注入变异 → 直接跑对应形态 → 观察是否真泄漏；再复原。
 * 用法：node probe-z.js
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { HEAD } = require('./lib');

const RED = path.join(HEAD, 'dist/src/organize/redaction.js');
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const clear = () => { const n = HEAD.replace(/\\/g, '/'); for (const k of Object.keys(require.cache)) if (k.replace(/\\/g, '/').startsWith(n + '/dist')) delete require.cache[k]; };
function eng() { clear(); const R = require(path.join(HEAD, 'dist/src/organize/redaction.js')); return { R, e: R.createRedactionEngine(R.loadRedactionRules({ env: {} })) }; }

function tryM(patch, fn) {
  const orig = fs.readFileSync(RED, 'utf8');
  const s0 = sha(RED);
  const next = patch(orig);
  if (next === orig) return { noop: true };
  fs.writeFileSync(RED, next);
  try { return { out: fn() }; } finally {
    fs.writeFileSync(RED, orig);
    if (sha(RED) !== s0) throw new Error('restore fail');
  }
}

// z1：凭证作用域内 非纯字母词 + 标量值
{
  const S = 'sess-abc1234';
  const run = () => { const { e } = eng(); const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S]: 'v' } }) } }] }; e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }); return doc.rows[0].payload.text; };
  console.log('z1 baseline: ' + run());
  const m = tryM((s) => s.replace("if (objectValue || !isPureLetterWord(k))\n                return scopeRule;", "if (objectValue)\n                return scopeRule;"), run);
  console.log('z1 mutated : ' + (m.noop ? 'NO-OP' : m.out) + '  → ' + (m.noop ? '' : (String(m.out).includes(S) ? 'LEAK（活体缺陷级）' : 'clean（断言缺口）')));
}
// z2：URL 无 = 整项的百分号编码形态
{
  const S = 'Rk11Zq7xT2mVp';
  const run = () => { const { e } = eng(); const doc = { rows: [{ url: 'https://f.local/api?' + encodeURIComponent('配置[dataset][' + S + ']') }] }; e.redactDoc(doc, 'doc.json'); return doc.rows[0].url; };
  console.log('z2 baseline: ' + run());
  const m = tryM((s) => s.replace("const rk = keyNameRule(decodeSafe(kv), 'netUrl');", "const rk = keyNameRule(kv, 'netUrl');"), run);
  console.log('z2 mutated : ' + (m.noop ? 'NO-OP' : m.out) + '  → ' + (m.noop ? '' : (String(m.out).includes(S) ? 'LEAK（活体缺陷级）' : 'clean（断言缺口）')));
}
// z3：CJK 键 + 数字（非秘密描述键）的误伤面
{
  const CJKKEYS = ['配置缓存2026', '用户列表2026x', '统计面板abc123'];
  const run = () => { const { e } = eng(); const doc = { rows: [{ payload: { text: JSON.stringify({ a: Object.fromEntries(CJKKEYS.map((k) => [k, { v: 1 }])) }) } }] }; e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }); return doc.rows[0].payload.text; };
  console.log('z3 baseline: ' + run());
  const m = tryM((s) => s.replace('!/[\\s\\u4e00-\\u9fff]/.test(k)', '!/\\s/.test(k)'), run);
  console.log('z3 mutated : ' + (m.noop ? 'NO-OP' : m.out));
  console.log('z3 verdict : ' + (m.noop ? '' : (CJKKEYS.some((k) => String(m.out).includes('"' + k + '"')) ? '误伤面出现（过度改写类断言缺口）' : '无差异')));
}
console.log('dist 复原校验: ' + (sha(RED)));
