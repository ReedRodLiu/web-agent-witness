/**
 * capture.js — 工单01 原型（throwaway）：人工操作捕获机制
 *
 * 验证 Question：headful、不接管输入 的受控 Chromium 中，注入式 DOM 监听能否把
 * 真实用户操作可靠转成语义化操作事件；并产出一份真实操作事件流样例。
 *
 * 结构：
 *  - 本文件 = 一次性外壳（启动浏览器 / 本地 collector / 落盘 / 打印实时反馈）
 *  - lib/semantic.js = 可移植纯模块（浏览器注入侧与 Node 侧共用 record 结构）
 *  - 注入通道：browserContext.addInitScript —— 对所有 page 及全部 iframe 生效，
 *    事件经 fetch(keepalive) → 127.0.0.1 collector（CORS 全放行）→ NDJSON 落盘。
 *
 * 运行：node capture.js [--url https://...]
 * 结束：终端 Ctrl+C
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const { chromium } = require('playwright');

// ---------------------------------------------------------------- CLI
const argv = process.argv.slice(2);
function argVal(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}
const START_URL = argVal('--url', null);
const SELF_TEST = argv.includes('--selftest');

const OUT_DIR = path.join(__dirname, 'out');
fs.mkdirSync(OUT_DIR, { recursive: true });
const PROFILE_DIR = path.join(__dirname, 'profile'); // 持久化用户目录（人工登录等）
const TS = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const EVENTS_FILE = path.join(OUT_DIR, 'events-' + TS + '.ndjson');

// ---------------------------------------------------------------- collector
let seq = 0;
let count = 0;
const SESSION_ID = 'ac-' + Date.now().toString(36);

function appendRecord(rec) {
  rec.sid = SESSION_ID;
  rec.seq = ++seq;
  rec.recv = Date.now();
  fs.appendFileSync(EVENTS_FILE, JSON.stringify(rec) + '\n');
  // 实时反馈（一行一个操作）
  const k = rec.kind.padEnd(7);
  let what = '';
  if (rec.target && rec.target.name) what = rec.target.name + (rec.target.role ? ' [' + rec.target.role + ']' : '');
  else if (rec.target && rec.target.tag === 'FORM') what = 'form action=' + (rec.target.action || '');
  else if (rec.key) what = rec.key;
  else if (rec.fields) what = (rec.fields.length) + ' fields';
  console.log(`  #${String(rec.seq).padStart(4)} ${k} ${rec.ts ? new Date(rec.ts).toISOString().slice(11, 23) : ''} ${what ? what + ' @ ' : ''}${rec.page ? rec.page.url : ''}`);
  count++;
}

function startCollector() {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (req.method === 'POST' && req.url === '/ac') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
      req.on('end', () => {
        res.writeHead(204); res.end();
        try {
          const arr = JSON.parse(body);
          if (Array.isArray(arr)) arr.forEach((e) => appendRecord(e));
        } catch (e) { /* 忽略坏包 */ }
      });
      return;
    }
    res.writeHead(200); res.end('ok');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// ---------------------------------------------------------------- 注入脚本
