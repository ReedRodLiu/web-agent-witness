/**
 * assert-m3-evidence.js — 工单23 联动断言（供工单22 复用）
 * 退出码 0=全部 PASS，1=有 FAIL。逐条输出 PASS/FAIL 表。
 *
 * 做法：对每 run 用 09 冻结模块跑「完整档案管线」两次，仅 extractFlows 换扩展版，
 * 比对 snapshots.json / pages.json（身份组与页面清单，须逐字节一致→证明扩展零改动身份分组）
 * 与 flows.json（结构性比较，仅允许 resultUnobserved 1->0 与新增 resultEvidence）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const S09 = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/09-organize-pipeline/src';
const S23 = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/23-resultunobserved-09-linkage/src';
const { loadRun, keptSnaps } = require(path.join(S09, 'load-run'));
const { dedupSnapshots, DEFAULTS: DEDUP_DEFAULTS } = require(path.join(S09, 'dedup-snapshots'));
const { classifyPages } = require(path.join(S09, 'classify-pages'));
const { extractFlows: frozenEF } = require(path.join(S09, 'extract-flows'));
const { extractFlows: extEF } = require(path.join(S23, 'extract-flows-m3ev'));
const { organizeApis } = require(path.join(S09, 'organize-apis'));
const { buildArchive } = require(path.join(S09, 'build-archive'));

const IDENT_TH = 0.92;
const results = [];
function check(id, cond, detail) { results.push({ id, pass: !!cond, detail: detail || '' }); }

function buildDocs(runDir, ef) {
  const { runId, lines, structs } = loadRun(runDir);
  const snaps = keptSnaps(lines);
  const dedup = dedupSnapshots(snaps, structs, { IDENT_TH });
  const pages = classifyPages(dedup, snaps, lines);
  const flows = ef(dedup, pages, snaps, lines, { FLOW_GAP_MS: 300000 });
  const apis = organizeApis(lines);
  const docs = buildArchive(runId, { dedup, pages, flows, apis, timelineRows: lines.length }, { note: 'assert' });
  return { runId, dedup, pages, flows, docs };
}

function buildBoth(runDir) {
  const frozen = buildDocs(runDir, frozenEF);
  const ext = buildDocs(runDir, extEF);
  return { frozen, ext };
}

/** flows 结构性比较：仅允许 resultUnobserved(1->0) 与 resultEvidence(新增) 差异 */
function flowsStructDrift(frozen, ext) {
  const drift = [];
  if (frozen.flows.length !== ext.flows.length) { drift.push('flows 段数变化'); return drift; }
  for (let i = 0; i < ext.flows.length; i++) {
    const ff = frozen.flows[i], ef = ext.flows[i];
    if (ff.steps.length !== ef.steps.length) { drift.push(`段${i + 1} steps 数变化`); continue; }
    for (let j = 0; j < ef.steps.length; j++) {
      const a = ff.steps[j], b = ef.steps[j];
      const aO = a.resultUnobserved || 0, bO = b.resultUnobserved || 0;
      if (aO !== bO && !(aO === 1 && bO === 0)) drift.push(`段${i + 1}步${b.idx} resultUnobserved ${aO}->${bO} 非法`);
      const ka = Object.keys(a).filter((k) => k !== 'resultUnobserved' && k !== 'resultEvidence');
      for (const k of ka) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) drift.push(`段${i + 1}步${b.idx}.${k} 变化`);
      if (bO === 0 && aO === 1 && !b.resultEvidence) drift.push(`段${i + 1}步${b.idx} 1->0 但缺 resultEvidence`);
    }
  }
  return drift;
}

