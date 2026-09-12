/**
 * capture/struct.ts — 页面结构序列化 `struct-v0.1`（票 06；工单 07 定案，仅 additive）
 *
 * 定位（工单 07 What to build）：
 *  外部 AI **不看截图**、只读结构文件，也能说出页面是干什么的、有哪些区域 / 按钮 / 表格 /
 *  输入框 / 菜单 / 主要文字。跨域 iframe 的内容以独立子树合进来；canvas 这类没有 DOM 语义的区域
 *  如实标注并指向同快照截图；格式自带 legend 释义，读档方无需外部文档即可读懂。
 *
 * 为什么是「Node 侧 page.evaluate」而不是注入脚本（页内常驻）：
 *  - 结构提取是**快照时点**的只读一次性求值，与票 05 的结构指纹（`snap-fingerprint.ts`）同一条实现路线
 *    （`page.evaluate(fn, arg)`）；不需要页内常驻监听、不新增注入通道、不触碰 `inject-script.ts` 的
 *    12+1 类操作捕获与悬浮控件纪律（语义层与传输层分离，spec §2.1）。
 *
 * 结构树口径（工单 07 Q1–Q4 定案；spec §2.6）：
 *  - **语义树单留**：原始 DOM 不默认落盘（`--also-dom` 仅对比开关，见 `captureStruct` 的 `alsoDom`）；
 *  - 以 **body 为根**；`kids` 按**文档序**混排文本块 `{t}` 与元素节点（相邻关系即顺序）；
 *  - 每节点三重定位：`ref`（树内短 id）/ `path`（CSS 短路径，可 `querySelector` 回环）/ `bbox`（视口坐标）；
 *  - **冻结护栏**：`maxNodes=1200` / `maxDepth=24` / 表格前 3 行 × 6 列 / 列表前 5 项 / 单文本块 4000
 *    （spec §7 冻结值总表）；触达预算置 `budgetHit`（读档方须能感知截断）；
 *  - **剪枝规则**：仅 `display:none` 整树剪枝；其余不可见容器（rect 退化 / visibility / opacity）**FLATTEN
 *    透传**（自身不落节点，子树按各自可见性落树，文档序保持）——容器误剪枝导致控件缺席是本票的头号 FAIL；
 *  - **iframe**：同源 `contentDocument` 递归内嵌（`sameOrigin:1`）；跨域页内读不到属正常，页内标 `crossOrigin:1`，
 *    由 Node 侧 Playwright `page.frames()` 枚举各 frame **独立成树**放入顶层 `frames[]`，与页内 iframe 节点
 *    经 `frameRef` 关联；
 *  - **canvas / svg 降级标注**：`w`/`h`/`fallback` + `note` 指向同 snap 截图；画布型页面语义近零为
 *    **V1 已接受上限**（用户拍板），截图互补为必需品；
 *  - **JSON 明文落盘，gzip 不默认启用**。
 *
 * 通用框架纪律（硬约束④）：判定一律用**通用规则**（tag / role / aria / computed style / DOM 关系），
 * 不含任何靶场选择器白名单、URL 特判、DOM 结构假设、端口 / 主机名硬编码。采集器自身 UI（`#ac-float`）排除。
 *
 * 与票 05 结构指纹的分工（勿混为一谈）：`snap-fingerprint.ts` = 去重用的**轻量结构指纹**（无文本、无
 * ref/path/bbox，只为 `SIM_THRESHOLD=0.92` 相似度）；本模块 = 交付给读档方的**语义树**。两者目的不同，
 * 本票不改动去重语义。
 */
import type { Page, Frame } from 'playwright';

/** 页内 walker 的护栏参数（工单 07 Q4；spec §7 冻结值总表）。 */
export interface StructParams {
  /** 语义节点数上限（冻结 1200）。 */
  maxNodes: number;
  /** 树深上限（冻结 24）。 */
  maxDepth: number;
  /** 可访问名截断（07 定案 80）。 */
  maxName: number;
  /** href / value 等属性值截断（实现细节 120）。 */
  maxAttrValue: number;
  /** 单文本块截断（冻结 4000，spec §7）。 */
  maxTextPerNode: number;
  /** 全页文本总预算（07 定案 4000）。 */
  maxTextTotal: number;
  /** 表格采样行数（冻结 前 3 行）。 */
  maxTableRows: number;
  /** 表格采样列数（冻结 前 6 列）。 */
  maxTableCols: number;
  /** 列表采样项数（冻结 前 5 项）。 */
  maxListItem: number;
  /** 跨域 frame 合并上限（07 定案 8）。 */
  maxFrames: number;
  /** 文档序访问元素数上限（实现细节 6000；超限记 overVisit）。 */
  visitCap: number;
}

/**
 * 冻结护栏默认值（spec §7 冻结值总表 + 工单 07 Q2 定案）。
 * **不得擅改**；测试用小阈值一律走 `AC_STRUCT_LIMITS_JSON` 注入点（冻结默认值不变）。
 */
export const STRUCT_PARAMS: StructParams = {
  maxNodes: 1200,
  maxDepth: 24,
  maxName: 80,
  maxAttrValue: 120,
  maxTextPerNode: 4000,
  maxTextTotal: 4000,
  maxTableRows: 3,
  maxTableCols: 6,
  maxListItem: 5,
  maxFrames: 8,
  visitCap: 6000,
};

