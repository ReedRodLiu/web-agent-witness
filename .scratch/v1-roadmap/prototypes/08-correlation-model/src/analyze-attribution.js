/**
 * analyze-attribution.js — 工单08 throwaway 离线归因分析器（演示规则载体，非 V1 框架代码）
 *
 * 输入：04 布局的 timeline.ndjson 行数组（bare action kinds + net.* + snap.mark，同 06/07/08 原型口径）
 * 输出：正向归因（action → net.request）、反向关联（net.response → snap.mark）、全链组装、
 *       到达序 byActionSeq 与离线归因的偏差统计（capture-time 竞态观测）、时间窗敏感性。
 *
 * 规则草案（供 HITL 拍板修订）：
 *   正向：候选 = ts ∈ [reqStart − POST_MS, reqStart + PRE_MS] 的 action.*（页面侧 Date.now 口径）；
 *         取最近一条为主归因；多条在窗 → basis=last-of-many（记 alts）；
 *         submit.tgt.action / click.target.href 与请求 URL 同路 → basis=url-evidence（确定性证据升级）。
 *   反向：窗口下界 = 前一快照（sim.prevSeq 回溯）或 page-open；候选 = responseEnd ∈ (LB, snapTs] 的白名单响应；
 *         恰 1 条 → single；多条 → multi；0 条 → 窗内有 WS 收帧 → ws，否则 other（timer/动画等无信号源）。
 *   全链：反向唯一响应 ↔ 其请求 ↔ 请求的正向归因动作 三环齐 → complete（候选因果，非业务语义断言）。
 */
'use strict';

// ---- 可调参数（敏感性 sweep 用） ----
const DEFAULTS = {
  PRE_MS: 150,            // 时钟偏差容忍（action 晚于请求起点的允许量）
  POST_MS: 1500,          // 动作 → 请求发出的最大间隔（覆盖输入防抖/建议请求延迟）
  ATTR_TYPES: ['xhr', 'fetch', 'document'], // 归因白名单资源类型（其余只留时间线并列）
  NAV_TYPES: ['document'] // nav 快照的反向候选类型
};
const ACTION_KINDS = ['click', 'contextmenu', 'input', 'change', 'submit', 'key', 'paste', 'focus'];
// snap 反向关联范围：manual-save=用户主动行为不归因；submit-before=前置态快照（设计上先于请求，无"变化后"语义）
const REVERSE_WHY_EXCLUDE = ['manual-save', 'submit-before'];

function sameUrlPath(a, b) {
  try {
    const ua = new URL(a, 'http://x'), ub = new URL(b, 'http://x');
    return ua.pathname === ub.pathname && (ua.pathname !== '/' || ub.pathname !== '/');
  } catch (e) { return false; }
}

