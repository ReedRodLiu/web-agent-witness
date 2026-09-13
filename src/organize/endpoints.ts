/**
 * organize/endpoints.ts — 工单 09 M4：网络接口整理（endpoint 聚类 + WS 帧计数并列 + §7.5 自检）
 *
 * 聚类规则（工单 09 Answer ④ 定案，确定性）：
 *  - endpoint 组 key = method + host + pathPattern；path 归一（数字段→{n}、UUID→{uuid}、
 *    ≥16 位 hex→{hash}）**复用 page-classify.ts 的 normalizeUrlPattern**（不写第二份归一实现）；
 *  - 参数形状 = query **键名**频次（n = 组内携带该键的请求数）——值一律不展开
 *    （值属业务数据，脱敏与展开归工单 10/15；B 类本产物不出现 URL 查询值字面量）；
 *  - 每组的请求/响应计数与状态分布只出事实（statusDist 按 status 首位分类，取不到记 unknown）；
 *  - 触发操作 = 复用 08 归因（correlation.ts 的 fwd 表，不重算）：组级按
 *    (action, basis, causality) 聚合计次，全档逐请求明细在 correlation.json；
 *  - WS：host+path 聚组，帧级计数并列（opens/framesSent/framesReceived/closes）+ src 通道标注，
 *    不做 payload 语义关联（工单 08 Q4）。
 *
 * §7.5 红线内建自检（工单 09 Answer ④）：序列化键黑名单零命中——按**对象属性名**递归检查
 * （黑名单防的是产出面自带的用途/语义字段；URL query 键名等用户数据以「值」形态出现在
 * paramKeys 里，不属于序列化键，不误伤）。命中即抛错 = 整理失败（不得静默，不得如实登记后照写）。
 * 排序全部确定：endpoints 按 calls 降序 + endpoint 字典序、其余键序 = 构造序。
 */
import { normalizeUrlPattern } from './page-classify';
import { actionBareKind, actionNameOf } from './correlation';
import type { CorrelationResult, AnyRow } from './correlation';

/** §7.5 序列化键黑名单（工单 09 原型口径；词表冻结，不新增不改名）。 */
export const BANNED_KEYS = ['purpose', 'use', 'usage', 'meaning', 'semantic', '用途', '语义', '业务含义'] as const;

/**
 * 递归扫描对象树中命中黑名单的**属性名**（只查键名不查值）。
 */
export function scanBannedKeys(node: unknown): string[] {
  const hits: string[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    if (v != null && typeof v === 'object') {
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if ((BANNED_KEYS as readonly string[]).includes(k)) hits.push(k);
        walk(val);
      }
    }
  };
  walk(node);
  return hits;
}

/**
 * §7.5 红线内建自检：命中即抛错（= 整理失败），绝不静默产出。
 */
export function assertNoBannedKeys(node: unknown, label: string): void {
  const hits = scanBannedKeys(node);
  if (hits.length > 0) {
    throw new Error(
      `§7.5 红线自检失败（${label}）：序列化键黑名单命中 ${[...new Set(hits)].join(', ')} —— ` +
      'B 类接口/关联产物不得携带用途或语义字段（工单 09 Answer ④；措辞只到候选因果）',
    );
  }
}

export interface TriggeredByEntry {
  /** 动作标签 = kind + [可见文字/控件路径]（原型 actionLabel 口径，截 40 字符）。 */
  action: string;
  actionKind: string;
  actionName: string;
  basis: string;
  causality: string;
  /** 组内归因到该 (action, basis, causality) 桶的请求数。 */
  count: number;
  /** 桶内全部归因动作 seq（升序）。 */
  actionSeqs: number[];
  /** 桶内全部成员请求 seq（升序 = 证据指针）。 */
  evidence: number[];
}

export interface EndpointEntry {
  /** `method + ' ' + host + pathPattern`（host 不可解析时记 (no-host)）。 */
  endpoint: string;
  method: string;
  host: string | null;
  pathPattern: string;
  /** 组内出现过的资源类型（升序去重）。 */
  resourceTypes: string[];
  /** 组内 net.request 行数。 */
  calls: number;
  /** 配到组的 net.response 行数。 */
  responses: number;
  /** 状态分布（'2xx'/'4xx'/…；status 取不到记 unknown）——只出事实。 */
  statusDist: Record<string, number>;
  /** 参数形状：query 键名频次（n = 组内携带该键的请求数；键名升序）。值不展开。 */
  paramKeys: Array<{ key: string; n: number }>;
  firstTs: number;
  lastTs: number;
  /** 触发操作（复用 08 全档归因的组级聚合；无归因 = 空数组）。 */
  triggeredBy: TriggeredByEntry[];
  /** 组级归因事实：candidate-causality（含 Δ≤300ms 归因）/ time-adjacency-only（有归因但全部 >300ms）/ none。 */
  attributed: 'candidate-causality' | 'time-adjacency-only' | 'none';
  /** 全部成员请求的 timeline seq（时间序）。 */
  evidence: number[];
}

