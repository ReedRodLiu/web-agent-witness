'use strict';
/*
 * analyze-ident-th.js — Q3 IDENT_TH=0.92 独立校准（≥20 对真实快照对，含两类难例）
 *
 * 输入（只读）：out/real-struct-snaps.json（由 aggregate-real.js 从 31+ 真实 run 提取的结构指纹）
 * 输出：out/q3-ident-th.json
 *   - 同 path（同业务页，数据可能不同）配对 sim 分布 + 在 0.92 下的过分割(FN)计数
 *   - 不同 path 但 {n}/{uuid}/{hash} 归一后相等（"不同页同布局"）配对的 sim 分布（演示归一误吞风险）
 *   - 阈值扫描 [0.85..0.96] 的 FN/分组数，给出推荐值证据
 *   - 混淆矩阵（以 path 同异为 GT；符合 09 dedup 实际机制：path 不同 sim 强制 0）
 * 纪律：不改冻结值；只测、给推荐/修订证据。
 */
const fs = require('fs');
const path = require('path');
const { similarity } = require('./struct-fingerprint');
const SNAPS = require(path.join(__dirname, '..', 'out', 'real-struct-snaps.json'));
const OUT = path.join(__dirname, '..', 'out', 'q3-ident-th.json');
const FROZEN = 0.92;
const GREY_LO = FROZEN - 0.02;

function pct(arr, p) { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
// 仅做 数字段/{n} UUID/{uuid} 长hex/{hash} 归一，模拟 09 organize-apis 的 path 归一（供风险演示，不应用于身份本身）
function normPath(p) {
  return (p || '')
    .replace(/\/\d+(?=\/|$)/g, '/{n}')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '{uuid}')
    .replace(/[0-9a-f]{16,}/gi, '{hash}');
}

