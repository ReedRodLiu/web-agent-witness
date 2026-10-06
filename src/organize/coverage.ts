/**
 * organize/coverage.ts — 票 17：覆盖报告（coverage.json，M5 七清单之一）+ 覆盖质量修复
 *
 * 定案来源（实现逐式移植原型 prototypes/11-coverage-model/，偏差见各函数头注）：
 *  - 发现 vs 交互模型 / 报告结构 / 补漏合并 / 误报控制：工单 11 Answer Q1–Q4（HITL 拍板）；
 *  - 09 覆盖骨架（stats / gaps 四键 / knownBlindSpots）additive 保留不动，新增
 *    discovery[] / reportView 七类 / runs[] 会话链（schema CHANGELOG 工单 11 追记 ①②③）；
 *  - 01/07 路径归一（path-normalize.ts，实现侧唯一实现）+ 五级对齐链
 *    exact-path → ancestor-path → name 精确 → 末段 id 感知宽松 → 跨页 path+name 兜底
 *    （级序按工单 11 Answer 权威表；原型草案曾把宽松对齐放在 name 之前，属拍板前草案、不采纳）；
 *  - 覆盖质量修复（Ticket 22 carry-over §14-⑪，spec §6 V1 必修 1）：
 *      ① 实际点过的控件不得同时出现在「出现未点击」（status 派生自对账，结构性自洽 + 反向用例锁门）；
 *      ② dialogsOpened 只引用 dialogOpen 身份组（M1 组），不列页面元素；
 *      ③ div 型菜单 / Tab 识别（role 语义 + nav/menu 上下文内具名 div/span）——menus/links 不空壳；
 *  - 可见性口径（工单 11 Q4 / CONTEXT「已发现」词条）：发现集严格以快照时点可见为准——
 *    hover/点击展开那一刻进了结构树 = 发现（非交互）；折叠/隐藏（07 display:none 剪枝）不发现；
 *    展开时无快照 = 无证据不留痕；staleContent 内容滞后快照不参与发现扫描（防重复计数）；
 *    采集器自身悬浮控件（#ac-float / 结束采集 / 手动保存 / 添加备注）一律排除出发现名单。
 *  - 消费口径（PROGRESS §3.1.2）：`target.path` 只是候选定位依据之一（≤5 层封顶未遇锚点 = 未锚定，
 *    视为待消歧信号）——对齐链逐级收敛、证据不足显式 unresolved 进 gaps（带原因码
 *    element-not-in-any-snap / region-click-no-interactive-ancestor），不静默猜、不强行归属。
 *  - 页面归属：交互行优先取「最近一条前置且 page.url 与该行一致的 snap.mark」所属身份组
 *    （§3.1.2 信封 page.url 页归属证据；多标签下不把他页快照当归属锚），
 *    无 URL 匹配快照时回落「最近一条前置 snap.mark」（原型 11 口径）。发现条目归属照旧由 M1 身份组承载。
 *
 * 确定性：输入按 seq 升序、无 Date.now()/随机/不稳定顺序；同一 raw 反复整理 coverage.json 字节一致。
 */
import { normalizePath, relaxedPathEq } from './path-normalize';
import type { M1Result, M1Group, SnapRowLike, LoadedStruct } from './identity-groups';
import type { M2Result } from './page-classify';
import type { M3Result } from './flows';
import type { StructNodeLike, StructDocLike } from './struct-similarity';

// ------------------------------------------------------------------ 词表与判定表（工单 11 定案）

/** 交互控件 tag（工单 11 Q1 定案：a/button/select/input/textarea）。 */
const INTERACTIVE_TAGS = new Set(['a', 'button', 'select', 'input', 'textarea']);
/** 交互控件 ARIA role（工单 11 Q1 定案列举 + 原型同表扩展）。 */
const INTERACTIVE_ROLES = new Set([
  'link', 'button', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'combobox',
  'checkbox', 'radio', 'textbox', 'option', 'switch', 'treeitem', 'searchbox', 'slider', 'spinbutton',
]);
/** 采集器自身悬浮控件排除（工单 11 Q4：工具 UI 不是平台控件；真实根 = #ac-float，标签按 buildFloatUi 文案）。 */
const COLLECTOR_UI_RE = /采集控件|手动保存|结束采集|添加备注/;
const COLLECTOR_UI_PATH_RE = /ac-float/;

/** 结构树区域的 zone 归类（footer/nav/content，generic 判定不写死任何站点选择器）。 */
type Zone = 'footer' | 'nav' | 'content';

interface WalkCtx {
  zone: Zone;
  /** 处于 role=menu/menubar 子树内（div 型菜单项判定）。 */
  inMenu: boolean;
  /** 处于 nav/导航地标子树内（div 型菜单项判定 + zone）。 */
  inNav: boolean;
  /** 处于 role=tablist 子树内（div 型 Tab 判定）。 */
  inTablist: boolean;
}

