/**
 * capture/snap-glue.ts — 页内快照触发 glue（票 05；06 定案的页内一侧）
 *
 * 定位（与 `inject-script.ts` 的关系）：
 *  - `inject-script.ts` 管**操作事件**（`action.*`，12+1 类）与悬浮控件；
 *  - 本模块管**页面状态变化信号**：MutationObserver 聚合、longtask 观测、静默状态发布
 *    （`window.__acSnapState`）与**通用语义开合启发式**（dialog / menu / expand / tab / edit），
 *    产出 `snap.suggest` 记录交给 Node 侧快照调度器（`snapshot.ts`）。
 *    两者共用同一传输层契约（CDP binding 优先 → fetch 回退），语义层各自独立。
 *
 * 为什么拆成独立脚本而不是塞进 inject-script：
 *  - 语义层与传输层分离（spec §2.1）——操作捕获与状态信号是两条语义线，可独立演进；
 *  - 两个 IIFE 各自 document-start 执行、互不依赖，注入失败互不牵连。
 *
 * 通用框架纪律（硬约束④）：语义判定一律用**通用启发式**（role / tag / aria / 可见性），
 * 不含任何靶场选择器白名单、URL 特判、DOM 结构假设、端口主机名。
 *
 * 静默状态（稳定判据的页内输入，06 定案；票 05 消费）：
 *  - `lastSig`  ：**结构**变化时刻（childList / characterData）——「显著变化」静默窗口用；
 *  - `lastAny`  ：**任意**变化时刻（含属性变更）——「任意变化」静默窗口用；
 *  - `lastLongTask`：最近一次长任务**结束**时刻——长任务静默窗口用。
 *  - 三者初值 `0` = 「从未发生」；Node 侧按无穷静默处理，写行时**记 null**（06 S2 修复口径）。
 *  - **rAF 帧数不作忙碌判据**（只反映刷新率，06 R1 实证废弃）——本模块不做任何 rAF 计数。
 *
 * 已知盲区（06 F1 如实登记，不因它没被记录而判失败）：无 ARIA、纯 style/transform 切换的菜单
 * 对本启发式全盲。
 */
import { FLOAT_ID } from './inject-script';

export interface SnapGlueOptions {
  /** fetch collector 回退端点（Node 侧本地收集器；缺省时只走 CDP binding）。 */
  collectorUrl?: string;
}

/** 泛型 dom-change 建议的最小间隔（实现细节，非冻结值）：MutationObserver 抖动合并，减少无用注入流量。 */
export const SUGGEST_THROTTLE_MS = 250;

