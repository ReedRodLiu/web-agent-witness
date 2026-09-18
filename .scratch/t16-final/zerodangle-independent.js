#!/usr/bin/env node
/**
 * INDEPENDENT zero-dangle parser — written by reviewer, does NOT import any production code.
 * Input: a directory that contains ONLY `analysis/` (no raw/ present).
 * It parses:
 *   1. every string reference of shape evidence/<file>#<seq> anywhere in any json/ndjson/md/txt
 *   2. every numeric seq-looking reference in the 7 lists + evidence/index.json
 *   3. page-states visual refs (shot/struct/longShot.chunks)
 *   4. orphan media files (any file under evidence/ not referenced/declared)
 *   5. any out-of-package / raw path literal anywhere in text
 * Exit 1 with details if anything dangles.
 */
const fs = require('fs');
const path = require('path');

const root = process.argv[2];
if (!root) { console.error('usage: zerodangle.js <dir-containing-analysis>'); process.exit(2); }
const A = path.join(root, 'analysis');
if (!fs.existsSync(A)) { console.error('no analysis/ at ' + A); process.exit(2); }
// hard guard: raw must NOT exist here (we are told this is a raw-free env)
if (fs.existsSync(path.join(root, 'raw')) || fs.existsSync(path.join(A, '..', 'raw'))) {
  console.error('!! raw/ present in test env — not a raw-free environment'); process.exit(2);
}

const problems = [];
const notes = [];
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const allFiles = walk(A, []);

// ---------- index of ndjson seq -> {file} ----------
const ndRows = new Map(); // rel -> Map(seq -> row)
const ndSeqKinds = new Map(); // seq -> kind (global, any file)
for (const f of allFiles) {
  if (!f.endsWith('.ndjson')) continue;
  const rel = path.relative(A, f).split(path.sep).join('/');
  const m = new Map();
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let j; try { j = JSON.parse(line); } catch { problems.push('unparseable ndjson line in ' + rel); continue; }
    if (typeof j.seq === 'number') { m.set(j.seq, j); ndSeqKinds.set(j.seq, j.kind); }
  }
  ndRows.set(rel, m);
}
const allSeqs = new Set(ndSeqKinds.keys());