function textOf(node: StructNodeLike): string {
  if (typeof node.name === 'string' && node.name.trim()) return node.name.trim();
  const kids = node.kids as Array<{ t?: string }> | undefined;
  if (!Array.isArray(kids)) return '';
  const ts = kids
    .filter((k): k is { t: string } => k != null && typeof k === 'object' && typeof (k as { t?: unknown }).t === 'string')
    .map((k) => k.t)
    .join(' ')
    .trim();
  return ts;
}

function hasInteractiveDescendant(node: StructNodeLike, depth = 0): boolean {
  if (depth > 16) return false;
  const kids = node.kids;
  if (!Array.isArray(kids)) return false;
  for (const k of kids) {
    const kn = k as StructNodeLike;
    if (kn && typeof kn === 'object' && kn.tag) {
      const tag = String(kn.tag).toLowerCase();
      const role = typeof kn.role === 'string' ? kn.role : '';
      if (INTERACTIVE_TAGS.has(tag) || INTERACTIVE_ROLES.has(role)) return true;
      if (hasInteractiveDescendant(kn, depth + 1)) return true;
    }
  }
  return false;
}

/** kind 判定（工单 11 定案 kind 词表：link/button/select/input/menuitem/tab）。 */
function kindOf(tag: string, role: string, ctx: WalkCtx, name: string, node: StructNodeLike): string | null {
  if (role === 'menuitem' || role === 'menuitemcheckbox' || role === 'menuitemradio') return 'menuitem';
  if (role === 'tab') return 'tab';
  if (tag === 'select' || role === 'combobox') return 'select';
  if (tag === 'textarea' || (tag === 'input' && !['submit', 'button', 'checkbox', 'radio'].includes(String((node as { type?: unknown }).type ?? '').toLowerCase()))) return 'input';
  if (tag === 'button' || role === 'button' || (tag === 'input' && ['submit', 'button'].includes(String((node as { type?: unknown }).type ?? '').toLowerCase()))) return 'button';
  if (tag === 'a' || role === 'link') return 'link';
  if (tag === 'option' && INTERACTIVE_ROLES.has(role)) return 'select';
  // 覆盖质量修复③（Ticket 22 carry-over）：div 型菜单 / Tab 识别——div/span/li 型节点无交互 tag/role，
  // 但处于 menu/menubar 或导航上下文且有可访问名（有交互后代则视为容器，不重复发现）。
  if (!INTERACTIVE_TAGS.has(tag) && !INTERACTIVE_ROLES.has(role)) {
    const divish = tag === 'div' || tag === 'span' || tag === 'li';
    if (divish && name && !hasInteractiveDescendant(node)) {
      if (ctx.inTablist) return 'tab';
      if (ctx.inMenu || ctx.inNav) return 'menuitem';
    }
  }
  return null;
}

// ------------------------------------------------------------------ 发现集（struct 扫描）

export interface DiscoveryEntry {
  kind: string;
  zone: Zone;
  /** 可访问名（匿名控件空串，展示层以 path 代称；name 不进匹配键，仅展示属性并按 10 脱敏）。 */
  name: string;
  /** 原始 struct path（07 方言，父先子后）。 */
  path: string;
  /** 归一路径（工单 11 统一方言）——run 内键的第二分量。 */
  normPath: string;
  href: string | null;
  /** 页面身份（M1 组 id）。run 内键第一分量。 */
  pageId: string;
  /** 身份组代表 URL path（跨 run 站点级合并锚）。 */
  pagePath: string | null;
  status: 'interacted' | 'discovered-only';
  /** 证据快照 seq（发现时刻）。 */
  seenInSnaps: number[];
  /** 命中的交互（seq + kind + 对齐方式 how）。 */
  interactions: Array<{ seq: number; kind: string; how: string }>;
}

export interface UnmatchedInteraction {
  seq: number;
  kind: string;
  pageId: string | null;
  target: { tag: string; name: string; path: string };
  /** 原因码（工单 11 定案两种）：快照盲区 / 区域点击不归属。 */
  reason: 'element-not-in-any-snap' | 'region-click-no-interactive-ancestor';
}

interface EntryAcc extends DiscoveryEntry {
  key: string;
}

// ------------------------------------------------------------------ 交互集（01 事件流）

const ELEMENT_ACTION_KINDS = new Set(['click', 'change', 'submit', 'input']);

interface ActionRow {
  seq: number;
  kind: string;
  ts: number;
  page?: { url?: string };
  target?: { tag?: string; name?: string; role?: string; path?: string; href?: string };
}

/** 交互行页面归属：最近一条前置 snap.mark 所属身份组（多标签时优先取 page.url 同页的前置快照）。
 *  「前置」以 seq 序为准（原型 11 口径），且叠加 ts 守卫——动作永不归属到晚于它的快照（时间线 append-only 下
 *  seq 序 ≈ 时间序；守卫只防合成/异常数据的归属倒挂）。 */