function analyzeRun(lines, opts) {
  const o = Object.assign({}, DEFAULTS, opts || {});
  const actions = lines.filter((r) => ACTION_KINDS.includes(r.kind));
  const reqs = lines.filter((r) => r.kind === 'net.request');
  const resps = lines.filter((r) => r.kind === 'net.response');
  const snaps = lines.filter((r) => r.kind === 'snap.mark');
  const wsFrames = lines.filter((r) => r.kind === 'net.ws.frame' && r.direction === 'received');
  const reqByRid = new Map(reqs.map((r) => [r.rid, r]));

  // ---------- 正向归因 ----------
  // 请求起点口径：优先配对响应的 timing.start（epoch，finish 时权威可得）；次选 req.tStart；兜底 req.ts（node-recv）
  const respStartByRid = new Map(resps.filter((r) => r.timing && r.timing.start > 0).map((r) => [r.for, r.timing.start]));
  const fwd = new Map(); // req.seq → { actionSeq, basis, alts, deltaMs }
  for (const req of reqs) {
    if (!o.ATTR_TYPES.includes(req.resourceType)) { fwd.set(req.seq, { skip: 'type-not-attributed', type: req.resourceType }); continue; }
    const start = respStartByRid.get(req.rid) || req.tStart || req.ts;
    const win = actions.filter((a) => a.ts >= start - o.POST_MS && a.ts <= start + o.PRE_MS);
    let rec;
    if (win.length === 0) {
      rec = { actionSeq: null, basis: 'none', alts: [], deltaMs: null };
    } else {
      const last = win[win.length - 1];
      let basis = win.length > 1 ? 'last-of-many' : 'window';
      // url 证据升级（确定性观察，非臆测）：submit 的 form action / click 的 href 与请求 URL 同路
      if (last.kind === 'submit' && last.tgt && last.tgt.action && sameUrlPath(last.tgt.action, req.url)) basis = 'url-evidence';
      else if (last.kind === 'click' && last.target && last.target.href && sameUrlPath(last.target.href, req.url)) basis = 'url-evidence';
      rec = { actionSeq: last.seq, basis, alts: win.length > 1 ? win.slice(0, -1).map((a) => a.seq) : [], deltaMs: start - last.ts };
    }
    fwd.set(req.seq, rec);
  }

  // ---------- 反向关联 ----------
  const snapRowsBySeq = new Map(snaps.map((s) => [s.seq, s]));
  const rev = new Map(); // snap.seq → { cls, candidates: [respSeq...], wsFrames, lb }
  for (const snap of snaps) {
    if (REVERSE_WHY_EXCLUDE.includes(snap.why)) { rev.set(snap.seq, { cls: 'excluded', candidates: [], wsN: 0, lb: null }); continue; }
    // 下界：前一快照（sim.prevSeq 指向前一 kept 快照）否则 page-open/nav
    let lb = null;
    if (snap.sim && snap.sim.prevSeq && snapRowsBySeq.get(snap.sim.prevSeq)) lb = snapRowsBySeq.get(snap.sim.prevSeq).ts;
    if (lb == null) {
      // 首快照下界 = page-open（不用 nav 行：framenavigated 时刻 ≈ 提交时刻，会把 document 响应排除在窗外）
      const pre = lines.filter((r) => r.seq < snap.seq && r.kind === 'page-open');
      lb = pre.length ? pre[pre.length - 1].ts : 0;
    }
    const types = snap.why === 'nav' ? o.NAV_TYPES : o.ATTR_TYPES;
    const cands = resps.filter((r) => types.includes(r.resourceType) && r.timing && r.timing.responseEnd != null &&
      r.timing.responseEnd > lb && r.timing.responseEnd <= snap.ts);
    let cls;
    if (cands.length === 1) cls = 'single';
    else if (cands.length > 1) cls = 'multi:' + cands.length;
    else {
      const wsN = wsFrames.filter((w) => w.ts > lb && w.ts <= snap.ts).length;
      cls = wsN > 0 ? 'ws' : 'other';
      rev.set(snap.seq, { cls, candidates: [], wsN, lb });
      continue;
    }
    rev.set(snap.seq, { cls, candidates: cands.map((c) => c.seq), wsN: 0, lb });
  }

  // ---------- 全链组装（候选因果） ----------
  const chains = [];
  for (const snap of snaps) {
    const r = rev.get(snap.seq);
    if (!r || r.candidates.length !== 1) continue;
    const resp = resps.find((x) => x.seq === r.candidates[0]);
    const req = resp && resp.for != null ? reqByRid.get(resp.for) : null;
    if (!req) continue;
    const f = fwd.get(req.seq);
    if (!f || f.actionSeq == null) continue;
    const act = actions.find((a) => a.seq === f.actionSeq);
    if (!act) continue;
    const complete = (act.ts <= (req.tStart || req.ts)) && resp.timing && resp.timing.responseEnd >= act.ts ? 1 : 0;
    chains.push({
      actionSeq: act.seq, actionKind: act.kind,
      actionName: (act.target && (act.target.name || act.target.path)) || (act.tgt && act.tgt.name) || '',
      reqSeq: req.seq, reqUrl: req.url, reqType: req.resourceType, fwdBasis: f.basis, fwdDeltaMs: f.deltaMs,
      respSeq: resp.seq, respStatus: resp.status, respMs: resp.timing ? resp.timing.responseEnd - resp.timing.start : null,
      snapSeq: snap.seq, snapWhy: snap.why, complete
    });
  }

  // ---------- 到达序 vs 离线归因偏差（capture-time 竞态观测） ----------
  const race = { withByAction: 0, agree: 0, disagree: [] };
  for (const req of reqs) {
    const f = fwd.get(req.seq);
    if (req.byActionSeq == null || !f || f.actionSeq == null) continue;
    race.withByAction++;
    if (req.byActionSeq === f.actionSeq) race.agree++;
    else race.disagree.push({ reqSeq: req.seq, url: req.url.slice(0, 80), capture: req.byActionSeq, offline: f.actionSeq, captureAge: req.byActionAgeMs });
  }

  // ---------- 汇总 ----------
  const attributed = [...fwd.entries()].filter(([, v]) => v && v.actionSeq != null);
  const byBasis = {};
  attributed.forEach(([, v]) => { byBasis[v.basis] = (byBasis[v.basis] || 0) + 1; });
  const revByCls = {};
  snaps.forEach((s) => { const c = (rev.get(s.seq) || {}).cls; revByCls[c] = (revByCls[c] || 0) + 1; });
  const summary = {
    params: o,
    actions: actions.length,
    requests: { total: reqs.length, attributed: attributed.length, byBasis },
    snaps: { total: snaps.length, byReverseClass: revByCls },
    chains: { complete: chains.filter((c) => c.complete === 1).length, assembled: chains.length },
    race
  };
  return { actions, reqs, resps, snaps, fwd, rev, chains, summary, snapDetails: snaps.map((s) => ({ seq: s.seq, why: s.why, ts: s.ts, byActionSeq: s.byActionSeq, rev: rev.get(s.seq) })) };
}

