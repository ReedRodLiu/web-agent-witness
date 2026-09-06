/**
 * dedup-snapshots.js — 工单09 M1：档案期跨时间快照去重（瘦身）
 *
 * 与 06 的分工：06 = capture 期防快照风暴（相邻候选 + SIM_THRESHOLD 冻结 + min-interval 限流 +
 * important 旁路）；09 = organize 期档案瘦身（跨时间全局分组，同身份快照 B 类只展开代表详情）。
 * 输入已只剩 06 kept/bypass 后的快照——本模块不再丢弃任何数据：被"瘦身"成员保留 seq 引用与
 * evidence 指针，B 类明细不展开；A 类 raw/ 原样不动（只读纪律）。
 *
 * 算法（贪心代表制分组，确定性）：
 *   1. kept 快照按 seq 升序（= 时间序）；struct 缺失的快照自成一组（无法比较，保守保留）。
 *   2. 对每个快照，在已有组中找「代表指纹与它 sim ≥ IDENT_TH」的最大者归组；
 *      否则新组（自为代表）。
 *   3. important 快照（manual-save/submit-before/dialog-open/route-path 等，06 定案）永不 slim——
 *      它们可归入身份组（服务页面身份统计），但 B 类详情独立展开（去重不得破坏业务状态，§7.2）。
 *
 * F4+F5 冲突的处置边界（本模块职责）：变化端快照在 capture 期已被吞，organize 无法凭空重建；
 * 本模块只输出「组内相隔时间 / 灰区 sim 分布」观察数据供覆盖报告引用，不做修复。
 */
'use strict';
const { structFingerprint, similarity } = require('./struct-fingerprint');

const DEFAULTS = { IDENT_TH: 0.92 }; // 身份阈值：起点对齐 06 冻结值；struct 离线载体未经独立校准 → 标待拍板

function dedupSnapshots(snaps, structs, opts) {
  const o = Object.assign({}, DEFAULTS, opts || {});
  const fps = new Map(); // snap.seq → fingerprint|null
  const stale = new Map(); // snap.seq → 1（内容采集 URL 与触发 URL 的 path 不一致：06 S3 内容滞后实证）
  for (const s of snaps) {
    const st = structs.get(s.seq);
    if (!st) { fps.set(s.seq, null); continue; }
    fps.set(s.seq, structFingerprint(st, s.page && s.page.url));
    let structPath = null;
    try { structPath = new URL(st.url).pathname; } catch (e) {}
    let pagePath = null;
    try { pagePath = new URL((s.page && s.page.url) || '').pathname; } catch (e) {}
    if (structPath && pagePath && structPath !== pagePath) stale.set(s.seq, 1);
  }
  const groups = [];
  const greyZone = []; // sim ∈ [GREY_LO, IDENT_TH) 的跨时间相似对（观察数据）
  const GREY_LO = o.IDENT_TH - 0.02;
  const groupOf = new Map(); // snap.seq → group index
  for (const s of snaps) {
    const fp = fps.get(s.seq);
    let best = -1, bestSim = -1;
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      if (!fp || !g.repFp) continue; // 任一侧无指纹不归组
      const sim = similarity(g.repFp, fp);
      if (sim >= o.IDENT_TH && sim > bestSim) { best = gi; bestSim = sim; }
      else if (sim >= GREY_LO && sim < o.IDENT_TH && fp.path === g.repFp.path) greyZone.push({ a: g.repSeq, b: s.seq, sim: Math.round(sim * 1000) / 1000 });
    }
    const important = !!(s.important || s.why === 'manual-save' || s.why === 'submit-before');
    if (best >= 0) {
      const g = groups[best];
      g.members.push({ seq: s.seq, ts: s.ts, why: s.why, important, simToRep: Math.round(bestSim * 1000) / 1000, slimmed: !important, staleContent: stale.get(s.seq) || 0 });
      groupOf.set(s.seq, best);
    } else {
      groups.push({ repSeq: s.seq, repFp: fp, members: [{ seq: s.seq, ts: s.ts, why: s.why, important, simToRep: null, slimmed: false, staleContent: stale.get(s.seq) || 0 }] });
      groupOf.set(s.seq, groups.length - 1);
    }
  }
  // 组元数据（时间跨度、弹窗态、title/path）
  const out = groups.map((g, gi) => {
    const fp = g.repFp || {};
    return {
      id: 'pg-' + String(gi + 1).padStart(3, '0'),
      repSeq: g.repSeq,
      path: fp.path || null,
      title: fp.title || null,
      dialogOpen: !!fp.dialogOpen,
      occurrences: g.members.length,
      firstTs: g.members[0].ts,
      lastTs: g.members[g.members.length - 1].ts,
      members: g.members.map((m) => ({ seq: m.seq, ts: m.ts, why: m.why, important: m.important, simToRep: m.simToRep, slimmed: m.slimmed, staleContent: m.staleContent || 0 }))
    };
  });
  const slimmedN = out.reduce((n, g) => n + g.members.filter((m) => m.slimmed).length, 0);
  return { groups: out, groupOf, greyZone, summary: { snaps: snaps.length, groups: out.length, slimmed: slimmedN, identTh: o.IDENT_TH, greyZoneN: greyZone.length } };
}

module.exports = { dedupSnapshots, DEFAULTS };
