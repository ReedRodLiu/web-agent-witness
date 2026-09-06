/**
 * extract-flows.js — 工单09 M3：操作流程整理（业务访问路径切片与聚合）
 *
 * 切片规则（确定性）：
 *   - 片段边界：(a) 新的 page-open（跨文档导航，发生在上一 kept 快照之后）；
 *     (b) 相邻 kept 快照间隔 > FLOW_GAP_MS（默认 300000 = 5min，待拍板）→ 时间断层新片段。
 *   - 路径步进粒度：页面身份（M1 组）变化 = 新步；同身份连续快照 = 停留（合并同一步）。
 *   - enterVia：步起点快照之前最近的 nav / route 行判定（10s 内：nav → 'nav'，route → 'route'，
 *     否则 'interaction' 页内交互；窗口待拍板）。route 行 kind='route'，跨文档为 kind='nav'。
 *
 * 聚合规则：
 *   - 步内操作摘要：click/input/change/key/paste/submit 计数（落在 [步首快照−60s, 步尾快照]
 *     窗口；60s 缓冲吸收步间操作，待拍板）。
 *   - submit 步：窗口内 action.submit → step.submit={seq}；「提交后状态」= submit 后本片段内
 *     第一个 kept 快照，若其身份与提交步身份相同 → resultUnobserved=1（可观察事实：未见独立
 *     结果态快照；F4+F5 已知缺口在此显式暴露给覆盖报告，不假装链路完整）。
 *   - 返回：步目标身份在本片段早前出现过 → returnTo=1；目标身份 == summary.home →
 *     stepLabel='return-home'（开发计划 §7.4「返回首页」的确定性观察版）。
 */
'use strict';
const ACTION_STEP_KINDS = ['click', 'input', 'change', 'key', 'paste', 'submit'];

const DEFAULTS = { FLOW_GAP_MS: 300000, ENTER_NEAR_MS: 10000, STEP_ACTION_BACK_MS: 60000 };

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
    // submit 标注 + resultUnobserved
    for (const st of steps) {
      if (!st.actions.submit) continue;
      const stTs = startTsOf.get(st.startSnapSeq), enTs = endTsOf.get(st.endSnapSeq);
      const mySub = actions.find((a) => a.kind === 'submit' && a.ts >= stTs - o.STEP_ACTION_BACK_MS && a.ts <= enTs + 1);
      if (!mySub) continue;
      st.submit = { seq: mySub.seq };
      const nextSnap = sg.members.find((m) => m.ts > mySub.ts);
      if (nextSnap && gidOf(nextSnap) === st.identity) st.resultUnobserved = 1;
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