/**
 * 结构文件自带的**格式释义（legend）**——「随格式交付」，读档方无需外部文档即可读。
 * 逐条覆盖 07 遗留「legend 补释义」清单：`fallback` 取值 / `overVisit` / 顶层 `v:1` /
 * `table.header=[]` 时 `sample[0]` 含表头约定 / srcdoc iframe 的 `frameUrl` 与父页相同 / `name` 截断规则；
 * 以及本票判据点名的 `budgetHit` 与 `{t}` 文本块。
 */
export const STRUCT_LEGEND: Record<string, string> = {
  format: '语义结构树 struct-v0.1：区域 / 交互控件 / 表格 / 列表 / 文本的树状摘要（语义树单留，原始 DOM 不默认落盘）。完整像素见同一 snap 的截图（snap.mark.shot.ref）。',
  v: '顶层 v:1 = struct-v0.1 格式的**主版本号**（与 schema 信封 v 同域，均为 1）；格式变更只 additive，v 不变。',
  tree: '根为 body 的语义树。kids 按**文档序**混排文本块 {t} 与元素节点——相邻关系即 kids 数组顺序，顺序本身承载「谁在谁后面 / 同一个容器内」。',
  '文本块 {t}': '{t:"…"} 是该位置的一段可见文本（已折叠连续空白、去首尾空白）；单块最长 maxTextPerNode（4000）字符，超出即截断（不留省略号，截断即事实）；全页文本总预算 maxTextTotal（4000）字符，用尽后其余文本块不再落树。',
  ref: '树内短 id（根 e0，其后 e1/e2… 按文档序分配）；与 path / bbox 一起构成三重定位。frames[] 的树各自独立编号（f1/f2…），其节点 ref 亦从各自根重新起编。',
  path: 'CSS 短路径，**父先子后、`>` 分隔**：段形如 `tag` / `tag#id`（遇 id 即止，id 唯一即唯一定位）/ `tag:nth-of-type(N)`（同父同类兄弟序号）。可直接交给 document.querySelector 回环定位原元素。与 `action.target.path`（子先父后、` < ` 分隔）方向相反，勿混用。',
  pathTrunc: 'pathTrunc=1 表示向上走到深度上限仍未抵达 body/html/id 锚点（极深 DOM），该 path 带 `…>` 前缀、**不可** querySelector 回环。',
  bbox: '[x, y, w, h] 视口坐标（相对所属文档的视口，四舍五入到整数像素）；用于判断空间位置与相邻。root bbox 可能高度为 0（全页浮动 / absolute 布局页面的真实形态），非采集伪影。',
  viewport: '拍照时刻页面的视口尺寸（bbox 坐标的基准）；受控浏览器以最大化窗口运行，此处为窗口内尺寸。null = 无法取得（不伪造）。',
  capturedAt: '结构树求值时刻（epoch 毫秒）。与同一 snap.mark 行的 ts 同一次快照动作，差值即结构序列化的耗时量级。',
  role: 'ARIA 语义角色（显式 role 属性优先；否则按 tag / type 做隐式映射补齐，如 header→banner、nav→navigation、a[href]→link、h1–h6→heading）。空 = 无角色。',
  name: '可访问名（近似解析）：aria-label > aria-labelledby > img[alt] > label[for] > 包裹 label > button/input[submit] 的 value > placeholder/title > innerText。**截断规则：超 maxName（80）字符即截断**（不留省略号）。',
  value: '控件当前值（input / textarea / select 的 value，截断 maxAttrValue=120）。密码类控件在采集侧另有屏蔽（见 capture-time 秘密阻断），本字段不保证含原值。',
  options: 'select 的可选文本（前 6 项；超出时末项为 "…共 N 项" 摘要）。',
  level: 'heading 节点的标题级别（1–6，由 h1–h6 得到）。',
  count: 'list（ul/ol）的**项总数**（= 直接子元素数）；kids 只展开前 maxListItem（5）项，其余项的交互控件仍会各自落节点。count > 展开项数即「还有更多未展开」。',
  table: 'table 节点的采样：rows / cols = **总量**（rows = 表格行总数，**含表头行**，即 `<table>.rows.length`；cols = 首行列数）；header = 表头文本（最多 maxTableCols=6 列）；sample = 表体前 maxTableRows(3) 行 × 前 maxTableCols(6) 列的单元格文本。rows / cols 与 sample 的长度差即「还有更多未展开」。',
  'table.header=[]': 'header 为空数组 = 该表没有 thead / 未识别到表头。此时 sample[0] **可能本身就是第一行数据（含表头文案）**——读档方不要把 sample[0] 无条件当作"表头"；有 thead 时表头只出现在 header，sample 从表体首行起。',
  list: '列表采样：count=项总数；kids 展开前 5 个 li（role=listitem）；其余项的交互控件仍按自身 path 落节点。',
  iframe: '同源 iframe：sameOrigin=1 且 kids 内嵌其文档的语义树。跨域 iframe：crossOrigin=1（页内 contentDocument 读不到属正常），内容由顶层 frames[] 提供，经本节点 frameRef="fN" 关联。frameUrl = iframe 的 src 解析后的绝对 URL；**srcdoc iframe 的 frameUrl 与父页相同**（无独立 URL，属正常）。',
  frames: '跨域 frame 的独立语义树数组（由 Playwright page.frames() 枚举采集，每个 frame 一棵树）。元素形如 {ref:"fN", url, parentUrl, tree, meta}；与页内 iframe 节点经 frameRef 双向对应。页内读不到跨域内容是浏览器同源策略的正常结果，不是采集失败。',
  frameRef: 'iframe 节点上的关联字段，取值为 frames[] 元素的 ref（f1/f2…）；据此把页内那个 iframe 占位节点与外部的完整子树接起来。',
  canvas: 'canvas 无 DOM 语义，降级标注：w / h = 画布像素尺寸；fallback = 1 表示元素内含回退内容（HTML 回退文本或子元素），0 = 无；note 指向同一 snap 的截图。画布型页面（地图 / 纯图表）语义近零为 V1 已接受上限，**截图互补为必需品**。',
  svg: 'svg 内的文本（图例 / 轴标等）+ 尺寸标注：w / h = 视口尺寸（含边框）；fallback = 1 表示 svg 内含可读文本，0 = 空 svg；text = 内部文本（已折叠空白、去首尾空白，截断 150 字符）；note 指向同一 snap 的截图。',
  fallback: '降级回退标注，取值 0 / 1：canvas 指"元素内是否有回退内容（HTML 回退文本或子元素）"，svg 指"是否有可读文本"。1 = 有回退内容，0 = 无（语义全靠截图）。',
  overVisit: 'meta.overVisit=1 表示**文档序访问的元素数**触达 visitCap（6000）——极重页面上的兜底护栏（防止单次求值过大/卡死），此时树被提前截断，**与语义节点预算 maxNodes 是两件事**。读档方见 overVisit=1 即知树不完整。',
  budgetHit: 'meta.budgetHit=1 表示触达**语义预算**（maxNodes 节点数上限 / maxDepth 深度上限）而截断，树不完整；budgetReason 给出首个原因（nodes / depth）。同时由采集侧登记降级码 capture.degrade.struct.budget-hit（manifest.degrade[]）与 snap.mark.struct.budgetHit。',
  guardrails: '本次实际生效的护栏数值（与 STRUCT_PARAMS 冻结默认值一致；测试注入时可能更小）。读档方据此判断截断阈值。',
  landmarks: '页面地标索引：banner / navigation / main / complementary / contentinfo / search 的 {role, name, path} 清单，用于快速定位主要区域，无需遍历整棵树。',
  dialogOpen: '拍照时刻**可见**的弹窗数量（dialog[open] / role=dialog:not([hidden]) 且 rect 有效）。',
  meta: 'walker 计数：visited（文档序访问的元素数）/ nodes（实际落树节点数）/ textChars（已落树文本字符数）/ hidden（命中不可见判定的元素数）/ budgetHit / budgetReason / overVisit。readonly 事实，不含推断。',
  offscreen: '**已知边界（如实声明）**：屏外元素（rect 有效但在视口外）**没有显式标记**，照常落树。V1 未引入 offscreen flag；读档方需用 bbox 自行判断是否在视口内。',
};

