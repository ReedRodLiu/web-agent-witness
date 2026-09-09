/**
 * runner.js — 工单23 联动执行引擎
 * 同时跑「冻结 09 原版 extractFlows」与「23 扩展版 extractFlows-m3ev」，产出对照 JSON。
 * 仅 isolate extract-flows 的差异：dedup/classify 一律用 09 冻结模块（证明扩展零改动身份分组）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const S09 = path.join('D:/development/网页采集/.scratch/v1-roadmap/prototypes/09-organize-pipeline/src');
const S23 = path.join(__dirname);
const { loadRun, keptSnaps } = require(path.join(S09, 'load-run'));
const { dedupSnapshots } = require(path.join(S09, 'dedup-snapshots'));
const { classifyPages } = require(path.join(S09, 'classify-pages'));
const { extractFlows: frozenExtract } = require(path.join(S09, 'extract-flows'));
const { extractFlows: extExtract, DEFAULTS: EXT_DEFAULTS } = require(path.join(S23, 'extract-flows-m3ev'));

/** 收集一个 run 的冻结/扩展 flows，返回对照对象（不写文件） */
function compareRun(runDir, identTh) {
  const { runId, lines, structs } = loadRun(runDir);
  const snaps = keptSnaps(lines);
  const dedup = dedupSnapshots(snaps, structs, { IDENT_TH: identTh || 0.92 });
  const pages = classifyPages(dedup, snaps, lines);
  const frozen = frozenExtract(dedup, pages, snaps, lines, { FLOW_GAP_MS: 300000 });
  const ext = extExtract(dedup, pages, snaps, lines, { FLOW_GAP_MS: 300000 });
  const frozenN = frozen.summary.resultUnobserved;
  const extN = ext.summary.resultUnobserved;

  // 哪些步发生变化（resultUnobserved 1->0），附证据
  const changes = [];
  for (let i = 0; i < ext.flows.length; i++) {
    const ff = frozen.flows[i], ef = ext.flows[i];
    if (!ff || !ef) continue;
    for (let j = 0; j < ef.steps.length; j++) {
      const fs2 = ff.steps[j] || {}, es = ef.steps[j] || {};
      if ((fs2.resultUnobserved || 0) === 1 && (es.resultUnobserved || 0) === 0) {
        changes.push({ segment: ef.segment, step: es.idx, identity: es.identity, submitSeq: es.submit && es.submit.seq, evidence: es.resultEvidence || null });
      }
    }
  }
  // 是否存在非 1->0 的异常变化（应为 0）
  let abnormal = 0;
  for (let i = 0; i < ext.flows.length; i++) {
    const ff = frozen.flows[i], ef = ext.flows[i];
    if (!ff || !ef) continue;
    for (let j = 0; j < ef.steps.length; j++) {
      const fs2 = ff.steps[j] || {}, es = ef.steps[j] || {};
      if ((fs2.resultUnobserved || 0) !== (es.resultUnobserved || 0) && !((fs2.resultUnobserved || 0) === 1 && (es.resultUnobserved || 0) === 0)) abnormal++;
    }
  }
  return { runId, frozenN, extN, changed: frozenN !== extN, changeList: changes, abnormal, hasSubmit: snaps.some((s) => false) || lines.some((r) => r.kind === 'submit') };
}

/** 列出 27 实验 run 目录（按 experiment index 的 runId 映射） */
function listExperimentRuns() {
  const idxDir = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/19-result-snapshot-protection/out/experiments/runs';
  const runsDir = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/19-result-snapshot-protection/out';
  const out = [];
  for (const f of fs.readdirSync(idxDir).filter((x) => x.endsWith('.json'))) {
    const meta = JSON.parse(fs.readFileSync(path.join(idxDir, f), 'utf8'));
    out.push({ runDir: path.join(runsDir, meta.runId), runId: meta.runId, label: meta.label, mech: meta.mech, fromExp: true });
  }
  return out;
}

/** 09 三真实样例（顶层 out/，无 19 证据字段） */
function listRealSamples() {
  const top = 'D:/development/网页采集/out';
  return [
    { runDir: path.join(top, 'run-2026-09-05T11-04-04-a9ce'), runId: 'run-2026-09-05T11-04-04-a9ce', label: 'real-a9ce', mech: null, fromExp: false },
    { runDir: path.join(top, 'run-2026-09-06T00-20-57-211e'), runId: 'run-2026-09-06T00-20-57-211e', label: 'real-211e', mech: null, fromExp: false },
    { runDir: path.join(top, 'run-2026-09-05T05-56-39-7ed0'), runId: 'run-2026-09-05T05-56-39-7ed0', label: 'real-7ed0', mech: null, fromExp: false }
  ];
}

/** 主入口：跑全部 run，写 out/compare/<runId>.json 与汇总 */
function runAll(opts) {
  opts = opts || {};
  const identTh = opts.identTh || 0.92;
  const runs = [].concat(listExperimentRuns(), listRealSamples());
  const compareDir = path.join(__dirname, '..', 'out', 'compare');
  fs.mkdirSync(compareDir, { recursive: true });
  const summary = [];
  for (const r of runs) {
    let cmp;
    try { cmp = compareRun(r.runDir, identTh); }
    catch (e) { summary.push({ runId: r.runId, label: r.label, error: String(e && e.message || e) }); continue; }
    const row = {
      runId: r.runId, label: r.label, mech: r.mech, fromExp: r.fromExp,
      hasSubmit: cmp.hasSubmit, frozenResultUnobserved: cmp.frozenN, extendedResultUnobserved: cmp.extN,
      changed: cmp.changed, abnormal: cmp.abnormal, changeList: cmp.changeList
    };
    fs.writeFileSync(path.join(compareDir, r.runId + '.json'), JSON.stringify(row, null, 1), 'utf8');
    summary.push(row);
  }
  const changed = summary.filter((r) => r.changed);
  const abnormal = summary.filter((r) => r.abnormal);
  const summaryFile = {
    generatedAt: Date.now(),
    identTh,
    extDefaults: EXT_DEFAULTS,
    nRuns: summary.length,
    nChanged: changed.length,
    nAbnormal: abnormal.length,
    changedRunIds: changed.map((r) => r.runId),
    rows: summary
  };
  fs.writeFileSync(path.join(compareDir, 'summary.json'), JSON.stringify(summaryFile, null, 1), 'utf8');
  return summaryFile;
}

if (require.main === module) {
  const sf = runAll();
  console.log('总 run 数:', sf.nRuns, '发生变化:', sf.nChanged, '异常变化:', sf.nAbnormal);
  console.log('变化 run:', sf.changedRunIds.join(', '));
}

module.exports = { compareRun, runAll, listExperimentRuns, listRealSamples };
