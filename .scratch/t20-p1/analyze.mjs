// .scratch/t20-p1/analyze.mjs — 只读分析一个 run 目录的截图通道事实（票 20 P-1 诊断工装）
// 用法: node .scratch/t20-p1/analyze.mjs <runDir>
// 输出: 单行 JSON（不裁剪原始日志；本工具只读 raw/）
import fs from 'fs';
import path from 'path';

const runDir = process.argv[2];
if (!runDir) { console.error('usage: analyze.mjs <runDir>'); process.exit(2); }

function readNdjson(p) {
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).flatMap((l) => {
    try { return [JSON.parse(l)]; } catch { return []; }
  });
}

const raw = path.join(runDir, 'raw');
const rows = readNdjson(path.join(raw, 'timeline.ndjson'));
const meta = path.join(raw, 'meta', 'snapshots.json');
let ledger = null;
try { ledger = JSON.parse(fs.readFileSync(meta, 'utf8')); } catch { /* absent */ }

const minRecv = rows.length ? Math.min(...rows.map((r) => r.recv)) : 0;
const minTs = rows.length ? Math.min(...rows.map((r) => r.ts)) : 0;
const session = rows.find((r) => r.kind === 'meta.session');
const marks = rows.filter((r) => r.kind === 'snap.mark');

// 被首行门缓冲的行数：recv 紧贴 meta.session.recv 的同步 flush 段
const bufferedCount = rows.filter((r) => r.seq > 1 && r.recv - minRecv < 120).length;

const refsOf = (m) => {
  const out = [];
  if (m.shot && m.shot.ref && m.shot.ref.file) out.push(String(m.shot.ref.file));
  if (m.struct && m.struct.ref && m.struct.ref.file) out.push(String(m.struct.ref.file));
  if (m.struct && m.struct.domRef && m.struct.domRef.file) out.push(String(m.struct.domRef.file));
  const lc = m.longShot && Array.isArray(m.longShot.chunks) ? m.longShot.chunks : [];
  for (const c of lc) if (c && c.ref && c.ref.file) out.push(String(c.ref.file));
  return out;
};

let dangling = 0;
const danglingDetail = [];
for (const m of marks) {
  for (const rel of refsOf(m)) {
    if (!fs.existsSync(path.join(raw, rel))) {
      dangling++;
      danglingDetail.push({ seq: m.seq, why: m.why, file: rel, recvOffset: m.recv - minRecv, tsOffset: m.ts - (session ? session.ts : 0) });
    }
  }
}

const shotDir = path.join(raw, 'blobs', 'shot');
const structDir = path.join(raw, 'blobs', 'struct');
const videoDir = path.join(raw, 'blobs', 'video');
const ls = (d) => (fs.existsSync(d) ? fs.readdirSync(d) : []);

const decisions = (ledger && Array.isArray(ledger.decisions)) ? ledger.decisions : [];
const tally = (d) => decisions.filter((x) => x.decision === d).length;
// 台账自相矛盾检测：ledger 记 fail「行未落盘」但同 why 的 snap.mark 行其实在时间线里
const contradictionWitness = decisions
  .filter((d) => d.decision === 'fail' && typeof d.error === 'string' && d.error.includes('行未落盘'))
  .filter((d) => marks.some((m) => Math.abs((m.ts || 0) - d.ts) < 5 && m.why === d.why))
  .map((d) => ({ why: d.why, ts: d.ts, error: d.error }));

console.log(JSON.stringify({
  runDir: path.basename(runDir),
  sealed: rows.some((r) => r.kind === 'meta.seal'),
  sealReason: (rows.find((r) => r.kind === 'meta.seal') || {}).reason || null,
  rows: rows.length,
  bufferedRows: bufferedCount,
  startupWindowMs: session ? session.ts - minTs : null,
  snapMarks: marks.length,
  snapMarksWithMissingRefs: [...new Set(danglingDetail.map((x) => x.seq))].length,
  danglingRefs: dangling,
  danglingDetail,
  shotFiles: ls(shotDir),
  structFiles: ls(structDir),
  videoFiles: ls(videoDir).length,
  ledger: ledger ? {
    kept: tally('keep') + tally('keep-important'),
    skip: tally('skip'),
    fail: tally('fail'),
    failReasons: [...new Set(decisions.filter((d) => d.decision === 'fail').map((d) => d.error || d.skipReason || ''))]
      .map((e) => String(e).slice(0, 60)),
    summary: ledger.summary || null,
  } : null,
  contradictionWitness,
}, null, 0));