export function buildSnapGlue(opts?: SnapGlueOptions): string {
  const collectorUrl = opts?.collectorUrl ?? '';
  return `
(function () {
  var CFG = { collectorUrl: ${JSON.stringify(collectorUrl)} };
  var THROTTLE_MS = ${SUGGEST_THROTTLE_MS};
  var FLOAT_ID = ${JSON.stringify(FLOAT_ID)};

  // ============================================================ ① 传输层（与 inject-script 同一契约）
  // bridge 必须是**启动时**存在的那个函数对象（宿主自造同名全局不当作桥）→ 改走 fetch 回退，绝不静默全丢。
  var BRIDGE = null;
  try { if (typeof window.__acSend === 'function') BRIDGE = window.__acSend; } catch (e) {}
  function send(rec) {
    if (!rec) return;
    try { if (BRIDGE && window.__acSend === BRIDGE) { BRIDGE(rec); return; } } catch (e) {}
    try {
      if (CFG.collectorUrl && typeof fetch === 'function') {
        fetch(CFG.collectorUrl, { method: 'POST', body: JSON.stringify([rec]), keepalive: true,
          headers: { 'Content-Type': 'text/plain' } }).catch(function () {});
      }
    } catch (e) {}
  }
  function pageInfo() {
    var t = '';
    try { t = document.title || ''; } catch (e) {}
    return { url: location.href, title: t };
  }

  // ============================================================ ② 静默状态（稳定判据的页内输入）
  var S = { lastSig: 0, lastAny: 0, lastLongTask: 0 };
  try { window.__acSnapState = S; } catch (e) {}

  // 长任务观测（06：longtask 作忙碌判据；rAF 帧数**不**作判据）。
  try {
    if (typeof PerformanceObserver === 'function') {
      var po = new PerformanceObserver(function (list) {
        try { var es = list.getEntries(); if (es && es.length) S.lastLongTask = Date.now(); } catch (e) {}
      });
      po.observe({ entryTypes: ['longtask'] });
    }
  } catch (e) {}

  // ============================================================ ③ 语义开合启发式（通用：role/tag/aria/可见性）
  function isEl(n) { return !!(n && n.nodeType === 1); }
  function isFloat(el) { try { return !!(el && el.closest && el.closest('#' + FLOAT_ID)); } catch (e) { return false; } }
  function visible(el) {
    try {
      if (el.getClientRects && el.getClientRects().length === 0) return false;
      var st = getComputedStyle(el);
      return !!(st && st.visibility !== 'hidden' && st.display !== 'none');
    } catch (e) { return false; }
  }
  function qsa(sel) {
    try { return Array.prototype.slice.call(document.querySelectorAll(sel)); } catch (e) { return []; }
  }
  var _sk = 0;
  function keyOf(el) {
    var id = '';
    try { id = el.id || ''; } catch (e) {}
    if (id) return '#' + id;
    try {
      if (el.__acSk === undefined) el.__acSk = ++_sk;
      return 'k' + el.__acSk;
    } catch (e) { return 'k' + (++_sk); }
  }
  // 扫描当前「开态」集合：kind → { key: true }（不含文本内容，纯语义态）
  function scanSemantic() {
    var out = { dialog: {}, menu: {}, expand: {}, tab: {} };
    var i, el;
    var dialogs = qsa('dialog[open],[role="dialog"],[aria-modal="true"]');
    for (i = 0; i < dialogs.length; i++) {
      el = dialogs[i];
      if (isFloat(el)) continue;
      var hidden = false;
      try { hidden = el.getAttribute('aria-hidden') === 'true'; } catch (e) {}
      if (!hidden && visible(el)) out.dialog[keyOf(el)] = true;
    }
    var menus = qsa('[role="menu"],[role="menubar"],[role="listbox"]');
    for (i = 0; i < menus.length; i++) {
      el = menus[i];
      if (isFloat(el)) continue;
      var h2 = false;
      try { h2 = el.getAttribute('aria-hidden') === 'true'; } catch (e) {}
      if (!h2 && visible(el)) out.menu[keyOf(el)] = true;
    }
    var exps = qsa('[aria-expanded="true"]');
    for (i = 0; i < exps.length; i++) {
      el = exps[i];
      if (isFloat(el)) continue;
      out.expand[keyOf(el)] = true;
    }
    var tabs = qsa('[role="tab"][aria-selected="true"]');
    for (i = 0; i < tabs.length; i++) {
      el = tabs[i];
      if (isFloat(el)) continue;
      out.tab[keyOf(el)] = true;
    }
    return out;
  }
  function emitSemantic(prev, cur) {
    var kinds = ['dialog', 'menu', 'expand'];
    for (var ki = 0; ki < kinds.length; ki++) {
      var kind = kinds[ki];
      var opened = false, closed = false;
      for (var k in cur[kind]) if (!prev[kind][k]) opened = true;
      for (var k2 in prev[kind]) if (!cur[kind][k2]) closed = true;
      // 开合对合并：同一批次既开又关时以「开」结算（06：开合对合并以结算态落行）
      if (opened) send(baseRec(kind + '-open'));
      else if (closed) send(baseRec(kind + '-close'));
    }
    // tab 切换：选中集合**发生变化**才报（要求先有过选中态 = 真实切换；首屏首次出现不算切换）
    var p = Object.keys(prev.tab), c = Object.keys(cur.tab);
    if (p.length) {
      var changed = p.length !== c.length;
      if (!changed) { for (var t = 0; t < c.length; t++) if (p.indexOf(c[t]) < 0) changed = true; }
      if (changed) send(baseRec('tab-switch'));
    }
  }
  // 编辑态（HITL：单行 input 不作编辑态重要信号；只认富文本编辑面）
  var EDITABLE = '[contenteditable=""],[contenteditable="true"],[role="textbox"]';
  function isRichEditable(el) {
    try {
      if (!isEl(el) || isFloat(el)) return false;
      if (el.closest && el.closest('input,textarea')) return false;
      return !!(el.matches && el.matches(EDITABLE));
    } catch (e) { return false; }
  }
  function onEditIn(e) {
    var el = e && e.target;
    if (isRichEditable(el)) send(baseRec('edit-enter'));
  }
  function onEditOut(e) {
    var el = e && e.target;
    if (isRichEditable(el)) send(baseRec('edit-exit'));
  }
  try { document.addEventListener('focusin', onEditIn, true); document.addEventListener('focusout', onEditOut, true); } catch (e) {}

  function baseRec(why) {
    return { kind: 'snap.suggest', why: why, ts: Date.now(), page: pageInfo() };
  }

  // ============================================================ ④ MutationObserver 聚合
  var prevSem = null;
  var lastSuggestTs = 0;
  var ready = false;

  function onMutations(muts) {
    var t = Date.now();
    var any = false, sig = false;
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i];
      if (!m) continue;
      // 采集器自身 UI（#ac-float 子树）的变化**不算页面变化**（06 定案的降噪；否则展开面板/输入备注
      // 会污染静默窗口与结构变化判据）。
      var tgt = m.target;
      if (tgt) {
        if (tgt.nodeType === 1 ? isFloat(tgt) : (tgt.parentElement && isFloat(tgt.parentElement))) continue;
      }
      if (m.type === 'attributes') { any = true; }
      else { any = true; sig = true; }   // childList / characterData = 结构变化
    }
    if (any) S.lastAny = t;
    if (sig) S.lastSig = t;
    if (!any && !sig) return;   // 只有采集器自身 UI 在动
    if (!ready) { prevSem = scanSemantic(); return; }   // 首屏渲染只建基线，不报语义开合

    var cur = scanSemantic();
    if (prevSem) emitSemantic(prevSem, cur);
    prevSem = cur;

    if (sig && t - lastSuggestTs >= THROTTLE_MS) {
      // 结构变化：报 dom-change 候选（节流合并 MutationObserver 抖动）
      lastSuggestTs = t;
      send(baseRec('dom-change'));
    } else if (!sig && any && t - lastSuggestTs >= THROTTLE_MS) {
      // 仅属性变化（如 data-* 计数、style 开关）：**也算页面变化**——它同样要经过稳定判据与
      // 相似度去重；若结构指纹未变，会由去重决策如实留痕（skip:dup），而不是静默丢弃。
      lastSuggestTs = t;
      send(baseRec('dom-change'));
    }
  }

  try {
    var obs = new MutationObserver(onMutations);
    obs.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  } catch (e) {}

  // 基线：DOMContentLoaded 后建立语义基线（此后只报**真实转移**）。**不重置**静默状态——
  // 首屏解析期的 mutation 时间戳是有意义的（settle 必须从最后一次真实变化起算静默窗口），
  // 清零会让首个候选在页面还在渲染时被误判为「已静默」。
  function establishBaseline() {
    if (ready) return;
    ready = true;
    prevSem = scanSemantic();
  }
  if (document.readyState === 'loading') {
    try { document.addEventListener('DOMContentLoaded', establishBaseline); } catch (e) {}
    try { setTimeout(establishBaseline, 0); } catch (e) {}
  } else {
    establishBaseline();
  }
})();
`;
}