/** 结构文件（`raw/blobs/struct/snap-<id>.json`）顶层形态。 */
export interface StructDoc {
  format: 'struct-v0.1';
  v: number;
  capturedAt: number;
  url: string;
  title: string;
  viewport: { width: number; height: number } | null;
  guardrails: Partial<StructParams>;
  legend: Record<string, string>;
  tree: StructNode | null;
  landmarks: Array<{ role: string; name: string; path: string }>;
  dialogOpen: number;
  frames: StructFrame[];
  meta: Record<string, unknown>;
}

export interface StructNode {
  ref: string;
  tag: string;
  path: string;
  bbox: [number, number, number, number];
  role?: string;
  name?: string;
  value?: string;
  kids?: Array<StructNode | { t: string }>;
  [k: string]: unknown;
}

export interface StructFrame {
  ref: string;
  url: string;
  parentUrl: string;
  crossOrigin: 1;
  tree: StructNode | null;
  meta: Record<string, unknown>;
}

export interface StructCaptureResult {
  struct: StructDoc;
  /** `--also-dom` 对比开关开启时的主文档 outerHTML；关闭时恒为 null（DOM 不默认落盘）。 */
  domHtml: string | null;
}

export interface StructCaptureOptions {
  /** 护栏覆盖（内部构造注入点，测试用；冻结默认值不变）。 */
  params?: Partial<StructParams>;
  /** `--also-dom` 对比开关（默认 false：DOM 不落盘）。 */
  alsoDom?: boolean;
  /** 出现跨域 frame 但枚举失败等异常时的告警出口（不静默）。 */
  onWarn?: (message: string) => void;
  /**
   * **写盘前的 URL 型字段阻断**（ADR-0002：高危秘密原值永不写盘）。
   * 结构产物是 capture 侧直写的文本介质，其 URL 型字段（`url` / `frames[].url` / `frames[].parentUrl` /
   * 节点 `href` / 节点 `frameUrl`）同样可能携带鉴权类 query 参数，必须在落盘前经**同一**阻断实现处理。
   * 由组合根（capture-child）注入现有实现（票 10 的最小实现，将由票 11 统一），本模块不自建规则引擎。
   */
  sanitizeUrl?: (url: string) => string;
}

/**
 * 测试用小阈值注入点（与票 02 `maxFileBytes` / 票 04 `AC_NET_LIMITS_JSON` 同范式）：
 * 环境变量 `AC_STRUCT_LIMITS_JSON`（形如 `{"maxNodes":20}`）。非数字 / 非正值一律忽略 →
 * **冻结默认值不变**（不因注入失败而改变生产行为）。
 */
