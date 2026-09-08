/**
 * deep-diff.js — 实验工具：把两份 JSON 逐字段 diff 出来（用于幂等性根因定位，不靠猜）
 *
 * 用法：node scripts/deep-diff.js <a.json> <b.json>
 * 输出：每一条差异的 JSON Pointer 路径 + 两侧值；无差异则打印 IDENTICAL。
 */
'use strict';
const fs = require('fs');

function walk(a, b, p, out) {
  const ta = typeOf(a), tb = typeOf(b);
  if (ta !== tb) { out.push({ path: p || '/', type: 'type-changed', a: brief(a), b: brief(b) }); return; }
  if (ta === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of [...keys].sort()) {
      if (!(k in a)) { out.push({ path: p + '/' + k, type: 'added-in-b', a: undefined, b: brief(b[k]) }); continue; }
      if (!(k in b)) { out.push({ path: p + '/' + k, type: 'missing-in-b', a: brief(a[k]), b: undefined }); continue; }
      walk(a[k], b[k], p + '/' + k, out);
    }
    return;
  }
  if (ta === 'array') {
    if (a.length !== b.length) out.push({ path: p, type: 'array-length', a: a.length, b: b.length });
    for (let i = 0; i < Math.min(a.length, b.length); i++) walk(a[i], b[i], p + '/' + i, out);
    return;
  }
  if (a !== b) out.push({ path: p || '/', type: 'value-changed', a: brief(a), b: brief(b) });
}

function typeOf(v) {
  if (Array.isArray(v)) return 'array';
  if (v === null) return 'null';
  return typeof v;
}
function brief(v) {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s == null ? String(v) : (s.length > 160 ? s.slice(0, 160) + '…' : s);
}

function diffFiles(fa, fb) {
  const a = JSON.parse(fs.readFileSync(fa, 'utf8'));
  const b = JSON.parse(fs.readFileSync(fb, 'utf8'));
  const out = [];
  walk(a, b, '', out);
  return out;
}

if (require.main === module) {
  const [fa, fb] = process.argv.slice(2);
  if (!fa || !fb) { console.error('用法: node scripts/deep-diff.js <a.json> <b.json>'); process.exit(2); }
  const out = diffFiles(fa, fb);
  console.log('A = ' + fa);
  console.log('B = ' + fb);
  if (!out.length) { console.log('IDENTICAL（逐字段无差异）'); process.exit(0); }
  console.log('差异条数: ' + out.length);
  for (const d of out) {
    console.log('  ' + d.type.padEnd(14) + ' ' + d.path);
    console.log('      A: ' + d.a);
    console.log('      B: ' + d.b);
  }
  process.exit(1);
}

module.exports = { diffFiles };