function actionPageId(row: ActionRow, snapRows: SnapRowLike[], groupOf: Map<number, number>, groups: M1Group[]): string | null {
  const url = row.page && typeof row.page.url === 'string' ? row.page.url : '';
  let fallback: string | null = null;
  for (const s of snapRows) {
    if (s.seq >= row.seq) continue; // seq 前置（原型口径）
    if (typeof row.ts === 'number' && typeof s.ts === 'number' && s.ts > row.ts) continue; // ts 守卫（不归属到未来的快照）
    const gi = groupOf.get(s.seq);
    const gid = gi != null && groups[gi] ? groups[gi].id : null;
    if (gid == null) continue;
    fallback = gid; // 不断更新 = seq 序最后一条前置快照（原型「最近一条前置」口径）
    const sUrl = s.page && typeof s.page.url === 'string' ? s.page.url : '';
    if (url && sUrl === url) return gid; // 信封 page.url 页归属（§3.1.2 证据组合）
  }
  return fallback;
}

/** 五级路径对齐 + href 证据 + 跨页兜底（工单 11 Answer 权威级序；命中即停，how 记录命中级）。 */
function findMatch(
  cPath: string,
  cName: string,
  cHref: string,
  pageUrl: string,
  pageId: string | null,
  entries: Map<string, EntryAcc>,
): { key: string; how: string } | null {
  const onPage = (e: EntryAcc): boolean => e.pageId === pageId;
  // 1) exact-path：归一路径全等（页面身份内）
  if (cPath) {
    for (const e of entries.values()) {
      if (onPage(e) && e.normPath === cPath) return { key: e.key, how: 'exact-path' };
    }
  }
  // 2) ancestor-path：点击点在交互元素内部（点在链接文字上 = 点了包住它的链接），取最近（最长）交互祖先
  if (cPath) {
    let best: EntryAcc | null = null;
    for (const e of entries.values()) {
      if (!onPage(e) || !e.normPath) continue;
      if (cPath.startsWith(e.normPath + '>') && (!best || e.normPath.length > best.normPath.length)) best = e;
    }
    if (best) return { key: best.key, how: 'ancestor-path' };
  }
  // 3) name 精确：path 漂移时按可访问名精确匹配（页面身份内；name 不进匹配键、只作对齐证据）
  if (cName) {
    for (const e of entries.values()) {
      if (onPage(e) && e.name && e.name === cName) return { key: e.key, how: 'name' };
    }
  }
  // 4) 末段 id 感知宽松：01/07 方言差与截断漂移的兜底（两侧都带 #id 须同 id；都不带须同 tag；宁缺勿错配）
  if (cPath) {
    let best: EntryAcc | null = null;
    for (const e of entries.values()) {
      if (!onPage(e) || !e.normPath) continue;
      if (relaxedPathEq(e.normPath, cPath) && (!best || e.normPath.length > best.normPath.length)) best = e;
    }
    if (best) return { key: best.key, how: 'path-relaxed' };
  }
  // 5) href 精确兜底：匿名链接的 action 可能没有 name，01/07 path 方言也可能无法对齐；
  //    仅在同一页面身份内唯一命中时使用，避免同目的地的多个链接被任意归属。
  if (cHref) {
    const canonical = (value: string): string | null => {
      try { return new URL(value, pageUrl || undefined).href; } catch { return null; }
    };
    const wanted = canonical(cHref);
    if (wanted) {
      const hits = [...entries.values()].filter(
        (e) => onPage(e) && e.kind === 'link' && e.href != null && canonical(e.href) === wanted,
      );
      if (hits.length === 1) return { key: hits[0].key, how: 'href-exact' };
    }
  }
  // 6) 跨页兜底：页归属滞后 / 快照缺位时按 path+name 在全部页面找（how 如实标注跨页）
  if (cPath) {
    for (const e of entries.values()) {
      if (e.normPath === cPath) return { key: e.key, how: 'cross-page-path' };
    }
  }
  if (cName) {
    for (const e of entries.values()) {
      if (e.name && e.name === cName) return { key: e.key, how: 'cross-page-name' };
    }
  }
  return null;
}

// ------------------------------------------------------------------ 主提取

export interface CoverageInput {
  runId: string;
  rawCompletedAt: number;
  timelineRows: Array<Record<string, unknown>>;
  snapRows: SnapRowLike[];
  structs: Map<number, LoadedStruct>;
  m1: M1Result;
  m2: M2Result;
  m3: M3Result;
  /** endpoints.json 摘要（gaps.unattributedEndpoints 消费；M4 产物）。 */
  endpoints: Array<{ endpoint: string; calls: number; attributed: string }>;
  /** 多轮补漏合并（工单 11 Q3）：base run 的 coverage.json（报告视图层合并，原始档案不物理合并）。 */
  gapFill?: { baseRunId: string; baseDoc: Record<string, unknown> };
}

export interface CoverageResult {  doc: Record<string, unknown>;
  summary: {
    discovered: number;
    interacted: number;
    discoveredOnly: number;
    unmatched: number;
    collectorUiExcluded: number;
    pageLevelSubmits: number;
    runs: number;
  };
}