export function resolveStructLimits(
  env: Record<string, string | undefined> = process.env,
): StructParams {
  const limits: StructParams = { ...STRUCT_PARAMS };
  const raw = env.AC_STRUCT_LIMITS_JSON;
  if (!raw) return limits;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const k of Object.keys(STRUCT_PARAMS) as (keyof StructParams)[]) {
      const v = parsed[k];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) limits[k] = v;
    }
  } catch {
    /* 注入值非法：静默回落冻结默认值 */
  }
  return limits;
}

/**
 * 页内自包含语义树 walker（经 `page.evaluate(structWalkerFn, P)` 在目标 frame 内执行）。
 *
 * 自包含纪律：不引用任何外部作用域（Playwright 只序列化函数源码）；只读（不改 DOM、不注 UI）；
 * 输出 JSON 可序列化。DOM 类型在此以显式 `any` 使用（编译期 only；页内函数体必须原样可执行）。
 */
export function structWalkerFn(P: StructParams): {
  tree: StructNode | null;
  landmarks: Array<{ role: string; name: string; path: string }>;
  dialogOpen: number;
  meta: Record<string, unknown>;
} {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const w = globalThis as any;
  const doc: any = w.document;
  const counters: any = {
    visited: 0,
    nodes: 0,
    textChars: 0,
    hidden: 0,
    budgetHit: 0,
    budgetReason: null as string | null,
    overVisit: 0,
  };
  const landmarks: Array<{ role: string; name: string; path: string }> = [];
  let refSeq = 0;
  let pathTruncFlag = 0;

  const INTERACTIVE_TAGS: any = { a: 1, button: 1, input: 1, select: 1, textarea: 1, summary: 1, option: 1 };
  const INTERACTIVE_ROLES: any = {
    button: 1, link: 1, checkbox: 1, radio: 1, textbox: 1, searchbox: 1, combobox: 1,
    slider: 1, spinbutton: 1, switch: 1, tab: 1, menuitem: 1, menuitemcheckbox: 1,
    menuitemradio: 1, option: 1, treeitem: 1,
  };
  const REGION_ROLES: any = {
    banner: 1, navigation: 1, main: 1, complementary: 1, contentinfo: 1, search: 1,
    region: 1, form: 1, dialog: 1, alertdialog: 1, tablist: 1, tabpanel: 1,
    menu: 1, menubar: 1, toolbar: 1, tree: 1, listbox: 1, article: 1, figure: 1,
  };
  const LANDMARK_ROLES: any = { banner: 1, navigation: 1, main: 1, complementary: 1, contentinfo: 1, search: 1 };
  const LEAF_ROLES: any = { img: 1, canvas: 1, svg: 1, iframe: 1, option: 1 };
  const SKIP_TAGS: any = {
    script: 1, style: 1, noscript: 1, template: 1, head: 1, link: 1, meta: 1, base: 1, title: 1,
  };
  const FLATTEN: any = { __flatten: 1 };

  function hitBudget(reason: string): void {
    counters.budgetHit = 1;
    if (!counters.budgetReason) counters.budgetReason = reason;
  }

  function clip(v: any, n: number): string {
    const s = String(v == null ? '' : v);
    return s.length > n ? s.slice(0, n) : s;
  }

  function absUrl(u: any): string {
    try {
      return new w.URL(u, w.location.href).href;
    } catch (e) {
      return String(u || '');
    }
  }

  function inCollectorUi(el: any): boolean {
    try {
      return !!(el.closest && el.closest('#ac-float'));
    } catch (e) {
      return false;
    }
  }

  function isVisible(el: any): boolean {
    try {
      const r = el.getBoundingClientRect();
      if (!r || r.width < 1 || r.height < 1) return false;
      const cs = w.getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    } catch (e) {
      return false;
    }
  }

  /**
   * CSS 短路径（父先子后、`>` 分隔）：向上攀登，遇 body/html 或 id 锚点即止；
   * 段 = tag#id 或 tag:nth-of-type(k)；可直接 querySelector 回环（自测断言锁门）。
   */
  function cssPath(el: any): string {
    const segs: string[] = [];
    let n = el;
    let guard = 0;
    while (n && n.nodeType === 1 && guard++ < P.maxDepth) {
      const tag = String(n.tagName).toLowerCase();
      if (tag === 'body') { segs.unshift('body'); n = null; break; }
      if (tag === 'html') { segs.unshift('html'); n = null; break; }
      if (n.id) { segs.unshift(tag + '#' + n.id); n = null; break; }
      let idx = 1;
      let sib = n.previousElementSibling;
      while (sib) {
        if (sib.tagName === n.tagName) idx++;
        sib = sib.previousElementSibling;
      }
      segs.unshift(tag + ':nth-of-type(' + idx + ')');
      n = n.parentElement;
    }
    let p = segs.join('>');
    if (n && n.nodeType === 1) {
      // 深度超限仍未达锚点：标记不可回环（pathTrunc），如实告知读档方。
      p = '…>' + p;
      pathTruncFlag = 1;
    }
    return p;
  }

  /** 可访问名近似解析（优先级见 legend.name）。 */
  function labelFor(el: any, tag: string): string {
    let n = '';
    if (el.getAttribute) {
      n = el.getAttribute('aria-label') || '';
      if (!n) {
        const lb = el.getAttribute('aria-labelledby');
        if (lb) {
          try {
            const le = doc.getElementById(lb);
            if (le) n = le.textContent || '';
          } catch (e) { /* ignore */ }
        }
      }
    }
    if (!n && tag === 'img') n = el.getAttribute('alt') || '';
    if (!n && el.id) {
      try {
        const l = doc.querySelector('label[for="' + String(el.id).replace(/"/g, '\\"') + '"]');
        if (l) n = l.textContent || '';
      } catch (e) { /* ignore */ }
    }
    if (!n && el.closest) {
      const wrap = el.closest('label');
      if (wrap) {
        try {
          const c = wrap.cloneNode(true);
          const ctl = c.querySelector('input,select,textarea,button');
          if (ctl && ctl.remove) ctl.remove();
          n = (c.textContent || '').trim();
        } catch (e) { /* ignore */ }
      }
    }
    if (!n && (tag === 'button' || (tag === 'input' && /^(submit|button|reset|image)$/i.test(el.type || '')))) {
      n = el.value || '';
    }
    if (!n && el.getAttribute) n = el.getAttribute('placeholder') || el.getAttribute('title') || '';
    if (!n && el.innerText) n = el.innerText;
    return clip(String(n).replace(/\s+/g, ' ').trim(), P.maxName);
  }

  /** 隐式 ARIA role 映射（显式 role 恒优先）。 */
  function roleOf(el: any, tag: string): string {
    const r = el.getAttribute && el.getAttribute('role');
    if (r) return r;
    if (tag === 'header' && !(el.closest && el.closest('main,section,article,td,th'))) return 'banner';
    if (tag === 'footer' && !(el.closest && el.closest('main,section,article,td,th'))) return 'contentinfo';
    if (tag === 'nav') return 'navigation';
    if (tag === 'main') return 'main';
    if (tag === 'aside') return 'complementary';
    if (tag === 'search') return 'search';
    if (tag === 'form') return 'form';
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'button') return 'button';
    if (tag === 'a' && el.hasAttribute && el.hasAttribute('href')) return 'link';
    if (tag === 'select') return 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'input') {
      const t = String(el.type || 'text').toLowerCase();
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'range') return 'slider';
      if (t === 'submit' || t === 'button' || t === 'reset' || t === 'image') return 'button';
      return 'textbox';
    }
    if (tag === 'table') return 'table';
    if (tag === 'ul' || tag === 'ol') return 'list';
    if (tag === 'img') return 'img';
    if (tag === 'iframe') return 'iframe';
    if (tag === 'canvas') return 'canvas';
    if (tag === 'svg') return 'svg';
    if (tag === 'dialog') return 'dialog';
    if (tag === 'summary') return 'button';
    if (tag === 'article') return 'article';
    if (tag === 'section' || tag === 'fieldset') return labelFor(el, tag) ? 'region' : '';
    return '';
  }

  function mkNode(el: any, tag: string, role: string | undefined): any {
    counters.nodes++;
    if (counters.nodes > P.maxNodes) {
      hitBudget('nodes');
      return null;
    }
    const r = el.getBoundingClientRect();
    const node: any = {
      ref: 'e' + (++refSeq),
      tag: tag,
      path: cssPath(el),
      bbox: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
    };
    if (pathTruncFlag) { node.pathTrunc = 1; pathTruncFlag = 0; }
    if (role) node.role = role;
    const nm = labelFor(el, tag);
    if (nm) node.name = nm;
    if (LANDMARK_ROLES[role as string]) landmarks.push({ role: role as string, name: nm || '(未命名)', path: node.path });
    return node;
  }

  /** 表格采样：rows/cols 为**总量**，header 为表头，sample 为前 maxTableRows × maxTableCols。 */
  function tableInfo(tb: any): any {
    const out: any = { rows: 0, cols: 0, header: [], sample: [] };
    try {
      out.rows = tb.rows ? tb.rows.length : 0;
      out.cols = out.rows && tb.rows[0].cells ? tb.rows[0].cells.length : 0;
      if (tb.tHead && tb.tHead.rows.length) {
        const hs = tb.tHead.rows[0].cells;
        for (let i = 0; i < hs.length && i < P.maxTableCols; i++) out.header.push(clip(hs[i].textContent, 30));
      }
      const body = tb.tBodies && tb.tBodies[0] ? tb.tBodies[0] : tb;
      const trs = body.rows;
      for (let r = 0; r < trs.length && out.sample.length < P.maxTableRows; r++) {
        const row: string[] = [];
        const cells = trs[r].cells;
        for (let c = 0; c < cells.length && c < P.maxTableCols; c++) row.push(clip(cells[c].textContent, 30));
        out.sample.push(row);
      }
    } catch (e) { /* ignore */ }
    return out;
  }

  function optionTexts(sel: any): string[] {
    const out: string[] = [];
    try {
      const os = sel.options;
      for (let i = 0; i < os.length && i < 6; i++) out.push(clip(os[i].textContent, 20));
      if (os.length > 6) out.push('…共' + os.length + '项');
    } catch (e) { /* ignore */ }
    return out;
  }

  /** 遍历子节点：文本块 {t} 与元素节点按文档序混排（保序 = 相邻关系）。 */
  function walkChildren(el: any, depth: number, parentNode: any, ctx: any): void {
    if (counters.budgetHit || counters.overVisit) return;
    const kids = el.childNodes;
    for (let i = 0; i < kids.length; i++) {
      if (counters.budgetHit || counters.overVisit) return;
      const n = kids[i];
      if (n.nodeType === 3) {
        const txt = String(n.nodeValue || '').replace(/\s+/g, ' ').trim();
        if (!txt) continue;
        if (counters.textChars >= P.maxTextTotal) continue;
        const chunk = clip(txt, P.maxTextPerNode);
        counters.textChars += chunk.length;
        if (parentNode.kids && parentNode.kids.length < 200) parentNode.kids.push({ t: chunk });
        continue;
      }
      if (n.nodeType !== 1) continue;
      const res = walkEl(n, depth, ctx);
      if (res === FLATTEN) {
        // 透传：该容器的子节点直接挂到同一 parent（保序）
        walkChildren(n, depth + 1, parentNode, ctx);
      } else if (res && parentNode.kids) {
        parentNode.kids.push(res);
      }
    }
  }

  function walkEl(el: any, depth: number, ctx: any): any {
    if (counters.visited++ > P.visitCap) { counters.overVisit = 1; return null; }
    if (depth > P.maxDepth) { hitBudget('depth'); return null; }
    const tag = el.tagName ? String(el.tagName).toLowerCase() : '';
    if (SKIP_TAGS[tag]) return null;
    if (inCollectorUi(el)) return null;
    if (!isVisible(el)) {
      counters.hidden++;
      // 剪枝规则（07 定案）：**仅 display:none 整树剪枝**（其后代必然不可见）。
      let cs: any = null;
      try { cs = w.getComputedStyle(el); } catch (e) { /* ignore */ }
      if (!cs || cs.display === 'none') return null;
      // 其余不可见容器（rect 退化 / visibility / opacity）：**FLATTEN 透传**——
      // 自身不落节点，子树按各自可见性落树、文档序保持（容器误剪枝会导致控件缺席 = FAIL）。
      return FLATTEN;
    }

    const role = roleOf(el, tag);
    const isInteractive = !!(
      INTERACTIVE_TAGS[tag] ||
      (role && INTERACTIVE_ROLES[role]) ||
      (el.hasAttribute && el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1' && !LEAF_ROLES[role]) ||
      el.isContentEditable
    );

    // ---- 特殊元素 ----
    if (tag === 'svg') {
      const sv = mkNode(el, tag, el.getAttribute('role') || 'svg');
      if (!sv) return null;
      const r = el.getBoundingClientRect();
      sv.w = Math.round(r.width);
      sv.h = Math.round(r.height);
      sv.text = clip(String(el.textContent || '').replace(/\s+/g, ' ').trim(), 150);
      sv.fallback = sv.text ? 1 : 0;
      sv.note = 'svg 为矢量图形，无可访问的 DOM 文本语义 → 视觉语义见同 snap 截图';
      return sv;
    }
    if (tag === 'canvas') {
      const cv = mkNode(el, tag, 'canvas');
      if (!cv) return null;
      const r = el.getBoundingClientRect();
      cv.w = el.width || Math.round(r.width);
      cv.h = el.height || Math.round(r.height);
      // 回退内容 = 元素内任何子节点（HTML 回退文本或回退元素），无则语义全靠截图。
      cv.fallback = el.childNodes && el.childNodes.length > 0 ? 1 : 0;
      cv.note = 'canvas 无可访问内容，视觉语义见同 snap 截图';
      return cv;
    }
    if (tag === 'iframe') {
      const fr = mkNode(el, tag, 'iframe');
      if (!fr) return null;
      fr.frameUrl = absUrl(el.getAttribute('src') || '');
      let accessible = false;
      try {
        const d = el.contentDocument;
        if (d && d.body) {
          accessible = true;
          fr.sameOrigin = 1;
          fr.kids = [];
          const inner = walkEl(d.body, depth + 1, ctx);
          if (inner && inner !== FLATTEN) fr.kids.push(inner);
          else if (inner === FLATTEN) walkChildren(d.body, depth + 1, fr, ctx);
        }
      } catch (e) { accessible = false; }
      if (!accessible) fr.crossOrigin = 1; // 页内读不到属正常：内容由 Node 侧 frames[] 提供
      return fr;
    }
    if (tag === 'table') {
      const tb = mkNode(el, tag, role || 'table');
      if (!tb) return null;
      tb.table = tableInfo(el);
      tb.kids = [];
      // 单元格不落节点（体积），但单元格内交互控件照常落节点
      walkChildren(el, depth + 1, tb, { noCells: true });
      return tb;
    }
    if (tag === 'ul' || tag === 'ol') {
      const ls = mkNode(el, tag, 'list');
      if (!ls) return null;
      ls.count = el.children ? el.children.length : 0;
      ls.kids = [];
      walkChildren(el, depth + 1, ls, { liIdx: 0 });
      return ls;
    }
    if (role === 'heading') {
      const hd = mkNode(el, tag, 'heading');
      if (!hd) return null;
      hd.level = +tag.charAt(1);
      hd.text = clip(el.innerText || el.textContent || '', P.maxTextPerNode);
      return hd;
    }

    // ---- 交互控件 ----
    if (isInteractive) {
      const nd = mkNode(el, tag, role || undefined);
      if (!nd) return null;
      if (tag === 'input' || tag === 'textarea') {
        // 密码类控件：原值永不写盘（ADR-0002 capture-time 秘密阻断；与 action.input 同口径——
        // 有值落 `<password>` 占位符，空值不落）。
        const raw = clip(el.value || '', P.maxAttrValue);
        const isPwd = tag === 'input' && String(el.type || '').toLowerCase() === 'password';
        nd.value = isPwd ? (raw ? '<password>' : '') : raw;
      }
      if (tag === 'select') { nd.value = clip(el.value || '', P.maxAttrValue); nd.options = optionTexts(el); }
      if (tag === 'a' && el.getAttribute('href') != null) nd.href = clip(absUrl(el.getAttribute('href')), P.maxAttrValue);
      if (el.hasAttribute('aria-expanded')) nd.expanded = el.getAttribute('aria-expanded');
      if (el.hasAttribute('aria-haspopup')) nd.haspopup = el.getAttribute('aria-haspopup');
      if (el.hasAttribute('required')) nd.required = 1;
      if (el.hasAttribute('disabled')) nd.disabled = 1;
      if (el.type === 'checkbox' || el.type === 'radio') nd.checked = el.checked ? 1 : 0;
      // 非叶子交互容器（details / contenteditable / role 容器）继续下钻
      if (!LEAF_ROLES[role as string] && tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
        nd.kids = [];
        walkChildren(el, depth + 1, nd, ctx);
      }
      return nd;
    }

    // ---- 区域 ----
    if (role && REGION_ROLES[role]) {
      const rg = mkNode(el, tag, role);
      if (!rg) return null;
      rg.kids = [];
      walkChildren(el, depth + 1, rg, ctx);
      return rg;
    }

    // 表格内部遍历时 tr/td/th 不落节点（透传，其内控件仍落）
    if (ctx && ctx.noCells && (tag === 'tr' || tag === 'td' || tag === 'th' || tag === 'thead' || tag === 'tbody' || tag === 'tfoot')) {
      return FLATTEN;
    }
    // 列表项采样：前 N 个 li 落节点，其余透传（其交互后代仍落）
    if (ctx && typeof ctx.liIdx === 'number' && tag === 'li') {
      ctx.liIdx++;
      if (ctx.liIdx > P.maxListItem) return FLATTEN;
      const li = mkNode(el, tag, 'listitem');
      if (!li) return null;
      li.kids = [];
      walkChildren(el, depth + 1, li, ctx);
      return li;
    }

    // ---- generic：不落节点，透传 ----
    return FLATTEN;
  }

  function visibleDialogCount(): number {
    let n = 0;
    try {
      const els = doc.querySelectorAll('dialog[open],[role=dialog]:not([hidden]),[role=alertdialog]:not([hidden])');
      for (let i = 0; i < els.length; i++) {
        const r = els[i].getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0) n++;
      }
    } catch (e) { /* ignore */ }
    return n;
  }

  const out: any = { tree: null, landmarks: landmarks, dialogOpen: 0, meta: counters };
  if (!doc || !doc.body) {
    counters.budgetReason = counters.budgetReason || null;
    out.meta.error = 'no body';
    return out;
  }
  const root: any = { ref: 'e0', tag: 'body', path: 'body', kids: [] };
  const br = doc.body.getBoundingClientRect();
  root.bbox = [Math.round(br.x), Math.round(br.y), Math.round(br.width), Math.round(br.height)];
  walkChildren(doc.body, 1, root, {});
  out.dialogOpen = visibleDialogCount();
  out.tree = root;
  return out;
}