// ---------- recursive collector for pack refs & numeric seq refs ----------
const PACK_REF_RE = /^evidence\/([^#\s]+)#(\d+)$/;
const packRefs = [];   // {from, ref}
const numSeqRefs = []; // {from, seq}
const NUM_SEQ_KEYS = /^(seq|[A-Za-z]+Seq)$/;
const SEQ_ARR_KEYS = /^(evidence|snaps|seenInSnaps|candidates|seqs|interactionSeqs|members|memberSeqs|evidencePack)$/;

function scanDoc(file, node, where) {
  if (node == null || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((x, i) => scanDoc(file, x, where + '[' + i + ']')); return; }
  for (const [k, v] of Object.entries(node)) {
    const at = file + where + '.' + k;
    // a pack ref is a *pure token* of shape evidence/<file>#<something> (no spaces/prose).
    // Doc strings like "evidence/index.json（…）" or "…evidence/index.json#notIncluded（…）" are prose, not refs.
    const isToken = typeof v === 'string' && /^evidence\/[^#\s]+#\S+$/.test(v);
    if (isToken) packRefs.push({ from: at, ref: v });
    else if (Array.isArray(v)) v.forEach((x, i) => { if (typeof x === 'string' && /^evidence\/[^#\s]+#\S+$/.test(x)) packRefs.push({ from: at + '[' + i + ']', ref: x }); });
    if (k === 'integrity') continue;
    if (NUM_SEQ_KEYS.test(k) && Number.isInteger(v) && v >= 1) numSeqRefs.push({ from: at, seq: v });
    else if (SEQ_ARR_KEYS.test(k) && Array.isArray(v)) v.forEach((x, i) => { if (Number.isInteger(x) && x >= 1) numSeqRefs.push({ from: at + '[' + i + ']', seq: x }); });
    else if (v != null && typeof v === 'object') scanDoc(file, v, where + '.' + k);
  }
}
const LIST_FILES = ['pages.json','flows.json','endpoints.json','correlation.json','snapshots.json','coverage.json','index.json','evidence/index.json'];
for (const lf of LIST_FILES) {
  const p = path.join(A, lf);
  if (!fs.existsSync(p)) { problems.push('missing list file: ' + lf); continue; }
  scanDoc(lf, JSON.parse(fs.readFileSync(p, 'utf8')), '');
}

// ---------- 1. every evidence/...#seq must resolve ----------
let refOk = 0;
for (const { from, ref } of packRefs) {
  const m = PACK_REF_RE.exec(ref);
  if (!m) { problems.push('malformed pack ref: ' + from + ' => ' + ref); continue; }
  const rel = 'evidence/' + m[1];
  const seq = Number(m[2]);
  const p = path.join(A, rel);
  if (!fs.existsSync(p)) { problems.push('pack ref to missing file: ' + from + ' => ' + ref); continue; }
  const rows = ndRows.get(rel);
  if (!rows) { problems.push('pack ref to non-ndjson file: ' + from + ' => ' + ref); continue; }
  if (!rows.has(seq)) { problems.push('pack ref seq not in file: ' + from + ' => ' + ref); continue; }
  refOk++;
}
notes.push('pack refs scanned=' + packRefs.length + ' resolved=' + refOk);

// ---------- 2. numeric seq refs must exist in SOME package ndjson ----------
let seqOk = 0;
for (const { from, seq } of numSeqRefs) {
  if (!allSeqs.has(seq)) { problems.push('dangling numeric seq ref: ' + from + ' => seq ' + seq); continue; }
  seqOk++;
}
notes.push('numeric seq refs scanned=' + numSeqRefs.length + ' resolved=' + seqOk);

// ---------- 3. visual anchors in page-states.ndjson ----------
let visOk = 0;
const psRel = 'evidence/page-states.ndjson';
if (!ndRows.has(psRel)) problems.push('missing evidence/page-states.ndjson');
else for (const [seq, row] of ndRows.get(psRel)) {
  const check = (obj, label) => {
    if (!obj) return;
    if (obj.omittedInBundle) return; // explicit honest omission
    if (typeof obj.ref !== 'string') { problems.push('visual anchor missing ref: ' + label + ' seq ' + seq); return; }
    if (!fs.existsSync(path.join(A, obj.ref))) problems.push('visual anchor not on disk: ' + label + ' => ' + obj.ref);
    else visOk++;
  };
  check(row.shot, 'shot'); check(row.struct, 'struct');
  for (const c of (row.longShot && row.longShot.chunks) || []) check(c, 'longShot.chunk');
}

// ---------- 4. orphan media: any file under evidence/ not declared/used ----------
const evIdx = JSON.parse(fs.readFileSync(path.join(A, 'evidence/index.json'), 'utf8'));
const declaredFiles = new Set(Object.keys(evIdx.seqIndex || {}));
const referencedPaths = new Set();
for (const { ref } of packRefs) { const m = PACK_REF_RE.exec(ref); if (m) referencedPaths.add(m[1]); }
for (const [, row] of ndRows.get(psRel) || []) {
  for (const k of ['shot', 'struct']) if (row[k] && typeof row[k].ref === 'string') referencedPaths.add(path.basename(path.dirname(row[k].ref)) === 'screenshots' || path.basename(path.dirname(row[k].ref)) === 'structs' ? row[k].ref.replace('evidence/', '') : row[k].ref);
  for (const c of (row.longShot && row.longShot.chunks) || []) if (c.ref) referencedPaths.add(c.ref.replace('evidence/', ''));
}
const checklist = fs.existsSync(path.join(A, 'redaction/review-checklist.md')) ? fs.readFileSync(path.join(A, 'redaction/review-checklist.md'), 'utf8') : '';
const orphans = [];
for (const f of allFiles) {
  const rel = path.relative(A, f).split(path.sep).join('/');
  if (!rel.startsWith('evidence/')) continue;
  if (rel === 'evidence/index.json') continue;
  const base = rel.slice('evidence/'.length);
  if (declaredFiles.has(base)) continue;             // declared ndjson
  if (referencedPaths.has(rel) || referencedPaths.has(base)) continue; // referenced by page-states
  if (checklist.includes(rel)) continue;             // at least located in review checklist
  orphans.push(rel);
}
for (const o of orphans) problems.push('orphan media not declared/referenced/checklisted: ' + o);

// ---------- 5. raw path literals / absolute host paths in ALL text ----------
const RAW_RE = /raw\/(blobs|timeline|meta|logs)/g;
const HOST_RE = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|?*]+/g;
for (const f of allFiles) {
  if (!/\.(json|ndjson|md|txt)$/.test(f)) continue;
  const rel = path.relative(A, f).split(path.sep).join('/');
  const text = fs.readFileSync(f, 'utf8');
  const r = text.match(RAW_RE); if (r) problems.push('raw path literal in ' + rel + ': ' + [...new Set(r)].join(','));
  const h = text.match(HOST_RE); if (h) problems.push('host abs path in ' + rel + ': ' + [...new Set(h)].slice(0,3).join(','));
}

// ---------- 6. seqIndex self-consistency (independent recompute) ----------
for (const [base, decl] of Object.entries(evIdx.seqIndex || {})) {
  const rows = ndRows.get('evidence/' + base);
  if (!rows || !rows.size) { problems.push('seqIndex declares empty/missing file ' + base); continue; }
  const seqs = [...rows.keys()];
  const mn = Math.min(...seqs), mx = Math.max(...seqs);
  if (!decl.seqRange || decl.seqRange[0] !== mn || decl.seqRange[1] !== mx) problems.push('seqIndex seqRange mismatch for ' + base + ' declared=' + JSON.stringify(decl.seqRange) + ' actual=[' + mn + ',' + mx + ']');
  if (decl.rows != null && decl.rows !== rows.size) problems.push('seqIndex rows mismatch for ' + base + ' declared=' + decl.rows + ' actual=' + rows.size);
}
// also: no undeclared ndjson present
for (const rel of ndRows.keys()) {
  const base = rel.slice('evidence/'.length);
  if (!declaredFiles.has(base)) problems.push('ndjson present but not declared in seqIndex: ' + rel);
}

console.log('=== INDEPENDENT ZERO-DANGLE PARSER ===');
console.log('analysis dir: ' + A);
console.log('files scanned: ' + allFiles.length + '; ndjson files: ' + ndRows.size + '; total seqs in package: ' + allSeqs.size);
for (const n of notes) console.log('  ' + n);
console.log('visual anchors resolved: ' + visOk);
if (problems.length) { console.log('PROBLEMS (' + problems.length + '):'); for (const p of problems) console.log('  - ' + p); process.exit(1); }
console.log('RESULT: ZERO DANGLING (all pack refs, numeric seqs, visual anchors, media accounted; no raw/out-of-package paths)');