// glue 通过 browserContext.addInitScript 注入：每次导航/新页/新 frame 的 document
// 创建后、页面脚本运行前执行；因此不受页面是否调用我们的代码影响。
function buildGlue(collectorUrl) {
  const semanticSrc = fs.readFileSync(path.join(__dirname, 'lib', 'semantic.js'), 'utf8');
  const glue = `
(function () {
  if (window.__acGlue) return; window.__acGlue = true;
  var CFG = { url: ${JSON.stringify(collectorUrl)} };
  var sem = window.__acSemantic;
  var top = window.self === window.top;
  var pageInfo = function () { return { url: location.href, title: document.title }; };
  var frameDepth = top ? 0 : 1;
  if (!window.__acSeq) window.__acSeq = 0;

  // --- DOM 降维小工具 ---
  function textOf(el) {
    if (!el) return '';
    var t = (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder'))) || '';
    if (!t && el.childNodes) {
      el.childNodes.forEach(function (n) {
        if (n.nodeType === 3) t += n.textContent;
      });
    }
    if (!t && (el.value != null)) t = String(el.value);
    return (t || '').replace(/\\s+/g, ' ').trim();
  }
  function firstClass(el) {
    if (!el.classList || !el.classList.length) return '';
    for (var i = 0; i < el.classList.length; i++) {
      var c = el.classList[i];
      if (/^(is|has|js)-/.test(c)) continue;   // 状态类噪声
      return '.' + c;
    }
    return '';
  }
  function compactPath(el) {
    var parts = [];
    var node = el;
    while (node && node.nodeType === 1 && parts.length < 5) {
      var id = node.id ? '#' + node.id : '';
      parts.push(node.tagName.toLowerCase() + id + firstClass(node));
      if (node.id) break;                       // 有 id 即视为可读锚点，停止
      node = node.parentElement;
    }
    return parts.join(' < ');
  }
  function ctxTextOf(el) {
    var node = el.parentElement;
    for (var d = 0; node && d < 6; node = node.parentElement, d++) {
      if (node.nodeType !== 1) continue;
      var r = node.getAttribute && node.getAttribute('role');
      var tag = node.tagName.toLowerCase();
      var cls = (node.className && typeof node.className === 'string') ? node.className : '';
      var hit = r === 'dialog' || r === 'menu' || r === 'menubar' || r === 'tablist' ||
        r === 'navigation' || r === 'tabpanel' || r === 'row' ||
        tag === 'nav' || tag === 'form' || tag === 'table' ||
        /pagination|modal|dropdown|menu|tab|panel|card|search|toolbar/i.test(cls);
      if (hit) {
        var t = textOf(node);
        if (t && t.length > 0) return t.slice(0, 160);
      }
    }
    return '';
  }
  function labelFor(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) {
      var lb = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (lb) return textOf(lb);
    }
    var wrap = el.closest('label');
    if (wrap) return textOf(wrap);
    if (el.getAttribute('aria-labelledby')) {
      var ids = el.getAttribute('aria-labelledby').split(/\\s+/);
      var acc = '';
      ids.forEach(function (i) { var e2 = document.getElementById(i); if (e2) acc += textOf(e2) + ' '; });
      return acc.trim();
    }
    return '';
  }
  function baseDesc(type) {
    return { kind: type, ts: Date.now(), page: pageInfo(), frame: frameDepth };
  }
  var SEMANTIC_TAGS = { a: 1, button: 1, summary: 1, input: 1, select: 1, textarea: 1, label: 1, option: 1 };
  function semanticEl(el) {
    if (!el || el.nodeType !== 1) return false;
    var tag = el.tagName.toLowerCase();
    if (SEMANTIC_TAGS[tag]) return true;
    var a = el.getAttribute;
    return !!(a && (a.call(el, 'role') || a.call(el, 'aria-label') || a.call(el, 'aria-labelledby') ||
      a.call(el, 'title') || a.call(el, 'onclick') != null || a.call(el, 'contenteditable') != null));
  }
  function targetDesc(el) {
    if (!el || el.nodeType !== 1) return undefined;
    var tag = el.tagName.toLowerCase();
    var role = el.getAttribute && (el.getAttribute('role') || '');
    var d = { tag: tag };
    if (role) d.role = role;
    var name = '';
    if (semanticEl(el)) {
      name = labelFor(el) || '';
      if (!name) {
        var aria = el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'));
        if (aria) name = aria;
      }
      if (!name) {
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          name = el.getAttribute('name') || el.getAttribute('placeholder') || '';
        } else if (tag === 'a' || tag === 'button' || tag === 'summary' || tag === 'label' || tag === 'option') {
          name = textOf(el);
        }
      }
    }
    if (name) d.name = name;
    if (tag === 'a' && el.href) d.href = el.href;
    if (tag === 'input') d.ctrlType = el.getAttribute('type') || 'text';
    else if (tag === 'select' || tag === 'textarea') d.ctrlType = tag;
    var p = compactPath(el); if (p) d.path = p;
    return d;
  }

  var INTERACTIVE = 'button, a[href], input, select, textarea, summary, label, ' +
    '[role="button"],[role="tab"],[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],' +
    '[role="link"],[role="checkbox"],[role="radio"],[role="switch"],[onclick],[data-action]';

  // --- 事件队列与发送：逐条即时发送（人类操作频率低；每条 keepalive 最抗页面卸载丢失） ---
  var batch = [];
  function sendNow() {
    if (!batch.length) return;
    var b = batch; batch = [];
    // 传输修订（2026-09-05，06 工单实证）：https 公开源 → 127.0.0.1 的 fetch 被 Chromium
    // Private Network Access 硬拦（预检响应加头也无效，probe-pna-https.js 实证），页内事件全丢。
    // 优先走 CDP bridge __acSend（context.exposeBinding = 01 定案的 V1 终态传输，PNA/CSP 免疫）；
    // 无 bridge 环境回退 fetch(keepalive) collector（file:// 等场景）。
    try {
      if (typeof window.__acSend === 'function') { window.__acSend(b); return; }
    } catch (e) {}
    try {
      fetch(CFG.url, { method: 'POST', body: JSON.stringify(b), keepalive: true, headers: { 'Content-Type': 'text/plain' } })
        .catch(function () {});
    } catch (e) {}
  }
  function push(rec) {
    if (!rec) return;
    batch.push(rec);
    sendNow();
  }

  // --- 输入缓冲：input 事件按控件合并，blur / 空闲 600ms / pagehide 时落一条 ---
  var inputBuf = {}; // key -> {desc, timer}
  function inputKey(el) {
    if (el.__acIdx === undefined) el.__acIdx = ++window.__acSeq;
    return el.id || el.name || ('e' + el.__acIdx);
  }
  function commitInput(key, final) {
    var it = inputBuf[key]; if (!it) return;
    if (it.timer) { clearTimeout(it.timer); it.timer = null; }
    delete inputBuf[key];
    if (!final) return;
    var rec = sem.buildRecord(baseDesc('input'));
    rec.target = targetDesc(it.el);
    // F7 修复（2026-09-03 第二轮复验）：匿名输入控件（无 name/label/placeholder，
    // 如代码编辑器 #textareaCode、SPA 无 name 输入框）此前因 name 为空被整条丢弃。
    // 现改为：有 target 即记录，目标身份靠 target.path（含 id/类锚点），不再依赖 name；
    // 空值仍不落（F3 噪声防线）、密码仍掩码、value 截断 4000 防巨型 textarea 全量入档
    // （value 记录上限 / 脱敏粒度属 04 Schema 决策，此处仅作原型防线）。
    if (rec.target) {
      var v = it.el.value == null ? '' : String(it.el.value);
      if (it.el.type === 'password') { if (v.length) rec.target.value = sem.maskPassword(v); }
      else if (v.length > 0) rec.target.value = v.slice(0, 4000);
      if (rec.target.value !== undefined) push(rec);
    }
  }

  // --- 语义监听（capture 阶段，document 根部）---
  var lastLabelCtl = null; // label 合成点击去重
  function rememberLabel(ctl) {
    if (ctl && ctl.tagName && ctl.tagName.toLowerCase() === 'label') {
      var assoc = ctl.htmlFor ? document.getElementById(ctl.htmlFor) : ctl.querySelector('input,select,textarea');
      if (assoc) lastLabelCtl = { el: assoc, ts: Date.now() };
    }
  }
  document.addEventListener('click', function (ev) {
    if (ev.isTrusted === false) return;                     // F3: 非用户事件不记
    var el = ev.target;
    if (!el || el.nodeType !== 1) return;
    var tag0 = el.tagName.toLowerCase();
    // label 激活控件会合成一次对控件的 click → 去重（保留 label 那次）
    if ((tag0 === 'input' || tag0 === 'select' || tag0 === 'textarea' || tag0 === 'button') &&
        lastLabelCtl && lastLabelCtl.el === el && Date.now() - lastLabelCtl.ts < 150) {
      lastLabelCtl = null; return;
    }
    var ctl = el.closest(INTERACTIVE) || el;
    rememberLabel(ctl);
    var rec = sem.buildRecord(Object.assign(baseDesc('click'), { clickCount: ev.detail || 1 }));
    var td = targetDesc(ctl);
    if (td && td.name) td.name = sem.cap(td.name, sem.LIMITS.text);
    if (semanticEl(ctl) && td && td.name) {
      rec.target = td;
    } else {
      // F4: 匿名裸元素点击 → 不占 name，区域文字放 ctx
      rec.target = td || { tag: ctl.tagName.toLowerCase() };
      delete rec.target.name;
      var regionText = textOf(ctl).slice(0, 80);
      if (regionText && regionText !== rec.target.path) rec.ctxText = regionText;
    }
    if (!rec.ctxText) {
      var ctx = ctxTextOf(ctl);
      if (ctx) rec.ctxText = ctx;
    }
    push(rec);
  }, true);

  document.addEventListener('contextmenu', function (ev) {
    if (ev.isTrusted === false) return;
    var el = ev.target; if (!el || el.nodeType !== 1) return;
    var rec = sem.buildRecord(baseDesc('contextmenu'));
    rec.target = targetDesc(el.closest(INTERACTIVE) || el);
    push(rec);
  }, true);

  document.addEventListener('submit', function (ev) {
    if (ev.isTrusted === false) return;
    var form = ev.target;
    if (!form || form.tagName !== 'FORM') return;
    var rec = sem.buildRecord(baseDesc('submit'));
    rec.tgt = { tag: 'FORM', name: textOf(form).slice(0, 120) || undefined, action: form.action ? form.action.slice(0, 300) : undefined };
    var fields = [];
    for (var i = 0; i < form.elements.length && fields.length < 40; i++) {
      var el = form.elements[i];
      if (!el.name) continue;
      var v = '';
      if (el.type === 'checkbox' || el.type === 'radio') v = el.checked ? 'true' : 'false';
      else if (el.type === 'file') v = el.files && el.files.length ? el.files.length + ' file(s)' : '';
      else v = String(el.value == null ? '' : el.value);
      if (el.type === 'password') v = '••••(len=' + v.length + ')';
      fields.push({ name: el.name, type: el.type || el.tagName.toLowerCase(), value: v.slice(0, 80) });
    }
    if (fields.length) rec.fields = fields;
    push(rec);
  }, true);

  document.addEventListener('change', function (ev) {
    if (ev.isTrusted === false) return;
    var el = ev.target; if (!el || el.nodeType !== 1) return;
    if ((el.tagName === 'INPUT' && el.type === 'text') || el.tagName === 'TEXTAREA') {
      commitInput(inputKey(el), true);   // 文本类在 change 前必已 blur → 由 blur 提交；此处兜底
      return;
    }
    var rec = sem.buildRecord(baseDesc('change'));
    rec.target = targetDesc(el);
    if (el.tagName === 'SELECT') {
      rec.target.value = el.options && el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : el.value;
    } else if (el.type === 'checkbox' || el.type === 'radio') {
      rec.target.value = el.checked ? 'checked' : 'unchecked';
    } else if (el.type === 'file') {
      rec.target.value = el.files && el.files.length ? el.files.length + ' file(s)' : '';
    } else {
      rec.target.value = el.type === 'password' ? sem.maskPassword(el.value) : el.value;
    }
    push(rec);
  }, true);

  document.addEventListener('input', function (ev) {
    if (ev.isTrusted === false) return;   // F3: 页面 JS 派发的 input 不缓存
    var el = ev.target;
    if (!el || el.nodeType !== 1) return;
    if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|file|button|submit|reset|range|color)$/i.test(el.type || ''))) {
      var k = inputKey(el);
      var it = inputBuf[k];
      if (!it) { it = inputBuf[k] = { el: el, timer: null }; }
      if (it.timer) clearTimeout(it.timer);
      it.timer = setTimeout(function () { commitInput(k, true); }, 600); // 空闲 600ms 提交一条
    }
  }, true);

  document.addEventListener('blur', function (ev) {
    var el = ev.target;
    if (el && el.nodeType === 1 && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
      commitInput(inputKey(el), true);
    }
  }, true);

  document.addEventListener('focusin', function (ev) {
    if (ev.isTrusted === false) return;   // F3: 页面自动聚焦不记
    var el = ev.target;
    if (!el || el.nodeType !== 1) return;
    var tag = el.tagName.toLowerCase();
    var interactive = (tag === 'input' || tag === 'select' || tag === 'textarea' || el.isContentEditable);
    if (!interactive) return;
    var now = Date.now();
    if (el.__acFocusTs && now - el.__acFocusTs < 1500) return; // 节流：同控件 1.5s 内只记一次
    el.__acFocusTs = now;
    var rec = sem.buildRecord(baseDesc('focus'));
    rec.target = targetDesc(el);
    push(rec);
  }, true);

  // F6: 粘贴（业务里批量粘贴是高频有语义操作；只记目标与文本长度，不记内容）
  document.addEventListener('paste', function (ev) {
    if (ev.isTrusted === false) return;
    var el = ev.target;
    if (!el || el.nodeType !== 1) return;
    var len = 0;
    try {
      var txt = (ev.clipboardData || window.clipboardData).getData('text');
      len = txt ? txt.length : 0;
    } catch (e) {}
    var rec = sem.buildRecord(baseDesc('paste'));
    rec.target = targetDesc(el);
    rec.valueLen = len;
    push(rec);
  }, true);

  document.addEventListener('keydown', function (ev) {
    if (ev.isTrusted === false) return;
    // F5: 跳过纯修饰键（Ctrl/Shift/Alt/Meta 自身的 keydown）
    if (ev.key === 'Control' || ev.key === 'Shift' || ev.key === 'Alt' || ev.key === 'Meta') return;
    var el = ev.target;
    var tag = el && el.tagName ? el.tagName.toLowerCase() : '';
    var interactive = el && (el.closest && !!el.closest('input,textarea,select,[contenteditable]'));
    var isCtrl = ev.ctrlKey || ev.metaKey;
    if (ev.key === 'Escape') {
      var rec = sem.buildRecord(baseDesc('key')); rec.key = 'Escape'; push(rec);
      return;
    }
    if (isCtrl) {
      var rec = sem.buildRecord(baseDesc('key'));
      rec.key = (ev.ctrlKey ? 'Ctrl+' : 'Meta+') + (ev.key && ev.key.length === 1 ? ev.key.toUpperCase() : ev.key);
      push(rec);
      return;
    }
    if (ev.key === 'Enter') {
      if (!interactive) { // 在非输入控件上回车（激活按钮 → 会有 click；避免与 click 重复，仅当无按钮语义时记）
        var ctl = el && el.closest ? el.closest(INTERACTIVE) : null;
        if (!ctl) { var r2 = sem.buildRecord(baseDesc('key')); r2.key = 'Enter'; push(r2); }
      }
      // 输入框内 Enter：表单会触发 submit（另有记录），textarea 会进 input 缓冲 → 不重复记录
      return;
    }
  }, true);

  // --- SPA 路由（pushState/replaceState/popstate） ---
  function routeDesc() { var r = sem.buildRecord(baseDesc('route')); r.tgt = { url: location.href }; return r; }
  var _h = history;
  ['pushState', 'replaceState'].forEach(function (m) {
    var orig = _h[m];
    _h[m] = function () {
      var ret = orig.apply(this, arguments);
      push(routeDesc());
      return ret;
    };
  });
  window.addEventListener('popstate', function () { push(routeDesc()); });

  // --- 卸载前兜底（输入缓冲 + 未发队列） ---
  window.addEventListener('pagehide', function () {
    Object.keys(inputBuf).forEach(function (k) { commitInput(k, true); });
    sendNow();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') sendNow();
  });

  console.log('[ac-glue] installed @ ' + location.href + (top ? '' : ' (frame)'));
})();
`;
  return semanticSrc + '\n;\n' + glue;
}