/** 发现扫描：kept 快照 struct（07 语义树）中的交互控件节点 → discovery 条目（run 内键 = (pageId, normPath)）。 */
function scanDiscovery(input: CoverageInput): {
  entries: Map<string, EntryAcc>;
  skippedStale: number[];
  collectorUiExcluded: number;
} {
  const { snapRows, structs, m1 } = input;
  const entries = new Map<string, EntryAcc>();
  const skippedStale: number[] = [];
  let collectorUiExcluded = 0;

  const walk = (node: StructNodeLike | { t: string }, snapSeq: number, pageId: string, ctx: WalkCtx): void => {
    if (!node || typeof node !== 'object') return;
    if ('tag' in node && node.tag) {
      const tag = String(node.tag).toLowerCase();
      const role = typeof node.role === 'string' ? node.role : '';
      const spath = typeof node.path === 'string' ? node.path : '';
      const name = textOf(node);
      // 采集器自身悬浮控件：排除整棵子树（工单 11 Q4；真实注入根 #ac-float + 按钮文案双保险）
      if (COLLECTOR_UI_PATH_RE.test(spath) || COLLECTOR_UI_RE.test(name)) {
        collectorUiExcluded++;
        return;
      }
      const kind = kindOf(tag, role, ctx, name, node);
      if (kind) {
        const normPath = normalizePath(spath);
        const key = pageId + '|' + normPath; // run 内键 = (页面身份, 归一路径)；name 不进键
        let e = entries.get(key);
        if (!e) {
          e = {
            key,
            kind,
            zone: ctx.zone,
            name,
            path: spath,
            normPath,
            href: typeof node.href === 'string' ? node.href : null,
            pageId,
            pagePath: null,
            status: 'discovered-only',
            seenInSnaps: [snapSeq],
            interactions: [],
          };
          entries.set(key, e);
        } else {
          if (!e.seenInSnaps.includes(snapSeq)) e.seenInSnaps.push(snapSeq);
          if (!e.name && name) e.name = name; // 后见快照可能补出可访问名（如购物车徽标出现前）
          if (!e.href && typeof node.href === 'string') e.href = node.href;
        }
      }
      // 区域上下文下传（zone + div 型菜单/Tab 判定）
      const nextZone: Zone = tag === 'footer' || role === 'contentinfo' ? 'footer' : tag === 'nav' || role === 'navigation' ? 'nav' : ctx.zone;
      const childCtx: WalkCtx = {
        zone: nextZone,
        inMenu: ctx.inMenu || role === 'menu' || role === 'menubar',
        inNav: ctx.inNav || nextZone === 'nav',
        inTablist: ctx.inTablist || role === 'tablist',
      };
      if (Array.isArray(node.kids)) for (const k of node.kids) walk(k as StructNodeLike, snapSeq, pageId, childCtx);
      return;
    }
    if (Array.isArray((node as { kids?: unknown }).kids)) {
      for (const k of (node as { kids: unknown[] }).kids) walk(k as StructNodeLike, snapSeq, pageId, ctx);
    }
  };

  for (const s of snapRows) {
    // staleContent（内容滞后）快照不参与发现扫描：其内容归属下一状态，参与会重复计数（工单 11 Q1 实测规则 2）
    const gi = m1.groupOf.get(s.seq);
    const group = gi != null ? m1.groups[gi] : null;
    const member = group ? group.members.find((mm) => mm.seq === s.seq) : null;
    if (member && member.staleContent === 1) {
      skippedStale.push(s.seq);
      continue;
    }
    const loaded = structs.get(s.seq);
    const doc = loaded && loaded.status === 'ok' ? (loaded.doc as StructDocLike) : null;
    if (!doc) continue; // structMissing / unreadable：无结构证据不发现（如实，不冒充）
    const pageId = group ? group.id : 'pg?';
    const rootCtx: WalkCtx = { zone: 'content', inMenu: false, inNav: false, inTablist: false };
    if (doc.tree) walk(doc.tree as StructNodeLike, s.seq, pageId, rootCtx);
    // 跨域 frames[] 同样扫描（07 语义）
    const frames = Array.isArray(doc.frames) ? doc.frames : [];
    for (const fr of frames) {
      if (fr && fr.tree) walk(fr.tree as StructNodeLike, s.seq, pageId, rootCtx);
    }
  }
  // pagePath 回填（身份组代表 URL path；跨 run 合并锚）
  for (const e of entries.values()) {
    const gi = m1.groups.findIndex((g) => g.id === e.pageId);
    e.pagePath = gi >= 0 ? m1.groups[gi].path : null;
  }
  return { entries, skippedStale, collectorUiExcluded };
}