// 敏感性 sweep：正向归因量随 POST_MS 变化
function sweep(lines, postValues) {
  return (postValues || [500, 1000, 1500, 3000]).map((p) => {
    const r = analyzeRun(lines, { POST_MS: p });
    return { POST_MS: p, attributed: r.summary.requests.attributed, completeChains: r.summary.chains.complete };
  });
}

// ---------- CLI：node analyze-attribution.js <run目录或timeline路径> ----------
if (require.main === module) {
  const fs = require('fs');
  const path = require('path');
  const target = process.argv[2];
  if (!target) { console.error('用法: node analyze-attribution.js <out/run-…/raw/timeline.ndjson 或 run 目录>'); process.exit(1); }
  const file = target.endsWith('.ndjson') ? target : path.join(target, 'raw', 'timeline.ndjson');
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const rep = analyzeRun(lines);
  console.log('== 08 归因分析 ==');
  console.log(JSON.stringify(rep.summary, null, 1));
  console.log('\n-- 全链样本（action → request → response → snap）--');
  rep.chains.forEach((c) => {
    console.log(`  #${c.actionSeq} ${c.actionKind}[${c.actionName}] → #${c.reqSeq} ${c.reqType} ${c.reqUrl.slice(0, 70)} (${c.fwdBasis}, Δ${c.fwdDeltaMs}ms) → #${c.respSeq} ${c.respStatus} ${c.respMs}ms → #${c.snapSeq} ${c.snapWhy} ${c.complete ? '✅完整链' : '⚠️时序不齐'}`);
  });
  console.log('\n-- 快照反归因分类 --');
  rep.snapDetails.forEach((s) => console.log(`  #${s.seq} ${s.why} → ${s.rev.cls}${s.rev.candidates.length ? ' ←响应#' + s.rev.candidates.join(',') : ''}`));
  console.log('\n-- POST_MS 敏感性 --');
  console.log(JSON.stringify(sweep(lines), null, 0));
  console.log('\n-- 到达序 byActionSeq vs 离线归因 --');
  console.log(`  一致 ${raceAgree(rep)}/${rep.summary.race.withByAction}` + (rep.summary.race.disagree.length ? '；不一致样本: ' + JSON.stringify(rep.summary.race.disagree.slice(0, 5)) : ''));
  function raceAgree(r) { return r.summary.race.agree; }
}

module.exports = { analyzeRun, sweep, DEFAULTS };
