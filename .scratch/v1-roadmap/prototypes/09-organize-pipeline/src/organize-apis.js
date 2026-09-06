/**
 * organize-apis.js — 工单09 M4：网络接口整理（聚类 + 08 归因复用）
 *
 * 聚类规则（确定性）：
 *   - endpoint 组 key = method + host + pathPattern；pathPattern = path 段归一
 *     （纯数字段 → {n}；UUID → {uuid}；≥16 位 hex → {hash}）。
 *   - 参数形状 = query 键名集合 + 出现频次（**只记键名，不展开值**——值属业务数据，
 *     其脱敏与展开归 10）；body 只记有无与大小，不解析内容。
 *   - WS：host+path 聚组，帧计数与方向统计；**不做 payload 语义关联**（08 定案）。
 *
 * 触发操作标注（复用 08，不重写归因器）：
 *   - 直接复用 analyze-attribution.js 的 analyzeRun()：fwd Map（req.seq → {actionSeq, basis,
 *     alts, deltaMs}）。basis 词表 = url-evidence / window / last-of-many / none（08 定案，
 *     候选因果分级，无「已确认因果」级）。
 *   - 组级聚合：distinct (actionKind + actionName + basis) 计次；无归因 → attributed:'none'
 *     （只说「窗内无操作记录」，不写「系统自动」等臆测）。
 *
 * §7.5 红线（硬约束，selftest 锁门）：接口条目**不得包含用途/语义字段**——序列化键黑名单
 *   purpose / use / usage / meaning / 用途 / 语义 不允许出现在 endpoints/correlation 产物。
 */
'use strict';
const { analyzeRun } = require('../../08-correlation-model/src/analyze-attribution.js');

const ATTR_WHITELIST = ['xhr', 'fetch', 'document']; // 与 08 默认一致
// 与 08 analyze-attribution.js 的 ACTION_KINDS 同表（8 种；漏 focus/contextmenu 会产生裸 seq 归因标注）
const ACTION_KINDS = ['click', 'contextmenu', 'input', 'change', 'submit', 'key', 'paste', 'focus'];

// 08 词表因果分级：Δ≤300ms = 候选因果；>300ms = 只标时间邻近（并列不断言）
function causalityNote(deltaMs) {
  if (deltaMs == null) return 'unknown';
  return deltaMs <= 300 ? 'candidate' : 'time-adjacency-only';
}

function normalizePathSegs(pathname) {
  return pathname.split('/').map((s) => {
    if (/^\d+$/.test(s)) return '{n}';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return '{uuid}';
    if (/^[0-9a-f]{16,}$/i.test(s)) return '{hash}';
    return s;
  }).join('/');
}

function actionLabel(a) {
  if (!a) return '';
  const nm = (a.target && (a.target.name || a.target.path)) || (a.tgt && a.tgt.name) || '';
  return a.kind + (nm ? `[${String(nm).slice(0, 40)}]` : '');
}