function main() {
  // A. IDENT_TH 与 dedup 冻结 DEFAULTS
  check('A1-IDENT_TH=0.92', DEDUP_DEFAULTS.IDENT_TH === 0.92, 'dedup DEFAULTS.IDENT_TH=' + DEDUP_DEFAULTS.IDENT_TH);

  const expDir = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/19-result-snapshot-protection/out/experiments/runs';
  const runsDir = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/19-result-snapshot-protection/out';
  const expRuns = fs.readdirSync(expDir).filter((f) => f.endsWith('.json')).map((f) => {
    const m = JSON.parse(fs.readFileSync(path.join(expDir, f), 'utf8'));
    return { runId: m.runId, label: m.label, mech: m.mech };
  });
  const realRuns = [
    { runId: 'run-2026-09-05T11-04-04-a9ce' },
    { runId: 'run-2026-09-06T00-20-57-211e' },
    { runId: 'run-2026-09-05T05-56-39-7ed0' }
  ];
  const top = 'D:/development/网页采集/out';

  let nChangedWithEvidence = 0, nChanged = 0;
  // 27 实验 run 全量比对
  for (const r of expRuns) {
    const dir = path.join(runsDir, r.runId);
    let b;
    try { b = buildBoth(dir); } catch (e) { check('RUN-' + r.runId, false, '构建失败: ' + e.message); continue; }
    const snapSame = JSON.stringify(b.frozen.docs.snapshotsDoc) === JSON.stringify(b.ext.docs.snapshotsDoc);
    const pagesSame = JSON.stringify(b.frozen.docs.pagesDoc) === JSON.stringify(b.ext.docs.pagesDoc);
    const drift = flowsStructDrift(b.frozen.flows, b.ext.flows);
    const fN = b.frozen.flows.summary.resultUnobserved, eN = b.ext.flows.summary.resultUnobserved;
    check('RUN-' + r.runId + '-identityGroups', snapSame, snapSame ? 'snapshots.json 逐字节一致' : '身份组变化！');
    check('RUN-' + r.runId + '-pages', pagesSame, pagesSame ? 'pages.json 逐字节一致' : 'pages 变化！');
    check('RUN-' + r.runId + '-flowsStruct', drift.length === 0, drift.length ? drift.join('; ') : '仅 resultUnobserved/resultEvidence 差异');
    check('RUN-' + r.runId + '-noUnderReport', eN <= fN, `frozen=${fN} ext=${eN}（不引入漏报）`);
    if (fN !== eN) {
      nChanged++;
      const hasEv = b.ext.flows.flows.some((fl) => fl.steps.some((s) => s.resultEvidence));
      if (hasEv) nChangedWithEvidence++;
      else check('RUN-' + r.runId + '-spuriousClear', false, '无证据却被清零（凭空虚清）');
    }
  }

  // B. e413 归零
  {
    const b = buildBoth(path.join(runsDir, 'run-2026-09-09T00-26-09-e413'));
    check('B-e413-frozen=1', b.frozen.flows.summary.resultUnobserved === 1, 'frozen=' + b.frozen.flows.summary.resultUnobserved);
    check('B-e413-ext=0', b.ext.flows.summary.resultUnobserved === 0, 'ext=' + b.ext.flows.summary.resultUnobserved);
    const ev = b.ext.flows.flows.flatMap((f) => f.steps.filter((s) => s.resultEvidence)).map((s) => s.resultEvidence.via);
    check('B-e413-evidenceAnchor', ev.includes('result-anchor'), 'evidence via=' + ev.join(','));
  }
  // B'. 所有「时间线实际含 result 锚点」的 run，扩展后须归零（证据接地版；不盲信 experiment index 的 resultCovered）
  //    注：89ef / 4765 之类 base run 被 experiment index 误标 resultCovered=2，但时间线无任何 result 锚点
  //        也无 dom-change/after-response，属「真漏拍」，扩展正确保留=1（见 C）。
  {
    let anchorTotal = 0, anchorZeroed = 0;
    for (const r of expRuns) {
      const lines = fs.readFileSync(path.join(runsDir, r.runId, 'raw', 'timeline.ndjson'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
      const hasAnchor = lines.some((x) => x.kind === 'snap.mark' && x.result && typeof x.result.bySubmitSeq === 'number');
      if (!hasAnchor) continue;
      anchorTotal++;
      const b = buildBoth(path.join(runsDir, r.runId));
      if (b.ext.flows.summary.resultUnobserved === 0) anchorZeroed++;
      else check('B-anchorRun-' + r.runId, false, `含 result 锚点但 ext resultUnobserved=${b.ext.flows.summary.resultUnobserved}`);
    }
    check('B-allAnchorRunsZeroed', anchorZeroed === anchorTotal, `含 result 锚点 run 全部归零: ${anchorZeroed}/${anchorTotal}`);
  }

  // C. 4765 仍如实报（base 真漏拍）
  {
    const b = buildBoth(path.join(runsDir, 'run-2026-09-09T00-25-46-4765'));
    check('C-4765-frozen=1', b.frozen.flows.summary.resultUnobserved === 1, 'frozen=' + b.frozen.flows.summary.resultUnobserved);
    check('C-4765-ext=1', b.ext.flows.summary.resultUnobserved === 1, 'ext=' + b.ext.flows.summary.resultUnobserved + '（残差 valueFp 未误清）');
  }

  // D. 09 三真实样例零变化回归
  const golden = { 'run-2026-09-05T11-04-04-a9ce': 1, 'run-2026-09-06T00-20-57-211e': 0, 'run-2026-09-05T05-56-39-7ed0': 2 };
  for (const rr of realRuns) {
    const b = buildBoth(path.join(top, rr.runId));
    const g = golden[rr.runId];
    check('D-' + rr.runId + '-golden', b.frozen.flows.summary.resultUnobserved === g, `frozen=${b.frozen.flows.summary.resultUnobserved} golden=${g}`);
    const frozenFlowsStr = JSON.stringify(b.frozen.docs.flowsDoc);
    const extFlowsStr = JSON.stringify(b.ext.docs.flowsDoc);
    check('D-' + rr.runId + '-zeroDrift', frozenFlowsStr === extFlowsStr, '扩展版与冻结版 flows 逐字节一致（additive 无证据则不变）');
    const snapSame = JSON.stringify(b.frozen.docs.snapshotsDoc) === JSON.stringify(b.ext.docs.snapshotsDoc);
    check('D-' + rr.runId + '-identity', snapSame, snapSame ? 'snapshots.json 一致' : '身份组变化');
  }

  // E. 全量：变化仅限有证据 + 无凭空虚清
  check('E-changedAllHaveEvidence', nChanged === nChangedWithEvidence, `变化 run=${nChanged}，其中含证据=${nChangedWithEvidence}`);

  let passN = 0, failN = 0;
  console.log('=== 工单23 M3 证据扩展 断言 ===');
  for (const r of results) {
    console.log((r.pass ? 'PASS' : 'FAIL') + ' | ' + r.id + (r.detail ? ' | ' + r.detail : ''));
    if (r.pass) passN++; else failN++;
  }
  console.log(`--- 合计: ${passN} PASS / ${failN} FAIL ---`);
  process.exit(failN ? 1 : 0);
}

if (require.main === module) main();
module.exports = { main, buildBoth, flowsStructDrift };
