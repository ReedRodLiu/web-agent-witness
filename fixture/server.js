/**
 * fixture/server.js — 工单01 本地最小靶场（自建模拟业务系统，零外部依赖）
 *
 * 定位：为「一次端到端采集」提供 登录 + 一个业务页 + 一个查询 的最小形态。纯 Node http 实现。
 * 本文件是**被测对象 / 测试脚手架**，不是框架代码——其中的选择器只服务于 demo 驱动与人工验证，
 * 框架（src/）不得引用、不得针对它硬编码任何选择器 / URL / DOM 结构假设。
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

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function startFixture() {
  const server = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (req.method === 'GET' && url === '/login') return send(res, 200, loginHtml(), { 'Content-Type': 'text/html; charset=utf-8' });
    if (req.method === 'GET' && (url === '/' || url === '/query' || url === '/about')) {
      return send(res, 200, shellHtml(), { 'Content-Type': 'text/html; charset=utf-8' });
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
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      const mainBase = 'http://127.0.0.1:' + port;
      resolve({ mainBase, loginUrl: mainBase + '/login', close: () => server.close() });
    });
  });
}

module.exports = { startFixture, DEMO };

if (require.main === module) {
  startFixture().then((f) => {
    console.log('本地最小靶场已启动：');
    console.log('  主站：' + f.mainBase);
    console.log('  登录：' + f.loginUrl);
    console.log('按 Ctrl+C 退出。');
  });
}
