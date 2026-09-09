/**
 * extract-flows-m3ev.js — 工单09 M3 的 additive 扩展版（工单23）
 *
 * 冻结原版（09 extract-flows.js）逐字节拷贝保真，仅新增「resultUnobserved 证据反证」分支：
 * 当冻结判据把某 submit 步标为 resultUnobserved=1 时，若提交后限定窗内存在 19 修复机制拍到的
 * 结果态证据，则置 0 并附加 resultEvidence。IDENT_TH=0.92、身份分组、切片、slimmed 三重保护等
 * 冻结语义一律不动——扩展只影响 resultUnobserved 及其下游（flows/coverage/summary 的该字段），
 * 且仅在「证据字段存在」时生效（additive：无证据的老数据行为完全不变）。
 *
 * 证据输入（来自 raw/timeline.ndjson 的 snap.mark 行，organize 无需新文件）：
 *   - 主证据（高置信、自归因）：snap.result.bySubmitSeq === 本 submit.seq
 *     → 直接归属，无需窗（全段搜索）；覆盖 e413 类「结果锚点已拍到」误报。
 *   - 辅证据（中置信）：snap.why ∈ {dom-change, after-response} 且 snap.valueFp.changed>0
 *     → 仅作补充；WHY 排除 submit-before，绕开 4765 类「上一轮结果残差」陷阱。
 * 证据上界：主证据无窗；辅证据上界 = 下一 submit.ts（数据驱动，见 measure-window.json：
 *   实测 result 间隔 max=11386ms 但 submit 间隔 min=2518ms，固定常数窗无法同时安全+完整，
 *   故以「下一 submit.ts」为界，天然把下一轮 submit-before 残差挡在窗外）。
 *
 * 口径：B（步级）—— 步内任一 submit 命中证据 → 整步 resultUnobserved=0。保持冻结步级字段不动。
 *   多 submit 单步粒度（部分命中）留在开放问题（口径 C 候选），本版不引入逐 submit 重构。
 */
'use strict';
const ACTION_STEP_KINDS = ['click', 'input', 'change', 'key', 'paste', 'submit'];

const DEFAULTS = { FLOW_GAP_MS: 300000, ENTER_NEAR_MS: 10000, STEP_ACTION_BACK_MS: 60000, EVIDENCE_BOUND: 'next-submit' };

/**
 * 23 additive：判断一张 kept 快照是否构成「本 submit 的结果已被观察到」的证据。
 * @param {object} m   snap.mark 行（需含 why/valueFp/result）
 * @param {number} subSeq  本 submit 的 timeline 全局 seq
 * @returns {null | {via:'result-anchor'|'value-fp', bySubmitSeq?:number, valueChanged?:number}}
 */
function resultEvidenceOf(m, subSeq) {
  // 主证据：result 锚点自归因（高置信，无窗）
  if (m.result && typeof m.result.bySubmitSeq === 'number' && m.result.bySubmitSeq === subSeq) {
    return { via: 'result-anchor', bySubmitSeq: m.result.bySubmitSeq };
  }
  // 辅证据：非 submit-before 的结果态快照且值指纹确有变化（中置信）
  if ((m.why === 'dom-change' || m.why === 'after-response') && m.valueFp && m.valueFp.changed > 0) {
    return { via: 'value-fp', valueChanged: m.valueFp.changed };
  }
  return null;
}

