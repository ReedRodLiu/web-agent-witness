/**
 * capture/snap-fingerprint.ts — 快照「结构指纹」与 SPA 路由分类（票 05；票 06 只做结构树本体）
 *
 * 范围边界（工单 05 明示）：
 *  - 本模块只产出 **结构指纹**（供 `SIM_THRESHOLD=0.92` 相似度去重）+ **路由四分类**；
 *  - `struct-v0.1` 的**完整语义树序列化**（ref/path/bbox/kids/冻结护栏/iframe/legend）归票 06，
 *    已落地于 `capture/struct.ts`（快照行 `snap.mark.struct.ref` 指向 `blobs/struct/` 的结构文件）；
 *    本模块**只**产出结构指纹，两者的目的不同（去重 vs 交付），勿混为一谈。
 *
 * 结构指纹的口径（实现选择，阈值才是冻结值）：
 *  - 指纹 = 页内**文档序**遍历得到的**结构 token 多重集**，每个元素产出一个 token：
 *    `<depth>/<tag>[#id][.<首个语义 class>][@role][+aria-expanded]`。
 *  - **不含文本内容**：06 去重是「结构相似度」去重；文本/值变化型更新「结构不变 → sim 高」是
 *    06 已知形态（19 的值指纹在票 08 补——本票按边界不实现 valueFp）。
 *  - `attributes` 变更（如 `data-*` 计数属性）**不改变** token → 同结构 → sim = 1.0，
 *    这正是「结构没变但发生了 DOM 变化」的真实形态（用于本票的去重/限流反向取证）。
 *  - 采集器自身 UI（`#ac-float` 子树）与 `<script>/<style>/<noscript>` 一律排除，
 *    否则「悬浮控件展开/备注」会污染业务页面的指纹。
 *  - 节点数上限 1200（实现细节，非冻结值）：防超大 DOM 上单次求值过大；写在页内函数体内（自包含）。
 *
 * 相似度公式（**Ruzicka / 多重集 Jaccard**，实现选择；阈值 0.92 为冻结值）：
 *  `sim = Σ min(a_t, b_t) / Σ max(a_t, b_t)`，取值 [0,1]；完全同构 = 1.0。
 *  取多重集（保留重复计数）而非集合：长列表/表格的「行数变化」应被感知为结构变化。
 *  该式偏保守（结构差异会被放大 → 更容易 keep），与「不因相似度高而悄悄吞掉重要状态」一致；
 *  重要态另有 important 旁路，不依赖本式。
 */

/** 结构指纹（页内产出、Node 侧消费）。 */
export interface StructuralFingerprint {
  /** 结构 token 多重集（文档序）。 */
  tokens: string[];
  /** 参与指纹的元素数（= tokens.length；截断时仍为实际参与数）。 */
  nodes: number;
  /** 页面元素总数（未截断时 = nodes）。 */
  total: number;
  /** 是否因节点数上限被截断（读档方可感知「指纹不完整」）。 */
  truncated: boolean;
}

/**
 * 页内环境的最小 DOM 类型（tsconfig `lib` 不含 DOM——本仓库是 Node 侧代码，只用得到这几个成员）。
 * **类型**只在编译期使用；页内函数体必须**自包含**（Playwright 只序列化函数源码，外部值不会随行）。
 * 节点数上限（1200，实现细节）因此写在页内函数体里，不引用外部常量。
 */
interface DomClassList {
  length: number;
  item(i: number): string | null;
}
interface DomEl {
  tagName: string;
  id: string;
  classList: DomClassList | null;
  children: ArrayLike<DomEl>;
  getAttribute(name: string): string | null;
  closest(sel: string): DomEl | null;
}
interface DomDocument {
  documentElement: DomEl | null;
  readyState?: string;
}

/** 页内 `document.readyState`（稳定判据用；实现同下：自包含页内函数）。 */
export function pageReadyState(): string {
  const g = globalThis as unknown as { document?: { readyState?: string } };
  return (g.document && g.document.readyState) || '';
}

/**
 * 页内结构指纹函数（经 `page.evaluate(pageStructuralFingerprint)` 调用；**自包含**、不引用外部作用域）。
 *
 * 通用性：只用 tagName / id / classList / role / aria-expanded 与 DOM 父子关系，
 * 不含任何靶场选择器 / URL 特判 / 组件名。
 */