/** 交互提取 + 五级对齐 + 未命中归因。 */
function extractInteractions(
  input: CoverageInput,
  entries: Map<string, EntryAcc>,
): { unmatched: UnmatchedInteraction[]; collectorUiExcluded: number; pageLevelSubmits: number } {
  const { timelineRows, snapRows, m1 } = input;
  const unmatched: UnmatchedInteraction[] = [];
  let collectorUiExcluded = 0;
  let pageLevelSubmits = 0;

  const byKey = new Map<string, Array<{ seq: number; kind: string; how: string }>>();
  for (const raw of timelineRows) {
    const kind = typeof raw.kind === 'string' ? raw.kind : '';
    if (!kind.startsWith('action.')) continue;
    const actionKind = kind.slice('action.'.length);
    if (!ELEMENT_ACTION_KINDS.has(actionKind)) continue; // key/paste/focus 无元素指向，不参与（工单 11 Q1）
    const row = raw as unknown as ActionRow;
    if (typeof row.seq !== 'number') continue;
    const target = (row.target ?? {}) as ActionRow['target'];
    const tPath = typeof target?.path === 'string' ? target.path : '';
    const tName = typeof target?.name === 'string' ? target.name.trim() : '';
    const tHref = typeof target?.href === 'string' ? target.href : '';
    const tTag = typeof target?.tag === 'string' ? target.tag.toLowerCase() : '';
    const tRole = typeof target?.role === 'string' ? target.role : '';
    if (actionKind === 'submit' && !tPath.trim()) {
      // 页面级提交（表单 submit 事件无元素指向）：不参与元素级对齐，单独计数（工单 11 Q1）
      pageLevelSubmits++;
      continue;
    }
    if (COLLECTOR_UI_RE.test(tName) || COLLECTOR_UI_PATH_RE.test(tPath)) {
      collectorUiExcluded++;
      continue;
    }
    const pageId = actionPageId(row, snapRows, m1.groupOf, m1.groups);
    const cPath = normalizePath(tPath);
    const pageUrl = typeof row.page?.url === 'string' ? row.page.url : '';
    const m = findMatch(cPath, tName, tHref, pageUrl, pageId, entries);
    if (m) {
      const arr = byKey.get(m.key) ?? [];
      arr.push({ seq: row.seq, kind: actionKind, how: m.how });
      byKey.set(m.key, arr);
    } else {
      // 未命中：如实进 gaps（不强行归属）。原因码（工单 11 定案两种）——
      // 交互对象本身是交互控件（tag/role）但任何快照都没拍到 = 快照盲区信号；
      // 点击落在无交互祖先的区域（表单空白 / 错误提示文字）= 区域点击，不归属。
      const isInteractiveTarget = INTERACTIVE_TAGS.has(tTag) || INTERACTIVE_ROLES.has(tRole);
      unmatched.push({
        seq: row.seq,
        kind: actionKind,
        pageId,
        target: { tag: tTag, name: tName, path: tPath },
        reason: isInteractiveTarget ? 'element-not-in-any-snap' : 'region-click-no-interactive-ancestor',
      });
    }
  }
  for (const [key, hits] of byKey) {
    const e = entries.get(key);
    if (e) {
      e.status = 'interacted';
      e.interactions = hits;
    }
  }
  return { unmatched, collectorUiExcluded, pageLevelSubmits };
}

// ------------------------------------------------------------------ 报告视图（七类）与站点级合并

interface SiteRow {
  kind: string;
  zone: Zone;
  names: string[];
  pagePath: string | null;
  normPath: string;
  status: 'interacted' | 'discovered-only';
  pageIds: string[];
  seenInSnaps: number[];
  interactionSeqs: number[];
}

/** 站点级 rollup（17 Q6 拍板：报告主视图 = 站点级全局合并、避免共享控件重复计数；保留 pageIds 明细证据）。 */
function siteRollup(entries: Map<string, EntryAcc>): SiteRow[] {
  const groups = new Map<string, SiteRow>();
  for (const e of entries.values()) {
    const k = (e.pagePath ?? '?') + '|' + e.normPath;
    let g = groups.get(k);
    if (!g) {
      g = {
        kind: e.kind,
        zone: e.zone,
        names: [],
        pagePath: e.pagePath,
        normPath: e.normPath,
        status: 'discovered-only',
        pageIds: [],
        seenInSnaps: [],
        interactionSeqs: [],
      };
      groups.set(k, g);
    }
    if (e.name && !g.names.includes(e.name)) g.names.push(e.name);
    if (!g.pageIds.includes(e.pageId)) g.pageIds.push(e.pageId);
    for (const s of e.seenInSnaps) if (!g.seenInSnaps.includes(s)) g.seenInSnaps.push(s);
    for (const i of e.interactions) if (!g.interactionSeqs.includes(i.seq)) g.interactionSeqs.push(i.seq);
    if (e.status === 'interacted') g.status = 'interacted';
  }
  return [...groups.values()];
}

