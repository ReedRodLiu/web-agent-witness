/**
 * organize/flows.ts — 工单 09 M3：操作流程整理（业务访问路径切片与聚合）+ 工单 23 反证扩展
 *
 * 定案来源（实现逐式对齐，偏差仅两处且均如实登记于下）：
 *  - 切片/步/enterVia/returnTo：工单 09 Answer ③（原型 extract-flows.js 逐式移植）——
 *      片段边界 = `action.page-open`（该 page-open 在上一片段末拍之后）∪ 相邻 kept 快照间隔
 *      > FLOW_GAP_MS（冻结 300000）；路径步 = 页面身份（M1 组）变化，同身份连续快照合并停留；
 *      enterVia = 步首拍之前最近 nav/route 行（ENTER_NEAR_MS=10000 窗内 → nav/route，否则
 *      interaction）；步内操作 60s 回看；submit 后本片段第一个 kept 快照身份未变 →
 *      resultUnobserved=1（缺口显式暴露进 coverage.gaps，不假装链路完整）；returnTo/return-home 标注。
 *  - resultUnobserved 反证：工单 23 Answer（口径 B：步级 additive）——仅对冻结判据已标 1 的步评估；
 *      主证据 = snap.mark 行内扁平字段 `bySubmitSeq === 本 submit.seq`（结果态锚点自归因，
 *      无窗全段搜索、延迟到达也认；**行形态以 capture 实现为准**——src/capture/snapshot.ts 落的是
 *      行内 `bySubmitSeq`，非 23 原型假设的嵌套 `result.bySubmitSeq`，工单 23 行文「snap.result.bySubmitSeq」
 *      指即该字段）；辅证据 = `why ∈ {dom-change, after-response}` 且 `valueFp.changed > 0`
 *      （上界 = 下一 submit.ts，全时间线取下一提交行；**显式排除 submit-before 残差**）；
 *      命中 → 置 0 并附 `step.resultEvidence = {snapSeq, why, submitSeq, via, bySubmitSeq?, valueChanged?}`。
 *      只信时间线实际证据（不读任何 run 标记自报）；真漏拍（确无结果态快照）仍如实报 1。
 *      老数据（行内无 bySubmitSeq/valueFp 字段）两条证据路径都不可能命中 → 行为与冻结版
 *      逐字节一致，且不产生 resultEvidence 字段（additive 降级路径，测试锁定）。
 *
 * 与冻结原型的两处**登记偏差**（票 13 修复口径，spec §6 V1 必修 2 / 票 22 carry-over）：
 *  1. **步内动作归属以身份窗口为界**（修复「登录动作串到下一步、起始步 actions={}」）：动作先按
 *     「所在片段 + 所属身份段」归步——owner = 拥有「最大 startTs ≤ 动作 ts」的步（身份区间
 *     [startTs_k, startTs_{k+1})），故步末拍之后、下一步首拍之前的动作（含触发换页的点击/提交）
 *     归**上一步**；冻结原型按「逐步窗口 [startTs−60s, endTs+1] 顺序 find-first」会把这类动作
 *     漏给下一步的 60s 回看窗（票 22 实测缺陷）。
 *  2. **60s（STEP_ACTION_BACK_MS）只是段头回看上限**：仅片段首步可回看收录首拍之前 60s 内的动作
 *     （「起始步 actions 不得为空当动作确实发生过」），且**不越过本片段 page-open 行**（page-open
 *     是跨文档落页锚——锚之前的动作属上一页面，回看越过它会把旧页面动作罩进新片段首步，与串步
 *     同型）。冻结原型把动作域硬卡在 [片段首拍, 片段末拍]，首拍前的动作一概丢失。
 *     未登记的其余语义（切片、enterVia、submit 选取、resultUnobserved 冻结判据、returnTo 段内 seen）
 *     与原型逐式一致；inter-segment 动作（既不在上片段动作域、又越不过下片段回看锚）**如实不归属**
 *     （判据不足不猜）。
 *
 * 确定性：输入按 seq 升序、无 Date.now()/随机/不稳定顺序；同一 raw 反复整理 flows.json 字节一致。
 * Evidence-first：片段带 pageOpenSeq+evidence、步带 evidence（动作/快照/enterVia 行 seq）、
 * resultEvidence 带 snapSeq/submitSeq——全部可回查 raw/timeline.ndjson。
 */
