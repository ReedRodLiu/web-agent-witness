/**
 * snap-glue-injection.js — 工单06 原型：状态快照触发 glue（第三段 addInitScript，throwaway）
 *
 * 复用纪律：与 01（buildGlue）/05（buildFloatUi）共用 context.addInitScript 注入通道与生命周期。
 * 本文件只负责「页内触发信号」；调度/稳定等待/指纹/去重/截图全在 Node 侧（start-capture.js）。
 *
 * 页内职责（06 子问题 1 的页内侧判定）：
 *   1. MutationObserver 变化聚合：400ms 滚动窗口评估量级 + 重要状态信号（弹窗/下拉展开/Tab/菜单）；
 *   2. 重要状态信号即时上报 snap.suggest {why, important:1}（dialog-open/close、menu-open/close、
 *      expand-open/close、tab-switch）；§5.3 弹窗/下拉/Tab 需独立记录的页内判定来源；
 *   3. 显著 DOM 变化节流上报 snap.suggest {why:'dom-change', important:0}（客户端合并 1200ms，
 *      覆盖 WebSocket 推送等无用户操作的变化）；
 *   4. 编辑态开合：textarea/[contenteditable] focusin/focusout → edit-enter / edit-exit（important）
 *      （单行 input 不作重要态 —— 阈值类主观判断，留 HITL 拍板）；
 *   5. 稳定判据查询接口：window.__acSnapState = {lastAny, lastSig, lastLongTask} 供 Node 轮询静默窗口
 *      （双静默窗口 + longtask 主线程繁忙信号；rAF 帧数经实证不可用作活动判据，已弃用）。
 *
 * 不做（Node 侧职责）：导航 / 用户操作 / SPA 路由 / submit 的触发调度、稳定等待、
 *   结构指纹、相似度去重、限流、截图落盘。
 *
 * 传输（原型期）：复用 fetch(keepalive) collector /ac（01 Q9 过渡定案）；V1 切 Runtime.addBinding。
 * 注入纪律（05 教训）：document-start 阶段 head/body 可能为 null —— 本 glue 不触碰 DOM
 *   （无 UI、无 appendChild），MutationObserver 挂在 document 上（document 恒存在）。
 */
'use strict';

