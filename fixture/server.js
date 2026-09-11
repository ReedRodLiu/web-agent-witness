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

const DEMO = {
  username: 'demo_user',
  password: 'Demo@Passw0rd#2026',
  jwt: 'DEMO_JWT_9f8e7d6c5b4a3f21',
};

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

/** 采集实验台：12 类操作的真实驱动面（票 03 扩展）。 */
function labHtml() {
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

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function html(res, body, headers) {
  res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, headers || {}));
  res.end(body);
}

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port, base: 'http://127.0.0.1:' + server.address().port });
    });
  });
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
    if (req.method === 'GET' && url === '/inner-same') return html(res, innerHtml('same-inner-btn', '同源 iframe 内容'));
    if (req.method === 'GET' && url === '/frame-lab') return html(res, frameLabHtml(partner.base));
    if (req.method === 'GET' && url === '/csp-lab') {
      // 最严：默认全禁（脚本/样式/连接/图片）——只有 CDP 级注入与 CSSOM 能活下来
      return html(res, cspLabHtml(), {
        'Content-Security-Policy': "default-src 'none'; script-src 'none'; style-src 'none'; img-src 'none'; connect-src 'none'",
      });
    }
    if (req.method === 'GET' && url === '/host-css') return html(res, hostCssHtml());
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

  return {
    mainBase: main.base,
    loginUrl: main.base + '/login',
    labUrl: main.base + '/lab',
    frameLabUrl: main.base + '/frame-lab',
    cspLabUrl: main.base + '/csp-lab',
    hostCssUrl: main.base + '/host-css',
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
    console.log('  跨域副站：' + f.partnerBase);
    console.log('按 Ctrl+C 退出。');
  });
}