import type { M1Result, SnapRowLike } from './identity-groups';
import type { M2Result } from './page-classify';

/** 步内操作 kind（工单 09 定案 ACTION_KINDS 同表；V1 时间线 kind 带 `action.` 前缀，actions 计数键不带）。 */
const ACTION_STEP_KINDS = ['click', 'input', 'change', 'key', 'paste', 'submit'];
const ACTION_PREFIX = 'action.';

/** M3 三参数（工单 09/20 冻结值经 capture/params.ts organize 组装载；非法值回落由装载方保证）。 */
export interface FlowParams {
  flowGapMs: number;
  enterNearMs: number;
  stepActionBackMs: number;
}

/** 步级反证留痕（schema CHANGELOG 工单23 追记③：仅反证命中时附加；主证据带 bySubmitSeq、辅证据带 valueChanged）。 */
export interface FlowStepResultEvidence {
  /** 携带证据的 kept 快照行 seq。 */
  snapSeq: number;
  /** 该快照行的 why（dom-change / after-response / nav / …）。 */
  why: string | null;
  /** 本步被反证的提交行 seq。 */
  submitSeq: number;
  /** 主证据 result-anchor（自归因锚点）/ 辅证据 value-fp（值变化结果态）。 */
  via: 'result-anchor' | 'value-fp';
  /** 主证据：结果态行内 bySubmitSeq（=== submitSeq）。 */
  bySubmitSeq?: number;
  /** 辅证据：valueFp.changed（>0）。 */
  valueChanged?: number;
}

export interface FlowStep {
  /** 步序（片段内 1 起）。 */
  idx: number;
  /** 页面身份（M1 组 id，pages.json 同键空间）。 */
  identity: string;
  startSnapSeq: number;
  endSnapSeq: number;
  /** 进入方式：步首拍前 ENTER_NEAR_MS 窗内最近 nav/route → nav/route；否则 interaction（页内交互）。 */
  enterVia: 'nav' | 'route' | 'interaction';
  /** enterVia 的证据行 seq（interaction 时缺省）。 */
  enterViaSeq?: number;
  /** 步内全部快照 seq（时间序）。 */
  snaps: number[];
  /** 步内操作计数（click/input/change/key/paste/submit，键不带前缀）；按身份窗口归属（见文件头偏差登记 1/2）。 */
  actions: Record<string, number>;
  /** 步内首个提交行（时间序第一）；多 submit 单步粒度（逐 submit 标注）为 V2 口径 C 候选，不在此展开。 */
  submit: { seq: number } | null;
  /** 1 = 提交后本片段第一个 kept 快照身份未变（结果态未观察到，缺口如实暴露）；反证命中置 0。 */
  resultUnobserved: 0 | 1;
  /** 1 = 该身份在本片段早前出现过（返回/回归；段内判定）。 */
  returnTo: 0 | 1;
  /** 早前同身份步的首拍 seq（returnTo=1 时附带）。 */
  returnToSeq?: number;
  /** return-home = 返回的是 home 身份（M2 双判据一致定案时）。 */
  stepLabel: 'return-home' | null;
  /** 工单 23 反证留痕（仅命中时附加；老数据不产生）。 */
  resultEvidence?: FlowStepResultEvidence;
  /** 步的证据指针 = 快照 + 归属动作（含提交）+ enterVia 行的 timeline seq（升序）。 */
  evidence: number[];
}

export interface Flow {
  /** 片段序（1 起）。 */
  segment: number;
  startTs: number;
  endTs: number;
  /** 本片段的 page-open 锚点行 seq（无则 null——gap 切段 / 会话首段无 page-open）。 */
  pageOpenSeq: number | null;
  /** 片段证据指针 = 成员快照 seq（时间序）。 */
  evidence: number[];
  steps: FlowStep[];
}

export interface M3Result {
  flows: Flow[];
  summary: { segments: number; steps: number; resultUnobserved: number };
}

