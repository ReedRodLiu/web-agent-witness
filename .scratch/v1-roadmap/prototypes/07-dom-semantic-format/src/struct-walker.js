/**
 * struct-walker.js — 工单07 原型（throwaway）：页面结构序列化器
 *
 * 职责（对应工单 07 四个子问题）：
 *   Q1 结构表达  → 本文件产出「语义结构树 struct-v0.1」（候选 B）；
 *                  完整 DOM outerHTML（候选 A）与 Playwright ariaSnapshot YAML（候选 C）
 *                  由 start-capture.js 在 sample/selftest 模式下并采，供三方对比。
 *   Q2 序列化深度 → walker 规则：landmark 区域 + 标题大纲 + 交互控件全量（role/name/value/
 *                  bbox/path/ref）+ 表格采样（rows/cols/header/前3×6格）+ 列表采样 +
 *                  文本块摘要（顺序保留、逐块与总量截断）；控件包含与相邻关系 = 树序；
 *                  层级定位 = path（CSS 短路径，可回环 querySelector 复核）。
 *   Q3 特殊容器  → iframe：页内同源 contentDocument 递归内嵌；跨域标记 crossOrigin，
 *                  由 Node 侧 captureStruct 用 Playwright page.frames() 枚举各 frame
 *                  独立 evaluate walker 后合并（不依赖页内跨域读取）；
 *                  canvas/svg：降级标注（尺寸 + 可访问名 + svg 文本 + fallback 标记），
 *                  语义兜底指向同 snap 的截图 ref。
 *   Q4 体积      → 逐项预算护栏（P 参数）+ meta 计数；体积实测与乘积分析在 README/Answer。
 *
 * 设计约束：
 *   - walker 在页面/frame 内 evaluate 执行：自包含、无闭包依赖、JSON 可序列化输出；
 *   - 全程只读（不改 DOM、不注 UI）；排除采集器自身悬浮控件 #ac-float（05 自噪声）；
 *   - ES5 风格与底座一致。
 */
'use strict';