function safeUrl(f: Frame): string {
  try {
    return f.url() || '';
  } catch {
    return '';
  }
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/** 去掉 hash 的 URL（srcdoc / 锚点差异不应影响 frame 与页内 iframe 节点的配对）。 */
function stripHash(url: string): string {
  const i = url.indexOf('#');
  return i === -1 ? url : url.slice(0, i);
}

function urlMatches(a: string, b: string): boolean {
  if (!a || !b) return false;
  const x = stripHash(a);
  const y = stripHash(b);
  if (x === y) return true;
  return x.indexOf(y) === 0 || y.indexOf(x) === 0;
}

/** 收集树内所有 `crossOrigin:1` 的 iframe 节点的 frameUrl（含同源内嵌子树里的嵌套跨域 iframe）。 */
function collectCrossOriginUrls(node: unknown, out: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const n of node) collectCrossOriginUrls(n, out);
    return;
  }
  const n = node as StructNode;
  if (n.tag === 'iframe' && n.crossOrigin === 1 && typeof n.frameUrl === 'string' && n.frameUrl) {
    out.push(n.frameUrl);
  }
  if (Array.isArray(n.kids)) collectCrossOriginUrls(n.kids, out);
}

/** 把 `frames[]` 与树内 iframe 节点关联：URL 匹配 → `node.frameRef = 'f<n>'`（07 定案）。 */export function matchFrames(struct: StructDoc): StructDoc {
  const nodes: StructNode[] = [];
  (function collect(n: unknown): void {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      for (const x of n) collect(x);
      return;
    }
    const node = n as StructNode;
    if (node.tag === 'iframe') nodes.push(node);
    if (Array.isArray(node.kids)) collect(node.kids);
  })(struct.tree);
  for (const f of struct.frames) {
    const hit = nodes.find((n) => typeof n.frameUrl === 'string' && urlMatches(n.frameUrl, f.url));
    if (hit) hit.frameRef = f.ref;
  }
  return struct;
}

