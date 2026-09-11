/**
 * inject-script.ts — 注入式采集脚本（通用框架；票 03：操作捕获全通道 + 悬浮控件完整交互）
 *
 * 通过 `context.addInitScript` 注入到**每个 page / 每个 frame / 每个 document**（顶层与 iframe 同体注入；
 * 跨域 frame 同样生效——17 定案以 addInitScript 隔离 world 注入为准，01 Answer 的「跨域注入失败」为
 * contentDocument 直读语境的保守表述）。
 *
 * 分层（spec §2.1「语义层与传输层分离」）：
 *  ① 传输层 `send()`：优先 CDP `Runtime.addBinding` 桥（Node 侧 `context.exposeBinding('__acSend')`，
 *     CSP / Private Network Access 免疫）；桥不可用时回退 `fetch(keepalive)` → Node 侧本地 collector
 *     （capture/transport.ts）。本层只负责「把记录送出去」，不认识任何语义字段。
 *  ② 语义层：只负责「取事件 + 拼记录」（target / key / valueLen / ctxText…，值一律原语），交给 ①。
 *  ③ 采集 UI 层：顶层 frame 门禁下的悬浮控件（结束采集 / 添加备注 `action.note`）。
 *     手动保存（`snap.mark`）属票 05 的快照语义，本票不实现。
 *
 * 操作捕获全集（F4 冻结 12 kind，落线分工）：
 *  页内注入：action.click / contextmenu / input / change / submit / focus / key / paste / route
 *  Node 侧 ：action.nav（framenavigated）/ action.page-open / action.page-close（context 生命周期）
 *  采集 UI ：action.note（业务备注，05 定案，复用 action.* 信封）
 *
 * 降噪（01 F3/F5/F6 定案）：
 *  - `isTrusted === false` 的事件一律不记（页面脚本合成事件不算「用户做了什么」）；
 *  - 空值不落：input 提交时值仍为空则不落行；无目标对象的记录不落；
 *  - 修饰键处理：纯修饰键 keydown（Control/Shift/Alt/Meta 自身）不入流；Ctrl/Meta 组合记语义串；
 *  - `action.paste` **只记 `valueLen`，不记内容**（F6 冻结）。
 *
 * 值形态（03 冻结值 4000 + 01 F7 + 13 定案先例）：
 *  - `action.input` 的 `target.value` ≤ 4000（A 类截断，spec §7 冻结值）；空值不落；
 *  - 密码类控件的值一律 `<password>` 占位符（不落原值；完整 capture-time 秘密阻断属票 13/ADR-0002）；
 *  - submit 的 `fields[].value` ≤ 80，密码字段同样 `<password>`；`fields` ≤ 40 条。
 *
 * 延迟保护（spec §2.1 / 票 03 checklist⑨）：`addInitScript` 在 document-start 同步执行，此时
 * `document.documentElement` / `document.body` / `document.head` **均可能为 null**（05 原型实测：立即
 * appendChild 抛 TypeError 使整个 IIFE 中止、悬浮控件永不渲染）——故任何 DOM 触碰都经 `whenReady()`
 * 延迟到 body 可用 / DOMContentLoaded 之后。事件监听挂在 `document` 上本身不需要延迟。
 *
 * 顶层 frame 门禁（17 定案 / 票 03 checklist⑧）：悬浮控件只在 `window === window.top` 渲染（含 iframe 的
 * 页面只出现 1 个）；**事件监听保持全 frame 注入**，iframe 内操作照常进时间线。
 *
 * 硬纪律：本脚本**不**出现任何针对本地靶场的选择器白名单 / URL 特判 / DOM 结构假设——对任意页面通用。
 * 不接管输入：不自动点击 / 不填表 / 不提交 / 不对业务事件 preventDefault（仅采集控件自身拖拽阻止文本选中）。
 */
import { FLOAT_UI_STYLE } from './float-ui-style';

/** 注入脚本构建选项。 */
export interface InjectScriptOptions {
  /** fetch collector 回退端点（Node 侧本地收集器，见 capture/transport.ts）。缺省时只走 CDP binding。 */
  collectorUrl?: string;
}