function main() {
  // 重建 fingerprint 对象（与 09 一致）
  const fps = SNAPS.map((s) => ({
    run: s.run, seq: s.seq, why: s.why, important: s.important,
    path: s.path, title: s.title, dialogOpen: s.dialogOpen,
    nodes: s.nodes, textLen: s.textLen, tags: s.tags
  }));

  // 关键：IDENT 是「单份档案（单次 run）内」跨时间分组（09 机制），
  // 跨 run 的相同 pathname 可能是完全不同站点/会话，不能当同页 GT。故配对严格限制在「同 run 内」。
  const byRun = new Map();
  for (const f of fps) { if (!byRun.has(f.run)) byRun.set(f.run, []); byRun.get(f.run).push(f); }

  const samePathPairs = [];   // GT_SAME（同 run 内同业务页）
  const diffPathPairs = [];   // GT_DIFF（同 run 内不同业务页）
  const normEqualPairs = [];  // 同 run 内 不同 path 但归一后相等（"不同页同布局"风险对）

  for (const [, group] of byRun) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i], b = group[j];
        const simRaw = similarity(a, b); // 09 机制：path 不同返 0
        if (a.path === b.path) {
          samePathPairs.push({ a: a.seq, b: b.seq, run: a.run, titleA: a.title, titleB: b.title, sim: simRaw, sameTitle: a.title === b.title });
        } else {
          diffPathPairs.push({ a: a.seq, b: b.seq, run: a.run, simRaw });
          if (normPath(a.path) === normPath(b.path)) {
            const simIgnoringPath = similarityIgnoringPath(a, b);
            normEqualPairs.push({ a: a.seq, b: b.seq, run: a.run, pathA: a.path, pathB: b.path, norm: normPath(a.path), sim: simIgnoringPath });
          }
        }
      }
    }
  }

  function similarityIgnoringPath(a, b) {
    // 复制 similarity 但跳过 path 检查
    const keys = new Set([...Object.keys(a.tags), ...Object.keys(b.tags)]);
    let dot = 0, na = 0, nb = 0;
    keys.forEach((k) => { const x = a.tags[k] || 0, y = b.tags[k] || 0; dot += x * y; na += x * x; nb += y * y; });
    let cos = (na && nb) ? dot / Math.sqrt(na * nb) : 0;
    if (a.title !== b.title) cos *= 0.85;
    if (a.dialogOpen !== b.dialogOpen) return 0;
    const nodeRatio = (a.nodes || b.nodes) ? Math.min(a.nodes, b.nodes) / Math.max(1, Math.max(a.nodes, b.nodes)) : 1;
    const txtRatio = (a.textLen || b.textLen) ? Math.min(a.textLen, b.textLen) / Math.max(1, Math.max(a.textLen, b.textLen)) : 1;
    cos *= (0.5 + 0.25 * nodeRatio + 0.25 * txtRatio);
    return Math.max(0, Math.min(1, cos));
  }

  // 同 path 配对 sim 统计
  const spSims = samePathPairs.map((p) => p.sim);
  const spBelow = samePathPairs.filter((p) => p.sim < FROZEN);          // 过分割（同页被拆）
  const spGrey = samePathPairs.filter((p) => p.sim >= GREY_LO && p.sim < FROZEN);
  const spSameTitle = samePathPairs.filter((p) => p.sameTitle);
  const spDiffTitle = samePathPairs.filter((p) => !p.sameTitle); // "同页不同数据"难例

  // 阈值扫描（按 09 实际机制：path 不同 sim=0 永不合组 → FP=0；只看 FN=同页且 sim<T）
  const sweep = [];
  for (let t = 0.85; t <= 0.961; t += 0.01) {
    const T = Math.round(t * 1000) / 1000;
    const fn = samePathPairs.filter((p) => p.sim < T).length;
    sweep.push({ T, fn, fnPct: +(fn / samePathPairs.length * 100).toFixed(1) });
  }

  // 混淆矩阵 @0.92（GT=path 同异；predict=合组 iff path 相等且 sim≥T）
  // 混淆矩阵：同 run 内逐对（IDENT 实际作用域）
  function confusion(T) {
    let tp = 0, fn = 0, tn = 0, fp = 0;
    for (const [, group] of byRun) {
      for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
        const a = group[i], b = group[j];
        const gtSame = a.path === b.path;
        const predSame = gtSame && similarity(a, b) >= T;
        if (gtSame && predSame) tp++; else if (gtSame && !predSame) fn++; else if (!gtSame && !predSame) tn++; else fp++;
      }
    }
    return { T, tp, fn, tn, fp };
  }
  const cmFrozen = confusion(FROZEN);

  // 归一风险：不同 path 但归一相等且结构 sim 高（若先归一则会被误吞）
  const normHigh = normEqualPairs.filter((p) => p.sim >= FROZEN);

  const result = {
    inputSnaps: fps.length,
    pairCounts: { samePath: samePathPairs.length, diffPath: diffPathPairs.length, normEqual: normEqualPairs.length },
    samePathSim: {
      n: spSims.length, min: spSims.length ? Math.min(...spSims) : null, p10: pct(spSims, 0.1), p50: pct(spSims, 0.5),
      p90: pct(spSims, 0.9), max: spSims.length ? Math.max(...spSims) : null,
      below092: spBelow.length, greyZone: spGrey.length
    },
    hardCases: {
      samePageDiffData: { n: spDiffTitle.length, below092: spDiffTitle.filter((p) => p.sim < FROZEN).length, samples: spDiffTitle.slice(0, 6).map((p) => ({ a: p.a, b: p.b, run: p.run, titleA: p.titleA, titleB: p.titleB, sim: Math.round(p.sim * 1000) / 1000 })) },
      diffPageSameLayoutRisk: { n: normEqualPairs.length, highSimIfNormalized: normHigh.length, samples: normHigh.slice(0, 8).map((p) => ({ a: p.a, b: p.b, pathA: p.pathA, pathB: p.pathB, simIfNormalized: Math.round(p.sim * 1000) / 1000 })) }
    },
    sweep,
    confusionAtFrozen: cmFrozen,
    note: '09 dedup 实际机制：similarity() 在 path 不同时返回 0，故 FP（不同页误合组）恒为 0；IDENT_TH 风险仅在「同页被拆」（FN）。diffPageSameLayoutRisk 演示的是「若有人先把 path 做 {n} 归一再算身份」才会发生的误吞——当前 09 未这样做，属防御性证据。'
  };
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
main();