/**
 * 结构产物内**全部 URL 型字段**的写盘前阻断（ADR-0002）。
 * 覆盖面 = `url` / `frames[].url` / `frames[].parentUrl` / 节点 `href` / 节点 `frameUrl`
 * （通用规则：按**字段语义**判定，不看具体站点）。
 */
export function sanitizeStructUrls(struct: StructDoc, sanitize: (url: string) => string): StructDoc {
  const fix = (v: unknown): string => (typeof v === 'string' && v ? sanitize(v) : String(v ?? ''));
  struct.url = fix(struct.url);
  for (const f of struct.frames) {
    f.url = fix(f.url);
    f.parentUrl = fix(f.parentUrl);
  }
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const n of node) walk(n);
      return;
    }
    const n = node as StructNode;
    if (typeof n.href === 'string') n.href = fix(n.href);
    if (typeof n.frameUrl === 'string') n.frameUrl = fix(n.frameUrl);
    if (Array.isArray(n.kids)) walk(n.kids);
  };
  walk(struct.tree);
  for (const f of struct.frames) walk(f.tree);
  return struct;
}

/**
 * 建立一次结构快照（Node 侧编排；调用方负责写盘与挂 `snap.mark.struct.ref`）。
 *
 * 顺序：主 frame 求值 → 从树内识别跨域 iframe → `page.frames()` 枚举跨域 frame 独立成树
 * （**不依赖页内跨域读取**）→ `matchFrames` 经 `frameRef` 关联 → 可选 DOM 对比件。
 */
