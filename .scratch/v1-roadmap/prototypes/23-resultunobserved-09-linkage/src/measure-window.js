/**
 * measure-window.js — 工单23 窗值标定
 * 复用 19 实验 run 的 timeline.ndjson，实测 submit→结果快照 实际间隔，
 * 用于推荐 M3 证据扩展的「提交后限定窗」上界。
 *
 * 口径：对每个 submit 行，匹配 result.bySubmitSeq==submit.seq 的结果快照，
 * 记录 intervalMs = resultSnap.ts - submit.ts；同时记录 submit→下一 submit 间隔
 * （证据窗上界天然为下一 submit.ts，标定一个常数 EV_WIN 作兜底上限）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const BASE = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes';
const RUNS_IDX = path.join(BASE, '19-result-snapshot-protection/out/experiments/runs');
const RUNS_DIR = path.join(BASE, '19-result-snapshot-protection/out');

function loadLines(runDir) {
  const p = path.join(runDir, 'raw', 'timeline.ndjson');
  return fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

function main() {
  const idxFiles = fs.readdirSync(RUNS_IDX).filter((f) => f.endsWith('.json'));
  const rows = [];
  const resultIntervals = [];
  const submitGaps = []; // submit -> next submit
  const missingDirs = [];

  for (const f of idxFiles) {
    const meta = JSON.parse(fs.readFileSync(path.join(RUNS_IDX, f), 'utf8'));
    const runDir = path.join(RUNS_DIR, meta.runId);
    if (!fs.existsSync(path.join(runDir, 'raw', 'timeline.ndjson'))) { missingDirs.push(meta.runId); continue; }
    const lines = loadLines(runDir);
    const submits = lines.filter((r) => r.kind === 'submit');
    const snapMarks = lines.filter((r) => r.kind === 'snap.mark');
    let runHasResult = false;
    for (const sub of submits) {
      // 下一 submit 间隔
      const next = submits.find((s) => s.ts > sub.ts);
      if (next) submitGaps.push(next.ts - sub.ts);
      // 匹配结果快照
      const resSnap = snapMarks.find((m) => m.result && m.result.bySubmitSeq === sub.seq);
      if (resSnap) {
        runHasResult = true;
        resultIntervals.push(resSnap.ts - sub.ts);
      }
    }
    rows.push({
      file: f, runId: meta.runId, label: meta.label, mech: meta.mech,
      nSubmits: submits.length,
      hasResultAnchor: runHasResult,
      nResultAnchors: snapMarks.filter((m) => m.result).length,
      nDomChange: snapMarks.filter((m) => m.why === 'dom-change' || m.why === 'after-response').length
    });
  }

  const stat = (a) => a.length ? { n: a.length, min: Math.min(...a), max: Math.max(...a), p95: a.slice().sort((x, y) => x - y)[Math.floor(a.length * 0.95)] || Math.max(...a) } : { n: 0 };
  const out = {
    missingDirs,
    nRuns: rows.length,
    resultIntervalMs: stat(resultIntervals),
    submitGapMs: stat(submitGaps),
    // 推荐窗值：结果间隔上限 + 安全余量，且不超最小 submit 间隔；取 min(nextSubmitGap) 与 实测上限
    recommendedEvWinMs: Math.min(stat(submitGaps).min != null ? stat(submitGaps).min : 99999, Math.ceil((stat(resultIntervals).max || 0) * 1.5)),
    runs: rows
  };
  fs.mkdirSync(path.join(__dirname, '..', 'out', 'compare'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '..', 'out', 'compare', 'window-measurement.json'), JSON.stringify(out, null, 1), 'utf8');
  console.log('运行数:', out.nRuns, '缺失目录:', missingDirs.length);
  console.log('resultIntervalMs:', JSON.stringify(out.resultIntervalMs));
  console.log('submitGapMs:', JSON.stringify(out.submitGapMs));
  console.log('recommendedEvWinMs:', out.recommendedEvWinMs);
  console.log('含 result 锚点的 run:', rows.filter((r) => r.hasResultAnchor).map((r) => r.runId).join(', '));
}

if (require.main === module) main();
module.exports = { main };