/** 七类视图（《开发计划》§9 映射；「页面」「弹窗」直接引用既有清单，不重复造——工单 11 Q2）。 */
function buildReportView(
  rows: SiteRow[],
  input: CoverageInput,
): Record<string, unknown> {
  const ofKind = (kinds: string[], status?: 'interacted' | 'discovered-only'): SiteRow[] =>
    rows.filter((r) => kinds.includes(r.kind) && (status == null || r.status === status));

  // 弹窗视图 = 引用 M1 dialogOpen 身份组（打开过的弹窗；0 也如实空列，不拿页面元素冒充）
  const dialogGroups = input.m1.groups
    .filter((g) => g.dialogOpen)
    .map((g) => ({ identity: g.id, repUrl: g.repUrl, occurrences: g.occurrences, evidence: g.evidence }));

  const unexplored = rows.filter(
    (r) => r.status === 'discovered-only' && (r.kind === 'menuitem' || (r.kind === 'link' && r.names.length > 0)),
  );
  const byZone = (z: Zone): Array<{ kind: string; names: string[]; pagePath: string | null; normPath: string }> =>
    unexplored
      .filter((r) => r.zone === z)
      .map((r) => ({ kind: r.kind, names: r.names, pagePath: r.pagePath, normPath: r.normPath }));

  return {
    // ①② 已访问菜单 / 发现未访问菜单（menuitem；div 型菜单修复后不再空壳）
    menus: {
      visited: ofKind(['menuitem'], 'interacted').map((r) => ({ names: r.names, pagePath: r.pagePath })),
      discoveredNotVisited: ofKind(['menuitem'], 'discovered-only').map((r) => ({ names: r.names, pagePath: r.pagePath })),
    },
    // ③④ 点击过的按钮 / 出现未点击的按钮（status 派生自同一对账 → 结构性不自相矛盾）
    buttons: {
      clicked: ofKind(['button'], 'interacted').map((r) => ({ names: r.names, pagePath: r.pagePath })),
      appearedNotClicked: ofKind(['button'], 'discovered-only').map((r) => ({ names: r.names, pagePath: r.pagePath })),
    },
    // links 视图（link = a/role=link）
    links: {
      visited: ofKind(['link'], 'interacted').map((r) => ({ zone: r.zone, names: r.names, pagePath: r.pagePath })),
      discoveredNotVisited: ofKind(['link'], 'discovered-only').map((r) => ({ zone: r.zone, names: r.names, pagePath: r.pagePath })),
    },
    // 表单控件（input/select/textarea）
    formControls: {
      used: ofKind(['input', 'select'], 'interacted').map((r) => ({ names: r.names, pagePath: r.pagePath })),
      appearedNotUsed: ofKind(['input', 'select'], 'discovered-only').map((r) => ({ names: r.names, pagePath: r.pagePath })),
    },
    // ⑤ 访问过的页面：直接引用 pages.json（不重复造）
    pagesVisited: input.m2.pages.map((p) => ({ id: p.id, path: p.path, category: p.category, occurrences: p.occurrences })),
    // ⑥ 打开过的弹窗：引用 dialogOpen 身份组（修复 Ticket 22「误列页面元素」）
    dialogsOpened: dialogGroups,
    // ⑦ 未探索的业务入口：发现未交互的链接与菜单项，按 footer/nav/content 分区（工单 11 Q2）
    unexploredEntries: {
      footer: byZone('footer'),
      nav: byZone('nav'),
      content: byZone('content'),
    },
  };
}

// ------------------------------------------------------------------ gaps 与 knownBlindSpots（09 骨架 additive 保留）

function buildGaps(input: CoverageInput, unmatched: UnmatchedInteraction[]): Record<string, unknown> {
  // 09 覆盖骨架四键保留（resultUnobserved / greyZonePairs / unattributedEndpoints / unclassifiedPages）
  const resultUnobserved = input.m3.flows.flatMap((f) =>
    f.steps
      .filter((s) => s.resultUnobserved)
      .map((s) => ({
        segment: f.segment,
        step: s.idx,
        identity: s.identity,
        submitSeq: s.submit ? s.submit.seq : null,
        reason: '提交后未见独立结果态快照（06 F4+F5 已知缺口：min-interval 吞结果 / 值变化 sim 灰区判重）',
      })),
  );
  const unattributedEndpoints = input.endpoints
    .filter((e) => e.attributed === 'none')
    .map((e) => ({ endpoint: e.endpoint, calls: e.calls }));
  const unclassifiedPages = input.m2.pages
    .filter((p) => p.category === 'unclassified')
    .map((p) => ({ id: p.id, path: p.path }));
  return {
    resultUnobserved,
    greyZonePairs: input.m1.greyZonePairs,
    unattributedEndpoints,
    unclassifiedPages,
    // 票 17 additive：对齐未命中（带原因码）——不强行归属、不静默丢弃
    unmatchedInteractions: unmatched,
  };
}

const KNOWN_BLIND_SPOTS = [
  'struct 缺失的快照不参与身份比较（各自成组保守保留）',
  '07 struct 护栏截断（maxTextTotal=4000）使 textLen 特征有上限失真',
  '重要态快照（important）永不 slim，但同身份重复 important 明细仍展开',
  'WS 只做帧级时间线并列与计数，无 payload 语义（08 定案）',
  // 票 17 additive（工单 11 Q4）：DOM 里不存在的功能发现不了——不假装穷尽
  'DOM 里不存在的功能发现不了：发现集严格以快照结构树为准，权限不可见项（DOM 无节点）永远不在发现名单，' +
    '本报告只描述快照时点实际可见的控件、不假装已穷尽平台功能（工单 11 Q4）',
  '展开时未触发快照的控件不留痕（无快照无证据，工单 11 Q4）——hover/点击展开那一刻没有快照，其内容不进发现集',
];