export async function captureStruct(page: Page, opts?: StructCaptureOptions): Promise<StructCaptureResult> {
  const P: StructParams = { ...STRUCT_PARAMS, ...(opts?.params ?? {}) };
  const warn = opts?.onWarn ?? (() => {});
  const main = (await page.evaluate(structWalkerFn, P)) as {
    tree: StructNode | null;
    landmarks: Array<{ role: string; name: string; path: string }>;
    dialogOpen: number;
    meta: Record<string, unknown>;
  };

  const crossOriginUrls: string[] = [];
  collectCrossOriginUrls(main.tree, crossOriginUrls);

  const frames: StructFrame[] = [];
  const mainFrame = page.mainFrame();
  for (const f of page.frames()) {
    if (f === mainFrame) continue;
    if (frames.length >= P.maxFrames) break;
    const url = safeUrl(f);
    const parentUrl = f.parentFrame() ? safeUrl(f.parentFrame() as Frame) : '';
    // 纳入 frames[] 的判据（通用规则，无靶场特判）：
    //  ① 页内已把它标为 crossOrigin 且 URL 对得上（权威：页内读不到 contentDocument）；或
    //  ② 该 frame 与其父 frame **跨源**（覆盖重定向 / 页内标记缺失的兜底）。
    const marked = crossOriginUrls.some((u) => urlMatches(u, url));
    const originDiffers = !!url && !!parentUrl && originOf(url) !== originOf(parentUrl);
    if (!marked && !originDiffers) continue; // 同源 frame 已在主树内嵌，不重复成树
    try {
      const t = (await f.evaluate(structWalkerFn, P)) as {
        tree: StructNode | null;
        meta: Record<string, unknown>;
      };
      frames.push({ ref: 'f' + (frames.length + 1), url, parentUrl, crossOrigin: 1, tree: t.tree, meta: t.meta });
    } catch (e) {
      // 枚举失败的 frame 如实登记（不静默丢）：树为 null + error 说明。
      frames.push({
        ref: 'f' + (frames.length + 1),
        url,
        parentUrl,
        crossOrigin: 1,
        tree: null,
        meta: { error: String((e as Error)?.message ?? e).slice(0, 160) },
      });
      warn('跨域 frame 求值失败（如实登记，不静默）：' + url + ' → ' + String((e as Error)?.message ?? e));
    }
  }

  const struct: StructDoc = {
    format: 'struct-v0.1',
    v: 1,
    capturedAt: Date.now(),
    url: '',
    title: '',
    viewport: null,
    guardrails: { ...P },
    legend: STRUCT_LEGEND,
    tree: main.tree,
    landmarks: main.landmarks,
    dialogOpen: main.dialogOpen,
    frames,
    meta: main.meta,
  };
  try { struct.url = page.url() || ''; } catch { /* ignore */ }
  try { struct.title = await page.title(); } catch { /* ignore */ }
  try {
    const vp = page.viewportSize();
    if (vp) struct.viewport = { width: vp.width, height: vp.height };
    else {
      // 受控浏览器以 `viewport:null` + `--start-maximized` 启动：viewportSize() 为 null，
      // 此时用页面自报的窗口内尺寸（bbox 是同一坐标系，读档方据此换算比例）。
      const inner = (await page.evaluate(() => {
        const g = globalThis as unknown as { innerWidth?: number; innerHeight?: number };
        return { width: Math.round(g.innerWidth || 0), height: Math.round(g.innerHeight || 0) };
      })) as { width: number; height: number };
      struct.viewport = inner.width > 0 && inner.height > 0 ? inner : null;
    }
  } catch { /* ignore */ }
  matchFrames(struct);
  if (opts?.sanitizeUrl) sanitizeStructUrls(struct, opts.sanitizeUrl);

  let domHtml: string | null = null;
  if (opts?.alsoDom) {
    try {
      domHtml = (await page.evaluate(() => {
        const g = globalThis as unknown as { document?: { documentElement?: { outerHTML?: string } } };
        return (g.document && g.document.documentElement && g.document.documentElement.outerHTML) || '';
      })) as string;
    } catch (e) {
      warn('--also-dom 采集 DOM 失败（如实登记）：' + String((e as Error)?.message ?? e));
      domHtml = null;
    }
  }

  return { struct, domHtml };
}