function organizeApis(lines, opts) {
  const whitelist = (opts && opts.whitelist) || ATTR_WHITELIST;
  const att = analyzeRun(lines, opts && opts.attribution); // 08 归因器复用（fwd/rev/chains）
  const reqBySeq = new Map(lines.filter((r) => r.kind === 'net.request').map((r) => [r.seq, r]));
  const actionBySeq = new Map(lines.filter((r) => ACTION_KINDS.includes(r.kind)).map((r) => [r.seq, r]));

  const groups = new Map(); // key → endpoint
  for (const req of lines.filter((r) => r.kind === 'net.request')) {
    let host = null, pathPattern = null, queryKeys = [];
    try {
      const u = new URL(req.url);
      host = u.host;
      pathPattern = normalizePathSegs(u.pathname);
      queryKeys = [...u.searchParams.keys()];
    } catch (e) { pathPattern = req.url; }
    const key = req.method + ' ' + host + pathPattern;
    if (!groups.has(key)) groups.set(key, {
      endpoint: key, method: req.method, host, pathPattern,
      resourceTypes: new Set(), calls: 0, statusDist: {}, queryKeys: {}, bodyN: 0, bodyBytes: 0,
      firstTs: req.ts, lastTs: req.ts, attributed: 'none', triggeredBy: [], reqSeqs: []
    });
    const g = groups.get(key);
    g.calls++; g.reqSeqs.push(req.seq);
    if (req.resourceType) g.resourceTypes.add(req.resourceType);
    g.lastTs = Math.max(g.lastTs, req.ts);
    for (const k of queryKeys) g.queryKeys[k] = (g.queryKeys[k] || 0) + 1;
    const f = att.fwd.get(req.seq);
    if (f && f.actionSeq != null) {
      const act = actionBySeq.get(f.actionSeq);
      const lbl = actionLabel(act) || ('seq:' + f.actionSeq);
      const ent = { action: lbl, basis: f.basis, deltaMs: f.deltaMs, causality: causalityNote(f.deltaMs), actionSeq: f.actionSeq, reqSeq: req.seq };
      if (!g.triggeredBy.some((x) => x.action === ent.action && x.basis === ent.basis)) g.triggeredBy.push(ent);
    }
  }
  // status / body 关联
  for (const resp of lines.filter((r) => r.kind === 'net.response')) {
    const req = lines.find((r) => r.kind === 'net.request' && r.rid === resp.for);
    if (!req) continue;
    let host = null, pathPattern = null;
    try { const u = new URL(req.url); host = u.host; pathPattern = normalizePathSegs(u.pathname); } catch (e) { pathPattern = req.url; }
    const g = groups.get(req.method + ' ' + host + pathPattern);
    if (!g) continue;
    const s = resp.status ? String(resp.status)[0] + 'xx' : 'unknown';
    g.statusDist[s] = (g.statusDist[s] || 0) + 1;
  }
  for (const body of lines.filter((r) => r.kind === 'net.body')) {
    const req = reqBySeq.get(body.for);
    if (!req) continue;
    let host = null, pathPattern = null;
    try { const u = new URL(req.url); host = u.host; pathPattern = normalizePathSegs(u.pathname); } catch (e) { pathPattern = req.url; }
    const g = groups.get(req.method + ' ' + host + pathPattern);
    if (!g) continue;
    g.bodyN++; g.bodyBytes += body.size || 0;
  }

  const endpoints = [...groups.values()].map((g) => ({
    endpoint: g.endpoint, method: g.method, host: g.host, pathPattern: g.pathPattern,
    resourceTypes: [...g.resourceTypes], calls: g.calls, statusDist: g.statusDist,
    paramKeys: Object.keys(g.queryKeys).sort().map((k) => ({ key: k, n: g.queryKeys[k] })),
    bodyRequests: g.bodyN, bodyTotalBytes: g.bodyBytes,
    firstTs: g.firstTs, lastTs: g.lastTs,
    triggeredBy: g.triggeredBy, attributed: g.triggeredBy.length ? 'candidate-causality' : 'none',
    evidence: g.reqSeqs
  })).sort((a, b) => b.calls - a.calls);

  // WS 组（并列时间线 + 计数；无 payload 语义）
  const wsGroups = new Map();
  for (const r of lines.filter((x) => x.kind === 'net.ws.open' || x.kind === 'net.ws.frame')) {
    const url = r.url || (r.page && r.page.url) || '';
    let host = null, pathPattern = null;
    try { const u = new URL(url); host = u.host; pathPattern = normalizePathSegs(u.pathname); } catch (e) { pathPattern = url; }
    const key = host + pathPattern;
    if (!wsGroups.has(key)) wsGroups.set(key, { endpoint: key, host, opens: 0, framesSent: 0, framesReceived: 0 });
    const g = wsGroups.get(key);
    if (r.kind === 'net.ws.open') g.opens++;
    else if (r.direction === 'received') g.framesReceived++;
    else g.framesSent++;
  }

  // §7.5 红线自检：黑名单键不得出现（供 selftest 与 coverage 复核）
  const BANNED_KEYS = ['purpose', 'use', 'usage', 'meaning', 'semantic', '用途', '语义', '业务含义'];
  const endpointsStr = JSON.stringify(endpoints);
  const bannedHits = BANNED_KEYS.filter((k) => endpointsStr.includes('"' + k + '"'));

  return {
    endpoints,
    ws: [...wsGroups.values()],
    correlation: {
      forward: [...att.fwd.entries()].filter(([, v]) => v && v.actionSeq != null).map(([reqSeq, v]) => ({
        reqSeq, actionSeq: v.actionSeq, basis: v.basis, alts: v.alts, deltaMs: v.deltaMs, causality: causalityNote(v.deltaMs)
      })),
      reverse: att.snapDetails.map((s) => ({ snapSeq: s.seq, why: s.why, cls: s.rev.cls, candidates: s.rev.candidates })),
      chains: att.chains,
      vocabulary: 'candidate-causality only (url-evidence > window > last-of-many; Δ≤300ms 候选因果, >300ms 时间邻近) — 08 定案，无已确认因果级'
    },
    summary: { total: endpoints.length, whitelistedAttributed: att.summary.requests.attributed, bannedKeyHits: bannedHits, requests: att.summary.requests.total },
    attSummary: att.summary
  };
}

module.exports = { organizeApis, normalizePathSegs, BANNED_HINT: ATTR_WHITELIST };