// ------------------------------------------------------------------ 主入口（单 run 提取；多轮合并在报告视图层）

/** 站点级合并元素（工单 11 Q3：跨 run 键 = pagePath + 归一路径；同键多页面身份保留全部 pageId 证据）。 */
interface MergedElement {
  kind: string;
  zone: Zone;
  names: string[];
  pagePath: string | null;
  normPath: string;
  status: 'interacted' | 'discovered-only';
  runs: Record<string, { status: 'interacted' | 'discovered-only'; pageIds: string[]; snaps: number[]; interactionSeqs: number[] }>;
  transition?: 'already-interacted' | 'promoted-by-gap-fill' | 'new-in-delta-and-interacted' | 'new-in-delta-discovered-only' | 'still-uncovered';
}

/**
 * 多轮补漏合并（报告视图层，工单 11 Q3 / 原型 merge-runs.js 逐式移植）：
 * 跨 run 匹配键 = 页面 URL path + 控件归一路径（站点级 rollup）；同键多条目 = 同一站点元素的
 * 多次页面身份出现（如两次登录），合并为一条、保留全部 pageId/snaps/seq 证据——不因键碰撞丢条目。
 * 状态转移五类：already-interacted / promoted-by-gap-fill（补漏成功直接证据）/
 * new-in-delta-and-interacted / new-in-delta-discovered-only / still-uncovered（第三轮候选）。
 */
function mergeGapFillRows(deltaEntries: Map<string, EntryAcc>, baseDoc: Record<string, unknown>, baseRunId: string, deltaRunId: string): MergedElement[] {
  const baseDiscovery = baseDoc.discovery;
  if (!Array.isArray(baseDiscovery)) {
    throw new Error(`补漏合并失败：base run 的 coverage.json 缺少 discovery[]（请用当前版本重新整理 base run「${baseRunId}」后再合并）`);
  }
  const groups = new Map<string, MergedElement>();
  const addEntry = (e: DiscoveryEntry, runId: string): void => {
    const k = (e.pagePath ?? '?') + '|' + e.normPath;
    let g = groups.get(k);
    if (!g) {
      g = { kind: e.kind, zone: e.zone, names: [], pagePath: e.pagePath, normPath: e.normPath, status: 'discovered-only', runs: {} };
      groups.set(k, g);
    }
    if (e.name && !g.names.includes(e.name)) g.names.push(e.name);
    const st = g.runs[runId] ?? (g.runs[runId] = { status: 'discovered-only', pageIds: [], snaps: [], interactionSeqs: [] });
    if (!st.pageIds.includes(e.pageId)) st.pageIds.push(e.pageId);
    for (const s of e.seenInSnaps) if (!st.snaps.includes(s)) st.snaps.push(s);
    for (const i of e.interactions) if (!st.interactionSeqs.includes(i.seq)) st.interactionSeqs.push(i.seq);
    if (e.status === 'interacted') st.status = 'interacted';
    if (st.status === 'interacted') g.status = 'interacted';
  };
  for (const e of baseDiscovery as DiscoveryEntry[]) addEntry(e, baseRunId);
  for (const e of deltaEntries.values()) addEntry(e, deltaRunId);

  for (const g of groups.values()) {
    const b = g.runs[baseRunId];
    const d = g.runs[deltaRunId];
    if (!b) g.transition = d && d.status === 'interacted' ? 'new-in-delta-and-interacted' : 'new-in-delta-discovered-only';
    else if (b.status === 'interacted') g.transition = 'already-interacted';
    else if (d && d.status === 'interacted') g.transition = 'promoted-by-gap-fill';
    else g.transition = 'still-uncovered';
  }
  return [...groups.values()];
}