export function buildInjectScript(opts?: InjectScriptOptions): string {
  const collectorUrl = opts?.collectorUrl ?? '';
  return `
(function () {
  var CFG = { collectorUrl: ${JSON.stringify(collectorUrl)} };
  var LIMITS = { name: 200, value: 4000, ctx: 160, key: 40, fields: 40, fieldValue: 80, note: 2000 };
  var INPUT_IDLE_MS = 600;      // input 按控件缓冲：空闲 600ms / blur / change / pagehide 落一条（01 定案）
  var FOCUS_THROTTLE_MS = 1500; // 同控件 focus 节流（01 定案）
  var FLOAT_ID = 'ac-float';

  // ============================================================ ① 传输层（不认识语义）
  function send(rec) {
    if (!rec) return;
    try {
      if (typeof window.__acSend === 'function') { window.__acSend(rec); return; }
    } catch (e) {}
    try {
      if (CFG.collectorUrl && typeof fetch === 'function') {
        fetch(CFG.collectorUrl, {
          method: 'POST',
          body: JSON.stringify([rec]),
          keepalive: true,
          headers: { 'Content-Type': 'text/plain' },
        }).catch(function () {});
      }
    } catch (e) {}
  }

  // ============================================================ ② 语义层（不认识传输）
  var FRAME_DEPTH = (function () {
    var d = 0, n = window;
    try { while (n && n !== n.parent && d < 16) { n = n.parent; d++; } } catch (e) {}
    return d;
  })();
  var IS_TOP = FRAME_DEPTH === 0;
  var _idx = 0;

  function cap(s, n) {
    if (s == null) return '';
    s = String(s).replace(/\\s+/g, ' ').trim();
    if (s.length <= n) return s;
    return s.slice(0, n - 1) + '\\u2026';
  }
  function pageInfo() {
    var t = '';
    try { t = document.title || ''; } catch (e) {}
    return { url: location.href, title: t };
  }
  function baseRec(kind) {
    return { kind: kind, ts: Date.now(), tPerf: performance.now(), page: pageInfo(), frameDepth: FRAME_DEPTH };
  }
  function modsOf(e) {
    var m = [];
    if (e.ctrlKey) m.push('ctrl');
    if (e.altKey) m.push('alt');
    if (e.shiftKey) m.push('shift');
    if (e.metaKey) m.push('meta');
    return m;
  }
  function isElement(node) { return !!(node && node.nodeType === 1); }
  function inFloat(el) {
    try { return !!(el && el.closest && el.closest('#' + FLOAT_ID)); } catch (e) { return false; }
  }
  function textOf(el) {
    if (!isElement(el)) return '';
    var t = '';
    try {
      var a = el.getAttribute;
      t = (a && (a.call(el, 'aria-label') || a.call(el, 'title') || a.call(el, 'placeholder'))) || '';
      if (!t) {
        for (var i = 0; i < el.childNodes.length; i++) {
          var n = el.childNodes[i];
          if (n.nodeType === 3) t += n.textContent;
        }
      }
      if (!t && el.value != null) t = String(el.value);
    } catch (e) {}
    return cap(t, LIMITS.name);
  }
  function firstClass(el) {
    try {
      if (!el.classList || !el.classList.length) return '';
      for (var i = 0; i < el.classList.length; i++) {
        var c = el.classList[i];
        if (/^(is|has|js)-/.test(c)) continue; // 状态类噪声
        return '.' + c;
      }
    } catch (e) {}
    return '';
  }
  // 01 冻结口径（schema CHANGELOG 工单11 追记）：子先父后、' < ' 分隔、id 段带 class、≤5 层、遇 id 截断。
  // 消费方（11 对齐链）以「倒序反转 → ' > ' 连接」还原为可 querySelector 的祖先路径（本文件注释同款口径）。
  function pathOf(el) {
    if (!isElement(el)) return '';
    var parts = [], node = el;
    while (isElement(node) && parts.length < 5) {
      var id = node.id ? '#' + node.id : '';
      parts.push(node.tagName.toLowerCase() + id + firstClass(node));
      if (node.id) break;
      node = node.parentElement;
    }
    return parts.join(' < ');
  }
  function labelFor(el) {
    if (!isElement(el)) return '';
    try {
      if (el.id && document.querySelector) {
        var esc = (window.CSS && CSS.escape) ? CSS.escape(el.id) : el.id;
        var lb = document.querySelector('label[for="' + esc + '"]');
        if (lb) return textOf(lb);
      }
      var wrap = el.closest && el.closest('label');
      if (wrap) return textOf(wrap);
      var labelled = el.getAttribute && el.getAttribute('aria-labelledby');
      if (labelled) {
        var ids = labelled.split(/\\s+/), acc = '';
        for (var i = 0; i < ids.length; i++) {
          var e2 = document.getElementById(ids[i]);
          if (e2) acc += textOf(e2) + ' ';
        }
        return acc.trim();
      }
    } catch (e) {}
    return '';
  }
  function nameOf(el) {
    if (!isElement(el)) return '';
    var tag = (el.tagName || '').toLowerCase();
    var n = labelFor(el);
    if (!n) {
      try {
        var a = el.getAttribute;
        n = (a && (a.call(el, 'aria-label') || a.call(el, 'title'))) || '';
      } catch (e) {}
    }
    if (!n) {
      if (tag === 'input' || tag === 'select' || tag === 'textarea') {
        n = (el.getAttribute && (el.getAttribute('name') || el.getAttribute('placeholder'))) || '';
      } else {
        n = textOf(el);
      }
    }
    return cap(n, LIMITS.name);
  }
  var SEMANTIC_TAGS = { a: 1, button: 1, summary: 1, input: 1, select: 1, textarea: 1, label: 1, option: 1 };
  function semanticEl(el) {
    if (!isElement(el)) return false;
    var tag = (el.tagName || '').toLowerCase();
    if (SEMANTIC_TAGS[tag]) return true;
    try {
      var a = el.getAttribute;
      return !!(a && (a.call(el, 'role') || a.call(el, 'aria-label') || a.call(el, 'aria-labelledby') ||
        a.call(el, 'title') || a.call(el, 'onclick') != null || a.call(el, 'contenteditable') != null));
    } catch (e) { return false; }
  }
  var INTERACTIVE = 'button, a[href], input, select, textarea, summary, label, ' +
    '[role="button"],[role="tab"],[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],' +
    '[role="link"],[role="checkbox"],[role="radio"],[role="switch"],[onclick],[data-action]';
  function closestInteractive(el) {
    try { return (isElement(el) && el.closest && el.closest(INTERACTIVE)) || el; } catch (e) { return el; }
  }
  // 区域文字（F4：匿名裸元素点击不占 name，用 ctxText 承载所在语义区域文本）
  function ctxTextOf(el) {
    var node = el && el.parentElement;
    for (var d = 0; isElement(node) && d < 6; node = node.parentElement, d++) {
      var cls = '';
      try { cls = (node.className && typeof node.className === 'string') ? node.className : ''; } catch (e) {}
      var role = '';
      try { role = (node.getAttribute && node.getAttribute('role')) || ''; } catch (e) {}
      var tag = (node.tagName || '').toLowerCase();
      var hit = role === 'dialog' || role === 'menu' || role === 'menubar' || role === 'tablist' ||
        role === 'navigation' || role === 'tabpanel' || role === 'row' ||
        tag === 'nav' || tag === 'form' || tag === 'table' ||
        /pagination|modal|dropdown|menu|tab|panel|card|search|toolbar/i.test(cls);
      if (hit) {
        var t = textOf(node);
        if (t) return cap(t, LIMITS.ctx);
      }
    }
    return '';
  }
  function targetDesc(el, withName) {
    if (!isElement(el)) return undefined;
    var tag = (el.tagName || '').toLowerCase();
    var d = { tag: tag };
    try {
      var role = el.getAttribute && el.getAttribute('role');
      if (role) d.role = role;
      if (tag === 'a' && el.href) d.href = String(el.href);
      if (tag === 'input') d.ctrlType = el.getAttribute('type') || 'text';
      else if (tag === 'select' || tag === 'textarea') d.ctrlType = tag;
    } catch (e) {}
    if (withName) {
      var n = nameOf(el);
      if (n) d.name = n;
    }
    var p = pathOf(el);
    if (p) d.path = p;
    return d;
  }
  function rec(kind, el, extra) {
    var base = baseRec(kind);
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) base[k] = extra[k];
    if (el) {
      var t = targetDesc(el, true);
      if (t) base.target = t;
    }
    send(base);
  }

  // ---- 时钟校准：addInitScript 早期捕获 timeOrigin（spec §2.13 / schema §3）----
  // 不改变任何操作事件语义：只补一条校准样本（Node 侧写 raw/meta/clock.json，不算时间线行）。
  try {
    if (typeof performance !== 'undefined' && typeof performance.timeOrigin === 'number') {
      var _w0 = Date.now();
      send({
        kind: 'meta.clock',
        ts: _w0,
        page: pageInfo(),
        timeOrigin: performance.timeOrigin,
        perfNow: performance.now(),
        wall: _w0,
      });
    }
  } catch (e) {}

  // ---- 监听门禁：isTrusted 判定 + 采集控件自身事件排除（checklist③⑪）----
  function trusted(e) {
    if (e && e.isTrusted === false) return false; // F3：页面脚本合成的非用户事件一律不记
    if (inFloat(e && e.target)) return false;     // 采集器自身 UI 不进操作事件流
    return true;
  }

  // ---- action.click / action.contextmenu（01 F4：匿名裸元素 → ctxText，不占 name）----
  function clickRecord(kind, e, el) {
    var ctl = closestInteractive(el);
    var r = baseRec(kind);
    if (kind === 'action.click' && e.detail > 1) r.clickCount = e.detail;
    var m = modsOf(e);
    if (m.length) r.mods = m;
    var td = targetDesc(ctl, false);
    var nm = nameOf(ctl);
    if (semanticEl(ctl) && nm) {
      td = td || { tag: (ctl.tagName || 'UNKNOWN').toLowerCase() };
      td.name = cap(nm, LIMITS.name);
      r.target = td;
    } else {
      r.target = td || { tag: (ctl.tagName || 'UNKNOWN').toLowerCase() };
      delete r.target.name;
      var regionText = textOf(ctl).slice(0, 80);
      if (regionText && regionText !== r.target.path) r.ctxText = regionText;
    }
    if (!r.ctxText) {
      var ctx = ctxTextOf(ctl);
      if (ctx) r.ctxText = ctx;
    }
    send(r);
  }
  document.addEventListener('click', function (e) {
    if (!trusted(e)) return;
    if (!isElement(e.target)) return;
    clickRecord('action.click', e, e.target);
  }, true);
  document.addEventListener('contextmenu', function (e) {
    if (!trusted(e)) return;
    if (!isElement(e.target)) return;
    clickRecord('action.contextmenu', e, e.target);
  }, true);

  // ---- action.input（按控件缓冲合并；空值不落；密码掩码；value ≤4000）+ action.change ----
  var inputBuf = {};
  function commitInput(key, final) {
    var it = inputBuf[key];
    if (!it) return;
    if (it.timer) { clearTimeout(it.timer); it.timer = null; }
    delete inputBuf[key];
    if (!final) return;
    var el = it.el;
    if (!isElement(el)) return;
    var v = el.value == null ? '' : String(el.value);
    if (!v.length) return; // 空值不落（F3 噪声防线）
    var td = targetDesc(el, true);
    if (!td) return;
    td.value = el.type === 'password' ? '<password>' : v.slice(0, LIMITS.value);
    send(Object.assign(baseRec('action.input'), { target: td }));
  }
  function inputKeyOf(el) {
    if (el.__acIdx === undefined) { try { el.__acIdx = ++_idx; } catch (e) { return 'e' + (++_idx); } }
    try { return el.id || el.name || ('e' + el.__acIdx); } catch (e) { return 'e' + el.__acIdx; }
  }
  var NON_TEXTUAL = /^(checkbox|radio|file|button|submit|reset|range|color|image|hidden)$/i;
  function isTextual(el, tag) {
    if (tag === 'textarea') return true;
    return tag === 'input' && !NON_TEXTUAL.test(el.type || '');
  }
  document.addEventListener('input', function (e) {
    if (!trusted(e)) return;
    var el = e.target;
    if (!isElement(el)) return;
    var tag = (el.tagName || '').toLowerCase();
    if (!isTextual(el, tag)) return;
    var k = inputKeyOf(el);
    var it = inputBuf[k];
    if (!it) { it = inputBuf[k] = { el: el, timer: null }; }
    if (it.timer) clearTimeout(it.timer);
    it.timer = setTimeout(function () { commitInput(k, true); }, INPUT_IDLE_MS);
  }, true);
  document.addEventListener('blur', function (e) {
    var el = e.target;
    if (!isElement(el)) return;
    var tag = (el.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') commitInput(inputKeyOf(el), true);
  }, true);
  document.addEventListener('change', function (e) {
    if (!trusted(e)) return;
    var el = e.target;
    if (!isElement(el)) return;
    var tag = (el.tagName || '').toLowerCase();
    if (isTextual(el, tag)) {
      commitInput(inputKeyOf(el), true); // 文本类在 change 前必已 blur；此处兜底（不重复记 change）
      return;
    }
    var td = targetDesc(el, true);
    if (!td) return;
    try {
      if (tag === 'select') td.value = el.options && el.options[el.selectedIndex] ? String(el.options[el.selectedIndex].text) : String(el.value);
      else if (el.type === 'checkbox' || el.type === 'radio') td.value = el.checked ? 'checked' : 'unchecked';
      else if (el.type === 'file') td.value = el.files && el.files.length ? el.files.length + ' file(s)' : '';
      else td.value = el.type === 'password' ? '<password>' : cap(el.value, LIMITS.value);
    } catch (e2) {}
    send(Object.assign(baseRec('action.change'), { target: td }));
  }, true);

  // ---- action.submit（字段名 + 值≤80；密码 <password>；file 只记个数；fields ≤40）----
  document.addEventListener('submit', function (e) {
    if (!trusted(e)) return;
    var form = e.target;
    if (!isElement(form) || String(form.tagName).toUpperCase() !== 'FORM') return;
    var r = baseRec('action.submit');
    var t = { tag: 'FORM' };
    try {
      var nm = cap(textOf(form), 120);
      if (nm) t.name = nm;
      if (form.action) t.action = String(form.action).slice(0, 300);
    } catch (e2) {}
    var p = pathOf(form); if (p) t.path = p;
    r.target = t;
    var fields = [];
    try {
      for (var i = 0; i < form.elements.length && fields.length < LIMITS.fields; i++) {
        var el = form.elements[i];
        if (!el.name) continue;
        var v = '';
        if (el.type === 'checkbox' || el.type === 'radio') v = el.checked ? 'true' : 'false';
        else if (el.type === 'file') v = el.files && el.files.length ? el.files.length + ' file(s)' : '';
        else v = String(el.value == null ? '' : el.value);
        if (el.type === 'password') v = '<password>';
        fields.push({ name: cap(el.name, 60), type: el.type || (el.tagName || '').toLowerCase(), value: cap(v, LIMITS.fieldValue) });
      }
    } catch (e3) {}
    if (fields.length) r.fields = fields;
    send(r);
  }, true);

  // ---- action.focus（输入类控件聚焦；同控件 1.5s 节流）----
  document.addEventListener('focusin', function (e) {
    if (!trusted(e)) return;
    var el = e.target;
    if (!isElement(el)) return;
    var tag = (el.tagName || '').toLowerCase();
    var editable = false;
    try { editable = !!el.isContentEditable; } catch (e2) {}
    if (!(tag === 'input' || tag === 'select' || tag === 'textarea' || editable)) return;
    var now = Date.now();
    try {
      if (el.__acFocusTs && now - el.__acFocusTs < FOCUS_THROTTLE_MS) return;
      el.__acFocusTs = now;
    } catch (e3) {}
    rec('action.focus', el);
  }, true);

  // ---- action.key（F5：纯修饰键不入流；Ctrl/Meta 组合记语义串；Escape；非输入区 Enter）----
  document.addEventListener('keydown', function (e) {
    if (!trusted(e)) return;
    var k = e.key;
    if (k == null) return;
    if (k === 'Control' || k === 'Shift' || k === 'Alt' || k === 'Meta') return; // 纯修饰键不占一条
    var el = e.target;
    var inEditable = false;
    try { inEditable = !!(isElement(el) && el.closest && el.closest('input,textarea,select,[contenteditable]')); } catch (e2) {}
    if (k === 'Escape') { rec('action.key', null, { key: 'Escape' }); return; }
    if (e.ctrlKey || e.metaKey) {
      rec('action.key', null, { key: (e.ctrlKey ? 'Ctrl+' : 'Meta+') + (k.length === 1 ? k.toUpperCase() : k) });
      return;
    }
    if (k === 'Enter') {
      if (inEditable) return; // 输入框内 Enter → 表单 submit / textarea 走 input 缓冲，不重复记录
      var ctl = null;
      try { ctl = isElement(el) && el.closest ? el.closest(INTERACTIVE) : null; } catch (e3) {}
      if (!ctl) rec('action.key', null, { key: 'Enter' }); // 有按钮语义时不重复（激活按钮会另有 click）
    }
  }, true);

  // ---- action.paste（F6：只记 valueLen，不记内容）----
  document.addEventListener('paste', function (e) {
    if (!trusted(e)) return;
    var el = e.target;
    if (!isElement(el)) return;
    var len = 0;
    try {
      var cb = e.clipboardData || window.clipboardData;
      var txt = cb ? cb.getData('text') : '';
      len = txt ? txt.length : 0;
    } catch (e2) {}
    rec('action.paste', el, { valueLen: len });
  }, true);

  // ---- action.route（SPA pushState/replaceState/popstate；只观察，不改动原页面行为）----
  // 新路由由信封 page.url 承载（01 原型 semantic.js 的实际产物口径；01 表 tgt.url 为草稿速记）。
  function routeHook() {
    send(baseRec('action.route'));
  }
  try {
    window.addEventListener('popstate', routeHook);
    var _ps = history.pushState, _rs = history.replaceState;
    if (_ps) {
      history.pushState = function () {
        var r = _ps.apply(history, arguments);
        try { routeHook(); } catch (e) {}
        return r;
      };
    }
    if (_rs) {
      history.replaceState = function () {
        var r = _rs.apply(history, arguments);
        try { routeHook(); } catch (e) {}
        return r;
      };
    }
  } catch (e) {}

  // ---- 卸载前兜底：提交输入缓冲（01 定案：pagehide 落一条，避免页面切走丢操作）----
  window.addEventListener('pagehide', function () {
    for (var k in inputBuf) if (Object.prototype.hasOwnProperty.call(inputBuf, k)) commitInput(k, true);
  });

  // ============================================================ ③ 采集 UI 层（仅顶层 frame）
  // 17 定案：悬浮控件只在顶层渲染；上面全部事件监听保持全 frame 注入 → iframe 内操作照常进时间线。
  if (!IS_TOP) return;

  // 延迟保护：document-start 时 documentElement/body/head 可能为 null（05 原型实测 TypeError 根因）。
  function whenReady(fn) {
    if (document.body) { fn(); return; }
    var onDCL = function () {
      document.removeEventListener('DOMContentLoaded', onDCL);
      fn();
    };
    document.addEventListener('DOMContentLoaded', onDCL);
  }
  // 样式一律经 CSSOM 逐元素显式声明（!important）：
  //  ① 不被宿主 button{color:…} 一类作者规则泄漏覆盖（对比度 1.07:1 缺陷的根因）；
  //  ② 不受 CSP style-src 限制（CSP 只拦 <style> 元素与 style 属性解析，不拦 CSSOM 赋值）→ 视觉层兜底。
  var S = ${JSON.stringify(FLOAT_UI_STYLE)};
  var NON_IMPORTANT = { display: 1 }; // display 保持非 important，便于开合切换
  function paint(el, styles) {
    if (!el) return;
    for (var k in styles) {
      if (!Object.prototype.hasOwnProperty.call(styles, k)) continue;
      try { el.style.setProperty(k, styles[k], NON_IMPORTANT[k] ? '' : 'important'); } catch (e) {}
    }
  }
  function log(m) {
    try { if (window.console && console.log) console.log('[ac-float] ' + m); } catch (e) {}
  }

  function buildFloatUi() {
    if (document.getElementById(FLOAT_ID)) return; // 幂等：同一 document 只建一次
    var root = document.createElement('div');
    root.id = FLOAT_ID;
    root.innerHTML =
      '<div class="ac-tab" role="button" tabindex="0" aria-label="采集控件" aria-expanded="false" title="采集控件（可拖拽收纳）">录</div>' +
      '<div class="ac-panel">' +
      '  <div class="ac-bar"><span>采集控件</span><span class="ac-x" title="收起">\\u00d7</span></div>' +
      '  <button class="ac-act" data-act="note" type="button">添加备注</button>' +
      '  <button class="ac-act ac-danger" data-act="stop" type="button">结束采集</button>' +
      '  <div class="ac-note">' +
      '    <textarea placeholder="输入业务备注…" aria-label="业务备注"></textarea>' +
      '    <div class="ac-note-actions">' +
      '      <button class="ac-ok" type="button">提交</button>' +
      '      <button class="ac-cancel" type="button">取消</button>' +
      '    </div>' +
      '  </div>' +
      '  <div class="ac-hint">也可关闭最后一个窗口，或在终端按回车结束。</div>' +
      '</div>';

    paint(root, S.root);
    paint(root.querySelector('.ac-tab'), S.tab);
    paint(root.querySelector('.ac-panel'), S.panel);
    paint(root.querySelector('.ac-bar'), S.bar);
    paint(root.querySelector('.ac-x'), S.close);
    paint(root.querySelector('[data-act="note"]'), S.act);
    paint(root.querySelector('[data-act="stop"]'), S.danger);
    paint(root.querySelector('.ac-note'), S.note);
    paint(root.querySelector('textarea'), S.textarea);
    paint(root.querySelector('.ac-note-actions'), S.noteActions);
    paint(root.querySelector('.ac-ok'), S.ok);
    paint(root.querySelector('.ac-cancel'), S.cancel);
    paint(root.querySelector('.ac-hint'), S.hint);

    (document.body || document.documentElement).appendChild(root);

    var tab = root.querySelector('.ac-tab');
    var panel = root.querySelector('.ac-panel');
    var noteBox = root.querySelector('.ac-note');
    var ta = root.querySelector('textarea');

    function openPanel() { panel.style.display = 'block'; tab.setAttribute('aria-expanded', 'true'); }
    function closePanel() { panel.style.display = 'none'; noteBox.style.display = 'none'; tab.setAttribute('aria-expanded', 'false'); }
    tab.addEventListener('click', function () {
      if (panel.style.display === 'block') closePanel(); else openPanel();
    });
    tab.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tab.click(); }
    });
    root.querySelector('.ac-x').addEventListener('click', closePanel);

    root.querySelector('[data-act="stop"]').addEventListener('click', function (e) {
      e.stopPropagation();
      send(Object.assign(baseRec('meta.stop'), {}));
      log('结束采集 → meta.stop 已发送');
      closePanel();
      root.style.display = 'none';
    });
    root.querySelector('[data-act="note"]').addEventListener('click', function () {
      noteBox.style.display = 'block';
      try { ta.focus(); } catch (e2) {}
    });
    root.querySelector('.ac-cancel').addEventListener('click', function () {
      noteBox.style.display = 'none';
      ta.value = '';
    });
    root.querySelector('.ac-ok').addEventListener('click', function () {
      var text = (ta.value || '').trim();
      if (text) {
        // action.note（05 定案）：业务备注，复用 action.* 信封与全局 seq；无 target（非页面控件交互）。
        send(Object.assign(baseRec('action.note'), { note: cap(text, LIMITS.note) }));
        log('业务备注已发送: ' + text.slice(0, 30));
      }
      noteBox.style.display = 'none';
      ta.value = '';
    });

    // 拖拽收纳：只抓标题栏 / 小标签，避免误触业务；仅采集控件自身阻止文本选中（不 preventDefault 业务事件）。
    // 注意：**按下时不得移动控件**——否则浏览器在 mouseup 时会因控件已移开而把 click 投给 <body>，
    // 使得「点小标签展开面板」这个真实点击失效（真实浏览器实测暴露的缺陷）。仅 mousemove 时才落位。
    var dragging = false, moved = false, offX = 0, offY = 0, startLeft = 0, startTop = 0;
    function onDown(e) {
      if (e && e.button != null && e.button !== 0) return; // 只响应主键
      dragging = true;
      moved = false;
      var p = (e.touches && e.touches[0]) || e;
      var rect = root.getBoundingClientRect();
      startLeft = rect.left;
      startTop = rect.top;
      offX = p.clientX - rect.left;
      offY = p.clientY - rect.top;
    }
    function onMove(e) {
      if (!dragging) return;
      var p = (e.touches && e.touches[0]) || e;
      if (!moved) {
        moved = true;
        root.style.right = 'auto';
        root.style.bottom = 'auto';
        root.style.left = startLeft + 'px';
        root.style.top = startTop + 'px';
      }
      root.style.left = (p.clientX - offX) + 'px';
      root.style.top = (p.clientY - offY) + 'px';
      try { if (e.preventDefault) e.preventDefault(); } catch (e2) {}
    }
    function onUp() { dragging = false; moved = false; }
    tab.addEventListener('mousedown', onDown);
    root.querySelector('.ac-bar').addEventListener('mousedown', onDown);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    log('悬浮控件已就绪 @ ' + location.href);
  }

  whenReady(buildFloatUi);
})();
`;
}

/**
 * 缺省注入源（不带 collector 端点：只走 CDP binding）。
 * 生产路径由 capture-child 用 `buildInjectScript({ collectorUrl })` 构建（见 capture/transport.ts）。
 */
export const INJECT_SCRIPT = buildInjectScript();
