#!/usr/bin/env node
/** Field-level diff of analysis/ trees produced by engine 38ed555 vs HEAD 30cd06f, same raw. */
const fs = require('fs'), path = require('path');
const A = process.argv[2], B = process.argv[3];

function walk(d, base = d, out = new Map()) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out.set(path.relative(base, p).split(path.sep).join('/'), p);
  }
  return out;
}
/** flatten a JSON doc to leaf pointer -> value (skips nothing; keeps arrays by index) */
function flatten(node, ptr, out) {
  if (node === null || typeof node !== 'object') { out.set(ptr, node); return out; }
  if (Array.isArray(node)) { node.forEach((x, i) => flatten(x, ptr + '/' + i, out)); return out; }
  for (const [k, v] of Object.entries(node)) flatten(v, ptr + '/' + k.replace(/~/g, '~0').replace(/\//g, '~1'), out);
  return out;
}
function loadDoc(p) {
  const text = fs.readFileSync(p, 'utf8');
  if (p.endsWith('.ndjson')) return { rows: text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)) };
  if (/\.(json)$/.test(p)) return JSON.parse(text);
  return null;
}

const fa = walk(A), fb = walk(B);
const onlyA = [...fa.keys()].filter((k) => !fb.has(k));
const onlyB = [...fb.keys()].filter((k) => !fa.has(k));
const both = [...fa.keys()].filter((k) => fb.has(k));

console.log('files only in 38ed555 :', JSON.stringify(onlyA));
console.log('files only in 30cd06f :', JSON.stringify(onlyB));
console.log('files in both         :', both.length);

const IGNORE_KEYS = new Set(['generatedAt', 'rawCompletedAt', 'runId', 'durationMs', 'durationMsTotal']);
const changed = [];
for (const rel of both) {
  const pa = fa.get(rel), pb = fb.get(rel);
  const ba = fs.readFileSync(pa), bb = fs.readFileSync(pb);
  if (ba.equals(bb)) continue;
  const da = loadDoc(pa), db = loadDoc(pb);
  if (da === null || db === null) { changed.push({ rel, kind: 'binary-or-text', note: 'bytes differ (binary/text)' }); continue; }
  const la = flatten(da, '', new Map()), lb = flatten(db, '', new Map());
  const diffs = [];
  const keys = new Set([...la.keys(), ...lb.keys()]);
  for (const k of keys) {
    const va = la.get(k), vb = lb.get(k);
    if (JSON.stringify(va) === JSON.stringify(vb)) continue;
    if (IGNORE_KEYS.has(k.split('/').pop())) { diffs.push({ ptr: k, kind: 'meta-timestamp', a: va, b: vb }); continue; }
    diffs.push({ ptr: k, kind: 'value', a: va, b: vb });
  }
  if (diffs.length) changed.push({ rel, diffs });
  else changed.push({ rel, note: 'bytes differ but all leaf values equal (serialization only)' });
}

console.log('\n=== CHANGED FILES: ' + changed.length + ' ===');
for (const c of changed) {
  if (c.note && !c.diffs) { console.log('\n-- ' + c.rel + ' :: ' + c.note); continue; }
  const real = (c.diffs || []).filter((d) => d.kind === 'value');
  const meta = (c.diffs || []).filter((d) => d.kind !== 'value');
  console.log('\n-- ' + c.rel + ' :: ' + real.length + ' value-diff(s), ' + meta.length + ' meta-timestamp diff(s)');
  for (const d of real.slice(0, 40)) console.log('     ' + d.ptr + '\n        38ed555: ' + JSON.stringify(d.a) + '\n        30cd06f: ' + JSON.stringify(d.b));
  if (real.length > 40) console.log('     ... ' + (real.length - 40) + ' more');
  for (const d of meta.slice(0, 3)) console.log('     (meta) ' + d.ptr + ' ' + JSON.stringify(d.a) + ' -> ' + JSON.stringify(d.b));
}