function buildSnapGlue(collectorUrl) {
  const body = function () {
    if (window.__acSnapGlue) return;
    window.__acSnapGlue = true;

    // --- 发送：复用 01 collector 协议（POST [rec] 数组） ---
    // 传输修订（2026-09-05）：优先 CDP bridge __acSend（context.exposeBinding，01 定案的 V1
    // 终态传输，PNA/CSP 免疫）——https 公开源上 fetch→127.0.0.1 被 Private Network Access 硬拦
    // （R1 实证页内事件 100% 丢失）；无 bridge 环境回退 fetch(keepalive) collector。
    function sendRec(rec) {
      try {
        if (typeof window.__acSend === 'function') { window.__acSend([rec]); return; }
      } catch (e) {}
      try {
        fetch(CFG.url, {
          method: 'POST',
          body: JSON.stringify([rec]),
          keepalive: true,
          headers: { 'Content-Type': 'text/plain' }
        }).catch(function () {});
      } catch (e) {}
    }
    function baseRec(kind) {
      return { kind: kind, ts: Date.now(), page: { url: location.href, title: document.title } };
    }
    function suggestRec(why, important, extra) {
      var r = baseRec('snap.suggest');
      r.why = why;
      r.important = important ? 1 : 0;
      if (extra) r.mag = extra;
      return r;
    }

    // --- 稳定判据状态（Node 轮询读取） ---
    // lastAny：任意 MutationObserver 批次时间（防半渲染）；lastSig：显著/重要变化时间（防噪声页永不静默）；
    // lastLongTask：主线程长任务（≥50ms）时间——rAF 帧数不可用作活动判据（页面注册 rAF 循环后浏览器
    // 即按刷新率持续产帧，帧数只反映刷新率），改用 longtask 作「仍在渲染/计算」信号。
    window.__acSnapState = { lastAny: 0, lastSig: 0, lastSuggestTs: 0, lastWhy: null, lastLongTask: 0 };
    var state = window.__acSnapState;
    try {
      var po = new PerformanceObserver(function (list) {
        var es = list.getEntries ? list.getEntries() : null;
        if (es && es.length) state.lastLongTask = Date.now();
      });
      po.observe({ type: 'longtask', buffered: true });
    } catch (e) { /* 不支持则放弃该信号 */ }

    var COALESCE_MS = 1200;    // dom-change 客户端合并窗口
    var SIG_ADDED = 4;         // 单窗口 增+删元素数 ≥ 4 视为显著
    var SIG_TEXT = 200;        // 单窗口 变更文本字符数 ≥ 200 视为显著
    var WINDOW_MS = 400;       // 聚合窗口

    // --- 重要状态信号：可见性扫描（2026-09-05 修订）---
    // 弹窗/菜单不按"节点出现/消失"推断——预渲染隐藏的 dialog 在解析期插入会被误报 dialog-open
    // （首跑实证）。改为每次 flush 对比「可见 dialog/menu 数量」：0→1=open、1→0=close，
    // 天然覆盖 hidden 切换、解析期预渲染、移除三类形态。
    var DIALOG_SEL = '[role=dialog],[role=alertdialog],dialog';
    var MENU_SEL = '[role=menu],[role=listbox]';
    function inFloat(el) {
      // 悬浮控件是采集器自身 UI，其 aria-expanded/textarea 不属业务状态（自噪声排除）
      try { return !!(el.closest && el.closest('#ac-float')); } catch (e) { return false; }
    }
    function visibleCount(sel) {
      try {
        var els = document.querySelectorAll(sel);
        var n = 0;
        for (var i = 0; i < els.length; i++) {
          if (inFloat(els[i])) continue;
          var r = els[i].getBoundingClientRect();
          if (r && r.width > 0 && r.height > 0) n++;
        }
        return n;
      } catch (e) { return 0; }
    }
    var lastVis = { dialog: 0, menu: 0 };

    // --- MutationObserver 聚合 ---
    var batch = { addedEls: 0, removedEls: 0, textChars: 0, hits: [] };
    var obs = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.target && inFloat(m.target)) continue; // 自身 UI 变化不触发
        state.lastAny = Date.now();
        if (m.type === 'characterData') {
          var t = m.target && m.target.textContent ? m.target.textContent.length : 0;
          batch.textChars += Math.min(t, 2000);
          continue;
        }
        if (m.type === 'attributes') {
          var h = attrHit(m);
          if (h) batch.hits.push(h);
          continue;
        }
        // childList：只计量级；弹窗/菜单语义由 flush 时可见性扫描判定
        var added = m.addedNodes, removed = m.removedNodes;
        for (var a = 0; a < added.length; a++) {
          var na = added[a];
          if (na.nodeType !== 1) { batch.textChars += (na.textContent || '').length > 200 ? 200 : 0; continue; }
          batch.addedEls++;
        }
        for (var r = 0; r < removed.length; r++) {
          if (removed[r].nodeType === 1) batch.removedEls++;
        }
      }
    });
    // document-start 安全：document 恒存在；subtree 覆盖后续创建的 html/body。
    // attributeOldValue 必开：标准 MutationRecord 无 newValue，只有 oldValue（2026-09-05 探针实证）。
    obs.observe(document, { subtree: true, childList: true, attributes: true, characterData: true, attributeOldValue: true });

    function attrHit(m) {
      var t = m.target;
      if (!t || t.nodeType !== 1 || !t.getAttribute) return null;
      if (inFloat(t)) return null;
      var an = m.attributeName;
      // MutationRecord 无 newValue 属性（恒 undefined，首跑实证），必须用
      // oldValue（attributeOldValue: true）+ 回调时点 getAttribute（= 最新值）对比。
      var now = t.getAttribute(an);
      var old = m.oldValue; // 属性此前不存在时为 null
      if (an === 'aria-expanded') {
        if (old === now) return null;
        return now === 'true' ? 'expand-open' : 'expand-close';
      }
      if (an === 'aria-selected') {
        if (now !== 'true' || old === 'true') return null;
        return 'tab-switch';
      }
      if (an === 'open') {
        var isDlg = t.tagName && t.tagName.toLowerCase() === 'dialog';
        var openNow = now !== null, openOld = old !== null;
        if (openNow === openOld) return null;
        if (openNow) return isDlg ? 'dialog-open' : 'expand-open';
        return isDlg ? 'dialog-close' : 'expand-close';
      }
      // hidden 显隐不再按属性推断——flush 时可见性扫描统一覆盖（含预渲染 hidden 弹窗）
      return null;
    }

    // --- 窗口评估：可见性扫描 + 重要信号逐条上报（窗口内去重）；显著变化合并上报 ---
    function flushWindow() {
      var b = batch;
      batch = { addedEls: 0, removedEls: 0, textChars: 0, hits: [] };
      var now = Date.now();
      // 弹窗/菜单可见性扫描（0→1=open，1→0=close；覆盖 hidden 切换/预渲染/移除三类形态）
      var vd = visibleCount(DIALOG_SEL), vm = visibleCount(MENU_SEL);
      if (vd > lastVis.dialog) b.hits.push('dialog-open');
      else if (vd < lastVis.dialog) b.hits.push('dialog-close');
      if (vm > lastVis.menu) b.hits.push('menu-open');
      else if (vm < lastVis.menu) b.hits.push('menu-close');
      lastVis.dialog = vd; lastVis.menu = vm;
      var sig = (b.addedEls + b.removedEls >= SIG_ADDED) || b.textChars >= SIG_TEXT || b.hits.length > 0;
      if (!sig) return;
      state.lastSig = now;
      var seen = {};
      for (var i = 0; i < b.hits.length; i++) {
        var why = b.hits[i];
        if (seen[why]) continue;
        seen[why] = 1;
        sendRec(suggestRec(why, 1));
        state.lastSuggestTs = now; state.lastWhy = why;
      }
      if (b.hits.length === 0 && now - state.lastSuggestTs >= COALESCE_MS) {
        sendRec(suggestRec('dom-change', 0, { addedEls: b.addedEls, removedEls: b.removedEls, textChars: b.textChars }));
        state.lastSuggestTs = now; state.lastWhy = 'dom-change';
      }
    }
    setInterval(flushWindow, WINDOW_MS);

    // --- 编辑态开合（textarea / contenteditable；单行 input 不作重要态，留 HITL） ---
    function isEditEl(el) {
      if (!el || el.nodeType !== 1) return false;
      if (inFloat(el)) return false; // 悬浮控件自身 textarea（备注框）不触发业务快照
      var tag = el.tagName ? el.tagName.toLowerCase() : '';
      return tag === 'textarea' || !!el.isContentEditable;
    }
    document.addEventListener('focusin', function (ev) {
      if (!isEditEl(ev.target)) return;
      sendRec(suggestRec('edit-enter', 1));
      state.lastSuggestTs = Date.now(); state.lastWhy = 'edit-enter';
    }, true);
    document.addEventListener('focusout', function (ev) {
      if (!isEditEl(ev.target)) return;
      sendRec(suggestRec('edit-exit', 1));
      state.lastSuggestTs = Date.now(); state.lastWhy = 'edit-exit';
    }, true);

    // --- 长任务信号已并入 __acSnapState.lastLongTask（见顶部 PerformanceObserver） ---
    // 注：不采用 rAF 帧数判动画——页面注册 rAF 循环后浏览器即按刷新率持续产帧，
    // 帧数只度量刷新率（无头 65 帧/400ms、高刷屏 90+），与页面是否忙碌无关（2026-09-05 实证）。
  };

  return '(function(){ var CFG=' + JSON.stringify({ url: collectorUrl }) +
    '; (' + body.toString() + ')(); })();';
}

module.exports = { buildSnapGlue };
