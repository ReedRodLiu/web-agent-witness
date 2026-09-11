/**
 * inject-script.ts — 注入式采集脚本（通用框架，工单01 最小集）
 *
 * 通过 `context.addInitScript` 注入到**每个 frame / 每个 document**（顶层与 iframe 同体注入）。
 * 职责（spec §2.1 / §2.2 / 工单05 悬浮控件）：
 *  - 操作捕获主通道 = 注入式 DOM 监听（不接管输入：只观察，不 preventDefault、不自动填/点/提交）；
 *  - 语义层与传输层分离：本脚本只负责「取事件 + 拼记录」，通过 `window.__acSend` 桥（CDP Runtime.addBinding）
 *    送出；桥由 Node 侧 `context.exposeBinding` 提供。CSP 严格站点兜底（fetch collector）留待后续票接入，
 *    此处保留清晰接缝（Transport 抽象见 capture-child.ts 注释）；
 *  - 顶层 frame 门禁（17 定案）：悬浮控件只在 `window === window.top` 渲染；事件监听保持全 frame 注入
 *    （iframe 内点击照样进时间线）。
 *
 * 本票最小操作集（参照 spec §2.2 的 kind 表与 F4/F7 冻结口径选取，足以证明闭环）：
 *   action.click / action.input / action.change / action.submit / action.route（pushState/replaceState/popstate）
 *   另由 Node 侧 `page.on('framenavigated')` 记 action.nav、context 生命周期记 action.page-open/close。
 * 未实现的 12 kind 其余部分（contextmenu/focus/key/paste 等）属后续票接入点，本文件不臆造。
 *
 * 硬纪律：本脚本**不**出现任何针对本地靶场的选择器白名单 / URL 特判 / DOM 结构假设——它对任意页面通用。
 * 输入值原值不落盘（仅记 valueLen / valueType；value 原值记录与掩码归工单03/11）。
 */
