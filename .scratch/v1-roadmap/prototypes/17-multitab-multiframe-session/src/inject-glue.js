'use strict';
/**
 * inject-glue.js — 工单17 原型：事件捕获注入（建模于 01 定案，addInitScript 全 frame 生效）
 *
 * 复用纪律（只读 01 定案，不改冻结语义）：
 *   - 注入通道 = context.addInitScript（对 context 内全部 page 与全部 iframe 生效）
 *   - 事件带 page.url / frameDepth（多标签 + 多 frame 归属锚点）
 *   - isTrusted===false 一律过滤；空值 input 不落；密码掩码；keydown 跳过纯修饰键
 *   - 本原型为 throwaway 实验，仅作 17 证据采集，不写入 V1 框架
 *
 * 与 05 float 共用同一 collector 端点（本原型用 fetch→127.0.0.1，本地靶场无 PNA 限制）。
 * pageId：由 harness 经 page.addInitScript 在每个 page 的顶层 window 写入 window.__acPageId，
 *   同源 iframe 可经 window.top.__acPageId 继承；跨域 iframe 读取受限（冻结边界，照实缺失）。
 */
function buildGlue(collectorUrl) {
  const glueBody = function () {
    if (window.__acGlue) return;
    window.__acGlue = true;
    window.__acCfg = CFG; // 供靶场内置脚本（throttle 页）复用同一 collector 地址

    function sendRec(rec) {
      try {
        if (typeof window.__acSend === 'function') { window.__acSend([rec]); return; }
      } catch (e) {}
      try {
        fetch(CFG.url, {
          method: 'POST', body: JSON.stringify([rec]), keepalive: true,
          headers: { 'Content-Type': 'text/plain' }
        }).catch(function () {});
      } catch (e) {}
    }
    function pageId() {
      try {
        if (window.__acPageId) return window.__acPageId;
        if (window.top && window.top.__acPageId) return window.top.__acPageId;
      } catch (e) {} // 跨域 iframe 读 top 抛错 → 返回 undefined（边界照实）
      return undefined;
    }
    function frameDepth() {
      let d = 0, w = window;
      try { while (w.frameElement) { d++; w = w.parent; } } catch (e) { d = -1; }
      return d;
    }
    function baseRec(kind) {
      return {
        kind: kind, ts: Date.now(), page: { url: location.href, title: document.title },
        frameDepth: frameDepth(), pageId: pageId()
      };
    }
    function semTarget(el) {
      if (!el) return {};
      let name = el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('name') || el.getAttribute('placeholder'));
      if (!name && el.id) name = '#' + el.id;
      let role = el.getAttribute && el.getAttribute('role');
      let tag = (el.tagName || '').toLowerCase();
      let path = (function () {
        try {
          const parts = []; let n = el;
          while (n && n.nodeType === 1 && parts.length < 5) {
            let s = n.tagName.toLowerCase();
            if (n.id) s += '#' + n.id; else if (n.classList && n.classList.length) s += '.' + n.classList[0];
            parts.unshift(s); n = n.parentElement;
          }
          return parts.join(' < ');
        } catch (e) { return ''; }
      })();
      return { tag: tag, role: role || undefined, name: name || undefined, path: path, href: el.href || undefined };
    }

    // ---- click / contextmenu ----
    document.addEventListener('click', function (e) {
      if (!e.isTrusted) return;
      const t = e.target;
      sendRec(Object.assign(baseRec('action.click'), { target: semTarget(t), clickCount: e.detail }));
    }, true);
    document.addEventListener('contextmenu', function (e) {
      if (!e.isTrusted) return;
      sendRec(Object.assign(baseRec('action.contextmenu'), { target: semTarget(e.target) }));
    }, true);

    // ---- input（按控件 600ms 空闲缓冲，blur/pagehide 落一条；空值不落；密码掩码）----
    const inputBuf = {};
    function flushInput(key) {
      const b = inputBuf[key]; if (!b) return;
      clearTimeout(b.timer);
      const val = b.el.value || '';
      if (b.el.type === 'password') {
        sendRec(Object.assign(baseRec('action.input'), { target: semTarget(b.el), value: '<password>' }));
      } else if (val.length > 0) {
        sendRec(Object.assign(baseRec('action.input'), { target: semTarget(b.el), value: val.slice(0, 200) }));
      }
      delete inputBuf[key];
    }
    document.addEventListener('input', function (e) {
      if (!e.isTrusted) return;
      const el = e.target; if (!el || !el.value === undefined) return;
      const key = (el.id || el.name || el.path || 'x') + ':' + frameDepth();
      if (!inputBuf[key]) inputBuf[key] = { el: el, timer: null };
      clearTimeout(inputBuf[key].timer);
      inputBuf[key].timer = setTimeout(function () { flushInput(key); }, 600);
    }, true);
    document.addEventListener('change', function (e) {
      if (!e.isTrusted) return;
      const el = e.target;
      let value;
      if (el.type === 'checkbox' || el.type === 'radio') value = el.checked ? 'checked' : 'unchecked';
      else if (el.tagName === 'SELECT') value = el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : '';
      else value = (el.value || '').slice(0, 200);
      sendRec(Object.assign(baseRec('action.change'), { target: semTarget(el), value: value }));
    }, true);
    window.addEventListener('pagehide', function () { Object.keys(inputBuf).forEach(flushInput); });

    // ---- focus（输入类控件，1.5s 节流）----
    let lastFocus = 0;
    document.addEventListener('focusin', function (e) {
      const el = e.target;
      if (!el || !/INPUT|TEXTAREA|SELECT|BUTTON/.test(el.tagName)) return;
      const now = Date.now();
      if (now - lastFocus < 1500) return;
      lastFocus = now;
      sendRec(Object.assign(baseRec('action.focus'), { target: semTarget(el) }));
    }, true);

    // ---- key（跳过纯修饰键）----
    document.addEventListener('keydown', function (e) {
      if (!e.isTrusted) return;
      const mods = ['Control', 'Shift', 'Alt', 'Meta'];
      if (mods.indexOf(e.key) >= 0) return;
      const combo = (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + e.key;
      sendRec(Object.assign(baseRec('action.key'), { key: combo }));
    }, true);

    // ---- 06 dialog-open / dialog-close：MutationObserver + 可见性扫描（建模 06 定案）----
    // 仅观察 role=dialog / [aria-modal] / .modal 等进入可见态；开合对合并以结算态落行。
    const dialogSeen = {};
    function dialogId(el) {
      return el.id || el.getAttribute('aria-label') || (el.className && ('.' + String(el.className).split(' ')[0])) || 'dialog';
    }
    function scanDialogs() {
      try {
        const cands = document.querySelectorAll('[role="dialog"],[aria-modal="true"],.modal,.modal-mask');
        cands.forEach(function (el) {
          const rect = el.getBoundingClientRect();
          const visible = rect.width > 0 && rect.height > 0 &&
            getComputedStyle(el).display !== 'none' &&
            (parseFloat(getComputedStyle(el).opacity || '1') > 0.01) &&
            (el.offsetParent !== null || el.className && /mask/.test(el.className));
          const id = dialogId(el);
          const was = dialogSeen[id];
          if (visible && !was) {
            dialogSeen[id] = true;
            sendRec(Object.assign(baseRec('dialog.open'), { dialog: { id: id, label: el.getAttribute('aria-label') || id }, important: 1 }));
          } else if (!visible && was) {
            dialogSeen[id] = false;
            sendRec(Object.assign(baseRec('dialog.close'), { dialog: { id: id } }));
          }
        });
      } catch (e) {}
    }
    try {
      const mo = new MutationObserver(function () { scanDialogs(); });
      mo.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'aria-hidden'] });
      setInterval(scanDialogs, 300);
      window.addEventListener('load', scanDialogs);
    } catch (e) {}

    console.log('[ac-glue] 已就绪 @ ' + location.href + ' frameDepth=' + frameDepth());
  };

  return '(function(){ var CFG=' + JSON.stringify({ url: collectorUrl }) +
    '; (' + glueBody.toString() + ')(); })();';
}

module.exports = { buildGlue };