function extractFlows(dedup, pagesResult, snaps, lines, opts) {
  const o = Object.assign({}, DEFAULTS, opts || {});
  const idBySeq = dedup.groupOf;
  const gidOf = (s) => { const gi = idBySeq.get(s.seq); return gi != null ? dedup.groups[gi].id : null; }; // 统一 group id 字符串键空间
  const homeId = pagesResult.summary.home;
  const pageOpens = lines.filter((r) => r.kind === 'page-open');

  // ---- 片段切分 ----
  const segments = [];
  let seg = null;
  for (const s of snaps) {
    const pos = pageOpens.filter((p) => p.ts <= s.ts);
    const po = pos.length ? pos[pos.length - 1] : null;
    const gapBreak = seg && s.ts - seg.endTs > o.FLOW_GAP_MS;
    const poBreak = seg && po && po.ts > seg.endTs;
    if (!seg || gapBreak || poBreak) {
      seg = { startTs: s.ts, endTs: s.ts, pageOpenSeq: po ? po.seq : null, members: [] };
      segments.push(seg);
    }
    seg.endTs = s.ts;
    seg.members.push(s);
  }
  if (!segments.length) return { flows: [], summary: { segments: 0, steps: 0, resultUnobserved: 0 } };

  // ---- 片段 → 路径步 ----
  const navRoutes = lines.filter((r) => r.kind === 'nav' || r.kind === 'route');
  const actions = lines.filter((r) => ACTION_STEP_KINDS.includes(r.kind));
  const flows = segments.map((sg, si) => {
    const steps = [];
    for (const s of sg.members) {
      const id = gidOf(s);
      const cur = steps[steps.length - 1];
      if (cur && cur.identity === id) { cur.endSnapSeq = s.seq; cur.snaps.push(s.seq); continue; }
      const pre = navRoutes.filter((r) => r.seq < s.seq);
      const lastNavRoute = pre.length ? pre[pre.length - 1] : null;
      let enterVia = 'interaction';
      if (lastNavRoute && s.ts - lastNavRoute.ts <= o.ENTER_NEAR_MS) enterVia = lastNavRoute.kind === 'nav' ? 'nav' : 'route';
      steps.push({ idx: steps.length + 1, identity: id, startSnapSeq: s.seq, endSnapSeq: s.seq, enterVia, snaps: [s.seq], actions: {}, submit: null, resultUnobserved: 0, returnTo: 0, stepLabel: null });
    }
    // 步内操作归属
    const startTsOf = new Map(steps.map((st) => [st.startSnapSeq, sg.members.find((m) => m.seq === st.startSnapSeq).ts]));
    const endTsOf = new Map(steps.map((st) => [st.endSnapSeq, sg.members.find((m) => m.seq === st.endSnapSeq).ts]));
    for (const a of actions) {
      if (a.ts < sg.startTs || a.ts > sg.endTs) continue;
      const owner = steps.find((st) => a.ts >= startTsOf.get(st.startSnapSeq) - o.STEP_ACTION_BACK_MS && a.ts <= endTsOf.get(st.endSnapSeq) + 1);
      if (owner) owner.actions[a.kind] = (owner.actions[a.kind] || 0) + 1;
    }
    // submit 标注 + resultUnobserved（冻结原版，逐字节不变）
    for (const st of steps) {
      if (!st.actions.submit) continue;
      const stTs = startTsOf.get(st.startSnapSeq), enTs = endTsOf.get(st.endSnapSeq);
      const mySub = actions.find((a) => a.kind === 'submit' && a.ts >= stTs - o.STEP_ACTION_BACK_MS && a.ts <= enTs + 1);
      if (!mySub) continue;
      st.submit = { seq: mySub.seq };
      const nextSnap = sg.members.find((m) => m.ts > mySub.ts);
      if (nextSnap && gidOf(nextSnap) === st.identity) st.resultUnobserved = 1;
    }

    // ---- 23 additive：resultUnobserved 证据反证（仅对冻结已标 1 的步生效）----
    // 口径 B（步级）：步内任一 submit 的提交后限定窗内命中证据 → 整步置 0 + 附加 resultEvidence。
    for (const st of steps) {
      if (!st.resultUnobserved) continue; // additive：冻结判据未标 1 的一律不动
      const stTs = startTsOf.get(st.startSnapSeq), enTs = endTsOf.get(st.endSnapSeq);
      const subs = actions.filter((a) => a.kind === 'submit' && a.ts >= stTs - o.STEP_ACTION_BACK_MS && a.ts <= enTs + 1);
      let hit = null;
      for (const sub of subs) {
        // 辅证据上界：下一 submit.ts（数据驱动，绕开下一轮 submit-before 残差）；无后继 submit 则不设上界
        let upper = Infinity;
        if (o.EVIDENCE_BOUND === 'next-submit') {
          const nb = actions.find((a) => a.kind === 'submit' && a.ts > sub.ts);
          if (nb) upper = nb.ts;
        }
        for (const m of sg.members) {
          if (!(m.ts > sub.ts)) continue;
          const ev = resultEvidenceOf(m, sub.seq);
          if (!ev) continue;
          if (ev.via === 'result-anchor') {
            // 主证据：result 锚点自归因，全段搜索、不设窗（延迟到达也认）
            hit = { snapSeq: m.seq, why: m.why, submitSeq: sub.seq, via: ev.via, bySubmitSeq: ev.bySubmitSeq, valueChanged: ev.valueChanged };
            break;
          }
          // 辅证据（dom-change/after-response + 值变化）：受下一 submit.ts 上界约束，绕开下一轮残差
          if (m.ts > upper) continue;
          hit = { snapSeq: m.seq, why: m.why, submitSeq: sub.seq, via: ev.via, bySubmitSeq: ev.bySubmitSeq, valueChanged: ev.valueChanged };
          break;
        }
        if (hit) break;
      }
      if (hit) {
        st.resultUnobserved = 0;
        st.resultEvidence = hit;
      }
    }
    // 返回标注
    const seen = new Set();
    for (const st of steps) {
      if (seen.has(st.identity)) { st.returnTo = 1; if (st.identity === homeId) st.stepLabel = 'return-home'; }
      seen.add(st.identity);
    }
    return { segment: si + 1, startTs: sg.startTs, endTs: sg.endTs, pageOpenSeq: sg.pageOpenSeq, steps };
  });

  const stepN = flows.reduce((n, f) => n + f.steps.length, 0);
  const resultUnobservedN = flows.reduce((n, f) => n + f.steps.filter((s) => s.resultUnobserved).length, 0);
  return { flows, summary: { segments: flows.length, steps: stepN, resultUnobserved: resultUnobservedN } };
}

module.exports = { extractFlows, DEFAULTS };
