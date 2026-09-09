'use strict';
/**
 * inject-float.js — 工单17 原型：采集控件注入（基于 05 冻结 buildFloatUi，标注来源）
 *
 * 来源：直接复用 `prototypes/05-launch-stop-interactions/src/float-ui-injection.js` 的 buildFloatUi 实现
 *       （05 已 resolved；本文件仅在其上叠加「frame 门禁开关」用于 17 Q4 实验，不改 05 冻结文件）。
 *
 * frame 门禁（17 Q4 待拍板点）：
 *   - frameGate=false（默认 / 冻结现状）：无门禁 → 含 iframe 的页面会在 主视口 + 每个 iframe 各渲染 1 个控件
 *     （05 第 3 轮观察：3 个控件）。用于「复现问题」。
 *   - frameGate=true（推荐修复方向）：仅在顶层 frame（window===window.top）渲染控件；iframe 内不渲染。
 *     事件监听（inject-glue）仍在全部 frame 生效（01 定案），故 iframe 内点击仍被捕获。
 *
 * 注意：门禁只限制「控件渲染」，不影响「事件捕获」——这是 17 Q4 的核心结论候选。
 */
function buildFloatUi(collectorUrl, opts) {
  opts = opts || {};
  const frameGate = !!opts.frameGate;
  const uiBody = function () {
    // ===== frame 门禁（17 Q4）：仅顶层 frame 渲染控件 =====
    if (CFG.frameGate && window !== window.top) return;
    if (window.__acFloatUi) return;
    window.__acFloatUi = true;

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
    function baseRec(kind) {
      return { kind: kind, ts: Date.now(), page: { url: location.href, title: document.title } };
    }
    function whenBody(fn) {
      if (document.body) return fn();
      const cb = function () { document.removeEventListener('DOMContentLoaded', cb); fn(); };
      document.addEventListener('DOMContentLoaded', cb);
    }
    const style = document.createElement('style');
    style.textContent = [
      '#ac-float{position:fixed;right:12px;bottom:12px;z-index:2147483647;',
      'font:12px/1.4 system-ui,sans-serif;color:#111;user-select:none;}',
      '#ac-float .ac-tab{width:30px;height:30px;border-radius:50%;background:#2b6cff;color:#fff;',
      'display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3);}',
      '#ac-float .ac-panel{position:absolute;right:0;bottom:38px;width:210px;background:#fff;',
      'border:1px solid #cdd;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.25);overflow:hidden;display:none;}',
      '#ac-float .ac-bar{background:#2b6cff;color:#fff;padding:5px 8px;cursor:move;',
      'display:flex;justify-content:space-between;align-items:center;}',
      '#ac-float button.ac-act{display:block;width:100%;border:0;background:#f4f7ff;padding:8px;',
      'text-align:left;cursor:pointer;border-bottom:1px solid #eef;}',
      '#ac-float textarea{width:100%;height:54px;box-sizing:border-box;border:0;resize:none;padding:6px;}'
    ].join('');
    whenBody(function () { (document.head || document.documentElement).appendChild(style); });

    const root = document.createElement('div');
    root.id = 'ac-float';
    root.innerHTML =
      '<div class="ac-tab" title="采集控件" role="button" tabindex="0" aria-label="采集控件" aria-expanded="false">录</div>' +
      '<div class="ac-panel">' +
      '  <div class="ac-bar"><span>采集控件</span><span class="ac-x" style="cursor:pointer">×</span></div>' +
      '  <button class="ac-act" data-act="save">手动保存（快照）</button>' +
      '  <button class="ac-act" data-act="note">添加备注</button>' +
      '  <button class="ac-act" data-act="stop">结束采集</button>' +
      '  <div class="ac-note" style="display:none">' +
      '    <textarea placeholder="输入业务备注…"></textarea>' +
      '    <div class="ac-note-actions"><button class="ac-ok">提交</button><button class="ac-cancel">取消</button></div>' +
      '  </div>' +
      '</div>';
    whenBody(function () { document.body.appendChild(root); });

    const tab = root.querySelector('.ac-tab');
    const panel = root.querySelector('.ac-panel');
    const noteBox = root.querySelector('.ac-note');
    const ta = root.querySelector('textarea');
    function openPanel() { panel.style.display = 'block'; tab.setAttribute('aria-expanded', 'true'); }
    function closePanel() { panel.style.display = 'none'; noteBox.style.display = 'none'; tab.setAttribute('aria-expanded', 'false'); }
    tab.addEventListener('click', function () { if (panel.style.display === 'block') closePanel(); else openPanel(); });
    root.querySelector('.ac-x').addEventListener('click', closePanel);
    root.querySelector('[data-act="save"]').addEventListener('click', function () {
      sendRec(Object.assign(baseRec('snap.mark'), { why: 'manual-save' }));
    });
    root.querySelector('[data-act="stop"]').addEventListener('click', function () {
      sendRec(Object.assign(baseRec('meta.stop'), {}));
    });
    root.querySelector('[data-act="note"]').addEventListener('click', function () { noteBox.style.display = 'block'; ta.focus(); });
    root.querySelector('.ac-cancel').addEventListener('click', function () { noteBox.style.display = 'none'; ta.value = ''; });
    root.querySelector('.ac-ok').addEventListener('click', function () {
      const text = (ta.value || '').trim();
      if (text) sendRec(Object.assign(baseRec('action.note'), { note: text.slice(0, 2000) }));
      noteBox.style.display = 'none'; ta.value = '';
    });
    console.log('[ac-float] 悬浮控件已就绪 @ ' + location.href + ' frameGate=' + CFG.frameGate);
  };

  return '(function(){ var CFG=' + JSON.stringify({ url: collectorUrl, frameGate: frameGate }) +
    '; (' + uiBody.toString() + ')(); })();';
}

module.exports = { buildFloatUi };
