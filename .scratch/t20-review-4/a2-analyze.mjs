// .scratch/t20-review-4/a2-analyze.mjs — 第四轮复审自研只读分析器（不复用 t20-p1/analyze.mjs）
// 用法: node .scratch/t20-review-4/a2-analyze.mjs <runDir>
// 输出: 单行 JSON。语义定义与 P-1 报告一致，但实现独立（用于交叉对照）。
import fs from 'fs';
import path from 'path';

const runDir = process.argv[2];
if (!runDir) { console.error('usage: a2-analyze.mjs <runDir>'); process.exit(2); }

function readNdjson(p) {
  if (!fs.existsSync(p)) return [];
  const out = [];
  for (const l of fs.readFileSync(p, 'utf8').split('\n')) {
    if (!l) continue;
    try { out.push(JSON.parse(l)); } catch { /* 坏行跳过 */ }
  }
  return out;
}

const raw = path.join(runDir, 'raw');
const rows = readNdjson(path.join(raw, 'timeline.ndjson'));
const ledgerPath = path.join(raw, 'meta', 'snapshots.json');
let ledger = null;
try { ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8')); } catch { /* absent */ }

const session = rows.find((r) => r.kind === 'meta.session');
const marks = rows.filter((r) => r.kind === 'snap.mark');
const minTs = rows.length ? Math.min(...rows.map((r) => r.ts)) : 0;

function refsOf(m) {
  const acc = [];
  const push = (v) => { if (typeof v === 'string' && v) acc.push(v); };
  if (m.shot && m.shot.ref) push(m.shot.ref.file);
  if (m.struct && m.struct.ref) push(m.struct.ref.file);
  if (m.struct && m.struct.domRef) push(m.struct.domRef.file);
  if (m.longShot && Array.isArray(m.longShot.chunks)) for (const c of m.longShot.chunks) if (c && c.ref) push(c.ref.file);
  return acc;
}

let dangling = 0;
const danglingDetail = [];
for (const m of marks) {
  for (const rel of refsOf(m)) {
    if (!fs.existsSync(path.join(raw, rel))) { dangling++; danglingDetail.push({ seq: m.seq, why: m.why, file: rel }); }
  }
}

const ls = (d) => (fs.existsSync(d) ? fs.readdirSync(d) : []);
const decisions = (ledger && Array.isArray(ledger.decisions)) ? ledger.decisions : [];
const tally = (d) => decisions.filter((x) => x.decision === d).length;
const contradictions = decisions
  .filter((d) => d.decision === 'fail' && typeof d.error === 'string' && d.error.includes('行未落盘'))
  .filter((d) => marks.some((m) => Math.abs((m.ts || 0) - d.ts) < 5 && m.why === d.why))
  .map((d) => ({ why: d.why, ts: d.ts, error: String(d.error).slice(0, 80) }));

console.log(JSON.stringify({
  runDir: path.basename(runDir),
  sealed: rows.some((r) => r.kind === 'meta.seal'),
  firstRowKind: rows[0] ? rows[0].kind : null,
  rows: rows.length,
  startupWindowMs: session ? session.ts - minTs : null,
  snapMarks: marks.length,
  danglingRefs: dangling,
  danglingDetail,
  shotFiles: ls(path.join(raw, 'blobs', 'shot')),
  structFiles: ls(path.join(raw, 'blobs', 'struct')),
  ledgerKept: tally('keep') + tally('keep-important'),
  ledgerSkip: tally('skip'),
  ledgerFail: tally('fail'),
  failReasons: [...new Set(decisions.filter((d) => d.decision === 'fail').map((d) => String(d.error || d.skipReason || '').slice(0, 60)))],
  contradictions,
}, null, 0));
