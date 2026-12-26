/**
 * fixture/server.js — 本地最小靶场 + 采集实验台（工单01 靶场；票 03 扩展，**测试脚手架**）
 *
 * 定位：为「一次端到端采集」提供 登录 + 业务页 + 查询 的最小形态；票 03 追加**采集实验台**与
 * 若干形态页，让 12 类操作事件在真实页面上都能被真实驱动出来（供端到端 run 与真实浏览器断言使用）。
 * 纯 Node http 实现，零外部依赖。
 *
 * 本文件是**被测对象 / 测试脚手架**，不是框架代码——其中的选择器只服务于 demo 驱动与人工/自动验证，
 * 框架（src/）不得引用、不得针对它硬编码任何选择器 / URL / DOM 结构 / 登录页形态假设。
 *
 * 页面清单：
 *   /login          登录页（表单 submit → fetch /api/login → 回跳主站）
 *   / /query /about 业务壳（SPA 菜单 + 查询表单 + 结果表格）
 *   /lab            采集实验台：匿名图标按钮 / 右键区 / 下拉 / 勾选 / 匿名输入控件 / 粘贴目标 /
 *                   可聚焦控件 / 弹窗按钮 / 原生表单 submit（全 12 类操作的驱动面）
 *   /net-lab        网络实验台：四类白名单资源 + WS + SSE + 大 body（票 04）
 *   /snap-lab       快照实验台：四触发 / 语义开合 / 去重限流 / 手动保存（票 05）
 *   /struct-form    结构序列化形态页：查询表单型（票 06）
 *   /struct-table   结构序列化形态页：表格列表型 + FLATTEN 容器 + display:none 剪枝 + 深嵌套（票 06）
 *   /struct-frame   结构序列化形态页：同源/跨域 iframe + canvas + svg（票 06）
 *   /struct-text    结构序列化形态页：超长单文本块（票 06）
 *   /dl-lab         下载实验台：CD 附件（csv/json/xml/二进制/含身份标识文件名）/ ?token= 鉴权 URL /
 *                   表单提交导出 / 页内 Blob / 52MB 大文件 / 慢速大文件 / 沙箱 iframe 浏览器拦截（票 10）
 *   /inner-same     同源 iframe 内容页
 *   /frame-lab      含 iframe 的页面（1 个同源 + 1 个**跨域**，跨域内容由副服务器端口提供）
 *   /csp-lab        CSP 严格页（default-src 'none'；script-src/style-src 全禁）
 *   /host-css       宿主样式泄漏页（button{color/background:…!important} + 全局 color 覆盖）
 *   副服务器 /inner 跨域 iframe 内容页（第二个端口 = 跨域）
 *
 * 业务假值全部为 DEMO_ 前缀，无真实凭证；即便被采集也只是占位样本。
 *
 * 用法：node fixture/server.js   → 打印主站 URL 与登录页 URL（供 `npm run fixture` 单独启动）
 *      或由编排进程 require 本模块调用 startFixture() 拉起（demo 路径）。
 */
'use strict';
const http = require('http');
const crypto = require('crypto');

const DEMO = {
  username: 'demo_user',
  password: 'Demo@Passw0rd#2026',
  jwt: 'DEMO_JWT_9f8e7d6c5b4a3f21',
  // 下载实验台（票 10）：URL 鉴权参数样本（capture-time 阻断对象，假值，无真实凭证）
  dlToken: 'DEMO_DL_TOKEN_9f8e7d6c5b4a3f21',
  dlSignature: 'DEMO_DL_SIG_ab12cd34',
  // 文件名身份标识样本（suggestedFilenameRedacted 掩码预览对象，假值）
  dlPhone: '13800001234',
  // 结构序列化形态页（票 06）：预置口令值，用于验证「结构树对密码类控件只落 <password> 占位符」（假值）
  assetPwd: 'DEMO_STRUCT_PWD_2026',
  // 秘密实验台（票 11）：capture-time 阻断对象样本（假值，无真实凭证）
  secretJwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJERU1PLTExMSJ9.cFJvYmVfQ2FwdHVyZU1hc3RlclNpZ25hdHVyZUZvcjExMjM0NQ',
  secretBigJson: 'DEMO_TOKEN_BIGJSON_6a6a',
};

/** CSV 小文本（可重复拼成不同体积；纯 DEMO_ 假值）。 */
function csvText(lines, seed) {
  const out = ['no,item,region'];
  for (let i = 0; i < lines; i++) {
    out.push('DEMO' + String(seed || 0).padStart(2, '0') + String(i + 1).padStart(5, '0') + ',DEMO_ITEM_' + (i + 1) + ',华东');
  }
  return out.join('\n') + '\n';
}

/** 以附件形式发送一段内容（`Content-Disposition: attachment`，即「服务端强制下载」）。 */
function attachment(res, filename, contentType, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': buf.length,
    'Content-Disposition': 'attachment; filename="' + filename + '"',
  });
  res.end(buf);
}

function orderRows(orderNo, customer) {
  const base = 1000 + (orderNo ? orderNo.length : 0);
  return [
    { no: 'DEMO20260910' + String(base + 1).padStart(4, '0'), customer: customer || '张三丰', amount: '125800.00', region: '华东' },
    { no: 'DEMO20260910' + String(base + 2).padStart(4, '0'), customer: '李思思', amount: '9800.50', region: '华北' },
    { no: 'DEMO20260910' + String(base + 3).padStart(4, '0'), customer: '王五', amount: '45200.00', region: '华南' },
  ];
}

function shellHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台</title>
  <style>
    *{box-sizing:border-box} body{font:14px system-ui,margin:0;background:#f2f4f8}
    .layout{display:flex;height:100vh}
    aside{width:200px;background:#1e2530;color:#cdd;padding:16px 0;flex-shrink:0}
    .brand{padding:0 16px 16px;color:#fff;border-bottom:1px solid #334}
    .menu-item{padding:12px 16px;cursor:pointer}
    .menu-item:hover{background:#2a3442;color:#fff}
    .menu-item.active{background:#2b6cff;color:#fff}
    aside a{display:block;padding:12px 16px;color:#9cf;text-decoration:none}
    main{flex:1;padding:24px}
    .panel{background:#fff;border-radius:8px;padding:18px;box-shadow:0 1px 6px rgba(0,0,0,.05)}
    label{display:block;font-size:12px;color:#667;margin:12px 0 4px}
    input{padding:8px;border:1px solid #ccd;border-radius:6px;font-size:13px;width:240px}
    button{padding:8px 14px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer}
    table{width:100%;border-collapse:collapse;margin-top:12px}
    th,td{border:1px solid #e6e9f0;padding:9px;text-align:left;font-size:13px}
    th{background:#f6f8fb}
  </style></head><body>
  <div class="layout">
    <aside>
      <div class="brand">DEMO 业务平台</div>
      <div class="menu-item active" data-route="/">首页看板</div>
      <div class="menu-item" data-route="/query">业务查询</div>
      <div class="menu-item" data-route="/about">关于</div>
      <a id="nav-lab" href="/lab">采集实验台</a>
    </aside>
    <main id="content"></main>
  </div>
  <script>
    function render() {
      var p = location.pathname;
      var c = document.getElementById('content');
      document.querySelectorAll('.menu-item').forEach(function(el){
        el.classList.toggle('active', el.getAttribute('data-route') === p);
      });
      if (p === '/query') {
        c.innerHTML = '<div class="panel"><h2>业务查询</h2>' +
          '<label for="q-order">订单号</label><input id="q-order" placeholder="如 DEMO2026...">' +
          '<label for="q-customer">客户名</label><input id="q-customer" placeholder="如 张三丰">' +
          '<div style="margin-top:14px"><button id="btn-query">查 询</button></div>' +
          '<div id="result"></div></div>';
        document.getElementById('btn-query').addEventListener('click', function(){
          var order = document.getElementById('q-order').value;
          var customer = document.getElementById('q-customer').value;
          fetch('/api/query', {method:'POST', headers:{'Content-Type':'application/json'},
            body: JSON.stringify({order:order, customer:customer})})
            .then(function(r){return r.json();}).then(function(j){
              var rows = j.rows || [];
              var html = '<table><tr><th>订单号</th><th>客户</th><th>金额</th><th>区域</th></tr>' +
                rows.map(function(r){return '<tr><td>'+r.no+'</td><td>'+r.customer+'</td><td>'+r.amount+'</td><td>'+r.region+'</td></tr>';}).join('') +
                '</table>';
              document.getElementById('result').innerHTML = html;
            });
        });
      } else if (p === '/about') {
        c.innerHTML = '<div class="panel"><h2>关于</h2><p>这是一个用于采集框架端到端验证的最小靶场。</p></div>';
      } else {
        c.innerHTML = '<div class="panel"><h2>首页看板</h2><p>欢迎使用 DEMO 业务平台。点左侧「业务查询」发起一次查询。</p></div>';
      }
    }
    document.querySelectorAll('.menu-item').forEach(function(el){
      el.addEventListener('click', function(){
        var route = el.getAttribute('data-route');
        history.pushState({}, '', route); render();
      });
    });
    window.addEventListener('popstate', render);
    render();
  </script></body></html>`;
}

function loginHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 登录</title>
  <style>body{font:14px system-ui;background:#f2f4f8;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}
  .card{background:#fff;padding:32px;border-radius:10px;box-shadow:0 4px 20px rgba(0,0,0,.08);width:320px}
  h1{font-size:18px;margin:0 0 20px;color:#223}
  label{display:block;font-size:12px;color:#667;margin:12px 0 4px}
  input{width:100%;box-sizing:border-box;padding:9px;border:1px solid #ccd;border-radius:6px;font-size:14px}
  button{width:100%;margin-top:20px;padding:10px;background:#2b6cff;color:#fff;border:0;border-radius:6px;font-size:14px;cursor:pointer}
  .err{color:#c00;font-size:12px;margin-top:10px;min-height:14px}</style></head><body>
  <div class="card"><h1>DEMO 业务平台登录</h1>
    <form id="login-form">
      <label for="username">用户名</label>
      <input id="username" name="username" type="text" autocomplete="username" placeholder="请输入用户名">
      <label for="password">密码</label>
      <input id="password" name="password" type="password" autocomplete="current-password" placeholder="请输入密码">
      <button id="btn-login" type="submit">登 录</button>
      <div class="err" id="err"></div>
    </form></div>
  <script>
    document.getElementById('login-form').addEventListener('submit', async function(ev){
      ev.preventDefault();
      var u = document.getElementById('username').value;
      var p = document.getElementById('password').value;
      var r = await fetch('/api/login', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username:u, password:p})});
      var j = await r.json();
      if (j.ok) { localStorage.setItem('access_token', j.token); localStorage.setItem('login_user', j.user); location.href = '/'; }
      else { document.getElementById('err').textContent = '登录失败：用户名或密码错误'; }
    });
  </script></body></html>`;
}

/** 采集实验台：12 类操作的真实驱动面（票 03 扩展）。 */function labHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 采集实验台</title>
  <style>
    body{font:14px system-ui;background:#f2f4f8;margin:0;padding:24px}
    .panel{background:#fff;border-radius:8px;padding:18px;max-width:760px}
    label{display:block;font-size:12px;color:#667;margin:12px 0 4px}
    label.inline{display:inline-block;margin:12px 0}
    input,select,textarea{padding:8px;border:1px solid #ccd;border-radius:6px;font-size:13px}
    textarea{width:340px;height:60px;display:block}
    button{padding:8px 14px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer}
    .ctx-zone{margin-top:16px;padding:18px;border:1px dashed #99a;border-radius:8px;background:#fafbff}
    .icon-btn{width:34px;height:34px;border-radius:50%;background:#2b6cff;display:inline-block;margin-top:12px}
    .key-zone{margin-top:14px;padding:10px;border:1px solid #ccd;border-radius:6px;display:inline-block}
  </style></head><body>
  <div class="panel">
    <h2>采集实验台</h2>
    <p><a id="lab-back" href="/">返回首页</a></p>
    <form id="lab-form" action="/about" method="post">
      <label for="lab-keyword">关键字</label>
      <input id="lab-keyword" name="keyword" placeholder="如 DEMO2026">
      <label for="lab-pwd">口令</label>
      <input id="lab-pwd" name="pwd" type="password" placeholder="请输入口令">
      <label for="lab-status">状态</label>
      <select id="lab-status" name="status">
        <option value="all">全部</option>
        <option value="todo">待处理</option>
        <option value="done">已完成</option>
      </select>
      <label class="inline"><input id="lab-urgent" name="urgent" type="checkbox"> 仅看紧急</label>
      <textarea id="anonymousCode" class="editor"></textarea>
      <div style="margin-top:14px"><button id="lab-submit" type="submit">提交表单</button></div>
    </form>
    <div class="ctx-zone" id="lab-ctx">在此处右键（区域操作）</div>
    <div id="lab-icon" class="icon-btn" role="button" aria-label=""></div>
    <div style="margin-top:14px">
      <input id="lab-paste" placeholder="粘贴目标">
      <input id="lab-focus-field" placeholder="聚焦我">
    </div>
    <div style="margin-top:14px"><button id="lab-popup" type="button">打开弹窗</button></div>
    <div class="key-zone" id="lab-key-zone" tabindex="0">键盘操作区（Escape / 组合键）</div>
  </div>
  <script>
    document.getElementById('lab-popup').addEventListener('click', function () {
      window.open('/about', 'ac-lab-popup', 'width=420,height=320');
    });
  </script></body></html>`;
}

/** 同源 / 跨域 iframe 内容页。 */
function innerHtml(id, title) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
  <style>body{font:13px system-ui;margin:0;padding:12px;background:#fff}
  button{padding:6px 10px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer}</style>
  </head><body>
  <p>${title}</p>
  <button id="${id}">iframe 内按钮</button>
  </body></html>`;
}

/** 含 iframe 的框架页（同源 1 + 跨域 1）。 */
function frameLabHtml(partnerBase) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 框架页</title>
  <style>body{font:14px system-ui;margin:0;padding:20px}
  iframe{width:340px;height:130px;border:1px solid #ccd;border-radius:6px;display:block;margin-top:12px}
  button{padding:8px 14px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer}</style>
  </head><body>
  <h2>框架页（同源 + 跨域 iframe）</h2>
  <button id="top-btn">主框架按钮</button>
  <iframe id="same-frame" src="/inner-same"></iframe>
  <iframe id="cross-frame" src="${partnerBase}/inner"></iframe>
  </body></html>`;
}

/** CSP 严格页：script-src/style-src 全禁（验证注入与视觉层兜底）。 */
function cspLabHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · CSP 严格页</title>
  <style>body{font:14px system-ui;margin:0;padding:20px}</style>
  </head><body>
  <h2>CSP 严格页</h2>
  <button id="csp-btn">CSP 页按钮</button>
  <p><a id="csp-back" href="/about">返回关于页</a></p>
  </body></html>`;
}

/** 宿主样式泄漏页：button 与全局 color 被 !important 覆盖（验证注入 UI 不被宿主规则打败）。 */
function hostCssHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 宿主样式泄漏页</title>
  <style>
    html,body{color:#f4f7ff !important;background:#f4f7ff !important;font:14px system-ui;margin:0;padding:20px}
    button{color:#f4f7ff !important;background:#f4f7ff !important;border:0;padding:8px 14px;border-radius:6px}
    *{font-family:serif !important}
  </style></head><body>
  <h2>宿主样式泄漏页</h2>
  <button id="leak-btn">宿主按钮（白字白底）</button>
  </body></html>`;
}

/**
 * 网络采集实验台（票 04 扩展）：4 类白名单资源 + WS + SSE + 大 body 的真实驱动面。
 * 选择器只服务于 demo 驱动与自动断言（脚手架许可）；框架（src/）不得引用。
 */
function netLabHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 网络实验台</title>
  <style>
    body{font:14px system-ui;background:#f2f4f8;margin:0;padding:24px}
    .panel{background:#fff;border-radius:8px;padding:18px;max-width:820px}
    button{padding:8px 14px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer;margin:4px 6px 4px 0}
    #net-log{margin-top:12px;padding:10px;background:#f7f9fc;border:1px solid #e2e8f2;border-radius:6px;
      font:12px/1.6 ui-monospace,monospace;max-height:200px;overflow:auto;white-space:pre-wrap}
  </style></head><body>
  <div class="panel">
    <h2>网络采集实验台</h2>
    <p><a id="net-about-link" href="/net-about">关于（跨文档导航 → document 型）</a></p>
    <div>
      <button id="net-echo">fetch 接口</button>
      <button id="net-xhr">XHR 接口</button>
      <button id="net-post">POST 请求体</button>
      <button id="net-big1">大 body 1KB</button>
      <button id="net-big3">大 body 3KB</button>
      <button id="net-big8">大 body 8KB</button>
    </div>
    <div>
      <button id="net-sse">SSE 连接</button>
      <button id="net-ws">WS 连接</button>
      <button id="net-ws-send">WS 发送</button>
      <button id="net-ws-close">WS 关闭</button>
    </div>
    <div id="net-log">（事件日志）</div>
  </div>
  <script>
    var logEl = document.getElementById('net-log');
    function log(m) { logEl.textContent += m + '\\n'; }
    document.getElementById('net-echo').addEventListener('click', function () {
      fetch('/api/net-echo').then(function (r) { return r.json(); }).then(function (j) { log('fetch ok ' + JSON.stringify(j)); });
    });
    document.getElementById('net-xhr').addEventListener('click', function () {
      var x = new XMLHttpRequest();
      x.open('GET', '/api/net-echo');
      x.onload = function () { log('xhr ok ' + x.responseText); };
      x.send();
    });
    document.getElementById('net-post').addEventListener('click', function () {
      fetch('/api/net-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyword: 'DEMO2026', customer: '张三丰' }),
      }).then(function (r) { return r.json(); }).then(function (j) { log('post ok ' + JSON.stringify(j)); });
    });
    function big(id, kb) {
      document.getElementById(id).addEventListener('click', function () {
        fetch('/net-big?kb=' + kb).then(function (r) { return r.text(); }).then(function (t) { log('big ' + kb + 'KB len=' + t.length); });
      });
    }
    big('net-big1', 1); big('net-big3', 3); big('net-big8', 8);
    var es = null;
    document.getElementById('net-sse').addEventListener('click', function () {
      if (es) return;
      es = new EventSource('/sse');
      es.addEventListener('demo-push', function (e) { log('sse ' + e.lastEventId + ' ' + e.data); });
    });
    var ws = null;
    document.getElementById('net-ws').addEventListener('click', function () {
      if (ws) return;
      ws = new WebSocket('ws://' + location.host + '/ws');
      ws.onopen = function () { log('ws open'); ws.send('DEMO_WS_CLIENT_HELLO'); };
      ws.onmessage = function (e) { log('ws recv ' + e.data); };
      ws.onclose = function (e) { log('ws close ' + e.code); };
    });
    document.getElementById('net-ws-send').addEventListener('click', function () {
      if (ws && ws.readyState === 1) { ws.send('DEMO_WS_CLIENT_PING'); log('ws sent'); }
    });
    document.getElementById('net-ws-close').addEventListener('click', function () {
      if (ws) { ws.close(1000, 'demo-done'); }
    });
  </script></body></html>`;
}

/** 跨文档导航落点（document 型请求；不含任何业务含义）。 */
function netAboutHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 网络实验台关于</title>
  </head><body><h2>网络实验台 · 关于</h2>
  <p><a id="net-back" href="/net-lab">返回网络实验台</a></p>
  </body></html>`;
}

/**
 * 快照实验台（票 05 扩展；**测试脚手架**）：四触发机制 + 通用语义开合 + 去重/限流/旁路 的真实驱动面。
 *
 * 页面约定（只为本测试服务，框架不得引用）：
 *   - 顶部横幅底色 `rgb(7,190,120)`（**只属于本页**）→ 供截图内容一致性像素判据；
 *   - `#grow`        追加一行 → 结构变化（childList）→ dom-change 候选
 *   - `#toggle-attr` 改 `data-rev` 属性 → **DOM 变了、结构没变**（属性不进结构指纹）→ 去重判据的真样本
 *   - `#spa-query` / `#spa-path` / `#spa-hash` / `#spa-same`：pushState 四种形态
 *   - `#open-dialog` / `#close-dialog`：原生 `<dialog>` 模态（dialog-open/close）
 *   - `#menu-btn`：`role="menu"` 的 aria-hidden 开合（menu-open/close）
 *   - `#exp-btn`：aria-expanded 开合（expand-open/close）
 *   - `#tab-a/#tab-b`：role=tab 的 aria-selected 切换（tab-switch）
 *   - `#dd`：原生 select（dropdown-change，由驱动用键盘改值）
 *   - `#editor`：contenteditable + role=textbox（edit-enter/exit）
 *   - `#noop-form`：本页内 preventDefault 的提交（submit-before 的确定性驱动面，不导航）
 */
function snapLabHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 快照实验台</title>
  <style>
    body{font:14px system-ui;background:#f5f7fb;margin:0;padding:0 18px 40px}
    #banner{height:90px;background:rgb(7,190,120);color:#fff;font:600 20px system-ui;
      display:flex;align-items:center;padding-left:16px;margin:0 -18px 12px}
    .panel{background:#fff;border-radius:8px;padding:16px;max-width:920px}
    button{padding:7px 12px;margin:4px 6px 4px 0;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer}
    [role="tab"]{padding:6px 12px;border:1px solid #ccd;background:#fff;margin-right:6px;border-radius:6px 6px 0 0;cursor:pointer}
    [role="tab"][aria-selected="true"]{background:#2b6cff;color:#fff}
    .row{padding:6px 10px;margin-top:6px;background:#eef3ff;border-radius:4px}
    #menu{border:1px solid #ccd;border-radius:6px;padding:8px;margin-top:8px;background:#fafbff}
    #exp-panel{display:none;margin-top:8px;padding:10px;background:#eef7ee;border:1px solid #cde;border-radius:6px}
    #editor{min-height:56px;border:1px solid #ccd;border-radius:6px;padding:8px;background:#fff;margin-top:10px}
    dialog{border:0;border-radius:10px;padding:20px;box-shadow:0 8px 30px rgba(0,0,0,.25)}
  </style></head><body data-ready="0">
  <div id="banner">快照实验台 · 内容一致性标记色 rgb(7,190,120)</div>
  <div class="panel">
    <h2>快照实验台</h2>
    <div id="host">
      <button id="grow-big" type="button">新增一大块（显著结构变化）</button>
      <button id="grow" type="button">新增一行（结构变化）</button>
      <button id="toggle-attr" type="button">改属性（结构不变）</button>
      <button id="spa-query" type="button">换 query</button>
      <button id="spa-path" type="button">换 path</button>
      <button id="spa-hash" type="button">换 hash</button>
      <button id="spa-same" type="button">同 URL</button>
      <button id="open-dialog" type="button">打开弹窗</button>
      <button id="menu-btn" type="button">切换菜单</button>
      <button id="exp-btn" type="button" aria-expanded="false">切换折叠面板</button>
    </div>
    <div id="rows"></div>
    <div id="menu" role="menu" aria-hidden="true"><div role="menuitem">菜单项一</div><div role="menuitem">菜单项二</div></div>
    <div id="exp-panel">折叠面板内容（expand-open）</div>
    <div role="tablist" style="margin-top:10px">
      <button role="tab" id="tab-a" aria-selected="true" type="button">标签一</button>
      <button role="tab" id="tab-b" aria-selected="false" type="button">标签二</button>
    </div>
    <label for="dd" style="display:block;margin-top:10px">下拉（dropdown-change）</label>
    <select id="dd"><option value="a">甲</option><option value="b">乙</option><option value="c">丙</option></select>
    <div id="editor" contenteditable="true" role="textbox" aria-label="富文本编辑区">在此编辑（edit-enter / edit-exit）</div>
    <form id="noop-form" style="margin-top:10px">
      <input id="noop-field" name="kw" placeholder="提交前留一屏">
      <button id="noop-submit" type="submit">提交（本页内拦截）</button>
    </form>
  </div>
  <dialog id="dlg"><p>这是一个模态弹窗（dialog-open）。</p><button id="close-dialog" type="button">关闭弹窗</button></dialog>
  <script>
    var rowN = 0, rev = 0;
    document.getElementById('grow').addEventListener('click', function () {
      rowN++;
      var d = document.createElement('div');
      d.className = 'row';
      d.textContent = '结果行 ' + rowN;
      document.getElementById('rows').appendChild(d);
    });
    document.getElementById('grow-big').addEventListener('click', function () {
      // 显著结构变化（一块 8 个节点）：用于产出「结构相似度低于 SIM_THRESHOLD 因而被保留」的 generic 快照
      var wrap = document.createElement('div');
      wrap.className = 'block';
      var i;
      for (i = 0; i < 7; i++) {
        var s = document.createElement('div');
        s.className = 'item';
        s.textContent = '块内行 ' + (i + 1);
        wrap.appendChild(s);
      }
      document.getElementById('rows').appendChild(wrap);
    });
    document.getElementById('toggle-attr').addEventListener('click', function () {
      rev++;
      document.getElementById('host').setAttribute('data-rev', String(rev));
    });
    document.getElementById('spa-query').addEventListener('click', function () {
      history.pushState({}, '', '/snap-lab?tab=2');
    });
    document.getElementById('spa-path').addEventListener('click', function () {
      history.pushState({}, '', '/snap-lab/detail');
    });
    document.getElementById('spa-hash').addEventListener('click', function () {
      // 只改 hash（path/query 不变）→ 路由分类应为 hash（不触发快照）；用 pushState 保证确定性
      history.pushState({}, '', location.pathname + location.search + '#s1');
    });
    document.getElementById('spa-same').addEventListener('click', function () {
      history.pushState({}, '', location.href);
    });
    document.getElementById('open-dialog').addEventListener('click', function () {
      document.getElementById('dlg').showModal();
    });
    document.getElementById('close-dialog').addEventListener('click', function () {
      document.getElementById('dlg').close();
    });
    document.getElementById('menu-btn').addEventListener('click', function () {
      var m = document.getElementById('menu');
      var open = m.getAttribute('aria-hidden') === 'false';
      m.setAttribute('aria-hidden', open ? 'true' : 'false');
    });
    document.getElementById('exp-btn').addEventListener('click', function () {
      var p = document.getElementById('exp-panel');
      var open = document.getElementById('exp-btn').getAttribute('aria-expanded') === 'true';
      document.getElementById('exp-btn').setAttribute('aria-expanded', open ? 'false' : 'true');
      p.style.display = open ? 'none' : 'block';
    });
    document.getElementById('tab-a').addEventListener('click', function () {
      document.getElementById('tab-a').setAttribute('aria-selected', 'true');
      document.getElementById('tab-b').setAttribute('aria-selected', 'false');
    });
    document.getElementById('tab-b').addEventListener('click', function () {
      document.getElementById('tab-b').setAttribute('aria-selected', 'true');
      document.getElementById('tab-a').setAttribute('aria-selected', 'false');
    });
    document.getElementById('noop-form').addEventListener('submit', function (e) { e.preventDefault(); });
    document.body.setAttribute('data-ready', '1');
  </script></body></html>`;
}

/**
 * 下载实验台（票 10 扩展；**测试脚手架**）：四类下载来源 + 三档大小 + 失败/异常的真实驱动面。
 *
 * 页面约定（只为本测试服务，框架不得引用任何选择器 / URL / 形态假设）：
 *   - `#dl-csv` / `#dl-json` / `#dl-xml`  → `Content-Disposition: attachment` 的小文本（白名单完整落盘）
 *   - `#dl-bin`                           → `Content-Disposition: attachment` 的二进制（默认校验和+嗅探）
 *   - `#dl-name`                          → 文件名含手机号（`suggestedFilenameRedacted` 掩码预览对象）
 *   - `#dl-token`                         → URL 带 `?token=`/`?signature=`（capture-time 鉴权参数阻断对象）
 *   - `#dl-form-btn`（POST 提交）          → 表单提交触发的附件下载
 *   - `#dl-blob`                          → 页内 Blob + `<a download>`（无网络请求 → requestSeq=null）
 *   - `#dl-slow`                          → 慢速大文件（取消 / 会话结束中断的真实样本）
 *   - `#dl-big`                           → 52MB 大文件（≥50MB 采样截断兜底的真实样本）
 * 业务假值全部为 DEMO_ 前缀，无真实凭证。
 */
function dlLabHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 下载实验台</title>
  <style>
    body{font:14px system-ui;background:#f2f4f8;margin:0;padding:24px}
    .panel{background:#fff;border-radius:8px;padding:18px;max-width:820px}
    a,button{padding:7px 12px;margin:4px 8px 4px 0;background:#2b6cff;color:#fff;border:0;border-radius:6px;
      cursor:pointer;text-decoration:none;display:inline-block}
    #dl-log{margin-top:12px;padding:10px;background:#f7f9fc;border:1px solid #e2e8f2;border-radius:6px;
      font:12px/1.6 ui-monospace,monospace;max-height:160px;overflow:auto;white-space:pre-wrap}
  </style></head><body>
  <div class="panel">
    <h2>下载实验台</h2>
    <div>
      <a id="dl-csv" href="/dl/csv">CSV 附件</a>
      <a id="dl-json" href="/dl/json">JSON 附件</a>
      <a id="dl-xml" href="/dl/xml">XML 附件</a>
      <a id="dl-bin" href="/dl/bin">二进制附件</a>
      <a id="dl-name" href="/dl/name">文件名含身份标识</a>
    </div>
    <div>
      <a id="dl-token" href="/dl/token?token=DEMO_DL_TOKEN_9f8e7d6c5b4a3f21&signature=DEMO_DL_SIG_ab12cd34">带鉴权参数下载</a>
      <form id="dl-form" action="/dl/form" method="post" style="display:inline">
        <input type="hidden" name="exportType" value="DEMO_ORDERS">
        <button id="dl-form-btn" type="submit">表单导出</button>
      </form>
      <button id="dl-blob" type="button">页面内 Blob 下载</button>
    </div>
    <div>
      <a id="dl-slow" href="/dl/big?mb=8&amp;slow=1">慢速大文件（可取消/中断）</a>
      <a id="dl-big" href="/dl/big?mb=52">52MB 大文件（采样兜底）</a>
      <a id="dl-abort" href="/dl/abort">中途断开的下载（浏览器侧失败）</a>
      <button id="dl-blocked" type="button">沙箱 iframe 内下载（浏览器拦截）</button>
    </div>
    <div id="dl-blocked-host"></div>
    </div>
    <div id="dl-log">（事件日志）</div>
  </div>
  <script>
    var logEl = document.getElementById('dl-log');
    function log(m) { logEl.textContent += m + '\\n'; }
    document.getElementById('dl-blob').addEventListener('click', function () {
      // 页内构造 Blob 并以 <a download> 触发下载：**无网络请求**（requestSeq 应为 null）
      var csv = 'no,item\\n1,DEMO_BLOB_ROW_1\\n2,DEMO_BLOB_ROW_2\\n';
      var url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      var a = document.createElement('a');
      a.href = url;
      a.download = 'DEMO_blob_export.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      log('blob download triggered');
    });
    ['dl-csv','dl-json','dl-xml','dl-bin','dl-name','dl-token','dl-slow','dl-big','dl-abort'].forEach(function (id) {
      document.getElementById(id).addEventListener('click', function () { log('click ' + id); });
    });
    document.getElementById('dl-blocked').addEventListener('click', function () {
      // 沙箱 iframe（无 allow-downloads）导航到附件 URL：浏览器**拦截下载**，不产生 download 事件。
      var f = document.createElement('iframe');
      f.setAttribute('sandbox', 'allow-scripts allow-same-origin');
      f.src = '/dl/csv';
      document.getElementById('dl-blocked-host').appendChild(f);
      log('blocked-iframe navigated');
    });
  </script></body></html>`;
}

/** 三类长渲染形态页共用的「完成态标记色」= rgb(7,190,120)（与快照实验台同色，只作内容一致性判据）。 */
const RENDER_DONE_COLOR = 'rgb(7,190,120)';

function renderShell(title, bodyHtml, script) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
  <style>
    body{font:14px system-ui;margin:0;padding:0 16px 30px;background:#fff}
    #done{height:60px;background:${RENDER_DONE_COLOR};color:#fff;font:600 18px system-ui;
      display:flex;align-items:center;padding-left:14px;margin:0 -16px 12px;visibility:hidden}
    .skel{height:14px;background:rgb(120,124,132);border-radius:3px;margin:8px 0}
    .item{padding:6px 10px;margin-top:5px;background:#eef3ff;border-radius:4px}
  </style></head><body>
  <div id="done">渲染完成（RENDER-DONE）</div>
  ${bodyHtml}
  <script>${script}</script></body></html>`;
}

/**
 * 形态一：**骨架屏 + 重同步长任务**。
 * 解析完成后 DCL 同步阻塞 ~700ms（模拟重 SPA 首屏），随后骨架屏换真实内容并置 `RENDER-DONE`。
 * 关键：`#done` 色块只有渲染完成后才可见 → 若快照在渲染中途拍下，页面标题仍是 RENDER-RUNNING 且
 * 截图里没有标记色（判据见 tests/snapshot-trigger.test.ts）。
 */
function renderSkeletonHtml() {
  const script = `
    window.addEventListener('DOMContentLoaded', function () {
      // 阶段一：延迟 100ms 后一个 ~700ms 的同步长任务（模拟重 SPA 首屏计算把主线程钉住）
      setTimeout(function () {
        var t0 = Date.now();
        while (Date.now() - t0 < 700) { /* 长任务 */ }
        // 阶段二：骨架屏一次性换成真实内容
        var sk = document.getElementById('skel-wrap');
        if (sk) sk.parentNode.removeChild(sk);
        document.getElementById('done').style.visibility = 'visible';
        document.title = 'RENDER-DONE';
      }, 100);
    });
  `;
  const bodyHtml =
    '<div id="skel-wrap">' +
    '<div class="skel" style="width:60%"></div><div class="skel" style="width:90%"></div>' +
    '<div class="skel" style="width:75%"></div><div class="skel" style="width:40%"></div>' +
    '</div>' +
    '<h2>骨架屏形态页</h2><p>灰色骨架块在渲染完成后被真实内容替换。</p>';
  return renderShell('RENDER-RUNNING', bodyHtml, script);
}

/**
 * 形态二：**懒加载长列表**。每 250ms 追加一条（< QUIET_ANY_MS=300 → 静默窗口永远不满足），
 * 共 14 条 ≈3.5s，随后置 `RENDER-DONE`。
 */
function renderLonglistHtml() {
  const script = `
    var n = 0, MAX = 14;
    var box = document.getElementById('list');
    var timer = setInterval(function () {
      n++;
      var d = document.createElement('div');
      d.className = 'item';
      d.textContent = '懒加载条目 ' + n + ' / ' + MAX;
      box.appendChild(d);
      if (n >= MAX) {
        clearInterval(timer);
        document.getElementById('done').style.visibility = 'visible';
        document.title = 'RENDER-DONE';
      }
    }, 250);
  `;
  const bodyHtml = '<h2>懒加载长列表形态页</h2><div id="list"></div>';
  return renderShell('RENDER-RUNNING', bodyHtml, script);
}

/**
 * 形态三：**分块渲染**。每 500ms 渲染一块（每块 40 行），共 5 块 ≈2.5s，随后置 `RENDER-DONE`。
 */
function renderChunkedHtml() {
  const script = `
    var chunk = 0, CHUNKS = 5, PER = 40;
    var box = document.getElementById('blocks');
    var timer = setInterval(function () {
      chunk++;
      var wrap = document.createElement('div');
      var i;
      for (i = 0; i < PER; i++) {
        var d = document.createElement('div');
        d.className = 'item';
        d.textContent = '块 ' + chunk + ' · 行 ' + (i + 1);
        wrap.appendChild(d);
      }
      box.appendChild(wrap);
      if (chunk >= CHUNKS) {
        clearInterval(timer);
        document.getElementById('done').style.visibility = 'visible';
        document.title = 'RENDER-DONE';
      }
    }, 500);
  `;
  const bodyHtml = '<h2>分块渲染形态页</h2><div id="blocks"></div>';
  return renderShell('RENDER-RUNNING', bodyHtml, script);
}

/**
 * 超长页面靶场（票 07：长图 fullPage 分块补拍 / 视频分段）。
 *
 * 形态要点（刻意做成**低节点数 + 超高文档高度**）：
 *  - `#tall` 用固定高度撑起 ≥16384px 的文档（默认 20000px），但几乎不产生 DOM 节点——
 *    避免把结构序列化的节点预算（1200）撞满，使「长图分块」这件事本身成为被断言的对象；
 *  - `#long-grow` 每次把 `#tall` 加高 2000px（触发 dom-change 候选 → 新快照 → 可能的长图补拍）；
 *  - `#long-top` / `#long-tail` 供驱动等待与目视对读；
 *  - 页面不自行滚动、不自动改变尺寸，除用户点击外保持静态。
 *
 * 通用性说明：这是**被操作对象**（测试脚手架）。框架代码（src/）不引用本页任何选择器。
 */
function longLabHtml() {
  const script = `
    var btn = document.getElementById('long-grow');
    var tall = document.getElementById('tall');
    btn.addEventListener('click', function () {
      tall.style.height = (tall.offsetHeight + 2000) + 'px';
      document.getElementById('long-count').textContent = '当前高度 ' + tall.offsetHeight + 'px';
    });
  `;
  const bodyHtml =
    '<h2 id="long-top">超长页面（长图分块补拍靶场）</h2>' +
    '<div id="banner" style="height:40px;background:rgb(7,190,120)"></div>' +
    '<button id="long-grow">追加内容（+2000px）</button>' +
    '<div id="long-count">当前高度 20000px</div>' +
    '<div id="tall" style="height:20000px;background:linear-gradient(rgb(7,190,120),rgb(18,52,86))"></div>' +
    '<div id="long-tail">页尾标记</div>';
  return htmlShell('长图靶场', bodyHtml, script);
}

/** 极简 HTML 外壳（长图靶场专用；不复用 renderShell 的自动完成语义）。 */
function htmlShell(title, bodyHtml, script) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
  <style>body{font:14px system-ui;margin:0;padding:12px}</style></head><body>
  ${bodyHtml}
  <script>${script}</script>
  </body></html>`;
}

/**
 * 普通长页面靶场（票 07 修复：长图触发面「普通页面也补长图」的证据来源）。
 *
 * 形态要点：文档高约 2400px —— **> 视口高度（720）但 < 16384**：
 *  - 按修复后口径应**补一张整页长图**（`chunkCount=1`，单文件 `-full.jpg`，不分块）；
 *  - 按修复前口径（minPageHeightPx=16384）则**永不补拍** —— 正是本页要被断言的对象。
 * 低节点数，避免结构序列化预算干扰。
 */
function longNormalHtml() {
  const bodyHtml =
    '<h2 id="ln-top">普通长页面（高度 > 视口，< 16384px）</h2>' +
    '<div id="ln-banner" style="height:40px;background:rgb(7,190,120)"></div>' +
    '<div id="ln-tall" style="height:2400px;background:linear-gradient(rgb(7,190,120),rgb(18,52,86))"></div>' +
    '<div id="ln-tail">页尾标记</div>';
  return htmlShell('普通长页面', bodyHtml, '');
}

// ---------------------------------------------------------------- 复刻补采形态页（票 #65）
// 仅供 assets / DOM skeleton / raw DOM URL 脱敏的自动断言使用；框架（src/）不得引用。
function replicaLabHtml() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>DEMO 复刻补采实验台</title>
  <link rel="stylesheet" href="/replica-assets.css?hwUserToken=DEMO_ASSET_TOKEN_9f3">
  <style>
    body{font-size:14px;margin:0;background:#f2f4f8}
    .replica-card{background:#fff;border-radius:8px;padding:18px;margin:16px;box-shadow:0 2px 8px rgba(0,0,0,.08)}
    #replica-hero{height:80px;background-image:url('/replica-pixel.svg?token=DEMO_STYLE_TOKEN_7a1')}
  </style></head><body>
  <header id="rl-header" class="replica-card" role="banner">
    <h1>复刻补采实验台</h1>
    <p id="rl-text">SKELETON_TEXT_SENTINEL_DO_NOT_LEAK</p>
  </header>
  <main id="rl-main" class="replica-card" role="main">
    <div id="replica-hero" data-secret="SKELETON_DATA_SECRET_DO_NOT_LEAK"></div>
    <div id="rl-inline" style="display:flex;background-image:url('/replica-pixel.svg?token=DEMO_INLINE_TOKEN_3f7')"></div>
    <label for="rl-input">查询词</label>
    <input id="rl-input" name="q" value="SKELETON_INPUT_SECRET" placeholder="PLACEHOLDER_SENTINEL_DO_NOT_LEAK">
    <a id="rl-link" href="/inner-same?hwUserToken=DEMO_LINK_TOKEN_4c2">内嵌页链接</a>
    <button id="rl-button" type="button" data-demo-primary>查 询</button>
    <iframe id="rl-frame" src="/inner-same?hwUserToken=DEMO_FRAME_TOKEN_5d8" title="FRAME_TITLE_SENTINEL_DO_NOT_LEAK"></iframe>
  </main>
  <script src="/replica-asset.js?signature=DEMO_SCRIPT_TOKEN_2b6"></script>
  </body></html>`;
}

// ---------------------------------------------------------------- 结构序列化形态页（票 06）
// 四页分别覆盖 struct-v0.1 的不同形态与判据：查询表单型 / 表格列表型（含 FLATTEN 容器、display:none
// 剪枝、深嵌套、大表格大列表）/ iframe+canvas+svg 型 / 超长文本型。
// 选择器只服务于 demo 驱动与自动断言（脚手架许可）；框架（src/）不得引用。

/** 形态一：查询表单型页（区域 landmark + 表单控件 + 文本块）。 */
function structFormHtml() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>DEMO 客户中心 · 客户查询</title>
  <style>
    body{font:14px system-ui,margin:0;background:#f2f4f8}
    header{background:#1e2530;color:#fff;padding:14px 20px}
    nav{background:#2a3442;padding:8px 20px}
    nav a{color:#9cf;margin-right:18px;text-decoration:none}
    main{padding:20px}
    .panel{background:#fff;border-radius:8px;padding:18px;max-width:640px}
    label{display:block;font-size:12px;color:#667;margin:12px 0 4px}
    label.inline{display:inline-block;color:#334}
    input,select,textarea{padding:8px;border:1px solid #ccd;border-radius:6px;font-size:13px;width:260px}
    button{padding:8px 14px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer;margin-right:8px}
    footer{padding:14px 20px;color:#889;font-size:12px}
  </style></head><body>
  <header id="sf-header"><div class="brand">DEMO 客户中心</div></header>
  <nav id="sf-nav" aria-label="主导航">
    <a id="sf-nav-home" href="/struct-form">客户查询</a>
    <a id="sf-nav-orders" href="/struct-table">订单列表</a>
    <a id="sf-nav-board" href="/struct-frame">图表看板</a>
  </nav>
  <main id="sf-main">
    <div class="panel">
      <h1>客户信息查询</h1>
      <p>按客户姓名与所属区域筛选，点击「查询」查看匹配结果。</p>
      <form id="sf-form" action="/struct-form" method="get">
        <h2>筛选条件</h2>
        <label for="sf-name">客户姓名</label>
        <input id="sf-name" name="name" type="text" placeholder="请输入客户姓名">
        <label for="sf-region">所属区域</label>
        <select id="sf-region" name="region">
          <option value="">全部区域</option>
          <option value="east">华东</option>
          <option value="north">华北</option>
          <option value="south">华南</option>
        </select>
        <label for="sf-remark">查询备注</label>
        <textarea id="sf-remark" name="remark" placeholder="选填，最多 100 字"></textarea>
        <label for="sf-pwd">查询口令</label>
        <!-- 票06 驱动面：预置口令值用于验证「结构树对密码类控件只落 <password> 占位符」（ADR-0002） -->
        <input id="sf-pwd" name="pwd" type="password" value="${DEMO.assetPwd}" placeholder="请输入查询口令">
        <label class="inline"><input id="sf-vip" name="vip" type="checkbox"> 仅看 VIP 客户</label>
        <div style="margin-top:14px">
          <button id="sf-submit" type="button" data-demo-primary>查 询</button>
          <button id="sf-reset" type="button">重 置</button>
        </div>
      </form>
    </div>
    <section id="sf-help" aria-label="查询说明" class="panel" style="margin-top:16px">
      <h3>查询说明</h3>
      <p>查询结果最多显示 50 条；需要全量数据请到「订单列表」页导出。</p>
    </section>
  </main>
  <footer id="sf-footer">© 2026 DEMO 内网业务平台（演示靶场）</footer>
  </body></html>`;
}

/**
 * 形态二：表格列表型页。刻意包含三类结构判据的驱动面：
 *  - `#st-toolbar`：**rect 退化但子控件可见**的容器（height:0 + overflow:visible）→ 必须 FLATTEN 透传；
 *  - `#st-hidden-zone`：`display:none` → 必须整树剪枝（其后代不得出现在语义树里）；
 *    区内除隐藏控件外，另置一条**纯文本哨兵** `#st-hidden-sentinel`（无控件包裹）：
 *    剪枝一旦失效，文本块会（且控件不一定）泄漏 → 供判据做整文档级泄漏检查；
 *  - `#st-orders`（8 行 × 8 列）/ `#st-pager`（8 项）：采样必须留**总量字段**（rows/cols/count）；
 *  - `#st-deep`：12 层嵌套（正常深度内，供 maxDepth 注入触发路径）。
 */
function structTableHtml() {
  const cols = ['订单号', '客户', '金额', '区域', '状态', '下单时间', '业务员', '备注'];
  let rows = '';
  for (let r = 1; r <= 8; r++) {
    let tds = '';
    for (let c = 0; c < cols.length; c++) {
      tds += '<td>' + (c === 0 ? 'DEMO2026091' + String(r).padStart(4, '0') : cols[c] + '·' + r) + '</td>';
    }
    rows += '<tr>' + tds + '</tr>';
  }
  let pager = '';
  for (let i = 1; i <= 8; i++) {
    pager += '<li><a id="st-page-' + i + '" href="/struct-table?page=' + i + '">第 ' + i + ' 页</a></li>';
  }
  let deep = '<button id="st-deep-btn" type="button">深层按钮</button>';
  for (let d = 0; d < 12; d++) deep = '<div class="deep-lv">' + deep + '</div>';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>DEMO 客户中心 · 订单列表</title>
  <style>
    body{font:14px system-ui;margin:0;background:#f2f4f8}
    header{background:#1e2530;color:#fff;padding:14px 20px}
    nav{background:#2a3442;padding:8px 20px}
    nav a{color:#9cf;margin-right:18px;text-decoration:none}
    main{padding:20px}
    .panel{background:#fff;border-radius:8px;padding:18px}
    button{padding:8px 14px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer}
    table{width:100%;border-collapse:collapse;margin-top:12px}
    th,td{border:1px solid #e6e9f0;padding:9px;text-align:left;font-size:13px}
    th{background:#f6f8fb}
    #st-pager{list-style:none;display:flex;gap:10px;padding:8px 0}
    footer{padding:14px 20px;color:#889;font-size:12px}
  </style></head><body>
  <header id="st-header"><div class="brand">DEMO 客户中心</div></header>
  <nav id="st-nav" aria-label="主导航">
    <a id="st-nav-form" href="/struct-form">客户查询</a>
    <a id="st-nav-orders" href="/struct-table">订单列表</a>
    <a id="st-nav-board" href="/struct-frame">图表看板</a>
  </nav>
  <main id="st-main">
    <div class="panel">
      <h2>订单列表</h2>
      <div id="st-toolbar" style="height:0;overflow:visible">
        <button id="st-refresh" type="button" data-demo-primary>刷 新</button>
      </div>
      <div id="st-hidden-zone" style="display:none">
        <button id="st-hidden-btn" type="button">隐藏按钮（display:none 区内）</button>
        <p id="st-hidden-sentinel">ST-HIDDEN-TEXT-SENTINEL-DO-NOT-LEAK</p>
      </div>
      <table id="st-orders">
        <thead><tr>${cols.map((c) => '<th>' + c + '</th>').join('')}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <nav id="st-pager-nav" aria-label="分页"><ul id="st-pager">${pager}</ul></nav>
      <div id="st-deep">${deep}</div>
    </div>
  </main>
  <footer id="st-footer">© 2026 DEMO 内网业务平台（演示靶场）</footer>
  </body></html>`;
}

/**
 * 形态三：图表看板（含 iframe / canvas / svg）。刻意包含：
 *  - 同源 iframe（`/inner-same`）→ 页内 contentDocument 内嵌（sameOrigin=1）；
 *  - 跨域 iframe（副服务器端口）→ 页内读不到（crossOrigin=1），由 Node 侧 page.frames() 独立成树 + frameRef；
 *  - canvas 两个（一个有 HTML 回退子节点 fallback=1，一个没有 fallback=0）；
 *  - svg 两个（一个有文本 fallback=1，一个空 fallback=0）。
 */
function structFrameHtml(partnerBase) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>DEMO 客户中心 · 图表看板</title>
  <style>
    body{font:14px system-ui;margin:0;background:#f2f4f8}
    header{background:#1e2530;color:#fff;padding:14px 20px}
    nav{background:#2a3442;padding:8px 20px}
    nav a{color:#9cf;margin-right:18px;text-decoration:none}
    main{padding:20px}
    .panel{background:#fff;border-radius:8px;padding:18px;margin-bottom:16px}
    canvas{border:1px solid #dde;display:block;margin:8px 0}
    svg{border:1px solid #dde;display:block;margin:8px 0}
    iframe{width:360px;height:140px;border:1px solid #ccd;border-radius:6px;display:block;margin-top:10px}
    footer{padding:14px 20px;color:#889;font-size:12px}
  </style></head><body>
  <header id="sg-header"><div class="brand">DEMO 客户中心</div></header>
  <nav id="sg-nav" aria-label="主导航">
    <a id="sg-nav-form" href="/struct-form">客户查询</a>
    <a id="sg-nav-orders" href="/struct-table">订单列表</a>
    <a id="sg-nav-board" href="/struct-frame">图表看板</a>
  </nav>
  <main id="sg-main">
    <div class="panel">
      <h2>图表看板</h2>
      <button id="sg-refresh" type="button" data-demo-primary>刷 新图表</button>
      <section id="sg-charts" aria-label="图表区">
        <canvas id="sg-canvas" width="320" height="180"></canvas>
        <canvas id="sg-canvas-fallback" width="200" height="80">您的浏览器不支持 canvas，请升级浏览器。</canvas>
        <svg id="sg-svg" width="160" height="64" role="img" aria-label="销售趋势示意">
          <title>销售趋势示意</title><text x="8" y="26">趋势图：一季度上行</text>
        </svg>
        <svg id="sg-svg-empty" width="40" height="20"></svg>
      </section>
    </div>
    <div class="panel">
      <h3>内嵌页面</h3>
      <iframe id="sg-same" src="/inner-same" title="同源内嵌页"></iframe>
      <iframe id="sg-cross" src="${partnerBase}/inner" title="跨域内嵌页"></iframe>
    </div>
  </main>
  <footer id="sg-footer">© 2026 DEMO 内网业务平台（演示靶场）</footer>
  </body></html>`;
}

/** 形态四：超长文本块页（单文本块护栏验证；全页只有一段长文本）。 */
function structTextHtml() {
  const unit = 'DEMO 文本段落用于验证单文本块护栏。';
  const text = [];
  for (let i = 0; i < 300; i++) text.push(unit);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>DEMO 长文本页</title>
  <style>body{font:14px system-ui;margin:0;padding:20px;background:#fff}#long-text{line-height:1.7}</style>
  </head><body><p id="long-text">${text.join(' ')}</p></body></html>`;
}

// ---------------------------------------------------------------- Console / Storage 形态页（票 09）
// 页面约定只服务于 demo 驱动与自动断言（脚手架许可）；框架（src/）不得引用任何选择器 / URL / 形态假设。

/**
 * Console 实验台（票 09；**测试脚手架**）：话痨多级别输出 + 参数序列化形态的真实驱动面。
 *
 * 输出节奏（顺序有意设计，供判据取证）：
 *   ① 深对象参数（6 层）与超长字符串（≈20KB）**先输出**——保证在会话配额耗尽前落线，
 *      供「参数序列化深度 ≤3」「单条 ≤4KB 截断」两条判据取真实样本；
 *   ② 分级风暴：log/info/debug（采样类）+ warn/error（全留类），条数由 query 控制；
 *   ③ 两条固定文本的业务日志（`DEMO_CONSOLE_PAGE_LOG_*`）——若 console 通道被双开（page.on + CDP）
 *      会各出现两次，故「恰好 1 条」是单通道的客观判据；
 *   ④ 一条未捕获异常（pageerror 通道）；
 *   ⑤ 输出完毕置 `document.title = 'CONSOLE-DONE'`（驱动据此等待）。
 */
function consoleLabHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>CONSOLE-RUNNING</title>
  <style>body{font:14px system-ui;margin:0;padding:20px;background:#fff}</style>
  </head><body>
  <h2>Console 实验台</h2>
  <p>本页会按 query 参数输出可控条数的分级日志（log/info/debug/warn/error）。</p>
  <script>
    var Q = new URLSearchParams(location.search);
    function num(k, d) {
      var raw = Q.get(k);
      if (raw == null || raw === '') return d; // 未给出 → 用默认（注意 Number(null)===0 的陷阱）
      var v = Number(raw);
      return Number.isFinite(v) && v >= 0 ? v : d;
    }
    var N = { log: num('log', 400), info: num('info', 200), debug: num('debug', 150), warn: num('warn', 20), error: num('error', 10) };
    var i;
    // ① 参数形态样本（先落，避免被配额采样掉）
    console.log('DEMO_CONSOLE_DEEP', { a: { b: { c: { d: { e: { f: 'DEMO_DEEP_LEAF' } } } } } });
    console.log('DEMO_CONSOLE_LONG', 'DEMO_LONG_' + new Array(21000).join('X'));
    // ② 分级风暴
    for (i = 0; i < N.log; i++) console.log('DEMO_STORM_LOG_' + i);
    for (i = 0; i < N.info; i++) console.info('DEMO_STORM_INFO_' + i);
    for (i = 0; i < N.debug; i++) console.debug('DEMO_STORM_DEBUG_' + i);
    for (i = 0; i < N.warn; i++) console.warn('DEMO_STORM_WARN_' + i);
    for (i = 0; i < N.error; i++) console.error('DEMO_STORM_ERROR_' + i);
    // ③ 单通道计数标记（恰好 2 条）
    console.log('DEMO_CONSOLE_PAGE_LOG_1');
    console.log('DEMO_CONSOLE_PAGE_LOG_2');
    document.title = 'CONSOLE-DONE';
    // ④ 未捕获异常（pageerror 通道）
    setTimeout(function () { throw new Error('DEMO_CONSOLE_UNCAUGHT'); }, 30);
  </script></body></html>`;
}

/**
 * Console 秘密日志实验台（票 09 修复 BLOCK-1 的反向 fixture 驱动页；**测试脚手架**）。
 *
 * 故意打印两类高危秘密文本：
 *  ① `password=…`（`key=value` 值形态，密码类 → `<password>` 占位符）；
 *  ② `Authorization: Bearer <JWT>`（Bearer 值形态）+ 裸 `token=<JWT>`（key=value 命中 JWT 值形态）。
 * 另打印一条**普通业务日志**（不含任何秘密键名 / 值形态），用于「反证不过度拦截」——必须逐字保留。
 * 再打印一条**对象形态**秘密（`{password:'…'}`），验证 argsPreview 的对象秘密键最小兜底。
 * 隐私假值，无真实凭证；即便被采集也只是占位样本。
 */
function consoleSecretLabHtml() {
  const JWT =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
  return `<!doctype html><html><head><meta charset="utf-8"><title>CONSOLE-RUNNING</title>
  <style>body{font:14px system-ui;margin:0;padding:20px;background:#fff}</style>
  </head><body>
  <h2>Console 秘密日志实验台</h2>
  <script>
    // ① 密码类（key=value 值形态）→ 应落 <password> 占位符
    console.log('password=TOPSECRET_VALUE_12345');
    // ② Bearer 头形态 → 应落 sha256:前8 指纹
    console.log('Authorization: Bearer ' + ${JSON.stringify(JWT)});
    // ②b 裸 token=JWT（key=value 命中 JWT 值形态）→ 应落 sha256:前8 指纹
    console.log('token=' + ${JSON.stringify(JWT)});
    // ③ 对象形态秘密键（argsPreview 最小兜底）→ 应落 <password>
    console.log({ password: 'OBJSECRET_VALUE_999', user: 'alice' });
    // ④ 普通业务日志（反证不过度拦截）：不含任何秘密键名 / 值形态，必须逐字保留
    console.log('DEMO_BIZ_LOG 用户下单成功 orderNo=DEMO20260910 amount=125800.00 region=华东');
    document.title = 'CONSOLE-DONE';
  </script></body></html>`;
}

/**
 * Storage 实验台（票 09；**测试脚手架**）：LocalStorage / SessionStorage / Cookie 的真实取样面。
 *
 *   - 非秘密业务键（tenant / feature_flags / business_cache ≈120KB）：只应落「键名+类型+长度」，**不落值**；
 *   - 秘密键：`access_token` / `refresh_token` / `session_id` → `sha256:前8` 指纹；
 *     `password`（KR10 靶向）→ `<password>` 占位符；
 *   - Cookie 由响应头 `Set-Cookie` 种下：`sid`（**HttpOnly**，仅 CDP 可取）、`theme`（普通）、
 *     `csrf`（SameSite）——其中 `sid`/`theme` 同时被网络层（Set-Cookie）看到，供双来源合并去重取证；
 *   - 两条固定业务日志（`DEMO_STORAGE_PAGE_LOG_*`）供「单通道不重复」计数。
 *
 * 业务假值全部为 DEMO_ 前缀，无真实凭证。
 */
function storageLabHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 存储实验台</title>
  <style>body{font:14px system-ui;background:#f2f4f8;margin:0;padding:24px}
  .panel{background:#fff;border-radius:8px;padding:18px;max-width:640px}</style>
  </head><body>
  <div class="panel">
    <h2>存储实验台</h2>
    <p>本页写入 LocalStorage / SessionStorage 若干业务键与秘密键，并由服务端种下 Cookie。</p>
    <button id="log-once" type="button">记一条业务日志（单通道计数标记）</button>
  </div>
  <script>
    // 非秘密业务键（只记键名/类型/长度）
    localStorage.setItem('tenant', 'DEMO_TENANT_A');
    localStorage.setItem('feature_flags', JSON.stringify({ newBoard: true, dark: false }));
    localStorage.setItem('business_cache', new Array(120000).join('C')); // ≈120KB 业务缓存
    // 秘密键（token 类 → 指纹；password 类 → 占位符）
    localStorage.setItem('access_token', 'DEMO_TOKEN_9f8e7d6c5b4a3f21');
    localStorage.setItem('refresh_token', 'DEMO_REFRESH_ab12cd34');
    localStorage.setItem('password', 'DEMO_STORAGE_PWD_2026');
    sessionStorage.setItem('session_id', 'DEMO_SESSION_ID_77aa');
    sessionStorage.setItem('draft', 'DEMO_DRAFT_TEXT');
    // 点击触发的**单次**业务日志：驱动只点一次 → 单通道下应恰好一条（双开 CDP 会翻倍）
    document.getElementById('log-once').addEventListener('click', function () {
      console.log('DEMO_CONSOLE_ONCE');
    });
  </script></body></html>`;
}

// ---------------------------------------------------------------- WebSocket 回显服务（零新依赖）
// 手写 RFC6455 握手与帧编解码：只支持测试所需的文本帧 / 关闭帧，够验证「真实 WS 帧级采集」。
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function wsAccept(key) {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

function wsEncodeText(text) {
  const payload = Buffer.from(String(text), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x81; // FIN + opcode=text
  return Buffer.concat([header, payload]);
}

function wsEncodeClose(code) {
  const buf = Buffer.alloc(4);
  buf[0] = 0x88; // FIN + opcode=close
  buf[1] = 2;
  buf.writeUInt16BE(code || 1000, 2);
  return buf;
}

/** 解析客户端帧（客户端→服务端必带 mask）。返回 { frames: [{opcode, payload}], rest }。 */
function wsDecodeFrames(buf) {
  const frames = [];
  let off = 0;
  while (off + 2 <= buf.length) {
    const b0 = buf[off];
    const b1 = buf[off + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let p = off + 2;
    if (len === 126) {
      if (p + 2 > buf.length) break;
      len = buf.readUInt16BE(p);
      p += 2;
    } else if (len === 127) {
      if (p + 8 > buf.length) break;
      len = Number(buf.readBigUInt64BE(p));
      p += 8;
    }
    const maskLen = masked ? 4 : 0;
    if (p + maskLen + len > buf.length) break;
    const mask = masked ? buf.subarray(p, p + 4) : null;
    p += maskLen;
    const payload = Buffer.from(buf.subarray(p, p + len));
    if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    p += len;
    off = p;
    frames.push({ opcode, payload });
  }
  return { frames, rest: buf.subarray(off) };
}

/** 在既有 http server 上挂一条 WebSocket 回显路径（'upgrade' 事件）。 */
function attachWsEcho(server, pathName) {
  server.on('upgrade', (req, socket) => {
    const path = (req.url || '/').split('?')[0];
    const key = req.headers['sec-websocket-key'];
    if (path !== pathName || !key) {
      socket.destroy();
      return;
    }
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        'Sec-WebSocket-Accept: ' + wsAccept(key) + '\r\n\r\n',
    );
    let acc = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      acc = Buffer.concat([acc, chunk]);
      const { frames, rest } = wsDecodeFrames(acc);
      acc = rest;
      for (const f of frames) {
        if (f.opcode === 0x8) { // close
          try { socket.write(wsEncodeClose(1000)); } catch (e) { /* ignore */ }
          try { socket.end(); } catch (e) { /* ignore */ }
          return;
        }
        const text = f.payload.toString('utf8');
        // 回显 + 一条服务端主动推送（供「received」方向取证）
        try { socket.write(wsEncodeText('echo:' + text)); } catch (e) { /* ignore */ }
      }
    });
    socket.on('error', () => { /* 客户端断开不致命 */ });
    // 握手成功后主动推一帧（不等客户端发）
    setTimeout(() => { try { socket.write(wsEncodeText('DEMO_WS_PUSH_1')); } catch (e) { /* ignore */ } }, 120);
  });
}

/**
 * 结果态实验台（票 08 扩展；**测试脚手架**）：连续查询刷新 / 无变化轮询 的真实驱动面。
 *
 * 页面约定（只为本测试服务，框架不得引用任何选择器 / URL / 形态假设）：
 *   - `#q-form` + `#q-submit`：查询表单（页内 preventDefault + `fetch('/api/storm-query?n=…&delay=…')`），
 *     响应后把 `#result-body` 的表格行**整体替换**（行数固定 → 结构不变、值变化——正是 19 F5 难例：
 *     值变化型更新 sim 0.92–0.96，无值指纹旁路时会被 06 结构去重吞掉）；
 *   - `#poll-nochange`：只发 fetch、**不改 DOM**——after-response 候选应被 no-change 前置门拦下（不拍）；
 *   - 每行文本带查询序号（`R<n>-a/b/c`），供断言「值确实在变」与结果态被拍到。
 */
function resultLabHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 结果态实验台</title>
  <style>
    body{font:14px system-ui;background:#f2f4f8;margin:0;padding:24px}
    .panel{background:#fff;border-radius:8px;padding:18px;max-width:820px}
    button{padding:8px 14px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer;margin:4px 6px 4px 0}
    table{border-collapse:collapse;margin-top:10px;min-width:420px}
    td,th{border:1px solid #dde;padding:6px 14px;text-align:left}
    #q-state{margin-top:8px;font:12px ui-monospace,monospace;color:#667}
  </style></head><body>
  <div class="panel">
    <h2>结果态实验台（连续查询刷新）</h2>
    <form id="q-form">
      <input id="q-input" name="kw" value="DEMO-KW" placeholder="查询关键字">
      <button id="q-submit" type="submit">查询</button>
    </form>
    <button id="poll-nochange" type="button">轮询（不改页面）</button>
    <table id="result-table">
      <thead><tr><th>编号</th><th>结果</th></tr></thead>
      <tbody id="result-body"></tbody>
    </table>
    <div id="q-state">（查询状态）</div>
  </div>
  <script>
    var n = 0;
    document.getElementById('q-form').addEventListener('submit', function (e) {
      e.preventDefault();
      n++;
      var qn = n;
      fetch('/api/storm-query?n=' + qn + '&delay=300')
        .then(function (r) { return r.json(); })
        .then(function (j) {
          var tb = document.getElementById('result-body');
          tb.innerHTML = '';
          for (var i = 0; i < j.rows.length; i++) {
            var tr = document.createElement('tr');
            var td1 = document.createElement('td'); td1.textContent = String(i + 1);
            var td2 = document.createElement('td'); td2.textContent = j.rows[i];
            tr.appendChild(td1); tr.appendChild(td2);
            tb.appendChild(tr);
          }
          document.getElementById('q-state').textContent = 'query #' + qn + ' rendered';
        });
    });
    document.getElementById('poll-nochange').addEventListener('click', function () {
      // 只发请求、不写 DOM：页面任何指纹（结构/值）都不变 → after-response 应被 no-change 门拦下
      fetch('/api/storm-query?poll=1&delay=60').then(function () {});
    });
  </script></body></html>`;
}

/**
 * document 型提交实验台（票 08；Ticket 22 carry-over「结果态白名单纳入 document 型提交」）：
 * 原生 GET 表单提交 → **整页刷新**到结果页（`/submit-refresh/result?q=…`，服务端渲染结果表格，
 * 单元格含 `RESULT-MARKER-<q>` 哨兵文本）。document 响应的 requestfinished 即 after-response 触发面。
 */
function submitRefreshHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 提交跳转查询</title>
  <style>body{font:14px system-ui;background:#f2f4f8;margin:0;padding:24px}
  .panel{background:#fff;border-radius:8px;padding:18px;max-width:820px}
  button{padding:8px 14px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer}</style>
  </head><body>
  <div class="panel">
    <h2>提交跳转查询（document 型提交）</h2>
    <form id="nav-form" method="GET" action="/submit-refresh/result">
      <input id="nav-q" name="q" value="DEMO_Q_DEFAULT" placeholder="查询关键字">
      <button id="nav-submit" type="submit">提交并跳转</button>
    </form>
  </div>
  </body></html>`;
}

/** document 型提交的落点：服务端渲染结果页（含 `RESULT-MARKER-<q>` 哨兵，供 struct 内容断言）。 */
function submitRefreshResultHtml(q) {
  const safe = String(q == null ? '' : q).replace(/[<>&"]/g, '');
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 提交结果</title>
  <style>body{font:14px system-ui;background:#f2f4f8;margin:0;padding:24px}
  .panel{background:#fff;border-radius:8px;padding:18px;max-width:820px}
  table{border-collapse:collapse;margin-top:10px}td,th{border:1px solid #dde;padding:6px 14px}</style>
  </head><body>
  <div class="panel">
    <h2>提交结果（整页刷新落点）</h2>
    <table><tbody>
      <tr><td>关键字</td><td>RESULT-MARKER-` + safe + `</td></tr>
      <tr><td>状态</td><td>RESULT-PAGE-READY</td></tr>
    </tbody></table>
  </div>
  </body></html>`;
}

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function html(res, body, headers) {
  res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, headers || {}));
  res.end(body);
}

// Chromium 受限端口（命中会触发 ERR_UNSAFE_PORT）——票 RC-KL-4：listen(0) 命中则重取。
const UNSAFE_PORTS = new Set([1,7,9,11,13,15,17,19,20,21,22,23,25,37,42,43,53,77,79,87,95,101,102,103,104,109,110,111,113,115,117,119,123,135,139,143,161,179,389,427,465,512,513,514,515,520,526,540,548,554,556,587,601,636,646,989,990,993,995,1080,1090,1099,1109,1140,1143,1150,1178,1194,2049,2082,2083,2086,2087,2095,2096,2105,2161,2401,2480,2540,2541,2542,2543,2544,2545,2546,2547,2548,2549,2550,3128,3199,3306,3389,3659,3690,4045,4321,4333,4389,4555,5004,5005,5060,5061,5432,5500,5554,5601,5631,5632,5800,5900,5938,5984,5985,5986,6000,6566,6665,6666,6667,6668,6669,6697,7000,7070,7100,7657,7658,8000,8008,8010,8080,8081,8082,8083,8084,8085,8086,8087,8088,8089,8090,8091,8095,8443,8448,8888,9000,9042,9092,9100,9200,9300,9418,9424,9800,9999,10000,10080,11371,12388,13306,13364,14000,15672,16379,18091,18092,19150,19228,20012,27017,27018,27019,32768,32769,32770,32771,32772,32773,32774,32775,32776,32777,32778,32779,32780,32781,32782,32783,32784,32785,49152,49153,49154,49155,49156,49157,49158,49159,49160,49161,49162,49163,49164,49165,49166,49167,49168,49169,49170,49171,49172,49173,49174,49175,49176,49177,49178,49179,49180,49181,49182,49183,49184,49185,49186,49187,49188,49189,49190,49191,49192,49193,49194,49195,49196,49197,49198,49199,49200]);
function listen(handler) {
  return new Promise((resolve, reject) => {
    const tryListen = () => {
      const server = http.createServer(handler);
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        if (UNSAFE_PORTS.has(port)) {
          server.close(() => tryListen());
          return;
        }
        resolve({ server, port, base: 'http://127.0.0.1:' + port });
      });
      server.on('error', reject);
    };
    tryListen();
  });
}

/**
 * 秘密实验台（票 11；**测试脚手架**）：高危秘密 capture-time 阻断的全通道真实取样面。
 *
 * 通道覆盖（secret 假值全部 DEMO_ 前缀，无真实凭证）：
 *  - 请求头：fetch /api/secret-echo 带 `Authorization: Bearer <JWT>` + `X-API-Key`；
 *  - 请求侧自动 Cookie：文档响应种 `demo_sid`（HttpOnly）→ 后续 fetch 自动携带 → context.cookies() 补捕获；
 *  - URL query：?token= / ?signature= / ?sessionid=（阻断对象）+ ?orderid= / ?ts= / ?request_id=（形似放行对照）；
 *  - 响应体：JSON 含 access_token / password（键名靶向）+ 业务字段（反证不过度拦截）；
 *  - 请求体：POST JSON 含 password / access_token + 业务字段；
 *  - 超 128KB body：/net-big（text/plain，无秘密 → 跳过全量扫描）与 /api/big-json（application/json
 *    含 access_token → 已知高危 MIME 仍扫）；
 *  - Console：token= 形态（拦）/ session= 形态（拦）/ 无键名裸随机串（13 定案口径刻意不拦）；
 *  - Storage：localStorage access_token / password / session_id（秘密键）+ cart（非秘密不落值）；
 *  - 操作输入：#secret-field 输入 JWT（action.input.value 值形态阻断）。
 */
function secretLabHtml() {
  const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJERU1PLTExMSJ9.cFJvYmVfQ2FwdHVyZU1hc3RlclNpZ25hdHVyZUZvcjExMjM0NQ';
  return `<!doctype html><html><head><meta charset="utf-8"><title>秘密实验台</title>
  <style>body{font:14px system-ui;background:#f2f4f8;margin:0;padding:24px}
  .panel{background:#fff;border-radius:8px;padding:16px;max-width:720px}</style>
  </head><body>
  <div class="panel">
    <h2>秘密实验台</h2>
    <label for="secret-field">访问令牌</label>
    <input id="secret-field" placeholder="粘贴访问令牌">
    <button id="mark-btn" type="button">标记完成</button>
    <div class="status" data-value="idle">状态：待操作</div>
  </div>
  <script>
    var SHARED_JWT = ${JSON.stringify(JWT)};
    var ORDER_NO = '20260913000000012026091300000001';
    var REQUEST_ID = '5d0e4a7c-9f31-4c62-b8a4-2f7d1e6a9c33';
    var TS = '1726100000000';
    function log(m) { try { console.log(m); } catch (e) {} }
    document.getElementById('mark-btn').addEventListener('click', function () {
      document.querySelector('.status').setAttribute('data-value', 'done');
      document.querySelector('.status').textContent = '状态：标记完成 DEMO_SECRET_LAB_DONE';
    });
    fetch('/api/secret-echo', { headers: { 'Authorization': 'Bearer ' + SHARED_JWT, 'X-API-Key': 'DEMO_API_KEY_88ab77cc0011' } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        document.querySelector('.status').setAttribute('data-value', 'echo-' + j.orderNo);
        document.querySelector('.status').textContent = '回执：' + j.customer + ' / ' + j.orderNo + ' / ' + j.amount;
        return fetch('/api/secret-query?token=' + encodeURIComponent(SHARED_JWT) +
          '&signature=DEMO_SIG_ab12cd34' + '&sessionid=DEMO_SESS_77aa' +
          '&orderid=' + ORDER_NO + '&ts=' + TS + '&request_id=' + REQUEST_ID);
      })
      .then(function (r) { return r.json(); })
      .then(function () {
        return fetch('/api/secret-post', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            password: 'DEMO_PWD_POST_2026',
            access_token: 'DEMO_TOKEN_POST_5c5c',
            remark: '业务备注：导出参数核对无误',
            orderNo: ORDER_NO, customer: '张三丰', amount: '125800.00'
          })
        });
      })
      .then(function (r) { return r.json(); })
      .then(function () {
        return Promise.all([fetch('/net-big?kb=200'), fetch('/api/big-json?kb=200')]);
      })
      .then(function () {
        log('token=' + 'DEMO_TOKEN_CONSOLE_4d4d');
        log('session=' + 'DEMO_SESS_CONSOLE_3e3e');
        log('DEMO_BARE_RANDOM_9f8e7d6c5b4a3f21');
        log('DEMO_BIZ_LOG 用户下单成功 orderNo=' + ORDER_NO + ' amount=125800.00 region=华东');
        try {
          localStorage.setItem('access_token', SHARED_JWT);
          localStorage.setItem('password', 'DEMO_PWD_LS_2026');
          localStorage.setItem('session_id', 'DEMO_SESS_LS_1b1b');
          localStorage.setItem('cart', 'DEMO_CART_SKU_9');
          sessionStorage.setItem('sid', 'DEMO_SESS_SS_2c2c');
        } catch (e) {}
        document.title = 'SECRET-LAB-DONE';
      })
      .catch(function (e) { log('DEMO_SECRET_LAB_ERROR ' + String(e && e.message || e)); });
  </script>
  </body></html>`;
}

/**
 * 消歧实验台（票 11 验收探针；**测试脚手架**）：未锚定 `target.path` 的跨子树同形消歧实验页。
 *
 * 结构要点（探针前提，全部为通用 DOM 形态、无任何框架特判）：
 *  - 两棵**不同父子树**：`#panel-export`（报表中心）与 `#panel-filters`（筛选面板）——祖先链不同，
 *    但二者对业务按钮的**局部 DOM 链在 ≤5 段内同形**：`button.tile < div.action-slot < div.action-row
 *    < div.toolbar-zone < div.panel-body`（同 tag + 同 class、无 id、每段在各自父节点内唯一 →
 *    `pathOf` 不追加 `:nth-of-type`），且向上 5 段内**遇不到** id/body/html 锚点（id 在第 6 层祖先）。
 *  - 业务语义可区分的两个目标：「导出报表」与「重置筛选」——`target.path` 字面量必然相同（跨子树碰撞），
 *    单独执行反转 path 的 `querySelector` 会命中文档序靠前的**第一个**（错误）元素。
 *  - 孪生对照（证据不足用例）：两棵树各有一个同名同形的「更多」按钮（`more-row` 链同样碰撞且 name 相同）
 *    ——档案中无稳定区分证据，消费端必须显式 unresolved。
 *  - 「关闭」×2（`#tabs-bar` 内同父同类兄弟，id 锚定在父段）→ 03 修复后 `:nth-of-type(k)` 消歧生效场景；
 *    「应用全部」（id 锚定）→ 简单唯一目标对照。
 *  - 点击只产生**局部变化**（result-line 文本 / 按钮文本 / 自身移除），不整页跳转 → kept 快照的
 *    struct 树中两个（或多个）候选共存，且带区分性上下文（region aria-label / heading 文本）。
 */
function ambiguityLabHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>消歧实验台</title>
  <style>
    body{font:14px system-ui;background:#f2f4f8;margin:0;padding:24px}
    .workspace{display:flex;gap:24px;flex-wrap:wrap}
    .panel-shell{background:#fff;border-radius:8px;padding:16px;min-width:280px;box-shadow:0 1px 6px rgba(0,0,0,.05)}
    button{padding:8px 14px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer}
    .close-bar{margin-top:16px;display:flex;gap:8px}
    .close{background:#8892a0}
    .global-status{margin-top:12px;color:#356}
    .result-line{margin-top:10px;color:#1a7f37;min-height:20px}
    /* 结果区用 <li> 承载（值指纹采样面：表格/列表/[data-value]）——点击后的局部状态才能进入 kept 快照 */
    .result-line ul{margin:4px 0 0;padding-left:18px}
  </style></head><body>
  <h1>消歧实验台</h1>
  <div class="workspace">
    <section id="panel-export" class="panel-shell" aria-label="报表中心">
      <h2>报表中心</h2>
      <div class="panel-body">
        <div class="toolbar-zone">
          <div class="action-row">
            <div class="action-slot"><button class="tile" type="button">导出报表</button></div>
          </div>
          <div class="more-row">
            <div class="action-slot"><button class="tile" type="button">更多</button></div>
          </div>
        </div>
        <div class="result-line"><ul></ul></div>
      </div>
    </section>
    <section id="panel-filters" class="panel-shell" aria-label="筛选面板">
      <h2>筛选面板</h2>
      <div class="panel-body">
        <div class="toolbar-zone">
          <div class="action-row">
            <div class="action-slot"><button class="tile" type="button">重置筛选</button></div>
          </div>
          <div class="more-row">
            <div class="action-slot"><button class="tile" type="button">更多</button></div>
          </div>
        </div>
        <div class="result-line"><ul></ul></div>
      </div>
    </section>
  </div>
  <div id="tabs-bar" class="close-bar">
    <button class="close" type="button" aria-label="关闭">关闭</button>
    <button class="close" type="button" aria-label="关闭">关闭</button>
  </div>
  <button id="apply-all" type="button">应用全部</button>
  <div class="global-status" data-value="idle"></div>
  <div class="zone-left">
    <div class="zone"><div class="deep-box"><div class="inner-strip"><div class="mini-slot"><button class="ghost" type="button">展开</button></div></div></div></div>
  </div>
  <div class="zone-right">
    <div class="zone"><div class="deep-box"><div class="inner-strip"><div class="mini-slot"><button class="ghost" type="button">展开</button></div></div></div></div>
  </div>
  <script>
    function resultOf(btn) {
      var ul = btn.closest('.panel-body').querySelector('.result-line ul');
      var li = document.createElement('li');
      ul.appendChild(li);
      return li;
    }
    document.querySelectorAll('.panel-shell .tile').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var label = btn.textContent;
        if (label === '导出报表') {
          resultOf(btn).textContent = '已导出报表 DEMO_REPORT_2026（报表中心）';
        } else if (label === '重置筛选') {
          resultOf(btn).textContent = '已重置 3 项筛选条件（筛选面板）';
          btn.textContent = '已重置 ✓'; // 快照时点与点击时点的文本差（证据轻微变化用例）
        } else {
          resultOf(btn).textContent = '已加载更多条目'; // 两棵树同文：对称效果，不构成区分证据
        }
      });
    });
    document.querySelectorAll('#tabs-bar .close').forEach(function (btn) {
      btn.addEventListener('click', function () { btn.remove(); }); // 点击后自身从树中消失
    });
    document.getElementById('apply-all').addEventListener('click', function () {
      document.querySelector('.global-status').setAttribute('data-value', 'applied');
      document.querySelector('.global-status').textContent = '已应用全部设置 DEMO_APPLY_OK';
    });
    // 孪生对照（证据不足用例）：两个「展开」位于无 aria-label / 无区分文本的镜像匿名子树，
    // 效果只写共享状态行（两次点击文案相同）——档案内不存在可稳定区分二者的证据。
    document.querySelectorAll('button.ghost').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelector('.global-status').setAttribute('data-value', 'expanded');
        document.querySelector('.global-status').textContent = '已展开一个区域';
      });
    });
  </script>
  </body></html>`;
}

/**
 * 启动靶场（主站 + 跨域副站）。
 * @returns {Promise<{mainBase,loginUrl,labUrl,frameLabUrl,cspLabUrl,hostCssUrl,partnerBase,close}>}
 */
async function startFixture() {
  // 副站（跨域 iframe 内容）：先起，便于主站页面引用其端口
  const partner = await listen((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (req.method === 'GET' && url === '/inner') return html(res, innerHtml('cross-inner-btn', '跨域 iframe 内容'));
    return send(res, 404, { error: 'not found' });
  });

  const main = await listen((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (req.method === 'GET' && url === '/login') return html(res, loginHtml());
    if (req.method === 'GET' && (url === '/' || url === '/query' || url === '/about')) return html(res, shellHtml());
    if (req.method === 'POST' && url === '/about') return html(res, shellHtml()); // 实验台表单提交落点（原生 submit → 跨文档导航）
    if (req.method === 'GET' && url === '/lab') return html(res, labHtml());
    // 消歧实验台（票 11 验收探针）：未锚定 target.path 的跨子树同形碰撞
    if (req.method === 'GET' && url === '/ambiguity-lab') return html(res, ambiguityLabHtml());
    // 秘密实验台（票 11）：高危秘密 capture-time 阻断的全通道取样面；文档响应种 Cookie（含 HttpOnly）
    if (req.method === 'GET' && url === '/secret-lab') {
      return html(res, secretLabHtml(), {
        'Set-Cookie': [
          'demo_sid=DEMO_SID_9f8e7d6c5b4a3f21; Path=/; HttpOnly',
          'demo_theme=DEMO_THEME_light; Path=/',
        ],
      });
    }
    // /api/secret-echo：JSON 响应（含 access_token / password 键 + 业务字段）；150ms 确定性延迟
    if (req.method === 'GET' && url === '/api/secret-echo') {
      const body = JSON.stringify({
        ok: true,
        access_token: DEMO.secretJwt,
        password: 'DEMO_PWD_ECHO_2026',
        customer: '张三丰',
        orderNo: '20260913000000012026091300000001',
        amount: '125800.00',
      });
      const finish = () => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
        res.end(body);
      };
      setTimeout(finish, 150);
      return;
    }
    // /api/secret-query：回显 query 键名（值不入响应，原值只出现在请求 URL 侧）
    if (req.method === 'GET' && url === '/api/secret-query') {
      const q = new URL(req.url, 'http://x').searchParams;
      return send(res, 200, { ok: true, keys: Array.from(q.keys()) });
    }
    // /api/secret-post：请求体采集取样面（JSON：秘密键 + 业务字段）
    if (req.method === 'POST' && url === '/api/secret-post') {
      let buf = '';
      req.on('data', (c) => (buf += c));
      req.on('end', () => {
        let got = {};
        try { got = JSON.parse(buf || '{}'); } catch (e) {}
        return send(res, 200, { ok: true, gotKeys: Object.keys(got) });
      });
      return;
    }
    // /api/big-json：超 128KB 的 application/json（已知高危 MIME 仍扫；含 access_token 假值）
    if (req.method === 'GET' && url === '/api/big-json') {
      const kb = Math.max(1, Math.min(1024, Number(new URL(req.url, 'http://x').searchParams.get('kb')) || 1));
      const body = JSON.stringify({ ok: true, pad: 'P'.repeat(kb * 1024), access_token: DEMO.secretBigJson });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
      res.end(body);
      return;
    }
    if (req.method === 'GET' && url === '/inner-same') return html(res, innerHtml('same-inner-btn', '同源 iframe 内容'));
    if (req.method === 'GET' && url === '/frame-lab') return html(res, frameLabHtml(partner.base));
    if (req.method === 'GET' && url === '/csp-lab') {
      // 最严：默认全禁（脚本/样式/连接/图片）——只有 CDP 级注入与 CSSOM 能活下来
      return html(res, cspLabHtml(), {
        'Content-Security-Policy': "default-src 'none'; script-src 'none'; style-src 'none'; img-src 'none'; connect-src 'none'",
      });
    }
    if (req.method === 'GET' && url === '/host-css') return html(res, hostCssHtml());
    // ---- 超长页面（票 07）：长图 fullPage 分块补拍的被拍对象 ----
    if (req.method === 'GET' && url === '/long-lab') return html(res, longLabHtml());
    if (req.method === 'GET' && url === '/long-normal') return html(res, longNormalHtml());
    if (req.method === 'GET' && url === '/net-lab') return html(res, netLabHtml());
    if (req.method === 'GET' && url === '/net-about') return html(res, netAboutHtml());
    // ---- 下载实验台（票 10）：四类来源 + 三档大小 + 失败/异常驱动面 ----
    if (req.method === 'GET' && url === '/dl-lab') return html(res, dlLabHtml());
    if (req.method === 'GET' && url === '/dl/csv') return attachment(res, 'demo-orders.csv', 'text/csv; charset=utf-8', csvText(8, 1));
    if (req.method === 'GET' && url === '/dl/json') {
      const rows = csvText(6, 2).trim().split('\n').slice(1).map((line) => ({ raw: line }));
      return attachment(res, 'demo-orders.json', 'application/json; charset=utf-8', JSON.stringify({ ok: true, rows }, null, 1) + '\n');
    }
    if (req.method === 'GET' && url === '/dl/xml') {
      const rows = csvText(6, 3).trim().split('\n').slice(1);
      const body = '<?xml version="1.0" encoding="UTF-8"?>\n<orders>\n' +
        rows.map((l) => '  <order>' + l + '</order>').join('\n') + '\n</orders>\n';
      return attachment(res, 'demo-orders.xml', 'application/xml; charset=utf-8', body);
    }
    if (req.method === 'GET' && url === '/dl/bin') {      // 二进制附件（PNG 签名 + 填充）：默认策略「校验和 + 嗅探」，不落完整文件
      const head = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const body = Buffer.concat([head, Buffer.alloc(2048, 0x41)]);
      return attachment(res, 'demo-image.png', 'image/png', body);
    }
    if (req.method === 'GET' && url === '/dl/name') {
      // 文件名含手机号：`suggestedFilename` 保原值、`suggestedFilenameRedacted` 出掩码预览
      return attachment(res, 'DEMO_export_' + DEMO.dlPhone + '_2026.csv', 'text/csv; charset=utf-8', csvText(4, 4));
    }
    if (req.method === 'GET' && url === '/dl/token') {
      // URL 带鉴权参数（?token= / ?signature=）：capture-time 阻断对象
      return attachment(res, 'DEMO_token_export.csv', 'text/csv; charset=utf-8', csvText(5, 5));
    }
    if (req.method === 'POST' && url === '/dl/form') {
      return attachment(res, 'demo-form-export.csv', 'text/csv; charset=utf-8', csvText(5, 6));
    }
    if (req.method === 'GET' && url === '/dl/abort') {
      // 浏览器侧真失败样本：声明附件后中途断开连接（下载未完成 → failure() 非空）
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="demo-abort.csv"',
      });
      res.write('no,item\n1,DEMO_ABORT_ROW\n');
      setTimeout(() => { try { res.socket.destroy(); } catch (e) { /* ignore */ } }, 150);
      return;
    }
    if (req.method === 'GET' && url === '/dl/big') {
      // 大文件端点：mb = 兆字节数；slow=1 时按块慢速写出（供「取消 / 会话结束中断」取真实样本）
      const q = new URL(req.url, 'http://x').searchParams;
      const mb = Math.max(1, Math.min(256, Number(q.get('mb')) || 1));
      const slow = q.get('slow') === '1';
      const total = mb * 1024 * 1024;
      const chunk = Buffer.from(csvText(1024, 7), 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Length': total,
        'Content-Disposition': 'attachment; filename="demo-big.csv"',
      });
      let sent = 0;
      const writeMore = () => {
        const n = Math.min(chunk.length, total - sent);
        if (n <= 0) return false;
        res.write(n === chunk.length ? chunk : chunk.subarray(0, n));
        sent += n;
        return true;
      };
      if (slow) {
        // ~200KB/s：8MB ≈ 40s，足以在会话收尾前保持「下载进行中」
        const timer = setInterval(() => {
          for (let i = 0; i < 6; i++) if (!writeMore()) break;
          if (sent >= total) {
            clearInterval(timer);
            res.end();
          }
        }, 100);
        writeMore();
        req.on('close', () => clearInterval(timer));
      } else {
        while (writeMore()) { /* 全量写出（localhost 快） */ }
        res.end();
      }
      return;
    }
    // ---- Console / Storage 形态页（票 09）----
    if (req.method === 'GET' && url === '/console-lab') return html(res, consoleLabHtml());
    if (req.method === 'GET' && url === '/console-secret-lab') return html(res, consoleSecretLabHtml());
    if (req.method === 'GET' && url === '/storage-lab') {
      // 服务端种 Cookie：`sid` 带 HttpOnly（仅 CDP Network.getCookies 可取），并同时被网络层 Set-Cookie 看到
      return html(res, storageLabHtml(), {
        'Set-Cookie': [
          'sid=DEMO_SESSION_SID_abc123; Path=/; HttpOnly',
          'theme=DEMO_THEME_dark; Path=/',
          'csrf=DEMO_CSRF_77aa; Path=/; SameSite=Lax',
        ],
      });
    }
    // 快照实验台（票 05）：/snap-lab 及其 pushState 落点（/snap-lab/detail）同页渲染
    if (req.method === 'GET' && (url === '/snap-lab' || url === '/snap-lab/detail')) return html(res, snapLabHtml());
    // 结果态实验台（票 08）：连续查询刷新 + 无变化轮询
    if (req.method === 'GET' && url === '/result-lab') return html(res, resultLabHtml());
    // document 型提交实验台（票 08）：GET 表单 → 整页刷新到服务端渲染结果页
    if (req.method === 'GET' && url === '/submit-refresh') return html(res, submitRefreshHtml());
    if (req.method === 'GET' && url === '/submit-refresh/result') {
      const q = new URL(req.url, 'http://x').searchParams.get('q') || '';
      const body = submitRefreshResultHtml(q);
      // 确定性 400ms 服务端延迟（票 08）：保证「提交前快照」（submit-before 的截图与指纹求值）
      // 先于响应落地——消除「导航先于提交前快照提交」的竞态（与 /api/storm-query 的 delay 同方法论，
      // 见原型 19 S1 fixture 与「api 秒回」实测教训）。这样提交前快照的值指纹 = 表单页（无表格单元格），
      // 结果态行相对上次 kept 的 valueFp.changed 必 > 0（结果页 4 个单元格）。
      const finish = () => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(body);
      };
      setTimeout(finish, 400);
      return;
    }
    // 三类长渲染形态页（票 05 判据⑪）
    if (req.method === 'GET' && url === '/render-skeleton') return html(res, renderSkeletonHtml());
    if (req.method === 'GET' && url === '/render-longlist') return html(res, renderLonglistHtml());
    if (req.method === 'GET' && url === '/render-chunked') return html(res, renderChunkedHtml());
    // ---- 复刻补采形态页（票 #65）：资源类型 + DOM 骨架 + raw DOM URL 脱敏 ----
    if (req.method === 'GET' && url === '/replica-lab') return html(res, replicaLabHtml());
    if (req.method === 'GET' && url === '/replica-assets.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      res.end("@font-face{font-family:ReplicaDemo;src:url('/replica-font.woff2?token=DEMO_FONT_TOKEN_8e4') format('woff2')}" +
        "body{font-family:ReplicaDemo,system-ui;background:#f2f4f8}.replica-card{outline:1px solid #dde}");
      return;
    }
    if (req.method === 'GET' && url === '/replica-asset.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end("fetch('/replica-data.json?token=DEMO_FETCH_TOKEN_1a9').then(function(r){return r.json()}).then(function(){document.body.setAttribute('data-replica-ready','1')});" +
        "fetch('/replica-module.wasm?token=DEMO_WASM_TOKEN_6c0').catch(function(){});");
      return;
    }
    if (req.method === 'GET' && url === '/replica-data.json') return send(res, 200, { ok: true, note: 'replica fixture' });
    if (req.method === 'GET' && url === '/replica-pixel.svg') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#2b6cff"/></svg>');
      return;
    }
    if (req.method === 'GET' && url === '/replica-font.woff2') {
      res.writeHead(200, { 'Content-Type': 'font/woff2' });
      res.end(Buffer.from('774f463200010000', 'hex'));
      return;
    }
    if (req.method === 'GET' && url === '/replica-module.wasm') {
      res.writeHead(200, { 'Content-Type': 'application/wasm' });
      res.end(Buffer.from('0061736d01000000', 'hex'));
      return;
    }
    // ---- 结构序列化形态页（票 06）：表单型 / 表格列表型 / iframe+canvas 型 / 超长文本型 ----
    if (req.method === 'GET' && url === '/struct-form') return html(res, structFormHtml());
    if (req.method === 'GET' && url === '/struct-table') return html(res, structTableHtml());
    if (req.method === 'GET' && url === '/struct-frame') return html(res, structFrameHtml(partner.base));
    if (req.method === 'GET' && url === '/struct-text') return html(res, structTextHtml());
    if (req.method === 'GET' && url === '/api/net-echo') {
      // 显式 Content-Length（真实服务端常见；也是票 04「逐请求体积上限 / 可靠读取边界」判定的输入）
      const body = JSON.stringify({ ok: true, echo: 'DEMO_ECHO', ts: 1 });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
      res.end(body);
      return;
    }
    if (req.method === 'POST' && url === '/api/net-post') {
      // 请求体采集（票 04「请求体按白名单采集并受配额约束」）的真实驱动面
      let buf = '';
      req.on('data', (c) => (buf += c));
      req.on('end', () => {
        const body = JSON.stringify({ ok: true, gotLen: buf.length });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
        res.end(body);
      });
      return;
    }
    if (req.method === 'GET' && url === '/net-big') {
      // 大 body 端点（体积可控；用于触发 body 配额/可靠读取边界的降级码）
      const kb = Math.max(1, Math.min(4096, Number(new URL(req.url, 'http://x').searchParams.get('kb')) || 1));
      const body = 'D'.repeat(kb * 1024);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
      res.end(body);
      return;
    }
    if (req.method === 'GET' && url === '/sse') {
      // SSE：逐条消息推送后**保持连接不关闭**（EventSource 语义；正是「永不 requestfinished」的真实形态）
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      let n = 0;
      const timer = setInterval(() => {
        n++;
        res.write('event: demo-push\nid: ' + n + '\ndata: DEMO_SSE_MSG_' + n + '\n\n');
        if (n >= 3) clearInterval(timer);
      }, 120);
      req.on('close', () => clearInterval(timer));
      return;
    }
    if (req.method === 'GET' && url === '/api/storm-query') {
      // 结果态实验台的数据端点（票 08）：rows 随 n 变化（值变化型更新）；
      // delay = 服务端确定性延迟 ms（票 08 用例：保证「提交前快照」先于响应落地，
      // 与原型 19 的 S1/S1b fixture 方法一致——服务端延迟消除 api 秒回的渲染竞态）。
      const q = new URL(req.url, 'http://x').searchParams;
      const n = Math.max(1, Number(q.get('n')) || 1);
      const delay = Math.max(0, Math.min(2000, Number(q.get('delay')) || 0));
      const body = JSON.stringify({ ok: true, n, rows: ['R' + n + '-a', 'R' + n + '-b', 'R' + n + '-c'] });
      const finish = () => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
        res.end(body);
      };
      if (delay > 0) setTimeout(finish, delay);
      else finish();
      return;
    }
    if (req.method === 'POST' && url === '/api/login') {
      let buf = '';
      req.on('data', (c) => (buf += c));
      req.on('end', () => {
        let body = {};
        try { body = JSON.parse(buf || '{}'); } catch (e) {}
        if (body.username === DEMO.username && body.password === DEMO.password) {
          return send(res, 200, { ok: true, token: DEMO.jwt, user: body.username });
        }
        return send(res, 200, { ok: false, error: 'invalid' });
      });
      return;
    }
    if (req.method === 'POST' && url === '/api/query') {
      let buf = '';
      req.on('data', (c) => (buf += c));
      req.on('end', () => {
        let body = {};
        try { body = JSON.parse(buf || '{}'); } catch (e) {}
        return send(res, 200, { ok: true, rows: orderRows(body.order, body.customer) });
      });
      return;
    }
    return send(res, 404, { error: 'not found' });
  });
  // 真实 WebSocket 回显端点（票 04：帧级采集的真实样本来源；零新依赖）
  attachWsEcho(main.server, '/ws');

  return {
    mainBase: main.base,
    loginUrl: main.base + '/login',
    labUrl: main.base + '/lab',
    ambiguityLabUrl: main.base + '/ambiguity-lab',
    secretLabUrl: main.base + '/secret-lab',
    frameLabUrl: main.base + '/frame-lab',
    cspLabUrl: main.base + '/csp-lab',
    hostCssUrl: main.base + '/host-css',
    netLabUrl: main.base + '/net-lab',
    netAboutUrl: main.base + '/net-about',
    snapLabUrl: main.base + '/snap-lab',
    resultLabUrl: main.base + '/result-lab',
    submitRefreshUrl: main.base + '/submit-refresh',
    submitRefreshResultUrl: main.base + '/submit-refresh/result',
    longLabUrl: main.base + '/long-lab',
    longNormalUrl: main.base + '/long-normal',
    consoleLabUrl: main.base + '/console-lab',
    consoleSecretLabUrl: main.base + '/console-secret-lab',
    storageLabUrl: main.base + '/storage-lab',
    dlLabUrl: main.base + '/dl-lab',
    renderSkeletonUrl: main.base + '/render-skeleton',
    renderLonglistUrl: main.base + '/render-longlist',
    renderChunkedUrl: main.base + '/render-chunked',
    structFormUrl: main.base + '/struct-form',
    structTableUrl: main.base + '/struct-table',
    structFrameUrl: main.base + '/struct-frame',
    structTextUrl: main.base + '/struct-text',
    replicaLabUrl: main.base + '/replica-lab',
    partnerBase: partner.base,
    close: () => {
      try { main.server.close(); } catch (e) { /* ignore */ }
      try { partner.server.close(); } catch (e) { /* ignore */ }
    },
  };
}

module.exports = { startFixture, DEMO };

if (require.main === module) {
  startFixture().then((f) => {
    console.log('本地最小靶场已启动：');
    console.log('  主站：' + f.mainBase);
    console.log('  登录：' + f.loginUrl);
    console.log('  实验台：' + f.labUrl);
    console.log('  框架页：' + f.frameLabUrl);
    console.log('  CSP 页：' + f.cspLabUrl);
    console.log('  宿主样式泄漏页：' + f.hostCssUrl);
    console.log('  网络实验台：' + f.netLabUrl + '（WS 端点 ws://…/ws，SSE 端点 /sse，大 body /net-big?kb=N）');
    console.log('  快照实验台：' + f.snapLabUrl + '（四触发 / 语义开合 / 去重限流 / 手动保存）');
    console.log('  Console 实验台：' + f.consoleLabUrl + '?log=400&info=200&debug=150&warn=20&error=10');
    console.log('  Storage 实验台：' + f.storageLabUrl + '（LocalStorage/SessionStorage/Cookie 取样面）');
    console.log('  下载实验台：' + f.dlLabUrl + '（四类来源 / 三档大小 / 取消中断驱动面）');
    console.log('  长渲染形态页：' + f.renderSkeletonUrl + ' / ' + f.renderLonglistUrl + ' / ' + f.renderChunkedUrl);
    console.log('  超长页面（长图分块靶场）：' + f.longLabUrl + '（≥16384px，供长图分块补拍）');
    console.log('  普通长页面（长图触发面靶场）：' + f.longNormalUrl + '（> 视口且 < 16384px，供「普通页面也补长图」）');
    console.log('  结构序列化形态页：' + f.structFormUrl + ' / ' + f.structTableUrl + ' / ' + f.structFrameUrl + ' / ' + f.structTextUrl);
    console.log('  跨域副站：' + f.partnerBase);
    console.log('按 Ctrl+C 退出。');
  });
}
