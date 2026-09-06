/**
 * float-ui-injection.js — 工单05 原型：页面内悬浮控件注入片段（草稿级，可直接运行）
 *
 * 复用纪律：与 01 共用 `context.addInitScript` 注入通道与生命周期（见 交互形态草案.md 子问题4）。
 * 本文件只负责「悬浮 UI 这一段的注入源构建」，由 start-capture.js 作为第二段 addInitScript 注入。
 *
 * 三入口：结束采集 / 手动保存 / 添加备注。
 * 约束（05 子问题3）：不挂全局 keydown（避免与业务快捷键冲突）；默认折叠小标签；可拖拽收纳；
 *   备注用面板内联 textarea（非 window.prompt，不阻塞不抢焦点）；z-index 高但面板极小。
 *
 * 传输（原型期）：暂复用 01 的 `fetch(keepalive)` collector 端点 `/ac`（发 `[rec]` 数组）。
 *   V1 生产期据 01 定案改走 CDP `Runtime.addBinding`（CSP 免疫）—— 见 start-capture.js 顶部注释。
 */
'use strict';

/**
 * 构建注入源字符串。collectorUrl 为 01/05 共用的本地 collector 端点。
 * @param {string} collectorUrl
 * @returns {string} 可直接传给 context.addInitScript 的 IIFE 源
 */
function buildFloatUi(collectorUrl) {
  // 注入主体：用 .toString() 取得函数体，外层 IIFE 注入 CFG.url 后执行。
  const uiBody = function () {
    if (window.__acFloatUi) return;
    window.__acFloatUi = true;

    // --- 发送：复用 01 collector 协议（POST [rec] 数组） ---
    // 传输修订（2026-09-05，06 工单实证）：优先 CDP bridge __acSend（PNA/CSP 免疫；
    // https 公开源上 fetch→127.0.0.1 被 Private Network Access 硬拦，R1 的 float-stop 失效同根因）；
    // 无 bridge 环境回退 fetch(keepalive) collector。V1 终态 = 01 定案的 Runtime.addBinding。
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

    // --- DOM 就绪等待（addInitScript 在文档极早期同步执行，body 可能尚未存在） ---
    function whenBody(fn) {
      if (document.body) return fn();
      const cb = function () { document.removeEventListener('DOMContentLoaded', cb); fn(); };
      document.addEventListener('DOMContentLoaded', cb);
    }

    // --- 样式（极小、可收纳、不挡业务） ---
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
      '#ac-float .ac-bar span{font-weight:600;}',
      '#ac-float button.ac-act{display:block;width:100%;border:0;background:#f4f7ff;padding:8px;',
      'text-align:left;cursor:pointer;border-bottom:1px solid #eef;}',
      '#ac-float button.ac-act:hover{background:#e4ecff;}',
      '#ac-float textarea{width:100%;height:54px;box-sizing:border-box;border:0;resize:none;padding:6px;}',
      '#ac-float .ac-note-actions{display:flex;}',
      '#ac-float .ac-note-actions button{flex:1;border:0;padding:6px;cursor:pointer;}',
      '#ac-float .ac-ok{background:#2b6cff;color:#fff;}'
    ].join('');
    // 修复（2026-09-05）：document-start 阶段 head/documentElement 均为 null，
    // 立即 appendChild 抛 TypeError 使整个 IIFE 中止（悬浮控件从未渲染的根因，
    // 已由 probe-float-init.js 实证）。与 root 一致走 whenBody 延迟到 body 可用。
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
    tab.addEventListener('click', function () {
      if (panel.style.display === 'block') closePanel(); else openPanel();
    });
    // a11y 加固（2026-09-05）：无 role 的 fixed div 在 UIA 暴露不稳定（第2轮实测：
    // UIA provider 挂起后 float 永久脱离 UIA 树且无键盘可达路径，float-stop 无法完成）。
    // 补 role=button/tabindex/aria-expanded，支持 Enter/Space 键触发。
    tab.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tab.click(); }
    });
    root.querySelector('.ac-x').addEventListener('click', closePanel);

    // 三入口（仅监听自身按钮 click，不加全局 keydown —— 不抢业务快捷键）
    root.querySelector('[data-act="save"]').addEventListener('click', function () {
      sendRec(Object.assign(baseRec('snap.mark'), { why: 'manual-save' }));
      console.log('[ac-float] 手动保存 -> snap.mark 已发送');
    });
    root.querySelector('[data-act="stop"]').addEventListener('click', function () {
      sendRec(Object.assign(baseRec('meta.stop'), {}));
      tab.textContent = '已结束';
      closePanel();
      console.log('[ac-float] 结束采集 -> meta.stop 已发送');
    });
    root.querySelector('[data-act="note"]').addEventListener('click', function () {
      noteBox.style.display = 'block'; ta.focus();
    });
    root.querySelector('.ac-cancel').addEventListener('click', function () {
      noteBox.style.display = 'none'; ta.value = '';
    });
    root.querySelector('.ac-ok').addEventListener('click', function () {
      const text = (ta.value || '').trim();
      if (text) {
        sendRec(Object.assign(baseRec('action.note'), { note: text.slice(0, 2000) }));
        console.log('[ac-float] 备注已发送: ' + text.slice(0, 30));
      }
      noteBox.style.display = 'none'; ta.value = '';
    });

    // 拖拽收纳（仅抓取标题栏，避免误触业务）
    const bar = root.querySelector('.ac-bar');
    let drag = null;
    bar.addEventListener('mousedown', function (e) {
      drag = { x: e.clientX, y: e.clientY, r: root.getBoundingClientRect().right, b: root.getBoundingClientRect().bottom };
      e.preventDefault();
    });
    window.addEventListener('mousemove', function (e) {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      root.style.right = 'auto';
      root.style.left = (drag.r - 30 + dx) + 'px';
      root.style.bottom = 'auto';
      root.style.top = (drag.b - 30 + dy) + 'px';
    });
    window.addEventListener('mouseup', function () { drag = null; });

    console.log('[ac-float] 悬浮控件已就绪 @ ' + location.href);
  };

  return '(function(){ var CFG=' + JSON.stringify({ url: collectorUrl }) +
    '; (' + uiBody.toString() + ')(); })();';
}

module.exports = { buildFloatUi };