interface FlowRow {
  kind: string;
  seq: number;
  ts: number;
  [key: string]: unknown;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 主证据读数：结果态锚点（capture 行内扁平 `bySubmitSeq`；自归因 === 本 submit.seq 才认）。 */
function anchorOf(m: SnapRowLike, subSeq: number): number | null {
  const v = m.bySubmitSeq;
  return isNum(v) && v === subSeq ? v : null;
}

/** 辅证据读数：值指纹变化（capture 行形态 `valueFp{fp,n,changed,vSim}`；changed > 0 即值确有变化）。 */
function valueChangedOf(m: SnapRowLike): number | null {
  const vf = m.valueFp;
  if (!vf || typeof vf !== 'object') return null;
  const changed = (vf as { changed?: unknown }).changed;
  return isNum(changed) && changed > 0 ? changed : null;
}

function whyOf(m: SnapRowLike): string | null {
  return typeof m.why === 'string' ? m.why : null;
}

/** 步内部累积形态（输出前剥离）。 */
interface StepAcc {
  idx: number;
  identity: string;
  startSnapSeq: number;
  startTs: number;
  endSnapSeq: number;
  enterVia: FlowStep['enterVia'];
  enterViaSeq: number | null;
  snaps: number[];
  actions: Record<string, number>;
  actionRows: FlowRow[];
  submit: { seq: number } | null;
  resultUnobserved: 0 | 1;
  /** 反证留痕（命中后置入；输出时非空才落字段）。 */
  resultEvidence: FlowStepResultEvidence | null;
}

/**
 * M3 流程切片与聚合。`snapRows` 必须已按 seq 升序（M1 同源输入）；`timelineRows` 为全部可解析
 * 时间线行（seq 升序）；`m1.groupOf` 提供身份时间序列；`m2.summary.home` 提供 return-home 判据。
 */
export function extractFlows(
  m1: M1Result,
  m2: M2Result,
  snapRows: SnapRowLike[],
  timelineRows: Array<Record<string, unknown>>,
  p: FlowParams,
): M3Result {
  const groupOf = m1.groupOf;
  const homeId = m2.summary.home;
  const gidOf = (s: SnapRowLike): string | null => {
    const gi = groupOf.get(s.seq);
    return gi != null && m1.groups[gi] ? m1.groups[gi].id : null;
  };

  // 时间线行（defensive：缺 seq/ts 的行不参与派生——与 M1/M2 的 seq 确定化口径一致）
  const rows = timelineRows.filter(
    (r): r is FlowRow => typeof r.kind === 'string' && isNum(r.seq) && isNum(r.ts),
  );
  const pageOpens = rows.filter((r) => r.kind === 'action.page-open');
  const navRoutes = rows.filter((r) => r.kind === 'action.nav' || r.kind === 'action.route');
  const actions = rows.filter(
    (r) => r.kind.startsWith(ACTION_PREFIX) && ACTION_STEP_KINDS.includes(r.kind.slice(ACTION_PREFIX.length)),
  );
  const submitsAll = actions.filter((a) => a.kind === 'action.submit');

  if (snapRows.length === 0) {
    return { flows: [], summary: { segments: 0, steps: 0, resultUnobserved: 0 } };
  }

  // ---- 片段切分（工单 09 ③：page-open ∪ gap；与原型逐式一致）----
  const segments: Array<{
    startTs: number;
    endTs: number;
    pageOpenSeq: number | null;
    pageOpenTs: number | null;
    members: SnapRowLike[];
  }> = [];
  let seg: (typeof segments)[number] | null = null;
  for (const s of snapRows) {
    // 该快照之前（含同刻）最近的 page-open（ts 判定，同原型：取 seq 序最后一个 ts ≤ 快照 ts 的行；
    // 不做提前 break——page-open 行稀少，且 ts 与 seq 的次序以事实为准不假设单调）
    let po: FlowRow | null = null;
    for (const row of pageOpens) {
      if (row.ts <= s.ts) po = row;
    }
    const gapBreak = seg != null && s.ts - seg.endTs > p.flowGapMs;
    const poBreak = seg != null && po != null && po.ts > seg.endTs;
    if (!seg || gapBreak || poBreak) {
      seg = {
        startTs: s.ts,
        endTs: s.ts,
        pageOpenSeq: po ? po.seq : null,
        pageOpenTs: po ? po.ts : null,
        members: [],
      };
      segments.push(seg);
    }
    seg.endTs = s.ts;
    seg.members.push(s);
  }

  // ---- 片段 → 路径步 + 动作归属 + submit/resultUnobserved + 反证 + returnTo ----
  const flows: Flow[] = segments.map((sg, si) => {
    // 步 = 身份变化（同身份连续快照合并停留）
    const steps: StepAcc[] = [];
    for (const s of sg.members) {
      const id = gidOf(s);
      if (id == null) continue; // 防御（M1 对每个快照必有组；缺组快照不臆测归属）
      const cur = steps[steps.length - 1];
      if (cur && cur.identity === id) {
        cur.endSnapSeq = s.seq;
        cur.snaps.push(s.seq);
        continue;
      }
      // enterVia：步首拍之前最近 nav/route 行（seq 序），ts 距离 ≤ ENTER_NEAR_MS → nav/route
      let lastNavRoute: FlowRow | null = null;
      for (const nr of navRoutes) {
        if (nr.seq < s.seq) lastNavRoute = nr;
        else break;
      }
      let enterVia: FlowStep['enterVia'] = 'interaction';
      let enterViaSeq: number | null = null;
      if (lastNavRoute && s.ts - lastNavRoute.ts <= p.enterNearMs) {
        enterVia = lastNavRoute.kind === 'action.nav' ? 'nav' : 'route';
        enterViaSeq = lastNavRoute.seq;
      }
      steps.push({
        idx: steps.length + 1,
        identity: id,
        startSnapSeq: s.seq,
        startTs: s.ts,
        endSnapSeq: s.seq,
        enterVia,
        enterViaSeq,
        snaps: [s.seq],
        actions: {},
        actionRows: [],
        submit: null,
        resultUnobserved: 0,
        resultEvidence: null,
      });
    }

    // 步内动作归属（票 13 修复口径，见文件头偏差登记 1/2）：
    //   片段动作域 = [segActBegin, sg.endTs]；segActBegin = max(首拍 ts − STEP_ACTION_BACK_MS, 本片段 page-open ts)。
    //   owner = 拥有「最大 startTs ≤ a.ts」的步（身份区间 [startTs_k, startTs_{k+1})）；
    //   a.ts < startTs_1 → 首步（段头回看，已过 60s 上限与 page-open 锚）。
    const segActBegin = Math.max(
      sg.members[0].ts - p.stepActionBackMs,
      sg.pageOpenTs ?? Number.NEGATIVE_INFINITY,
    );
    for (const a of actions) {
      if (a.ts < segActBegin || a.ts > sg.endTs) continue; // 片段外动作如实不归属（不跨片段罩进）
      let owner: StepAcc | null = null;
      for (let i = steps.length - 1; i >= 0; i--) {
        if (steps[i].startTs <= a.ts) {
          owner = steps[i];
          break;
        }
      }
      if (owner == null && steps.length > 0) owner = steps[0]; // 段头回看（a.ts < startTs_1）
      if (owner == null) continue;
      const key = a.kind.slice(ACTION_PREFIX.length);
      owner.actions[key] = (owner.actions[key] || 0) + 1;
      owner.actionRows.push(a);
    }

    // submit 标注 + resultUnobserved（冻结判据，工单 09 ③ 逐式一致）
    for (const st of steps) {
      const mySubs = st.actionRows.filter((a) => a.kind === 'action.submit');
      if (mySubs.length === 0) continue;
      const mySub = mySubs[0]; // 时间序首个提交（多 submit 单步粒度为 V2 口径 C 候选）
      st.submit = { seq: mySub.seq };
      const nextSnap = sg.members.find((m) => m.ts > mySub.ts);
      if (nextSnap && gidOf(nextSnap) === st.identity) st.resultUnobserved = 1;
    }

    // ---- 工单 23 additive：resultUnobserved 证据反证（仅对冻结已标 1 的步生效；口径 B 步级）----
    for (const st of steps) {
      if (!st.resultUnobserved) continue; // 冻结判据未标 1 的一律不动（additive 边界）
      const mySubs = st.actionRows.filter((a) => a.kind === 'action.submit');
      let hit: FlowStepResultEvidence | null = null;
      for (const sub of mySubs) {
        // 辅证据上界 = 下一 submit 行 ts（全时间线；无后继 → 无上界）。数据驱动：固定常数窗
        // 两头不讨好（实测 result 间隔 max 11386ms > submit 间隔 min 2518ms）；该上界天然把
        // 下一轮 submit-before 残差挡在窗外（工单 23 Answer Q1 表）。
        const nextSub = submitsAll.find((a) => a.ts > sub.ts);
        const upper = nextSub ? nextSub.ts : Number.POSITIVE_INFINITY;
        for (const m of sg.members) {
          if (!(m.ts > sub.ts)) continue;
          const anchor = anchorOf(m, sub.seq);
          if (anchor != null) {
            // 主证据：自归因锚点，无窗全段搜索（延迟到达也认）
            hit = { snapSeq: m.seq, why: whyOf(m), submitSeq: sub.seq, via: 'result-anchor', bySubmitSeq: anchor };
            break;
          }
          const vc = valueChangedOf(m);
          if (vc == null) continue;
          const why = whyOf(m);
          // 辅证据：显式排除 submit-before（残差陷阱）；受下一 submit.ts 上界约束
          if (why !== 'dom-change' && why !== 'after-response') continue;
          if (m.ts > upper) continue;
          hit = { snapSeq: m.seq, why, submitSeq: sub.seq, via: 'value-fp', valueChanged: vc };
          break;
        }
        if (hit) break;
      }
      if (hit) {
        st.resultUnobserved = 0;
        st.resultEvidence = hit;
      }
    }

    // 返回标注（段内 seen；stepLabel 只在返回步上标）
    const seen = new Map<string, number>(); // identity → 首个同身份步的 startSnapSeq
    const outSteps: FlowStep[] = steps.map((st) => {
      const first = seen.get(st.identity);
      let returnTo: 0 | 1 = 0;
      let returnToSeq: number | null = null;
      let stepLabel: FlowStep['stepLabel'] = null;
      if (first != null) {
        returnTo = 1;
        returnToSeq = first;
        if (st.identity === homeId) stepLabel = 'return-home';
      } else {
        seen.set(st.identity, st.startSnapSeq);
      }
      // 步证据 = 快照 + 归属动作（含提交）+ enterVia 行（升序去重）
      const ev = new Set<number>(st.snaps);
      for (const a of st.actionRows) ev.add(a.seq);
      if (st.enterViaSeq != null) ev.add(st.enterViaSeq);
      return {
        idx: st.idx,
        identity: st.identity,
        startSnapSeq: st.startSnapSeq,
        endSnapSeq: st.endSnapSeq,
        enterVia: st.enterVia,
        ...(st.enterViaSeq != null ? { enterViaSeq: st.enterViaSeq } : {}),
        snaps: st.snaps,
        actions: st.actions,
        submit: st.submit,
        resultUnobserved: st.resultUnobserved,
        returnTo,
        ...(returnToSeq != null ? { returnToSeq } : {}),
        stepLabel,
        ...(st.resultEvidence ? { resultEvidence: st.resultEvidence } : {}),
        evidence: [...ev].sort((a, b) => a - b),
      };
    });

    return {
      segment: si + 1,
      startTs: sg.startTs,
      endTs: sg.endTs,
      pageOpenSeq: sg.pageOpenSeq,
      evidence: sg.members.map((m) => m.seq),
      steps: outSteps,
    };
  });

  const stepN = flows.reduce((n, f) => n + f.steps.length, 0);
  const resultUnobservedN = flows.reduce((n, f) => n + f.steps.filter((s) => s.resultUnobserved).length, 0);
  return { flows, summary: { segments: flows.length, steps: stepN, resultUnobserved: resultUnobservedN } };
}
