/**
 * organize/page-classify.ts — 工单 09 M2：页面识别与归类（首页 / 模块页 / 详情页 / 弹窗态）
 *
 * 判据全部为可观察事实，不臆测业务含义（§7.5 / 工单 09 Answer ②）：
 *  - dialog-state = struct.dialogOpen 硬信号（07；弹窗态因 M1 sim=0 天然成独立身份组，归类按组进行）；
 *  - home = 双判据：(a) 首个内容页身份（首个 `action.page-open` 之后的首拍身份）；(b) 最大回归次数
 *    身份（身份时间序列中连续段数 − 1 的最大者）。两判据一致 → `home` 定案；**分歧 → `homeCandidates`
 *    并列不硬选**（a9ce 实证避免误定案）；
 *  - module = 前进出边目标身份数 ≥ 2（枢纽）；detail = 前进入边 1 且前进出边 0（叶子）。
 *    阈值语义为纯图论特征，输出附 inSources / outTargets 供复核；
 *  - 转移边 = 身份时间序列上相邻不同身份：**目标此前出现过 = 回归边**（不算下钻）；弹窗态目标 =
 *    overlay（不算下钻也不算返回）；module/detail 判据只使用前进边；
 *  - URL 模式归一（{n}/{uuid}/{hash}，09 参数处置定案）**仅辅助输出**，不参与硬分类（§7.3 SPA 不依赖 URL）。
 *
 * Evidence-first：每条派生记录保留可回查的 timeline seq——页面条目 evidence = 该身份全部成员 seq；
 * 每条转移边 evidence = 相邻两拍的 seq 对；home 判据留痕 firstContentEvidence（page-open 行 + 首拍）。
 */
import type { M1Result, SnapRowLike } from './identity-groups';

export interface PageEntry {
  id: string;
  /** dialog-state | home 判据不参与分类；module / detail / unclassified（含无法判据命中的身份）。 */
  category: 'dialog-state' | 'module' | 'detail' | 'unclassified';
  homeCandidate: boolean;
  /** 命中的 home 判据（'first-content-page' / 'max-returns'）。 */
  homeBy: string[];
  repSnapSeq: number;
  /** 代表触发时刻 page.url（09 定案身份归属锚）。 */
  repUrl: string | null;
  path: string | null;
  title: string | null;
  /** URL 模式归一（仅辅助输出，不参与硬分类）。 */
  urlPattern: { host: string | null; path: string | null; queryKeys: string[] };
  occurrences: number;
  /** 回归次数 = 连续段数 − 1。 */
  returns: number;
  /** 以本弹窗身份为目标的 overlay 来源身份（弹窗转移不算下钻也不算返回）。 */
  overlayOn: string[];
  /** 前进入边来源身份（复核字段；升序确定）。 */
  inSources: string[];
  /** 前进出门标身份（复核字段；升序确定）。 */
  outTargets: string[];
  /** 证据指针 = 该身份全部成员的 timeline seq。 */
  evidence: number[];
}

export interface TransitionEdge {
  from: string;
  to: string;
  /** 相邻两拍的 timeline seq [prevSeq, curSeq]。 */
  evidence: number[];
}

export interface DialogOverlay {
  /** 弹窗叠加前的来源身份。 */
  from: string;
  /** 弹窗态身份。 */
  dialog: string;
  evidence: number[];
}

export interface M2Result {
  pages: PageEntry[];
  summary: {
    identities: number;
    byCategory: Record<string, number>;
    /** home 定案（双判据一致时）；分歧为 null。 */
    home: string | null;
    /** 分歧时的并列候选（不硬选）。 */
    homeCandidates: string[];
    /** home 双判据留痕（复核字段）。 */
    homeCriteria: { firstContentPageId: string | null; maxReturnsId: string | null; maxReturns: number };
    /** [首个 action.page-open 行 seq, 首个内容页首拍 seq]（判据 a 的证据指针）。 */
    firstContentEvidence: number[] | null;
    forwardEdges: TransitionEdge[];
    returnEdges: TransitionEdge[];
    dialogOverlays: DialogOverlay[];
  };
}

// path 数字段归一（/product/123 → /product/{n}；UUID → {uuid}；≥16 hex → {hash}）——仅辅助字段
export function normalizeUrlPattern(u: string | null): { host: string | null; path: string | null; queryKeys: string[] } {
  if (!u) return { host: null, path: null, queryKeys: [] };
  const normSeg = (s: string): string =>
    /^\d+$/.test(s)
      ? '{n}'
      : /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
        ? '{uuid}'
        : /^[0-9a-f]{16,}$/i.test(s)
          ? '{hash}'
          : s;
  try {
    const url = new URL(u);
    const segs = url.pathname.split('/').map(normSeg);
    return { host: url.host, path: segs.join('/'), queryKeys: [...new Set([...url.searchParams.keys()])] };
  } catch {
    // 非 URL 形态（如纯路径）：按路径段归一
    const segs = String(u).split('/').map(normSeg);
    return { host: null, path: segs.join('/'), queryKeys: [] };
  }
}

/**
 * M2 页面归类。`m1` = M1 分组结果；`snapRows` 必须按 seq 升序；`timelineRows` 为全部可解析时间线行
 * （seq 升序，供 home 判据 a 定位首个 `action.page-open`）。
 */