export interface WsEntry {
  endpoint: string;
  host: string | null;
  pathPattern: string;
  /** 信号来源通道标注（net.ws.* 行的 src=ws；与分析侧反向分类 cls 同名不同域——schema 追记⑫(b)）。 */
  src: 'ws';
  opens: number;
  closes: number;
  framesSent: number;
  framesReceived: number;
  /** open/close 行 seq（帧级行按 wsUrl 回查可复核计数）。 */
  evidence: number[];
}

export interface EndpointsSummary {
  endpoints: number;
  requests: number;
  responses: number;
  byAttribution: Record<string, number>;
  ws: { connections: number; opens: number; closes: number; framesSent: number; framesReceived: number };
  /** §7.5 自检结果（assertNoBannedKeys 通过后恒为 0；>0 会先抛错、不落盘）。 */
  bannedKeyHits: number;
}

export interface EndpointsResult {
  endpoints: EndpointEntry[];
  ws: WsEntry[];
  summary: EndpointsSummary;
}

interface GroupAcc {
  method: string;
  host: string | null;
  pathPattern: string;
  resourceTypes: Set<string>;
  calls: number;
  responses: number;
  statusDist: Map<string, number>;
  queryKeys: Map<string, number>;
  firstTs: number;
  lastTs: number;
  reqSeqs: number[];
  /** 每个归因成员的 {reqSeq, actionSeq, actionKind, actionName, basis, causality}。 */
  attributedMembers: Array<{ reqSeq: number; actionSeq: number; actionKind: string; actionName: string; basis: string; causality: string }>;
}

function actionLabel(kind: string, name: string): string {
  return kind + (name ? `[${name.slice(0, 40)}]` : '');
}

/**
 * M4 接口整理。`rows` 按 seq 升序；`corr` = analyzeCorrelation 结果（fwd 表复用，不重算归因）。
 */