// ---------------------------------------------------------------- 自检模式
async function runSelfTest(context, page) {
  const { pathToFileURL } = require('url');
  const fileUrl = pathToFileURL(path.join(OUT_DIR, 'selftest.html')).href;
  console.log('[selftest] goto ' + fileUrl);
  await page.goto(fileUrl);
  await page.waitForLoadState('domcontentloaded');

  const drive = async (name, fn) => { await fn(); console.log('[selftest] 驱动: ' + name); };

  await drive('点菜单 订单管理', () => page.click('#m-order'));
  await drive('关键字输入 hello', async () => { await page.fill('#kw', 'hello'); await page.click('#pg-next'); });
  await drive('下拉选择 待处理(键盘操作,trusted)', async () => {
    await page.focus('select[name=status]');
    await page.keyboard.press('ArrowDown'); // 全部(0) -> 待处理(1)
    await page.keyboard.press('Enter');
  });
  await drive('勾选 仅看紧急', () => page.click('input[name=urgent]'));
  await drive('表格行按钮 查看', () => page.click('.act-view'));
  await drive('翻页 下一页', () => page.click('#pg-next'));
  await drive('展开 details', () => page.click('#detail summary'));
  await drive('弹窗 打开/关闭', async () => { await page.click('#open-dlg'); await page.click('#dlg-close'); });
  await drive('提交查询表单', () => page.click('#query-form button[type=submit]'));

  const frame = page.frames().find((f) => f !== page.mainFrame());
  if (frame) {
    await drive('iframe 内按钮', () => frame.click('#f-inner'));
  } else {
    console.log('[selftest] ⚠ 未发现 iframe frame');
  }

  // SPA 路由（pushState；file:// 下只能改 hash，真实站点为完整路径）
  await drive('pushState 路由', () => page.evaluate(() => history.pushState({}, '', '#/spa/page2')));

  await page.waitForTimeout(1500); // 等 batch 刷新

  const tally = {};
  const lines = fs.readFileSync(EVENTS_FILE, 'utf8').trim().split('\n').filter(Boolean);
  let frameHit = 0, sample = '';
  for (const l of lines) {
    const r = JSON.parse(l);
    tally[r.kind] = (tally[r.kind] || 0) + 1;
    if (r.frameDepth === 1) { frameHit++; if (!sample) sample = l; }
  }
  console.log('\n[selftest] 事件统计(kind → 条数):');
  Object.keys(tally).sort().forEach((k) => console.log('   ' + k + ' → ' + tally[k]));
  console.log('[selftest] iframe 事件数: ' + frameHit);
  if (sample) console.log('[selftest] iframe 样例: ' + sample);
  const need = ['click', 'input', 'change', 'submit', 'nav', 'route', 'focus'];
  const miss = need.filter((k) => !tally[k]);
  const ok = miss.length === 0 && frameHit > 0 && tally.click >= 8;
  console.log('\n[selftest] 结果: ' + (ok ? '✅ PASS（捕获管线完整）' : '❌ FAIL 缺失=' + (miss.join(',') || 'iframe/click不足') ));
  await context.close();
  process.exit(ok ? 0 : 1);
}

