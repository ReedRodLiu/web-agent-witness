/**
 * organize/correlation.ts — 工单 08 双向归因的 V1 承载（票 14 M4）
 *
 * 语义权威 = 工单 08 Answer Q1–Q4（HITL 拍板）；算法形态逐式对齐原型
 * `.scratch/v1-roadmap/prototypes/08-correlation-model/src/analyze-attribution.js`，
 * 仅做 V1 行形态适配（kind 带 `action.`/`net.` 前缀、net.response 以 `requestId` 配对、
 * 请求起点 epoch 由响应行 `timing.start` 权威承载——08 F7 additive 澄清）。
 * 工单 09 Answer ④ 明确「触发操作 = 复用 08 analyzeRun 全档，不重写归因器」——本模块即
 * V1 侧的唯一归因实现（ACTION_KINDS 单一定义处，工单 09 S4「由 08 单一导出」）。
 *
 * 定案要点（实现不得偏离）：
 *  - 正向归因（Q1）：白名单 `xhr/fetch/document`（其余资源只留时间线并列，不归因）；
 *    窗口 `[start − POST_MS, start + PRE_MS]` 取最近动作（PRE_MS=150 时钟偏差容忍 /
 *    POST_MS=1500 动作→请求最大间隔，从 params attribution 组读、「待补样」不得擅改）；
 *    basis 三档：url-evidence（submit.target.action / click.target.href 与请求 URL 同路，
 *    确定性观察）＞ window（唯一候选）＞ last-of-many（多候选取最近 + alts 留痕）；
 *    窗内无动作 = 不归因（无条目，只说「无归因」，不臆测「系统自动」）。
 *  - 候选因果分级：Δ = 请求起点 − 动作 ts；Δ ≤ TIME_ADJACENCY_MS(300ms) = candidate，
 *    Δ > 300ms = time-adjacency-only（只标时间邻近、并列不断言）。误归因实锤全是 Δ>900ms
 *    的周期埋点——分级即为此设，到达序线索（byActionSeq）不进本产物（与因果不混写）。
 *  - 反向关联（Q2）：窗口 =（前 kept 快照 ts, 本快照 ts]。前 kept 快照按快照行自带的
 *    `sim.prevSeq`（06/票 05 的同页 kept 链，证据优先于重算）；首拍无 prevSeq 时回退其前
 *    最近的 `action.page-open`（不用 nav 行：其时刻 ≈ 提交时刻会把 document 响应排除在窗外），
 *    再无则 0（会话起点）。候选 = 白名单响应（nav 快照只看 document）按
 *    `timing.responseEnd ∈ (lb, snap.ts]`（下界开、上界闭）。恰一 = single；多条 = multi:N
 *    列**全部**候选 seq（不替分析方选主）；零条 → 窗内有 WS 收帧 = ws，否则 other；
 *    manual-save（用户主动）与 submit-before（前置态快照）不参与反向。
 *  - 全链（Q3）：反向唯一响应 ↔ 其请求 ↔ 请求的正向归因动作 三环齐 → chain（候选因果，
 *    complete=1 只表示时序齐整，非业务语义断言）。
 *  - 多标签边界（如实登记）：snap.mark 行不带 pageId，反向候选不做页级排除——跨页并列由
 *    multi:N 如实承载（preserve ambiguity 优先于启发式收窄）。
 *  - 因果词表只有候选强度分级（candidate / time-adjacency-only + basis 三档），不设确认级
 *    （V1 无业务确认通道，§7.5 不臆测）。
 */
import type { AttributionParams } from '../capture/params';

/** 归因候选的动作 kind（工单 08 定案 8 种；`action.` 前缀为 V1 kind 形态）。单一导出处——消费方不得另抄一份。 */
export const ACTION_KINDS = ['click', 'contextmenu', 'input', 'change', 'submit', 'key', 'paste', 'focus'] as const;

/** 正向归因资源类型白名单（工单 08 Q1 定案；eventsource 等只留时间线并列）。 */
export const ATTR_WHITELIST = ['xhr', 'fetch', 'document'] as const;

/** nav 快照的反向候选资源类型（工单 08：nav 快照只看 document）。 */
export const NAV_TYPES = ['document'] as const;