export function extractCoverage(input: CoverageInput): CoverageResult {
  const { entries, skippedStale, collectorUiExcluded: scanExcluded } = scanDiscovery(input);
  const { unmatched, collectorUiExcluded: actExcluded, pageLevelSubmits } = extractInteractions(input, entries);
  const collectorUiExcluded = scanExcluded + actExcluded;

  const discovery = [...entries.values()].map(({ key: _key, ...e }) => e);
  const siteRows = siteRollup(entries);
  const runs: Array<{ runId: string; role: string; gapFillFor?: string }> = [{ runId: input.runId, role: 'base' }];
  const stat = (arr: DiscoveryEntry[], f: (e: DiscoveryEntry) => string): Record<string, number> => {
    const m: Record<string, number> = {};
    for (const x of arr) m[f(x)] = (m[f(x)] ?? 0) + 1;
    return m;
  };

  // 多轮补漏合并（报告视图层）：七类视图改由「合并后的站点级元素」承载（累计态），并落 gapFill 块
  let mergedRows: MergedElement[] | null = null;
  if (input.gapFill) {
    mergedRows = mergeGapFillRows(entries, input.gapFill.baseDoc, input.gapFill.baseRunId, input.runId);
    runs.length = 0;
    runs.push({ runId: input.gapFill.baseRunId, role: 'base' }, { runId: input.runId, role: 'gap-fill', gapFillFor: input.gapFill.baseRunId });
  }
  const viewRows: SiteRow[] = mergedRows
    ? mergedRows.map((m) => ({
        kind: m.kind,
        zone: m.zone,
        names: m.names,
        pagePath: m.pagePath,
        normPath: m.normPath,
        status: m.status,
        pageIds: [...new Set(Object.values(m.runs).flatMap((r) => r.pageIds))],
        seenInSnaps: [...new Set(Object.values(m.runs).flatMap((r) => r.snaps))],
        interactionSeqs: [...new Set(Object.values(m.runs).flatMap((r) => r.interactionSeqs))],
      }))
    : siteRows;
  const reportView = buildReportView(viewRows, input) as Record<string, unknown>;

  const stats: Record<string, unknown> = {
    // 09 覆盖骨架 stats 保留
    timelineRows: input.timelineRows.length,
    snapshotsKept: input.snapRows.length,
    identities: input.m2.summary.identities,
    slimmed: input.m1.summary.slimmed,
    flows: input.m3.summary,
    // 票 17 additive 统计
    discovered: discovery.length,
    interactedElements: discovery.filter((e) => e.status === 'interacted').length,
    discoveredOnly: discovery.filter((e) => e.status === 'discovered-only').length,
    siteElements: mergedRows ? mergedRows.length : siteRows.length,
    unmatchedInteractions: unmatched.length,
    collectorUiExcluded,
    pageLevelSubmits,
    staleSnapshotsSkipped: skippedStale.length,
    byKindDiscovered: stat(discovery, (e) => e.kind),
    byPage: stat(discovery, (e) => e.pageId),
  };

  if (mergedRows) {
    const cnt = (t: string): number => mergedRows!.filter((r) => r.transition === t).length;
    const transitions = {
      'already-interacted': cnt('already-interacted'),
      'promoted-by-gap-fill': cnt('promoted-by-gap-fill'),
      'new-in-delta-and-interacted': cnt('new-in-delta-and-interacted'),
      'new-in-delta-discovered-only': cnt('new-in-delta-discovered-only'),
      'still-uncovered': cnt('still-uncovered'),
    };
    const ev = (m: MergedElement): Record<string, unknown> => ({
      kind: m.kind,
      names: m.names,
      pagePath: m.pagePath,
      normPath: m.normPath,
      evidence: m.runs,
    });
    const beforeInteracted = mergedRows.filter((r) => r.runs[input.gapFill!.baseRunId]?.status === 'interacted').length;
    const afterInteracted = mergedRows.filter((r) => r.status === 'interacted').length;
    reportView.gapFill = {
      keySemantics:
        '跨 run 匹配键 = 页面 URL path + 控件归一路径（站点级 rollup）；同键多页面身份保留全部 pageId 证据；' +
        '合并在本报告视图层完成，各 run 原始档案独立保留、不物理合并（工单 11 Q3）',
      transitions,
      interactedSiteElements: { before: beforeInteracted, after: afterInteracted },
      discoveredOnlySiteElements: {
        before: mergedRows.filter((r) => r.runs[input.gapFill!.baseRunId]?.status === 'discovered-only').length,
        after: mergedRows.filter((r) => r.status === 'discovered-only').length,
      },
      promotedByGapFill: mergedRows.filter((r) => r.transition === 'promoted-by-gap-fill').map(ev),
      newInteractedInDelta: mergedRows.filter((r) => r.transition === 'new-in-delta-and-interacted').map(ev),
      newDiscoveredOnly: mergedRows.filter((r) => r.transition === 'new-in-delta-discovered-only').map(ev),
      round3Candidates: mergedRows.filter((r) => r.transition === 'still-uncovered').map(ev),
    };
    stats.gapFillTransitions = transitions;
  }

  const gaps = buildGaps(input, unmatched);

  const doc: Record<string, unknown> = {
    v: 1,
    kind: 'b-archive.coverage',
    schema:
      'docs/schema-v0.1.md CHANGELOG 工单09 追记（覆盖报告骨架：resultUnobserved / 灰区对 / 无归因接口 / 未归类页 / 已知盲区）' +
      '+ 工单11 追记（discovery[] 元素级条目 / reportView 七类视图 / runs[] 会话链 / 01-07 路径归一与五级对齐链；' +
      'name 不进匹配键）；字段释义见 index.json vocabulary',
    runId: input.runId,
    generatedAt: input.rawCompletedAt,
    rawCompletedAt: input.rawCompletedAt,
    stats,
    discovery,
    reportView,
    runs,
    gaps,
    knownBlindSpots: KNOWN_BLIND_SPOTS,
  };
  return {
    doc,
    summary: {
      discovered: discovery.length,
      interacted: discovery.filter((e) => e.status === 'interacted').length,
      discoveredOnly: discovery.filter((e) => e.status === 'discovered-only').length,
      unmatched: unmatched.length,
      collectorUiExcluded,
      pageLevelSubmits,
      runs: runs.length,
    },
  };
}
