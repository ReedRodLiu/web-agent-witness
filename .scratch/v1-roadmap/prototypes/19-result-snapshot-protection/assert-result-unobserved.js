/**
 * assert-result-unobserved.js — 工单19 断言：**修复后 09 M3 的 resultUnobserved 在「真实有结果」场景下不再出现**
 *
 * 做法（不重写 09，直接 require 冻结实现）：
 *   1) 取 19 自己的 run 目录（需 --struct on 采的，因为 09 M3 身份分组载体是 07 struct）；
 *   2) 调 09 `src/organize.js` 的 runPipeline()（**原样只读引用，零改动**），IDENT_TH 用 09 冻结值 0.92；
 *   3) 产物写进 **19 目录**（out/experiments/organize/<runId>/，绝不写 09 的 samples/，也绝不写回 run 的 raw/）；
 *   4) 逐步（step）打印 submit 步的 resultUnobserved，并对比「修复前 / 修复后」。
 *
 * 断言口径（与工单一致）：场景是「真实有结果」的（19 侧已用值指纹实证 preFp≠postFp），
 * 那么 submit 步的 resultUnobserved 必须为 0；否则说明结果态仍未被独立拍到。
 *
 * 用法：node assert-result-unobserved.js <runDir-修复前> <runDir-修复后>
 *       node assert-result-unobserved.js --from-experiments   （自动取 E5 两个 run）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const P09 = path.join(HERE, '..', '09-organize-pipeline', 'src', 'organize.js');
const { runPipeline, writeDocs } = require(P09);
const OUT = path.join(HERE, 'out', 'experiments');
const ORG_OUT = path.join(OUT, 'organize');
fs.mkdirSync(ORG_OUT, { recursive: true });

function analyze(runDir, tag) {
  const summaryPath = path.join(runDir, 'summary.json');
  const my = fs.existsSync(summaryPath) ? JSON.parse(fs.readFileSync(summaryPath, 'utf8')) : null;
  const { runId, docs } = runPipeline(runDir, { identTh: 0.92 });      // 09 冻结身份阈值
  const outDir = path.join(ORG_OUT, tag + '__' + runId);
  writeDocs(docs, outDir);

  // 时间线（用于口径B 的二次判定证据）
  const lines = fs.readFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const snapMarks = lines.filter((r) => r.kind === 'snap.mark');
  const snapBySeq = new Map(snapMarks.map((r) => [r.seq, r]));
  const submitSeqs = lines.filter((r) => r.kind === 'submit').map((r) => r.seq);
  const IS_PRE = (why) => why === 'submit-before' || why === 'manual-save';

  // ---- 口径C（**19 提出的候选口径，非 09 定案**）：**逐次 submit** 评估，而非每步只标注第一个 submit ----
  // 09 现状把「同身份连续快照」合并成一步，一步只取第一个 submit 打标注 → 同页连续多次查询时，
  // 第 2/3 次查询丢结果**不会被报出来**（漏报）。口径C 对 timeline 里每个 submit 独立评估。
  const perSubmit = submitSeqs.map((sq, i) => {
    const end = submitSeqs[i + 1] != null ? submitSeqs[i + 1] : Infinity;
    const cands = snapMarks.filter((r) => r.seq > sq && r.seq < end && !IS_PRE(r.why));
    const anchors = cands.filter((r) => r.result).map((r) => r.seq);
    const valueChanged = cands.filter((r) => r.valueFp && r.valueFp.changed).map((r) => ({ seq: r.seq, why: r.why, changed: r.valueFp.changed }));
    return {
      submitSeq: sq, scopeEnd: end === Infinity ? null : end,
      keptAfter: cands.map((r) => ({ seq: r.seq, why: r.why, isResult: r.result ? 1 : 0, changedItems: r.valueFp ? r.valueFp.changed : null })),
      resultAnchorSeqs: anchors, valueChangedSeqs: valueChanged.map((v) => v.seq),
      resultObserved: (anchors.length || valueChanged.length) ? 1 : 0
    };
  });
  const ruC_total = perSubmit.filter((p) => !p.resultObserved).length;

  const flows = docs.flowsDoc;
  const submitSteps = [];
  flows.flows.forEach((f) => f.steps.forEach((s) => {
    if (!s.submit) return;
    // ---- 口径B（**19 提出的候选口径，非 09 定案**）：additive 二次判定 ----
    // 09 现状（口径A）= 「submit 后下一 kept 快照身份未变」→ 报缺口。问题：F5 类「值变化型结果」
    // 不改变结构身份（表格行内容变，struct 相似度仍 ≥0.92），于是 capture 侧明明拍到了结果态，
    // 口径A 仍会报缺口（本次实测即如此）。口径B 在同一事实上多看两个 19 新增证据：
    //   ① snap.mark.result 结果态锚点（why=after-response 或落在响应结果窗口内）；② valueFp 值指纹发生变化。
    // 二者任一成立 → 结果态**有独立快照证据** → 不报缺口。
    // 证据范围：本次 submit 之后、下一次 submit 之前，且排除前置态 why（submit-before / manual-save，08 口径）
    const nextSub = submitSeqs.find((q) => q > s.submit.seq);
    const after = s.snaps.filter((q) => q > s.submit.seq && (nextSub == null || q < nextSub))
      .map((q) => snapBySeq.get(q)).filter(Boolean).filter((r) => !IS_PRE(r.why));
    const evResult = after.filter((r) => r.result).map((r) => ({ seq: r.seq, why: r.why, via: r.result.via, deltaMs: r.result.deltaMs, bySubmitSeq: r.result.bySubmitSeq }));
    const evValue = after.filter((r) => r.valueFp && r.valueFp.changed).map((r) => ({ seq: r.seq, why: r.why, changedItems: r.valueFp.changed, valueSim: r.valueFp.sim }));
    const ruB = (s.resultUnobserved && !evResult.length && !evValue.length) ? 1 : 0;
    submitSteps.push({
      segment: f.segment, idx: s.idx, identity: s.identity, submitSeq: s.submit.seq,
      resultUnobserved: s.resultUnobserved, resultUnobservedCandidateB: ruB,
      evidenceResultAnchor: evResult, evidenceValueChange: evValue,
      snaps: s.snaps, enterVia: s.enterVia
    });
  }));
  const ruA_total = submitSteps.reduce((n, s) => n + s.resultUnobserved, 0);
  const ruB_total = submitSteps.reduce((n, s) => n + s.resultUnobservedCandidateB, 0);
  return {
    tag, runId, runDir, outDir,
    label: my && my.label, mech: my && my.mech,
    // 19 侧的事实：场景是否真的有结果（值指纹 preFp≠postFp）＋结果态是否被拍到
    scenarios: my ? my.perScenario.map((s) => ({ name: s.name, changed: s.changed, resultCovered: s.resultCovered, keptTotal: s.keptTotal, resultSnaps: s.resultSnaps })) : [],
    // 09 侧的事实：M3 的 resultUnobserved（口径A = 09 原样；口径B = 19 候选二次判定）
    m3: {
      segments: flows.summary.segments, steps: flows.summary.steps,
      resultUnobserved: flows.summary.resultUnobserved,
      resultUnobservedA: ruA_total, resultUnobservedCandidateB: ruB_total,
      resultUnobservedCandidateC: ruC_total, submitsTotal: perSubmit.length
    },
    perSubmit,
    submitSteps,
    coverageGaps: (docs.coverage.gaps && docs.coverage.gaps.resultUnobserved) || [],
    identityGroups: docs.snapshotsDoc && docs.snapshotsDoc.summary ? docs.snapshotsDoc.summary : null
  };
}

function pickFromExperiments() {
  const runsDir = path.join(OUT, 'runs');
  const pick = (label) => {
    const f = path.join(runsDir, 'E5__' + label + '.json');
    if (!fs.existsSync(f)) throw new Error('缺少实验结果: ' + f + '（先跑 node run-experiments.js --only E5）');
    return JSON.parse(fs.readFileSync(f, 'utf8')).runRoot;
  };
  return [pick('target3-struct-base'), pick('target3-struct-BC-D2-g1')];
}

function main() {
  const argv = process.argv.slice(2);
  let before, after;
  if (argv.includes('--from-experiments')) { [before, after] = pickFromExperiments(); }
  else { before = argv[0]; after = argv[1]; }
  if (!before || !after) { console.error('用法: node assert-result-unobserved.js <修复前 runDir> <修复后 runDir> | --from-experiments'); process.exit(1); }

  const A = analyze(before, 'before');
  const B = analyze(after, 'after');

  const md = [];
  md.push('# 19 断言：resultUnobserved（09 M3 原样计算）\n');
  md.push('> 计算方式：直接 `require` 09 冻结实现 `src/organize.js` 的 `runPipeline()`（IDENT_TH=0.92，未改一行），');
  md.push('> 输入 = 19 自己采的 run（`--struct on`，身份载体 = 07 struct）；产物落 19 目录。\n');
  for (const X of [A, B]) {
    md.push('## ' + (X.tag === 'before' ? '修复前' : '修复后') + '（label=`' + X.label + '`, trigger=' +
      (X.mech ? X.mech.trigger : '?') + ' dedup=' + (X.mech ? X.mech.dedup : '?') + ' guards=' + (X.mech ? String(X.mech.guards) : '?') + '）\n');
    md.push('- runId: `' + X.runId + '`');
    md.push('- 09 M3：片段 ' + X.m3.segments + ' / 路径步 ' + X.m3.steps +
      ' / **resultUnobserved（口径A = 09 原样）= ' + X.m3.resultUnobserved + '**' +
      ' / **口径B（19 候选：身份未变 且 无结果态锚点 且 值指纹未变）= ' + X.m3.resultUnobservedCandidateB + '**');
    md.push('- 口径C（19 候选：**逐次 submit** 评估，共 ' + X.m3.submitsTotal + ' 次提交）：**未观察到结果 = ' + X.m3.resultUnobservedCandidateC + '**');
    X.perSubmit.forEach((p) => md.push('  - submitSeq=' + p.submitSeq + '（评估区间到 ' + (p.scopeEnd || '结束') + '）：' +
      '之后 kept=[' + p.keptAfter.map((k) => k.seq + '/' + k.why + (k.isResult ? '·结果态' : '') + (k.changedItems ? '·变' + k.changedItems + '项' : '')).join(' ') + ']' +
      ' → ' + (p.resultObserved ? '结果已观察到' : '**结果未观察到（漏采）**')));
    md.push('- 19 侧场景事实（值指纹）：');
    X.scenarios.forEach((s) => md.push('  - ' + s.name + '：页面确有变化=' + (s.changed ? '是' : '否') +
      '，结果态被拍到=' + (s.resultCovered === null ? 'N/A' : (s.resultCovered ? '是' : '**否**')) +
      '，kept=' + s.keptTotal + '（其中结果态 ' + s.resultSnaps + '）'));
    md.push('- submit 步明细：');
    if (!X.submitSteps.length) md.push('  - （无 submit 步）');
    X.submitSteps.forEach((s) => {
      md.push('  - 片段' + s.segment + ' 步' + s.idx + ' 身份=`' + s.identity +
        '` submitSeq=' + s.submitSeq + ' 步内快照=[' + s.snaps.join(',') + '] → 口径A=' + s.resultUnobserved + '，口径B=' + s.resultUnobservedCandidateB);
      md.push('    - 结果态锚点证据：' + (s.evidenceResultAnchor.length ? s.evidenceResultAnchor.map((e) => 'seq' + e.seq + '(' + e.why + '/via:' + e.via + '/Δ' + e.deltaMs + 'ms/bySubmitSeq:' + e.bySubmitSeq + ')').join(' ') : '（无）'));
      md.push('    - 值指纹变化证据：' + (s.evidenceValueChange.length ? s.evidenceValueChange.map((e) => 'seq' + e.seq + '(' + e.why + '/变化' + e.changedItems + '项/vSim=' + (e.valueSim == null ? '-' : e.valueSim.toFixed(3)) + ')').join(' ') : '（无）'));
    });
    md.push('');
  }
  const passA = A.m3.resultUnobserved > 0 && B.m3.resultUnobserved === 0;
  const passB = A.m3.resultUnobservedCandidateB > 0 && B.m3.resultUnobservedCandidateB === 0;
  md.push('## 断言结果\n');
  md.push('| 断言 | 期望 | 口径A（09 原样） | 口径B（19 候选） |');
  md.push('|---|---|---|---|');
  md.push('| 修复前 F4/F5 缺口应被暴露 | > 0 | ' + A.m3.resultUnobserved + ' → ' + (A.m3.resultUnobserved > 0 ? 'PASS' : 'FAIL') +
    ' | ' + A.m3.resultUnobservedCandidateB + ' → ' + (A.m3.resultUnobservedCandidateB > 0 ? 'PASS' : 'FAIL') + ' |');
  md.push('| 修复后真实有结果场景不再报缺口 | = 0 | ' + B.m3.resultUnobserved + ' → ' + (B.m3.resultUnobserved === 0 ? 'PASS' : '**FAIL**') +
    ' | ' + B.m3.resultUnobservedCandidateB + ' → ' + (B.m3.resultUnobservedCandidateB === 0 ? 'PASS' : 'FAIL') + ' |');
  md.push('');
  const passC = A.m3.resultUnobservedCandidateC > 0 && B.m3.resultUnobservedCandidateC === 0;
  md.push('| 断言（口径C：逐次 submit） | 期望 | 修复前 | 修复后 | 结论 |');
  md.push('|---|---|---|---|---|');
  md.push('| 每次提交的结果态都应被拍到 | 修复前>0、修复后=0 | ' + A.m3.resultUnobservedCandidateC + '/' + A.m3.submitsTotal +
    ' 次未观察到 | ' + B.m3.resultUnobservedCandidateC + '/' + B.m3.submitsTotal + ' 次未观察到 | ' + (passC ? '**PASS**' : 'FAIL') + ' |');
  md.push('\n**总判定：口径A ' + (passA ? 'PASS' : 'FAIL') + ' / 口径B ' + (passB ? 'PASS' : 'FAIL') + ' / 口径C ' + (passC ? 'PASS' : 'FAIL') + '**\n');
  if (!passA && passB) {
    md.push('> 读法（重要，属跨票边界发现，交用户拍板）：capture 侧（19）已把结果态拍到了（有 result 锚点 + 值指纹变化证据），');
    md.push('> 但 09 M3 现行判据用「页面身份是否变化」当"有独立结果态"的代理指标，而 **F5 类值变化型结果不会改变结构身份**');
    md.push('> （表格行内容变，struct 相似度仍 ≥ IDENT_TH=0.92），所以口径A 仍报缺口 = **误报**。');
    md.push('> 口径B 只是在同一份事实上多看 19 新增的两个证据（result 锚点 / valueFp 变化），即可归零。');
    md.push('> 这说明工单19 的「resultUnobserved 不再出现」断言**无法只靠 capture 侧达成**，需要 09 M3 判据 additive 联动。\n');
  }

  fs.writeFileSync(path.join(OUT, 'resultUnobserved-断言.md'), md.join('\n'));
  fs.writeFileSync(path.join(OUT, 'resultUnobserved-断言.json'), JSON.stringify({ before: A, after: B, passA, passB }, null, 1));
  console.log(md.join('\n'));
  console.log('\n[落盘] ' + path.join(OUT, 'resultUnobserved-断言.md'));
}

if (require.main === module) main();
module.exports = { analyze };
