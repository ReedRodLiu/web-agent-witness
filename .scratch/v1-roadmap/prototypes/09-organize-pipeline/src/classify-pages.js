/**
 * classify-pages.js — 工单09 M2：页面识别与归类（首页 / 模块页 / 详情页 / 弹窗态）
 *
 * 判据全部为可观察事实，不臆测业务含义（§7.5）：
 *   - 弹窗态：struct.dialogOpen=1（07 硬信号）→ dialog-state。SPA 下弹窗不改 URL，其快照因
 *     结构差异天然成独立身份组（M1），归类按组进行。
 *   - 首页：双判据 —— (a) 会话首个内容页身份（首个 page-open 目标对应的身份）；(b) 回归次数
 *     最多（身份时间序列中被重新进入的次数）。两判据一致 → summary.home 定案；不一致 →
 *     homeCandidates 并列（不硬选，并列不断言精神贯穿）。
 *   - 模块页 / 详情页：身份转移图（相邻 kept 快照身份不同的转移边，计 source→target）。
 *     module = 出边目标身份数 ≥ 2（枢纽）；detail = 入边来源身份数 == 1 且出边目标数 == 0（叶子）。
 *     阈值语义为纯图论特征，输出字段附 inSources/outTargets 供复核。
 *   - URL 模式仅作辅助输出（urlPattern = path 数字段归一），不参与硬分类（SPA 不依赖 URL，§7.3）。
 */
'use strict';

// path 数字段归一（/product/123 → /product/{n}）；仅作辅助字段
function normalizeUrlPattern(u) {
  if (!u) return { path: null, queryKeys: [] };
  try {
    const url = new URL(u);
    const segs = url.pathname.split('/').map((s) => (/^\d+$/.test(s) ? '{n}' : (/^[0-9a-f]{16,}$/i.test(s) ? '{hash}' : s)));
    return { host: url.host, path: segs.join('/'), queryKeys: [...new Set([...url.searchParams.keys()])] };
  } catch (e) {
    // 非 URL 形态（M1 组只有 pathname）：按路径段归一
    const segs = String(u).split('/').map((s) => (/^\d+$/.test(s) ? '{n}' : (/^[0-9a-f]{16,}$/i.test(s) ? '{hash}' : s)));
    return { host: null, path: segs.join('/'), queryKeys: [] };
  }
}

function classifyPages(dedup, snaps, lines) {
  const groups = dedup.groups;
  const idBySeq = dedup.groupOf; // snap.seq → group index
  const gid = (i) => groups[i] && groups[i].id;

  // 身份时间序列（统一为 group id 字符串，与 g.id / summary.home 同键空间）
  const idSeq = snaps
    .map((s) => { const gi = idBySeq.get(s.seq); return gi != null ? gid(gi) : null; })
    .filter((x) => x != null);

  // 阶段1：dialog 组标记（弹窗态身份，转移图中作 overlay 处理）
  const isDialog = new Map(groups.map((g) => [g.id, !!g.dialogOpen]));

  // 回归次数：身份的连续段数 − 1
  const runs = new Map();
  let prev = null;
  for (const id of idSeq) { if (id !== prev) { runs.set(id, (runs.get(id) || 0) + 1); prev = id; } }
  const returns = new Map([...runs.entries()].map(([id, r]) => [id, r - 1]));

  // 转移图：相邻不同身份的转移边，区分前进/回归（语义：目标此前出现过 = 返回，不算下钻）
  //   弹窗态目标 → overlay（弹窗叠加在来源身份上，不算下钻也不算返回）
  //   module/detail 判据只使用前进边（forward edges）
  const outF = new Map(), inF = new Map(); // 前进边
  const returnEdges = [];                  // 回归边 {from, to}
  const dialogOverlays = [];               // {from, dialog}
  const seen = new Set();
  for (let i = 0; i < idSeq.length; i++) {
    const cur = idSeq[i];
    if (i > 0) {
      const a = idSeq[i - 1], b = cur;
      if (a !== b) {
        if (isDialog.get(b)) dialogOverlays.push({ from: a, dialog: b });
        else if (seen.has(b)) returnEdges.push({ from: a, to: b });
        else {
          if (!outF.has(a)) outF.set(a, new Set());
          outF.get(a).add(b);
          if (!inF.has(b)) inF.set(b, new Set());
          inF.get(b).add(a);
        }
      }
    }
    seen.add(cur);
  }

  // home 判据
  const firstPageOpen = lines.find((r) => r.kind === 'page-open');
  let firstContentId = null;
  if (firstPageOpen) {
    const fo = snaps.find((s) => s.ts >= firstPageOpen.ts && idBySeq.get(s.seq) != null);
    if (fo) firstContentId = gid(idBySeq.get(fo.seq));
  }
  let maxRetId = null, maxRet = -1;
  for (const [id, r] of returns) if (r > maxRet) { maxRet = r; maxRetId = id; }

  const pages = groups.map((g) => {
    const id = g.id;
    const out = outF.get(id) || new Set();
    const inn = inF.get(id) || new Set();
    let category = 'unclassified';
    if (g.dialogOpen) category = 'dialog-state';
    else if (out.size >= 2) category = 'module';
    else if (inn.size === 1 && out.size === 0) category = 'detail';
    const isHomeA = id === firstContentId, isHomeB = id === maxRetId && maxRet > 0;
    return {
      id,
      category,
      homeCandidate: isHomeA || isHomeB,
      homeBy: [isHomeA ? 'first-content-page' : null, isHomeB ? 'max-returns' : null].filter(Boolean),
      repSnapSeq: g.repSeq,
      path: g.path,
      title: g.title,
      urlPattern: normalizeUrlPattern(g.path),
      occurrences: g.occurrences,
      returns: returns.get(id) || 0,
      overlayOn: dialogOverlays.filter((o) => o.dialog === id).map((o) => o.from),
      inSources: [...inn], outTargets: [...out],
      evidence: g.members.map((m) => m.seq)
    };
  });

  const homeConsistent = firstContentId && firstContentId === maxRetId;
  return {
    pages,
    summary: {
      identities: pages.length,
      byCategory: pages.reduce((m, p) => { m[p.category] = (m[p.category] || 0) + 1; return m; }, {}),
      home: homeConsistent ? firstContentId : null,
      homeCandidates: homeConsistent ? [] : [firstContentId, maxRetId].filter(Boolean),
      forwardEdges: [...outF.entries()].flatMap(([src, dsts]) => [...dsts].map((d) => ({ from: src, to: d }))),
      returnEdges
    }
  };
}

module.exports = { classifyPages, normalizeUrlPattern };