export function organizeEndpoints(rows: readonly AnyRow[], corr: CorrelationResult): EndpointsResult {
  const hasSeq = (r: AnyRow): boolean => typeof r.seq === 'number' && Number.isFinite(r.seq);
  const reqRows = rows.filter((r) => r.kind === 'net.request' && hasSeq(r));
  const respRows = rows.filter((r) => r.kind === 'net.response' && hasSeq(r));
  const wsRows = rows.filter((r) => (r.kind === 'net.ws.open' || r.kind === 'net.ws.frame' || r.kind === 'net.ws.close') && hasSeq(r));

  const groups = new Map<string, GroupAcc>();
  const keyByRequestId = new Map<string, string>();

  for (const req of reqRows) {
    const url = String(req.url ?? '');
    const pat = normalizeUrlPattern(url); // 复用 M2 的 path 归一（{n}/{uuid}/{hash}），不写第二份
    const host = pat.host;
    const pathPattern = pat.path ?? url; // 非 URL 形态兜底：原样为 pattern（normalizeUrlPattern 已按段归一）
    const method = String(req.method ?? '');
    const key = `${method} ${host ?? '(no-host)'}${pathPattern}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        method, host, pathPattern,
        resourceTypes: new Set(), calls: 0, responses: 0,
        statusDist: new Map(), queryKeys: new Map(),
        firstTs: req.ts as number, lastTs: req.ts as number, reqSeqs: [], attributedMembers: [],
      };
      groups.set(key, g);
    }
    const reqSeq = req.seq as number;
    g.calls++;
    g.reqSeqs.push(reqSeq);
    if (typeof req.resourceType === 'string' && req.resourceType) g.resourceTypes.add(req.resourceType);
    if ((req.ts as number) < g.firstTs) g.firstTs = req.ts as number;
    if ((req.ts as number) > g.lastTs) g.lastTs = req.ts as number;
    // 参数形状：只记键名（normalizeUrlPattern 的 queryKeys 已去重；值一律不进产物）
    for (const k of pat.queryKeys) g.queryKeys.set(k, (g.queryKeys.get(k) ?? 0) + 1);
    const rid = String(req.requestId ?? '');
    if (rid) keyByRequestId.set(rid, key);
    // 触发操作：复用 08 归因结果（fwd 表 + 动作行索引，均由 correlation.ts 单一定义导出）
    const f = corr.fwd.get(reqSeq);
    if (f && f.actionSeq != null) {
      const act = corr.actionBySeq.get(f.actionSeq);
      const actionKind = act ? (actionBareKind(String(act.kind)) ?? String(act.kind)) : '';
      const actionName = act ? actionNameOf(act) : '';
      g.attributedMembers.push({
        reqSeq,
        actionSeq: f.actionSeq,
        actionKind,
        actionName,
        basis: f.basis === 'none' ? '' : f.basis,
        causality: f.causality,
      });
    }
  }

  // 响应计数与状态分布（按 requestId 配对回组）
  for (const r of respRows) {
    const key = keyByRequestId.get(String(r.requestId ?? ''));
    if (!key) continue;
    const g = groups.get(key);
    if (!g) continue;
    g.responses++;
    const status = typeof r.status === 'number' && Number.isFinite(r.status) ? r.status : 0;
    const cls = status ? String(status)[0] + 'xx' : 'unknown';
    g.statusDist.set(cls, (g.statusDist.get(cls) ?? 0) + 1);
  }

  const endpoints: EndpointEntry[] = [...groups.entries()].map(([key, g]) => {
    // triggeredBy 聚合：按 (action, basis, causality) 分桶；首现序 = 成员请求 seq 序（确定）
    const buckets = new Map<string, TriggeredByEntry>();
    for (const m of g.attributedMembers) {
      const label = actionLabel(m.actionKind, m.actionName);
      const bk = `${label}|${m.basis}|${m.causality}`;
      let b = buckets.get(bk);
      if (!b) {
        b = { action: label, actionKind: m.actionKind, actionName: m.actionName, basis: m.basis, causality: m.causality, count: 0, actionSeqs: [], evidence: [] };
        buckets.set(bk, b);
      }
      b.count++;
      if (!b.actionSeqs.includes(m.actionSeq)) b.actionSeqs.push(m.actionSeq);
      b.evidence.push(m.reqSeq);
    }
    const triggeredBy = [...buckets.values()].map((b) => ({
      ...b,
      actionSeqs: [...b.actionSeqs].sort((a, z) => a - z),
      evidence: [...b.evidence].sort((a, z) => a - z),
    }));
    const hasCandidate = triggeredBy.some((t) => t.causality === 'candidate');
    const attributed: EndpointEntry['attributed'] =
      triggeredBy.length === 0 ? 'none' : hasCandidate ? 'candidate-causality' : 'time-adjacency-only';
    return {
      endpoint: key,
      method: g.method,
      host: g.host,
      pathPattern: g.pathPattern,
      resourceTypes: [...g.resourceTypes].sort(),
      calls: g.calls,
      responses: g.responses,
      statusDist: Object.fromEntries([...g.statusDist.entries()].sort(([a], [z]) => (a < z ? -1 : 1))),
      paramKeys: [...g.queryKeys.entries()].sort(([a], [z]) => (a < z ? -1 : 1)).map(([k, n]) => ({ key: k, n })),
      firstTs: g.firstTs,
      lastTs: g.lastTs,
      triggeredBy,
      attributed,
      evidence: [...g.reqSeqs].sort((a, z) => a - z),
    };
  });
  // 确定排序：calls 降序、并列按 endpoint 字典序
  endpoints.sort((a, z) => (z.calls - a.calls) || (a.endpoint < z.endpoint ? -1 : a.endpoint > z.endpoint ? 1 : 0));

  // WS 组：帧级计数并列 + src 通道标注；无 payload 语义（08 Q4）
  const wsGroups = new Map<string, WsEntry & { openSeqs: number[]; closeSeqs: number[] }>();
  for (const r of wsRows) {
    const wsUrl = String(r.wsUrl ?? '');
    const pat = normalizeUrlPattern(wsUrl);
    const key = `${pat.host ?? '(no-host)'}${pat.path ?? wsUrl}`;
    let g = wsGroups.get(key);
    if (!g) {
      g = { endpoint: key, host: pat.host, pathPattern: pat.path ?? wsUrl, src: 'ws', opens: 0, closes: 0, framesSent: 0, framesReceived: 0, evidence: [], openSeqs: [], closeSeqs: [] };
      wsGroups.set(key, g);
    }
    if (r.kind === 'net.ws.open') {
      g.opens++;
      g.openSeqs.push(r.seq as number);
    } else if (r.kind === 'net.ws.close') {
      g.closes++;
      g.closeSeqs.push(r.seq as number);
    } else if (r.direction === 'received') g.framesReceived++;
    else if (r.direction === 'sent') g.framesSent++;
  }
  const ws: WsEntry[] = [...wsGroups.values()]
    .map(({ openSeqs, closeSeqs, ...rest }) => ({ ...rest, evidence: [...openSeqs, ...closeSeqs] }))
    .sort((a, z) => (a.endpoint < z.endpoint ? -1 : a.endpoint > z.endpoint ? 1 : 0));

  const byAttribution: Record<string, number> = {};
  for (const e of endpoints) byAttribution[e.attributed] = (byAttribution[e.attributed] ?? 0) + 1;

  return {
    endpoints,
    ws,
    summary: {
      endpoints: endpoints.length,
      requests: reqRows.length,
      responses: respRows.length,
      byAttribution,
      ws: {
        connections: ws.length,
        opens: ws.reduce((s, w) => s + w.opens, 0),
        closes: ws.reduce((s, w) => s + w.closes, 0),
        framesSent: ws.reduce((s, w) => s + w.framesSent, 0),
        framesReceived: ws.reduce((s, w) => s + w.framesReceived, 0),
      },
      bannedKeyHits: 0, // assertNoBannedKeys 通过后恒为 0；>0 时 organize-cli 先抛错、不落盘
    },
  };
}