export const INJECT_SCRIPT = `
(function () {
  function send(rec) {
    try {
      if (typeof window.__acSend === 'function') { window.__acSend(rec); return; }
    } catch (e) {}
  }

  // ---- 时钟校准：addInitScript 早期捕获 timeOrigin（spec §2.13 / schema §3）----
  // 页面级 timeOrigin 在脚本最早执行时即已就绪；此处捕获并送给 Node 侧（meta.clock → clock.json）。
  // 不改变任何操作事件语义：仅补充校准样本，不拦截/改写业务事件。
  try {
    if (typeof performance !== 'undefined' && typeof performance.timeOrigin === 'number') {
      var _perf0 = performance.now();
      var _wall0 = Date.now();
      send({
        kind: 'meta.clock',
        ts: _wall0,
        page: { url: location.href, title: (document && document.title) || '' },
        timeOrigin: performance.timeOrigin,
        perfNow: _perf0,
        wall: _wall0,
      });
    }
  } catch (e) {}
  function pathOf(el) {
    if (!el || !el.tagName) return '';
    var parts = [];
    var n = el;
    var depth = 0;
    while (n && n.nodeType === 1 && depth < 6) {
      var s = n.tagName.toLowerCase();
      if (n.id) s += '#' + n.id;
      else if (n.classList && n.classList.length) s += '.' + Array.prototype.slice.call(n.classList, 0, 2).join('.');
      parts.unshift(s);
      n = n.parentElement;
      depth++;
    }
    return parts.join(' > ');
  }
  function nameOf(el) {
    if (!el || !el.getAttribute) return '';
    var t = el.getAttribute('data-name') || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('name');
    if (t) return String(t).slice(0, 40);
    var txt = (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40);
    return txt;
  }
  function inFloat(el) {
    return !!(el && el.closest && el.closest('#ac-float'));
  }
  function rec(kind, el, extra) {
    // 原始刻度随行保留（schema §3 / spec §2.13 / F6）：
    //   ts   = 裸 epoch 毫秒主轴（Date.now()，本通道的粗粒度墙上时刻）
    //   tPerf= 页面 performance.now() 原值（相对本 page 的 timeOrigin）
    // 两者口径对齐：epoch = page.timeOrigin + tPerf；校准样本写 raw/meta/clock.json，
    // 其中 offset = nodeNow - (timeOrigin + perfNow)（见 writer.addClockSample），
    // 消费方据此把 tPerf 精确折算为 epoch。**不得**把 tPerf 塞进 ts。
    var r = Object.assign(
      { kind: kind, ts: Date.now(), tPerf: performance.now(), page: { url: location.href, title: document.title || '' } },
      extra || {}
    );
    if (el && !inFloat(el)) {
      r.target = {
        tag: el.tagName ? el.tagName.toLowerCase() : '',
        name: nameOf(el),
        type: el.type || '',
        href: el.href || '',
        path: pathOf(el),
      };
    }
    send(r);
  }

  // ---- 操作捕获（捕获阶段，主动不阻止默认行为）----
  document.addEventListener('click', function (e) {
    var el = e.target;
    if (inFloat(el)) return;
    rec('action.click', el);
  }, true);
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || inFloat(el)) return;
    var isPw = el.type === 'password';
    rec('action.input', el, { valueLen: (el.value || '').length, valueType: isPw ? 'password' : 'text' });
  }, true);
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || inFloat(el)) return;
    rec('action.change', el);
  }, true);
  document.addEventListener('submit', function (e) {
    var el = e.target;
    if (!el || inFloat(el)) return;
    rec('action.submit', el);
  }, true);

  // ---- SPA 路由钩子（action.route，spec §2.2）----
  // 同 rec()：行内保留原始刻度 tPerf（performance.now() 原值），与 clock.json 的 offset 口径对齐
  // （epoch = timeOrigin + tPerf）；ts 仍为裸 epoch 毫秒主轴。
  function routeHook() {
    send({ kind: 'action.route', ts: Date.now(), tPerf: performance.now(), page: { url: location.href, title: document.title || '' } });
  }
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

  // ---- 悬浮控件（顶层 frame 门禁，05 定案）----
  if (window !== window.top) return;
  if (document.getElementById('ac-float')) return;

  var root = document.createElement('div');
  root.id = 'ac-float';
  root.style.cssText = [
    'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483647',
    'font:13px system-ui,sans-serif', 'color:#fff',
  ].join(';');
  root.innerHTML =
    '<div class="ac-tab" title="采集控件（拖拽可收纳）" ' +
      'style="width:34px;height:34px;border-radius:50%;background:#2b6cff;' +
      'display:flex;align-items:center;justify-content:center;cursor:grab;' +
      'box-shadow:0 4px 14px rgba(0,0,0,.25);user-select:none">采</div>' +
    '<div class="ac-panel" style="display:none;position:absolute;right:0;bottom:42px;' +
      'width:180px;background:#1e2530;color:#fff;border-radius:10px;padding:12px;' +
      'box-shadow:0 8px 30px rgba(0,0,0,.3)">' +
      '<div class="ac-head" style="cursor:move;font-weight:600;margin-bottom:8px;' +
      'display:flex;justify-content:space-between;align-items:center">' +
      '<span>采集控件</span><span class="ac-collapse" style="cursor:pointer;opacity:.7">－</span></div>' +
      '<button data-act="stop" style="width:100%;padding:8px;background:#e0483b;color:#fff;' +
      'border:0;border-radius:6px;cursor:pointer;font-size:13px">结束采集</button>' +
      '<div style="margin-top:8px;opacity:.7;font-size:11px;line-height:1.5">' +
      '也可关闭最后一个窗口，或在终端按回车结束。</div>' +
    '</div>';
  document.documentElement.appendChild(root);

  var tab = root.querySelector('.ac-tab');
  var panel = root.querySelector('.ac-panel');
  var head = root.querySelector('.ac-head');
  var collapseBtn = root.querySelector('.ac-collapse');

  function show() { panel.style.display = 'block'; tab.style.display = 'none'; }
  function hide() { panel.style.display = 'none'; tab.style.display = 'flex'; }

  tab.addEventListener('click', show);
  collapseBtn.addEventListener('click', function (e) { e.stopPropagation(); hide(); });
  root.querySelector('[data-act="stop"]').addEventListener('click', function (e) {
    e.stopPropagation();
    send({ kind: 'meta.stop', ts: Date.now(), tPerf: performance.now(), page: { url: location.href, title: document.title || '' } });
    root.style.display = 'none';
  });

  // 可拖拽收纳（拖 tab 移动整个控件）
  var dragging = false, offX = 0, offY = 0;
  function onDown(e) {
    dragging = true;
    var p = (e.touches && e.touches[0]) || e;
    var rect = root.getBoundingClientRect();
    offX = rect.left - p.clientX;
    offY = rect.top - p.clientY;
    root.style.right = 'auto';
    root.style.bottom = 'auto';
    try { tab.style.cursor = 'grabbing'; } catch (x) {}
    e.preventDefault();
  }
  function onMove(e) {
    if (!dragging) return;
    var p = (e.touches && e.touches[0]) || e;
    root.style.left = (p.clientX + offX) + 'px';
    root.style.top = (p.clientY + offY) + 'px';
    e.preventDefault();
  }
  function onUp() { dragging = false; try { tab.style.cursor = 'grab'; } catch (x) {} }
  tab.addEventListener('mousedown', onDown);
  head.addEventListener('mousedown', onDown);
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
})();
`;