// ---------------------------------------------------------------- 页内 walker
// 经 page.evaluate(structWalkerFn, P) 在目标 frame 内执行。
function structWalkerFn(P) {
  var counters = { visited: 0, nodes: 0, textChars: 0, hidden: 0, budgetHit: 0, overVisit: 0 };
  var landmarks = [];
  var refSeq = 0;
  var VISIT_CAP = 6000;   // 防超重页面卡死（超限记 truncated，原型期护栏）

  var INTERACTIVE_TAGS = { a: 1, button: 1, input: 1, select: 1, textarea: 1, summary: 1, option: 1 };
  var INTERACTIVE_ROLES = {
    button: 1, link: 1, checkbox: 1, radio: 1, textbox: 1, searchbox: 1, combobox: 1,
    slider: 1, spinbutton: 1, switch: 1, tab: 1, menuitem: 1, menuitemcheckbox: 1,
    menuitemradio: 1, option: 1, treeitem: 1
  };
  var REGION_ROLES = {
    banner: 1, navigation: 1, main: 1, complementary: 1, contentinfo: 1, search: 1,
    region: 1, form: 1, dialog: 1, alertdialog: 1, tablist: 1, tabpanel: 1,
    menu: 1, menubar: 1, toolbar: 1, tree: 1, listbox: 1, article: 1, figure: 1
  };
  var LANDMARK_ROLES = { banner: 1, navigation: 1, main: 1, complementary: 1, contentinfo: 1, search: 1 };
  var LEAF_ROLES = { img: 1, canvas: 1, svg: 1, iframe: 1, option: 1 };

  function clip(v, n) {
    v = String(v == null ? '' : v);
    return v.length > n ? v.slice(0, n) : v;
  }
  function absUrl(u) {
    try { return new URL(u, location.href).href; } catch (e) { return String(u || ''); }
  }
  function inCollectorUi(el) {
    try { return !!(el.closest && el.closest('#ac-float')); } catch (e) { return false; }
  }
  function isVisible(el) {
    try {
      var r = el.getBoundingClientRect();
      if (!r || r.width < 1 || r.height < 1) return false;
      var cs = window.getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    } catch (e) { return false; }
  }

  // CSS 短路径：从元素向上，遇 id 锚点即止；段 = tag 或 tag#id 或 tag:nth-of-type(k)。
  // 可回环：document.querySelector(path) 应唯一命中原元素（自测断言锁门，§5.2 定位复用）。
  function cssPath(el) {
    var segs = [], n = el, guard = 0;
    while (n && n.nodeType === 1 && guard++ < 24) {
      var tag = n.tagName.toLowerCase();
      if (tag === 'body') { segs.unshift('body'); break; }
      if (tag === 'html') { segs.unshift('html'); break; }
      if (n.id) { segs.unshift(tag + '#' + n.id); break; }
      var idx = 1, sib = n.previousElementSibling;
      while (sib) { if (sib.tagName === n.tagName) idx++; sib = sib.previousElementSibling; }
      segs.unshift(tag + ':nth-of-type(' + idx + ')');
      n = n.parentElement;
    }
    var p = segs.join('>');
    if (n && n.nodeType === 1 && n.tagName && n.tagName.toLowerCase() !== 'body' && n.tagName.toLowerCase() !== 'html' && !n.id) {
      p = '…>' + p; // 深度超限未达锚点：标记不可回环（pathTrunc）
      nodePathTrunc = 1;
    }
    return p;
  }
  var nodePathTrunc = 0;

  // 可访问名近似解析（优先级：aria-label > aria-labelledby > alt > label[for] > 包裹 label >
  // button 值 > placeholder/title > innerText）
  function labelFor(el, tag) {
    var n = '';
    if (el.getAttribute) {
      n = el.getAttribute('aria-label') || '';
      if (!n) {
        var lb = el.getAttribute('aria-labelledby');
        if (lb) {
          try { var le = document.getElementById(lb); if (le) n = le.textContent || ''; } catch (e) {}
        }
      }
    }
    if (!n && tag === 'img') n = el.getAttribute('alt') || '';
    if (!n && el.id) {
      try {
        var l = document.querySelector('label[for="' + String(el.id).replace(/"/g, '\\"') + '"]');
        if (l) n = l.textContent || '';
      } catch (e) {}
    }
    if (!n && el.closest) {
      var wrap = el.closest('label');
      if (wrap) {
        try {
          var c = wrap.cloneNode(true);
          var ctl = c.querySelector('input,select,textarea,button');
          if (ctl && ctl.remove) ctl.remove();
          n = (c.textContent || '').trim();
        } catch (e) {}
      }
    }
    if (!n && (tag === 'button' || (tag === 'input' && /^(submit|button|reset|image)$/i.test(el.type || '')))) {
      n = el.value || '';
    }
    if (!n && el.getAttribute) n = el.getAttribute('placeholder') || el.getAttribute('title') || '';
    if (!n && el.innerText) n = el.innerText;
    return clip(String(n).replace(/\s+/g, ' ').trim(), P.maxName);
  }

  // 隐式 ARIA role 映射（原型级覆盖常用元素；显式 role 恒优先）
  function roleOf(el, tag) {
    var r = el.getAttribute && el.getAttribute('role');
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
      var t = String(el.type || 'text').toLowerCase();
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

  function mkNode(el, tag, role) {
    counters.nodes++;
    if (counters.nodes > P.maxNodes) { counters.budgetHit = 1; return null; }
    var r = el.getBoundingClientRect();
    var node = {
      ref: 'e' + (++refSeq),
      tag: tag,
      path: cssPath(el),
      bbox: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
    };
    if (nodePathTrunc) { node.pathTrunc = 1; nodePathTrunc = 0; }
    if (role) node.role = role;
    var nm = labelFor(el, tag);
    if (nm) node.name = nm;
    if (LANDMARK_ROLES[role]) landmarks.push({ role: role, name: nm || '(未命名)', path: node.path });
    return node;
  }

  function tableInfo(tb) {
    var out = { rows: 0, cols: 0, header: [], sample: [] };
    try {
      out.rows = tb.rows ? tb.rows.length : 0;
      out.cols = out.rows && tb.rows[0].cells ? tb.rows[0].cells.length : 0;
      if (tb.tHead && tb.tHead.rows.length) {
        var hs = tb.tHead.rows[0].cells;
        for (var i = 0; i < hs.length && i < P.maxTableCols; i++) out.header.push(clip(hs[i].textContent, 30));
      }
      var body = (tb.tBodies && tb.tBodies[0]) ? tb.tBodies[0] : tb;
      var trs = body.rows;
      for (var r = 0; r < trs.length && out.sample.length < P.maxTableRows; r++) {
        var row = [], cells = trs[r].cells;
        for (var c = 0; c < cells.length && c < P.maxTableCols; c++) row.push(clip(cells[c].textContent, 30));
        out.sample.push(row);
      }
    } catch (e) {}
    return out;
  }

  function optionTexts(sel) {
    var out = [];
    try {
      var os = sel.options;
      for (var i = 0; i < os.length && i < 6; i++) out.push(clip(os[i].textContent, 20));
      if (os.length > 6) out.push('…共' + os.length + '项');
    } catch (e) {}
    return out;
  }

  // 遍历子节点：文本块 {t} 与元素节点按文档序混排进 parent.kids（保序 = 相邻关系）；
  // generic 容器不落节点（FLATTEN），其文本上浮到最近已落节点、其交互后代仍按自身 path 落节点。
  var FLATTEN = { flatten: 1 };
  function walkChildren(el, depth, parentNode, ctx) {
    if (counters.budgetHit || counters.overVisit) return;
    var kids = el.childNodes;
    for (var i = 0; i < kids.length; i++) {
      if (counters.budgetHit || counters.overVisit) return;
      var n = kids[i];
      if (n.nodeType === 3) { // 文本节点
        var txt = String(n.nodeValue || '').replace(/\s+/g, ' ').trim();
        if (!txt) continue;
        if (counters.textChars >= P.maxTextTotal) continue;
        var chunk = clip(txt, P.maxTextPerNode);
        counters.textChars += chunk.length;
        if (parentNode.kids && parentNode.kids.length < 200) parentNode.kids.push({ t: chunk });
        continue;
      }
      if (n.nodeType !== 1) continue;
      var res = walkEl(n, depth, ctx);
      if (res === FLATTEN) {
        // 透传：该容器的子节点直接挂到同一 parent（保序）
        walkChildren(n, depth + 1, parentNode, ctx);
      } else if (res && parentNode.kids) {
        parentNode.kids.push(res);
      }
    }
  }

  function walkEl(el, depth, ctx) {
    if (counters.visited++ > VISIT_CAP) { counters.overVisit = 1; return null; }
    if (depth > P.maxDepth) { counters.budgetHit = 1; return null; }
    var tag = el.tagName ? el.tagName.toLowerCase() : '';
    if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'template' ||
        tag === 'head' || tag === 'link' || tag === 'meta' || tag === 'base') return null;
    if (inCollectorUi(el)) return null;
    if (!isVisible(el)) {
      counters.hidden++;
      // display:none：后代必然不可见 → 安全剪枝（不浪费 visited 预算）
      var _cs = null;
      try { _cs = window.getComputedStyle(el); } catch (e) {}
      if (!_cs || _cs.display === 'none') return null;
      // 自身无面积/透明但后代可能经 fixed/absolute 正常显示
      //（真实案例：echarts 编辑器 div#main 高 0，全页内容靠 fixed 导航 + absolute 主区，
      //  旧逻辑整树剪枝致 0 节点）→ FLATTEN 透传：自身不落节点，子树按各自可见性落树，文档序保持。
      // 已知近似：visibility:hidden 容器透传时其隐藏文本仍会上浮（原型期接受，见 README 已知边界）。
      return FLATTEN;
    }

    var role = roleOf(el, tag);
    var isInteractive = !!(INTERACTIVE_TAGS[tag] || (role && INTERACTIVE_ROLES[role]) ||
      (el.hasAttribute && el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1' && !LEAF_ROLES[role]) ||
      el.isContentEditable);

    // ---- 特殊元素 ----
    if (tag === 'svg') {
      var sv = mkNode(el, tag, el.getAttribute('role') || 'img');
      if (!sv) return null;
      sv.text = clip(el.textContent, 150);
      return sv;
    }
    if (tag === 'canvas') {
      var cv = mkNode(el, tag, 'canvas');
      if (!cv) return null;
      cv.w = el.width || Math.round(el.getBoundingClientRect().width);
      cv.h = el.height || Math.round(el.getBoundingClientRect().height);
      cv.fallback = el.children && el.children.length > 0 ? 1 : 0; // 有回退内容=1
      cv.note = 'canvas 无可访问内容，视觉语义见同 snap 截图';
      return cv;
    }
    if (tag === 'iframe') {
      var fr = mkNode(el, tag, 'iframe');
      if (!fr) return null;
      fr.frameUrl = absUrl(el.getAttribute('src') || '');
      try {
        var d = el.contentDocument;
        if (d && d.body) {
          fr.sameOrigin = 1;
          fr.kids = [];
          var inner = walkEl(d.body, depth + 1, ctx);
          if (inner && inner !== FLATTEN) fr.kids.push(inner);
          else if (inner === FLATTEN) walkChildren(d.body, depth + 1, fr, ctx);
        } else { fr.crossOrigin = 1; }
      } catch (e) { fr.crossOrigin = 1; }
      return fr;
    }
    if (tag === 'table') {
      var tb = mkNode(el, tag, role || 'table');
      if (!tb) return null;
      tb.table = tableInfo(el);
      tb.kids = [];
      // 单元格不落节点（体积），但单元格内交互控件照常落节点（ctx.noCells 抑制 tr/td/th 自身）
      walkChildren(el, depth + 1, tb, { noCells: true });
      return tb;
    }
    if (tag === 'ul' || tag === 'ol') {
      var ls = mkNode(el, tag, 'list');
      if (!ls) return null;
      ls.count = el.children ? el.children.length : 0;
      ls.kids = [];
      walkChildren(el, depth + 1, ls, { liIdx: 0 });
      return ls;
    }
    if (role === 'heading') {
      var hd = mkNode(el, tag, 'heading');
      if (!hd) return null;
      hd.level = +tag.charAt(1);
      hd.text = clip(el.innerText || el.textContent || '', P.maxTextPerNode);
      return hd;
    }

    // ---- 交互控件 ----
    if (isInteractive) {
      var nd = mkNode(el, tag, role || undefined);
      if (!nd) return null;
      if (tag === 'input' || tag === 'textarea') nd.value = clip(el.value || '', P.maxAttrValue);
      if (tag === 'select') { nd.value = clip(el.value || '', P.maxAttrValue); nd.options = optionTexts(el); }
      if (tag === 'a' && el.getAttribute('href') != null) nd.href = clip(absUrl(el.getAttribute('href')), P.maxAttrValue);
      if (el.hasAttribute('aria-expanded')) nd.expanded = el.getAttribute('aria-expanded');
      if (el.hasAttribute('aria-haspopup')) nd.haspopup = el.getAttribute('aria-haspopup');
      if (el.hasAttribute('required')) nd.required = 1;
      if (el.hasAttribute('disabled')) nd.disabled = 1;
      if (el.type === 'checkbox' || el.type === 'radio') nd.checked = el.checked ? 1 : 0;
      // 非叶子交互容器（details/contenteditable/role 容器）继续下钻
      if (!LEAF_ROLES[role] && tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
        nd.kids = [];
        walkChildren(el, depth + 1, nd, ctx);
      }
      return nd;
    }

    // ---- 区域 ----
    if (role && REGION_ROLES[role]) {
      var rg = mkNode(el, tag, role);
      if (!rg) return null;
      rg.kids = [];
      walkChildren(el, depth + 1, rg, ctx);
      return rg;
    }

    // 表格单元格抑制（表格内部遍历时 tr/td/th 不落节点）
    if (ctx && ctx.noCells && (tag === 'tr' || tag === 'td' || tag === 'th' || tag === 'thead' || tag === 'tbody' || tag === 'tfoot')) {
      return FLATTEN;
    }
    // 列表项采样：前 N 个 li 落节点，其余透传（其交互后代仍落）
    if (ctx && typeof ctx.liIdx === 'number' && tag === 'li') {
      ctx.liIdx++;
      if (ctx.liIdx > P.maxListItem) return FLATTEN;
      var li = mkNode(el, tag, 'listitem');
      if (!li) return null;
      li.kids = [];
      walkChildren(el, depth + 1, li, ctx);
      return li;
    }

    // ---- generic：不落节点，透传 ----
    return FLATTEN;
  }

  // ---- 根流程 ----
  var out = { tree: null, landmarks: landmarks, meta: counters, dialogOpen: 0 };
  if (!document.body) { out.meta.error = 'no body'; return out; }
  var root = { ref: 'e0', tag: 'body', path: 'body', kids: [] };
  var br = document.body.getBoundingClientRect();
  root.bbox = [Math.round(br.x), Math.round(br.y), Math.round(br.width), Math.round(br.height)];
  walkChildren(document.body, 1, root, {});
  try {
    out.dialogOpen = visibleDialogCount();
  } catch (e) {}
  out.tree = root;
  return out;

  function visibleDialogCount() {
    var els = document.querySelectorAll('dialog[open],[role=dialog]:not([hidden]),[role=alertdialog]:not([hidden])');
    var n = 0;
    for (var i = 0; i < els.length; i++) {
      var r = els[i].getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) n++;
    }
    return n;
  }
}

// ---------------------------------------------------------------- Node 侧编排
// 语义树 walker 参数（Q4 体积护栏默认值，HITL 可调）
const STRUCT_PARAMS = {
  maxNodes: 1200,        // 语义节点数上限（超限记 budgetHit，原型期护栏）
  maxDepth: 24,          // 树深上限
  maxName: 80,           // 可访问名截断
  maxAttrValue: 120,     // href/src/value 截断
  maxTextPerNode: 200,   // 单文本块截断
  maxTextTotal: 4000,    // 全页文本总预算（字符）
  maxTableRows: 3,       // 表格采样行
  maxTableCols: 6,       // 表格采样列
  maxListItem: 5,        // 列表采样项
  maxFrames: 8           // 跨域 frame 合并上限
};

// 字段图例：结构文件自带说明，外部 AI 无需文档即可读（无原系统可理解性的一部分）
const STRUCT_LEGEND = {
  format: '语义结构树 struct-v0.1：区域/控件/表格/文本的树状摘要；完整像素见同快照截图',
  tree: '根为 body 的语义树；kids 按文档序混排文本块 {t} 与元素节点（相邻关系即此顺序）',
  '节点 ref': '树内短 id（e1/e2…），与 path/bbox 一起构成三重定位（§5.2）',
  '节点 path': 'CSS 短路径（tag#id 锚点或 :nth-of-type），可 querySelector 回环定位原元素',
  '节点 bbox': '[x, y, w, h] 视口坐标，判断空间位置与相邻',
  '节点 role': 'ARIA 语义角色（显式优先，隐式映射补齐）；name=可访问名',
  table: '表格采样：rows/cols 总量 + header 表头 + sample 前3行×前6列文本',
  list: 'count=项总数；kids 前5项；其余项的交互控件仍会落节点',
  iframe: 'sameOrigin=1 时 kids 内嵌同源内容；crossOrigin=1 时内容由 frames[] 提供（frameRef 关联）',
  frames: '跨域 frame 的独立语义树（Playwright frame 枚举采集；跨域 iframe 页内读不到属正常）',
  canvas: '无 DOM 语义，降级标注 w/h/fallback；视觉语义见截图',
  svg: 'text=svg 内部文本（图例/轴标）；role 常为 img',
  landmarks: '页面地标索引（banner/navigation/main/contentinfo…）快速定位区域',
  dialogOpen: '可见弹窗数量',
  meta: 'walker 计数：visited/nodes/textChars/hidden；budgetHit=1 表示触达节点预算（树被截断）'
};

/**
 * captureStruct(page, params?, opts?) — Node 侧结构快照
 * 返回 struct 对象（调用方负责写盘）。
 * opts: { onWarn } 可选告警回调。
 */
async function captureStruct(page, params, opts) {
  const P = Object.assign({}, STRUCT_PARAMS, params || {});
  const warn = (opts && opts.onWarn) || function () {};
  const mainTree = await page.evaluate(structWalkerFn, P);

  const frames = [];
  const mainFrame = page.mainFrame();
  for (const f of page.frames()) {
    if (f === mainFrame) continue;
    if (frames.length >= P.maxFrames) break;
    try {
      const t = await f.evaluate(structWalkerFn, P);
      frames.push({ url: f.url(), parentUrl: f.parentFrame() ? f.parentFrame().url() : '', tree: t.tree, meta: t.meta });
    } catch (e) {
      frames.push({ url: f.url(), error: String((e && e.message) || e).slice(0, 120) });
    }
  }

  const struct = {
    format: 'struct-v0.1',
    v: 1,
    capturedAt: Date.now(),
    url: '',
    title: '',
    legend: STRUCT_LEGEND,
    viewport: null,
    tree: mainTree.tree,
    landmarks: mainTree.landmarks,
    dialogOpen: mainTree.dialogOpen,
    frames: frames,
    meta: mainTree.meta
  };
  try { struct.url = page.url(); } catch (e) {}
  try { struct.title = await page.title(); } catch (e) {}
  try { struct.viewport = page.viewportSize(); } catch (e) {}

  matchFrames(struct);
  return struct;
}

// frames[] 与树内 iframe 节点关联：URL 精确/后缀匹配 → node.frameRef = 'f<n>'
function matchFrames(struct) {
  const nodes = [];
  (function collect(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(collect); return; }
    if (n.tag === 'iframe') nodes.push(n);
    if (n.kids) n.kids.forEach(collect);
  })(struct.tree);
  (struct.frames || []).forEach((f, i) => {
    f.ref = 'f' + (i + 1);
    const hit = nodes.find((n) => n.frameUrl && (n.frameUrl === f.url ||
      f.url.indexOf(n.frameUrl) === 0 || n.frameUrl.indexOf(f.url) === 0 ||
      (n.frameUrl && f.url && n.frameUrl.split('#')[0] === f.url.split('#')[0])));
    if (hit) hit.frameRef = f.ref;
  });
  return struct;
}

/** 体积对比样例（Q1 三方对比数据源）：语义树 + ariaSnapshot YAML + 完整 DOM HTML */
async function captureComparison(page) {
  const out = {};
  out.struct = await captureStruct(page);
  try { out.ariaYaml = await page.locator('body').ariaSnapshot(); } catch (e) { out.ariaYaml = ''; out.ariaError = String((e && e.message) || e); }
  try { out.domHtml = await page.evaluate(() => document.documentElement.outerHTML); } catch (e) { out.domHtml = ''; out.domError = String((e && e.message) || e); }
  return out;
}

module.exports = { structWalkerFn, captureStruct, captureComparison, STRUCT_PARAMS, STRUCT_LEGEND, matchFrames };