/** 反向关联排除的快照 why（工单 08 Q2：manual-save 用户主动 / submit-before 前置态）。 */
export const REVERSE_WHY_EXCLUDE = ['manual-save', 'submit-before'] as const;

export type Basis = 'url-evidence' | 'window' | 'last-of-many' | 'none';
export type Causality = 'candidate' | 'time-adjacency-only' | 'unknown';

/** 任一行形态（organize 只读 raw 的可解析行；字段按各 capture 模块落行口径）。 */
export type AnyRow = Record<string, unknown>;

export interface CorrelateOptions {
  preMs: number;
  postMs: number;
  timeAdjacencyMs: number;
}

/** 归因参数的便捷装载（冻结值兜底由 params 纪律保证；此处只透传）。 */
export function correlateOptionsFromAttribution(a: AttributionParams): CorrelateOptions {
  return { preMs: a.PRE_MS, postMs: a.POST_MS, timeAdjacencyMs: a.TIME_ADJACENCY_MS };
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** `action.click` → `click`；非 `action.*` 行返回 null（单一导出处，工单 09 S4）。 */
export function actionBareKind(kind: string): string | null {
  return kind.startsWith('action.') ? kind.slice('action.'.length) : null;
}

function isAttributionAction(kind: string): boolean {
  const bare = actionBareKind(kind);
  return bare != null && (ACTION_KINDS as readonly string[]).includes(bare);
}

/** URL 同路判据（08 原型口径）：pathname 相等且非「双双为根」。相对 URL 以 http://x 兜底解析。 */
function sameUrlPath(a: string, b: string): boolean {
  try {
    const ua = new URL(a, 'http://x');
    const ub = new URL(b, 'http://x');
    return ua.pathname === ub.pathname && (ua.pathname !== '/' || ub.pathname !== '/');
  } catch {
    return false;
  }
}

/** 候选因果分级（工单 08：Δ≤TIME_ADJACENCY_MS=候选因果；Δ> = 只标时间邻近；Δ 未知 = unknown）。 */
export function causalityOf(deltaMs: number | null, timeAdjacencyMs: number): Causality {
  if (deltaMs == null) return 'unknown';
  return deltaMs <= timeAdjacencyMs ? 'candidate' : 'time-adjacency-only';
}

/** 正向归因内部记录（fwd 表值；actionSeq=null = 不归因，附原因）。 */
export interface ForwardRec {
  actionSeq: number | null;
  basis: Basis;
  alts: number[];
  deltaMs: number | null;
  /** 候选因果分级（Δ≤timeAdjacencyMs = candidate；> = time-adjacency-only）。 */
  causality: Causality;
  /** 不归因原因（type-not-attributed = 白名单外；no-action-in-window = 窗内无动作）。 */
  reason?: string;
}

export interface ForwardEntry {
  reqSeq: number;
  requestId: string;
  actionSeq: number;
  actionKind: string;
  actionName: string;
  basis: Exclude<Basis, 'none'>;
  /** 时间窗内除主归因动作外的其余候选动作 seq（多候选并列留痕，不选主）。 */
  alts: number[];
  deltaMs: number | null;
  causality: Causality;
  /** [请求 seq, 主候选动作 seq, …alts]。 */
  evidence: number[];
}

export interface ReverseEntry {
  snapSeq: number;
  snapshotId: string | null;
  why: string;
  /** single | multi:N | ws | other（工单 08 Q2 四分类 = 08 src 信号源分类的分析侧形态）。 */
  cls: string;
  /** 窗口内白名单响应行 seq（multi 列全部候选、不选主；ws/other 为空）。 */
  candidates: number[];
  /** 窗口内 WS 收帧数（仅 cls=ws 时 > 0）。 */
  wsFrames: number;
  /** 窗口下界（前 kept 快照 ts / page-open ts；0 = 会话起点）。 */
  windowStart: number;
  /** [快照 seq, …候选响应 seq, …WS 帧 seq]。 */
  evidence: number[];
}

export interface ChainEntry {
  actionSeq: number;
  actionKind: string;
  actionName: string;
  reqSeq: number;
  fwdBasis: Exclude<Basis, 'none'>;
  fwdDeltaMs: number | null;
  fwdCausality: Causality;
  respSeq: number;
  respStatus: number;
  respMs: number | null;
  snapSeq: number;
  snapWhy: string;
  /** 1 = 时序齐整（act ≤ 请求起点 ≤ responseEnd 方向成立）；仍属候选因果，非语义断言。 */
  complete: 0 | 1;
  /** [动作 seq, 请求 seq, 响应 seq, 快照 seq]。 */
  evidence: number[];
}

export interface CorrelationSummary {
  actions: number;
  requests: {
    total: number;
    whitelisted: number;
    attributed: number;
    nonWhitelisted: number;
    noActionInWindow: number;
    byBasis: Record<string, number>;
    byCausality: Record<string, number>;
  };
  reverse: {
    participating: number;
    excluded: number;
    byClass: Record<string, number>;
  };
  chains: { assembled: number; complete: number };
  /** §7.5 键黑名单自检结果（organize-cli 内建自检通过后恒 0；>0 先抛错、不落盘）。 */
  bannedKeyHits: number;
}

export interface CorrelationResult {
  /** req.seq → 正向归因内部记录（endpoints 组级聚合复用；不落 B 类）。 */
  fwd: Map<number, ForwardRec>;
  /** action seq → 动作行（endpoints 组级聚合复用；不落 B 类）。 */
  actionBySeq: Map<number, AnyRow>;
  /** 本次生效的邻近分界 ms（endpoints 组级聚合复用）。 */
  timeAdjacencyMs: number;
  forward: ForwardEntry[];
  reverse: ReverseEntry[];
  chains: ChainEntry[];
  summary: CorrelationSummary;
}

/** 动作对象的可读名：target.name 优先、target.path 兜底（原型 actionLabel 的取名口径）。 */
export function actionNameOf(row: AnyRow): string {
  const t = row.target as { name?: unknown; path?: unknown } | undefined;
  const n = t && typeof t === 'object' ? (typeof t.name === 'string' ? t.name : typeof t.path === 'string' ? t.path : '') : '';
  return n;
}

/**
 * 工单 08 双向归因（正向 + 反向 + 全链）。`rows` 必须按 seq 升序（organize 管线已保证）。
 * 因果只到候选级：本函数产出的所有条目都带可回查的 evidence seq。
 */
export function analyzeCorrelation(rows: readonly AnyRow[], opts: CorrelateOptions): CorrelationResult {
  const { preMs, postMs, timeAdjacencyMs } = opts;

  const hasSeq = (r: AnyRow): boolean => num(r.seq) != null;
  const actions = rows.filter((r) => hasSeq(r) && isAttributionAction(String(r.kind)));
  const reqRows = rows.filter((r) => r.kind === 'net.request' && hasSeq(r));
  const respRows = rows.filter((r) => r.kind === 'net.response' && hasSeq(r));
  const snapRows = rows.filter((r) => r.kind === 'snap.mark' && hasSeq(r));
  const wsRecv = rows.filter((r) => r.kind === 'net.ws.frame' && r.direction === 'received' && hasSeq(r));

  // 请求起点 epoch：由配对响应行 timing.start 权威承载（08 F7 additive 澄清；response 事件时刻
  // timing 不可得的问题 V1 已通过 requestfinished 落行解决）；无响应行（失败请求）兜底 req.ts。
  const respStartByRequestId = new Map<string, number>();
  for (const r of respRows) {
    const rid = String(r.requestId ?? '');
    if (!rid || respStartByRequestId.has(rid)) continue;
    const start = num((r.timing as { start?: unknown } | undefined)?.start);
    if (start != null && start > 0) respStartByRequestId.set(rid, start);
  }

  // ---------- 正向归因（Q1） ----------
  const fwd = new Map<number, ForwardRec>();
  for (const req of reqRows) {
    const reqSeq = num(req.seq)!;
    const resourceType = String(req.resourceType ?? '');
    if (!(ATTR_WHITELIST as readonly string[]).includes(resourceType)) {
      fwd.set(reqSeq, { actionSeq: null, basis: 'none', alts: [], deltaMs: null, causality: 'unknown', reason: 'type-not-attributed' });
      continue;
    }
    const rid = String(req.requestId ?? '');
    const start = respStartByRequestId.get(rid) ?? num(req.ts) ?? 0;
    // 窗口 [start − POST_MS, start + PRE_MS]（PRE = 动作晚于请求起点的时钟偏差容忍）
    const win = actions.filter((a) => (a.ts as number) >= start - postMs && (a.ts as number) <= start + preMs);
    if (win.length === 0) {
      fwd.set(reqSeq, { actionSeq: null, basis: 'none', alts: [], deltaMs: null, causality: 'unknown', reason: 'no-action-in-window' });
      continue;
    }
    const last = win[win.length - 1]; // rows 按 seq 升序 → 窗口内最后一条 = 最近动作
    let basis: Basis = win.length > 1 ? 'last-of-many' : 'window';
    const lastKind = actionBareKind(String(last.kind));
    const target = last.target as { action?: unknown; href?: unknown } | undefined;
    const reqUrl = String(req.url ?? '');
    // url 证据升级（确定性观察，非臆测）：submit 的 form action / click 的 href 与请求 URL 同路
    if (lastKind === 'submit' && target && typeof target.action === 'string' && sameUrlPath(target.action, reqUrl)) {
      basis = 'url-evidence';
    } else if (lastKind === 'click' && target && typeof target.href === 'string' && sameUrlPath(target.href, reqUrl)) {
      basis = 'url-evidence';
    }
    const deltaMs = start - (last.ts as number);
    fwd.set(reqSeq, {
      actionSeq: num(last.seq)!,
      basis,
      alts: win.length > 1 ? win.slice(0, -1).map((a) => num(a.seq)!) : [],
      deltaMs,
      causality: causalityOf(deltaMs, timeAdjacencyMs),
    });
  }

  const actionBySeq = new Map(actions.map((a) => [num(a.seq)!, a]));
  const forward: ForwardEntry[] = [];
  for (const req of reqRows) {
    const rec = fwd.get(num(req.seq)!);
    if (!rec || rec.actionSeq == null) continue;
    const act = actionBySeq.get(rec.actionSeq)!;
    forward.push({
      reqSeq: num(req.seq)!,
      requestId: String(req.requestId ?? ''),
      actionSeq: rec.actionSeq,
      actionKind: actionBareKind(String(act.kind)) ?? String(act.kind),
      actionName: actionNameOf(act),
      basis: rec.basis as Exclude<Basis, 'none'>,
      alts: rec.alts,
      deltaMs: rec.deltaMs,
      causality: causalityOf(rec.deltaMs, timeAdjacencyMs),
      evidence: [num(req.seq)!, rec.actionSeq, ...rec.alts],
    });
  }

  // ---------- 反向关联（Q2） ----------
  const snapBySeq = new Map(snapRows.map((s) => [num(s.seq)!, s]));
  const reverse: ReverseEntry[] = [];
  let excluded = 0;
  for (const s of snapRows) {
    const snapSeq = num(s.seq)!;
    const snapTs = s.ts as number;
    const why = String(s.why ?? '');
    if ((REVERSE_WHY_EXCLUDE as readonly string[]).includes(why)) {
      excluded++;
      continue; // manual-save（用户主动）/ submit-before（前置态）不参与反向（08 Q2 定案）
    }
    // 下界：前 kept 快照（行内 sim.prevSeq —— 06/票 05 的同页 kept 链）；缺失回退最近 page-open，再无则 0
    let lb = 0;
    const prevSeq = num((s.sim as { prevSeq?: unknown } | undefined)?.prevSeq);
    let lbFromPrev = false;
    if (prevSeq != null) {
      const prev = snapBySeq.get(prevSeq);
      const prevTs = prev ? num(prev.ts) : null;
      if (prev && prevTs != null && prevTs < snapTs) {
        lb = prevTs;
        lbFromPrev = true;
      }
    }
    if (!lbFromPrev) {
      const pre = rows.filter((r) => r.kind === 'action.page-open' && num(r.seq) != null && num(r.seq)! < snapSeq);
      lb = pre.length ? (pre[pre.length - 1].ts as number) : 0;
    }
    const types: readonly string[] = why === 'nav' ? NAV_TYPES : ATTR_WHITELIST;
    const cands = respRows.filter((r) => {
      if (!types.includes(String(r.resourceType ?? ''))) return false;
      const end = num((r.timing as { responseEnd?: unknown } | undefined)?.responseEnd);
      return end != null && end > lb && end <= snapTs;
    });
    let cls: string;
    let wsSeqs: number[] = [];
    if (cands.length === 1) cls = 'single';
    else if (cands.length > 1) cls = 'multi:' + cands.length;
    else {
      wsSeqs = wsRecv.filter((w) => (w.ts as number) > lb && (w.ts as number) <= snapTs).map((w) => num(w.seq)!);
      cls = wsSeqs.length > 0 ? 'ws' : 'other';
    }
    reverse.push({
      snapSeq,
      snapshotId: typeof s.snapshotId === 'string' ? s.snapshotId : null,
      why,
      cls,
      candidates: cands.map((c) => num(c.seq)!),
      wsFrames: wsSeqs.length,
      windowStart: lb,
      evidence: [snapSeq, ...cands.map((c) => num(c.seq)!), ...wsSeqs],
    });
  }

  // ---------- 全链组装（Q3：候选因果，非业务语义断言） ----------
  const respBySeq = new Map(respRows.map((r) => [num(r.seq)!, r]));
  const reqByRequestId = new Map(reqRows.map((r) => [String(r.requestId ?? ''), r]));
  const chains: ChainEntry[] = [];
  for (const rev of reverse) {
    if (rev.candidates.length !== 1) continue;
    const resp = respBySeq.get(rev.candidates[0]);
    if (!resp) continue;
    const req = reqByRequestId.get(String(resp.requestId ?? ''));
    if (!req) continue;
    const f = fwd.get(num(req.seq)!);
    if (!f || f.actionSeq == null) continue;
    const act = actionBySeq.get(f.actionSeq);
    if (!act) continue;
    const respTiming = resp.timing as { start?: unknown; responseEnd?: unknown } | undefined;
    const respStart = num(respTiming?.start);
    const respEnd = num(respTiming?.responseEnd);
    const reqStart = respStart ?? num(req.ts) ?? 0;
    const actTs = act.ts as number;
    chains.push({
      actionSeq: f.actionSeq,
      actionKind: actionBareKind(String(act.kind)) ?? String(act.kind),
      actionName: actionNameOf(act),
      reqSeq: num(req.seq)!,
      fwdBasis: f.basis as Exclude<Basis, 'none'>,
      fwdDeltaMs: f.deltaMs,
      fwdCausality: causalityOf(f.deltaMs, timeAdjacencyMs),
      respSeq: num(resp.seq)!,
      respStatus: num(resp.status) ?? 0,
      respMs: respStart != null && respEnd != null ? respEnd - respStart : null,
      snapSeq: rev.snapSeq,
      snapWhy: rev.why,
      complete: actTs <= reqStart && respEnd != null && respEnd >= actTs ? 1 : 0,
      evidence: [f.actionSeq, num(req.seq)!, num(resp.seq)!, rev.snapSeq],
    });
  }

  // ---------- 汇总（只出事实） ----------
  const byBasis: Record<string, number> = {};
  const byCausality: Record<string, number> = {};
  let attributed = 0;
  let noActionInWindow = 0;
  for (const rec of fwd.values()) {
    if (rec.actionSeq != null) {
      attributed++;
      byBasis[rec.basis] = (byBasis[rec.basis] ?? 0) + 1;
      const c = causalityOf(rec.deltaMs, timeAdjacencyMs);
      byCausality[c] = (byCausality[c] ?? 0) + 1;
    } else if (rec.reason === 'no-action-in-window') {
      noActionInWindow++;
    }
  }
  const byClass: Record<string, number> = {};
  for (const rev of reverse) byClass[rev.cls] = (byClass[rev.cls] ?? 0) + 1;
  const whitelisted = [...fwd.values()].filter((r) => r.reason !== 'type-not-attributed').length;

  return {
    fwd,
    actionBySeq,
    timeAdjacencyMs,
    forward,
    reverse,
    chains,
    summary: {
      actions: actions.length,
      requests: {
        total: reqRows.length,
        whitelisted,
        attributed,
        nonWhitelisted: reqRows.length - whitelisted,
        noActionInWindow,
        byBasis,
        byCausality,
      },
      reverse: { participating: reverse.length, excluded, byClass },
      chains: { assembled: chains.length, complete: chains.filter((c) => c.complete === 1).length },
      bannedKeyHits: 0, // organize-cli 的 assertNoBannedKeys 通过后回填实际扫描数（恒 0；>0 不落盘）
    },
  };
}