// ---------------------------------------------------------------- main
if (require.main === module) {
(async () => {
  const server = await startCollector();
  const port = server.address().port;
  const collectorUrl = `http://127.0.0.1:${port}/ac`;
  console.log('==============================================================');
  console.log('工单01 原型 · 人工操作捕获（注入式 DOM 监听 → 语义化事件流）');
  console.log('  事件文件 : ' + EVENTS_FILE);
  console.log('  collector : ' + collectorUrl);
  console.log('  操作说明 : 浏览器窗口即将打开。请在里面像平时一样浏览业务站点：');
  console.log('              点菜单/按钮、翻表格页、开关弹窗、填表单、切 Tab、开新标签……');
  console.log('              全部操作都会被转成语义事件并实时打印在下方。');
  console.log('  结束     : 完成后回到这里按 Ctrl+C（或直接关掉本终端窗口）。');
  console.log('==============================================================');

  const glueSrc = buildGlue(collectorUrl);

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'msedge',          // 本机 Edge，免下载 Chromium
    headless: false,            // headful：真实用户操作
    viewport: null,             // 真实窗口
    args: ['--start-maximized', '--disable-blink-features=AutomationControlled']
  });

  // 注入：对 context 内所有 page（含新开标签/窗口）及全部 iframe 生效
  await context.addInitScript(glueSrc);
  console.log('[ok] 注入脚本已就绪，等待操作……\n');

  // Node 侧事件：页面打开/关闭/整页导航（与注入侧共用 record 结构）
  function wirePage(page) {
    appendRecord({ kind: 'page-open', ts: Date.now(), page: { url: page.url() || '(new)', title: '' } });
    page.on('framenavigated', (frame) => {
      if (frame !== page.mainFrame()) return;
      appendRecord({ kind: 'nav', ts: Date.now(), page: { url: frame.url(), title: '' } });
    });
    page.on('close', () => {
      appendRecord({ kind: 'page-close', ts: Date.now(), page: { url: '(closed)', title: '' } });
    });
  }
  context.on('page', wirePage);
  context.pages().forEach(wirePage);

  if (SELF_TEST) {
    const p0 = context.pages()[0] || (await context.newPage());
    await runSelfTest(context, p0);
    return; // runSelfTest 内部 process.exit
  }

  if (START_URL) {
    const pages0 = context.pages();
    await (pages0[0] || (await context.newPage())).goto(START_URL);
  }

  // 前台等待，Ctrl+C 结束
  await new Promise((resolve) => {
    const stop = async () => {
      console.log(`\n共捕获 ${count} 条事件 → ${EVENTS_FILE}`);
      try { await context.close(); } catch (e) {}
      server.close();
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  });
})().catch((err) => {
  console.error('\n[prototype 出错]', err);
  process.exit(1);
});
} // /require.main

// 供无头探测脚本（probe-input-commit.js）复用注入脚本构建
module.exports = { buildGlue };