export function classifyPages(m1: M1Result, snapRows: SnapRowLike[], timelineRows: Array<Record<string, unknown>>): M2Result {
  const groups = m1.groups;
  const idBySeq = m1.groupOf; // snap.seq → group index
  const gid = (i: number): string => (groups[i] ? groups[i].id : '');

  // 身份时间序列（统一为 group id 字符串，与 g.id / summary.home 同键空间）
  const idSeq: string[] = [];
  const seqOfId: Array<{ id: string; seq: number }> = []; // 相邻转移边的证据锚（拍序）
  snapRows.forEach((s) => {
    const gi = idBySeq.get(s.seq);
    if (gi != null && groups[gi]) {
      idSeq.push(groups[gi].id);
      seqOfId.push({ id: groups[gi].id, seq: s.seq });
    }
  });

  // 阶段1：dialog 组标记（弹窗态身份，转移图中作 overlay 处理）
  const isDialog = new Map(groups.map((g) => [g.id, !!g.dialogOpen]));

  // 回归次数：身份的连续段数 − 1（Map 插入序 = idSeq 首现序，确定）
  const runs = new Map<string, number>();
  let prev: string | null = null;
  for (const id of idSeq) {
    if (id !== prev) {
      runs.set(id, (runs.get(id) || 0) + 1);
      prev = id;
    }
  }
  const returns = new Map<string, number>([...runs.entries()].map(([id, r]) => [id, r - 1]));

  // 转移图：相邻不同身份的转移边，区分前进/回归（语义：目标此前出现过 = 返回，不算下钻）
  //   弹窗态目标 → overlay（弹窗叠加在来源身份上，不算下钻也不算返回）
  //   module/detail 判据只使用前进边（forward edges）
  const outF = new Map<string, Set<string>>(); // 前进边出（判据用集合语义）
  const inF = new Map<string, Set<string>>(); // 前进边入
  const forwardEdges: TransitionEdge[] = []; // 前进边（首现序 = 构造序，确定）
  const returnEdges: TransitionEdge[] = []; // 回归边
  const dialogOverlays: DialogOverlay[] = []; // 弹窗 overlay
  const seen = new Set<string>();
  for (let i = 0; i < idSeq.length; i++) {
    const cur = idSeq[i];
    if (i > 0) {
      const a = idSeq[i - 1];
      const b = cur;
      if (a !== b) {
        const evidence = [seqOfId[i - 1].seq, seqOfId[i].seq];
        if (isDialog.get(b)) dialogOverlays.push({ from: a, dialog: b, evidence });
        else if (seen.has(b)) returnEdges.push({ from: a, to: b, evidence });
        else {
          if (!outF.has(a)) outF.set(a, new Set());
          outF.get(a)!.add(b);
          if (!inF.has(b)) inF.set(b, new Set());
          inF.get(b)!.add(a);
          forwardEdges.push({ from: a, to: b, evidence });
        }
      }
    }
    seen.add(cur);
  }

  // home 判据 a：首个内容页身份 = 首个 action.page-open 之后的首拍身份
  const firstPageOpen = timelineRows.find((r) => r.kind === 'action.page-open');
  let firstContentId: string | null = null;
  let firstContentEvidence: number[] | null = null;
  if (firstPageOpen && typeof firstPageOpen.seq === 'number' && typeof firstPageOpen.ts === 'number') {
    const fo = snapRows.find((s) => s.ts >= (firstPageOpen.ts as number) && idBySeq.get(s.seq) != null && groups[idBySeq.get(s.seq)!]);
    if (fo) {
      firstContentId = gid(idBySeq.get(fo.seq)!);
      firstContentEvidence = [firstPageOpen.seq, fo.seq];
    }
  }
  // home 判据 b：最大回归次数身份（并列时取首现序——判据分歧时本就不硬选，留痕见 homeCriteria）
  let maxRetId: string | null = null;
  let maxRet = -1;
  for (const [id, r] of returns) {
    if (r > maxRet) {
      maxRet = r;
      maxRetId = id;
    }
  }

  const pages: PageEntry[] = groups.map((g) => {
    const id = g.id;
    const out = outF.get(id) || new Set<string>();
    const inn = inF.get(id) || new Set<string>();
    let category: PageEntry['category'] = 'unclassified';
    if (g.dialogOpen) category = 'dialog-state';
    else if (out.size >= 2) category = 'module';
    else if (inn.size === 1 && out.size === 0) category = 'detail';
    const isHomeA = id === firstContentId;
    const isHomeB = id === maxRetId && maxRet > 0;
    return {
      id,
      category,
      homeCandidate: isHomeA || isHomeB,
      homeBy: [isHomeA ? 'first-content-page' : null, isHomeB ? 'max-returns' : null].filter((x): x is string => !!x),
      repSnapSeq: g.repSeq,
      repUrl: g.repUrl,
      path: g.path,
      title: g.title,
      urlPattern: normalizeUrlPattern(g.repUrl),
      occurrences: g.occurrences,
      returns: returns.get(id) || 0,
      overlayOn: dialogOverlays.filter((o) => o.dialog === id).map((o) => o.from),
      inSources: [...inn].sort(),
      outTargets: [...out].sort(),
      evidence: g.evidence,
    };
  });

  const homeConsistent = firstContentId != null && firstContentId === maxRetId;
  const byCategory = pages.reduce<Record<string, number>>((m, p) => {
    m[p.category] = (m[p.category] || 0) + 1;
    return m;
  }, {});
  return {
    pages,
    summary: {
      identities: pages.length,
      byCategory,
      home: homeConsistent ? firstContentId : null,
      homeCandidates: homeConsistent ? [] : [firstContentId, maxRetId].filter((x): x is string => !!x),
      homeCriteria: { firstContentPageId: firstContentId, maxReturnsId: maxRetId, maxReturns: maxRet > 0 ? maxRet : 0 },
      firstContentEvidence,
      forwardEdges,
      returnEdges,
      dialogOverlays,
    },
  };
}