export function pageStructuralFingerprint(): StructuralFingerprint {
  const MAX = 1200;
  const FLOAT_SEL = '#ac-float';
  const tokens: string[] = [];
  let total = 0;
  const g = globalThis as unknown as { document?: DomDocument };
  const doc = g.document;
  const root = doc && doc.documentElement;
  if (!doc || !root) return { tokens, nodes: 0, total: 0, truncated: false };

  const SKIP_TAGS: { [k: string]: true } = {
    script: true, style: true, noscript: true, template: true,
    head: true, meta: true, link: true, title: true,
  };

  function firstSemanticClass(el: DomEl): string {
    let cls = '';
    try {
      const list = el.classList;
      if (list && list.length) {
        for (let i = 0; i < list.length; i++) {
          const c = list.item(i);
          if (!c) continue;
          // 状态类噪声（is-/has-/js-）排除：它们随交互翻转但结构未变。
          if (/^(is|has|js)-/.test(c)) continue;
          cls = c;
          break;
        }
      }
    } catch {
      cls = '';
    }
    return cls;
  }

  function inFloat(el: DomEl): boolean {
    try {
      return !!(el.closest && el.closest(FLOAT_SEL));
    } catch {
      return false;
    }
  }

  function walk(el: DomEl, depth: number): void {
    const tag = (el.tagName || '').toLowerCase();
    if (SKIP_TAGS[tag]) return;
    if (inFloat(el)) return; // 采集器自身 UI 不入业务指纹
    total++;
    if (tokens.length >= MAX) return;
    const id = el.id ? '#' + el.id : '';
    const cls = firstSemanticClass(el);
    let role = '';
    let expanded = '';
    try {
      role = (el.getAttribute && el.getAttribute('role')) || '';
      const xa = el.getAttribute && el.getAttribute('aria-expanded');
      if (xa === 'true' || xa === 'false') expanded = '+' + xa;
    } catch {
      role = '';
      expanded = '';
    }
    tokens.push(depth + '/' + tag + id + (cls ? '.' + cls : '') + (role ? '@' + role : '') + expanded);
    let kids: DomEl[] = [];
    try {
      kids = Array.prototype.slice.call(el.children) as DomEl[];
    } catch {
      kids = [];
    }
    for (let i = 0; i < kids.length; i++) walk(kids[i], depth + 1);
  }

  walk(root, 0);
  return { tokens, nodes: tokens.length, total, truncated: total > tokens.length };
}

function countMap(tokens: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of tokens) m.set(t, (m.get(t) ?? 0) + 1);
  return m;
}

/**
 * 结构相似度（Ruzicka 多重集相似度）。
 * 任一指纹缺失 / 为空 → `null`（语义：无可比对象，调用方按「首次快照」处理）。
 */
export function structuralSimilarity(
  a: StructuralFingerprint | null | undefined,
  b: StructuralFingerprint | null | undefined,
): number | null {
  if (!a || !b || !a.tokens.length || !b.tokens.length) return null;
  const ma = countMap(a.tokens);
  const mb = countMap(b.tokens);
  let inter = 0;
  let union = 0;
  for (const [k, v] of ma) {
    const w = mb.get(k) ?? 0;
    inter += Math.min(v, w);
    union += Math.max(v, w);
  }
  for (const [k, v] of mb) {
    if (!ma.has(k)) union += v;
  }
  if (union === 0) return null;
  return inter / union;
}

/** 路由四分类（06 定案：path 重要 / query 记录 / hash 不触发 / same 丢弃）。 */
export type RouteKind = 'path' | 'query' | 'hash' | 'same';

/**
 * SPA 路由分类（纯函数）。
 * 顺序 = path → query → hash → same：路径变了就是「业务页面语义切换」（无论 query/hash 是否同时变）。
 * 非 http(s) 基准（`about:blank`、初始空白页、非法 URL）→ `same`：没有业务页面可比，不误报切换。
 */
export function classifyRoute(from: string, to: string): RouteKind {
  if (!to) return 'same';
  let a: URL;
  let b: URL;
  try {
    a = new URL(from);
    b = new URL(to);
  } catch {
    return 'same';
  }
  const httpish = (u: URL): boolean => u.protocol === 'http:' || u.protocol === 'https:';
  if (!httpish(a) || !httpish(b)) return 'same';
  if (a.origin !== b.origin) return 'path';
  if (a.pathname !== b.pathname) return 'path';
  if (a.search !== b.search) return 'query';
  if (a.hash !== b.hash) return 'hash';
  return 'same';
}
