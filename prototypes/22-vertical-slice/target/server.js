/**
 * target/server.js — 工单22 Vertical Slice 主靶场（自建最小模拟业务系统，已获授权）
 *
 * 定位：为「一次端到端采集」提供登录/SPA 壳/查询表单/详情弹窗/导出下载/跨域 iframe/SSE 推送
 * 等一整套公开站难以稳定复现的业务形态。纯 Node http 模块实现，零外部依赖。
 * 全部业务假值以 DEMO_ 前缀；**本靶场只用于验证，框架配置绝不针对它硬编码**。
 *
 * 用法：node target/server.js  → 打印主站 URL 与 iframe 子站 URL
 */
'use strict';
const http = require('http');
const crypto = require('crypto');

// ---------------------------------------------------------------- DEMO 假值（全部前缀 DEMO_，无真实凭证）
const DEMO = {
  username: 'demo_user',
  password: 'Demo@Passw0rd#2026',          // 高危秘密样本：登录密码原值（A1 扫描对象，落盘前必须阻断）
  jwt: 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiJkZW1vX3VzZXIiLCJyb2xlIjoiYWRtaW4iLCJpYXQiOjE3ODg0MTYwMDB9.DEMO_SIGNATURE_0000',
  sessionCookie: 'DEMO_SESSION_ID_9f8e7d6c5b4a3f21',  // 会话 Cookie 样本（Set-Cookie 阻断对象）
  apiKey: 'DEMO_API_KEY_a1b2c3d4e5f60718',            // API Key 样本（可选项，用于 X-Api-Key 头阻断）
  orderNo32: 'DEMO20260910000000000000000001',        // 32 位订单号（普通业务字段，反证不过度拦截）
  customer: '张三丰',
  amount: '125800.00',
};

// 合成订单数据集（表格值变化型更新用；每页不同数据）
function orderRows(page) {
  const base = 1000 * page;
  return [
    { no: 'DEMO202609100000000000000000' + String(base + 1).padStart(2, '0'), customer: '张三丰', amount: '125800.00', region: '华东' },
    { no: 'DEMO202609100000000000000000' + String(base + 2).padStart(2, '0'), customer: '李思思', amount: '9800.50', region: '华北' },
    { no: 'DEMO202609100000000000000000' + String(base + 3).padStart(2, '0'), customer: '王五', amount: '45200.00', region: '华南' },
  ];
}

// ---------------------------------------------------------------- HTML 片段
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
    <form id="login-form" action="/api/login" method="post">
      <label for="username">用户名</label>
      <input id="username" name="username" type="text" autocomplete="username" placeholder="请输入用户名">
      <label for="password">密码</label>
      <input id="password" name="password" type="password" autocomplete="current-password" placeholder="请输入密码">
      <button id="btn-login" type="submit">登 录</button>
      <div class="err" id="err"></div>
    </form></div>
  <script>
    document.getElementById('login-form').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      const u = document.getElementById('username').value;
      const p = document.getElementById('password').value;
      const r = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, password: p }),
      });
      const j = await r.json();
      if (j.ok) {
        localStorage.setItem('access_token', j.token);       // 写 localStorage.access_token（16 storage 通道样本）
        localStorage.setItem('login_user', j.user);
        window.location.href = '/';                          // 跨文档导航 → action.nav
      } else {
        document.getElementById('err').textContent = '登录失败：用户名或密码错误';
      }
    });
  </script></body></html>`;
}

function spaShellHtml(iframeUrl) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO 业务平台 · 工作台</title>
  <style>
    *{box-sizing:border-box} body{font:14px system-ui;margin:0;background:#f2f4f8}
    .layout{display:flex;height:100vh}
    aside{width:200px;background:#1e2530;color:#cdd;padding:16px 0;flex-shrink:0}
    aside .brand{padding:0 16px 16px;font-size:15px;color:#fff;border-bottom:1px solid #334}
    .menu-item{padding:12px 16px;cursor:pointer;user-select:none}
    .menu-item:hover{background:#2a3442;color:#fff}
    .menu-item.active{background:#2b6cff;color:#fff}
    main{flex:1;display:flex;flex-direction:column;overflow:hidden}
    .tabs{display:flex;background:#fff;border-bottom:1px solid #e3e6ee;padding:0 8px}
    .tab{padding:10px 18px;cursor:pointer;color:#556;border-bottom:2px solid transparent}
    .tab.active{color:#2b6cff;border-bottom:2px solid #2b6cff}
    #content{flex:1;overflow:auto;padding:20px}
    .panel{background:#fff;border-radius:8px;padding:18px;box-shadow:0 1px 6px rgba(0,0,0,.05)}
    .toolbar{display:flex;gap:10px;align-items:center;margin-bottom:14px;flex-wrap:wrap}
    input,select{padding:8px;border:1px solid #ccd;border-radius:6px;font-size:13px}
    button{padding:8px 14px;background:#2b6cff;color:#fff;border:0;border-radius:6px;cursor:pointer;font-size:13px}
    button.ghost{background:#fff;color:#2b6cff;border:1px solid #2b6cff}
    table{width:100%;border-collapse:collapse;margin-top:10px}
    th,td{border:1px solid #e6e9f0;padding:9px;text-align:left;font-size:13px}
    th{background:#f6f8fb}
    tr.clickable{cursor:pointer} tr.clickable:hover{background:#f0f5ff}
    dialog{border:0;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.2);padding:0;width:420px}
    dialog::backdrop{background:rgba(0,0,0,.35)}
    .dlg-head{padding:14px 18px;background:#2b6cff;color:#fff;font-weight:600;border-radius:10px 10px 0 0}
    .dlg-body{padding:18px}
    .dlg-body table{width:100%} .dlg-body td{border:0;padding:4px 0}
    .dlg-foot{padding:12px 18px;text-align:right;border-top:1px solid #eee}
    #chart{border:1px solid #e6e9f0;border-radius:8px}
    details{margin-top:14px;border:1px solid #e6e9f0;border-radius:8px;padding:10px}
    summary{cursor:pointer;font-weight:600}
    #push-log{font-size:12px;color:#667;margin-top:8px}
  </style></head><body>
  <div class="layout">
    <aside>
      <div class="brand">DEMO 业务平台</div>
      <div class="menu-item active" data-route="/">首页看板</div>
      <div class="menu-item" data-route="/query">业务查询</div>
      <div class="menu-item" data-route="/about">关于</div>
    </aside>
    <main>
      <div class="tabs">
        <div class="tab active" data-tab="view1" role="tab" aria-selected="true">视图一</div>
        <div class="tab" data-tab="view2" role="tab" aria-selected="false">视图二</div>
      </div>
      <div id="content"></div>
    </main>
  </div>
  <script>
    // 路由表：三个 SPA 视图
    const views = {
      '/': renderDashboard,
      '/query': renderQuery,
      '/about': renderAbout,
    };
    let currentTab = 'view1';

    function getToken() { return localStorage.getItem('access_token') || ''; }

    function renderInto(html) { document.getElementById('content').innerHTML = html; }

    function renderDashboard() {
      const chart = '<h2>首页看板</h2><div class="panel"><p>欢迎，' + (localStorage.getItem('login_user') || '用户') + '。这里是 DEMO 业务平台工作台。</p>' +
        '<canvas id="chart" width="560" height="220"></canvas>' +
        '<details><summary>实时推送（SSE 演示）</summary><div id="push-log">等待推送…</div></details></div>';
      renderInto(chart);
      drawChart();
      startSse();
    }
    function drawChart() {
      const c = document.getElementById('chart'); if (!c) return;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      const data = [42, 68, 55, 90, 73, 60];
      const colors = ['#2b6cff', '#4aa3ff', '#6f9eff', '#93baff', '#b7d6ff', '#dbe8ff'];
      data.forEach(function (v, i) {
        ctx.fillStyle = colors[i];
        const h = v * 2;
        ctx.fillRect(40 + i * 88, 200 - h, 60, h);
        ctx.fillStyle = '#334'; ctx.font = '12px system-ui';
        ctx.fillText('Q' + (i + 1), 52 + i * 88, 214);
      });
    }
    function startSse() {
      try {
        const es = new EventSource('/api/stream');
        es.onmessage = function (ev) {
          const el = document.getElementById('push-log');
          if (el) el.textContent = '收到推送：' + ev.data;
        };
        es.onerror = function () { es.close(); };
      } catch (e) {}
    }

    function renderQuery() {
      renderInto('<h2>业务查询</h2><div class="panel">' +
        '<div class="toolbar">' +
        '  <label>订单号 <input id="q-order" placeholder="32 位订单号" style="width:280px" value="${DEMO.orderNo32}"></label>' +
        '  <label>客户 <input id="q-customer" placeholder="客户名"></label>' +
        '  <label>区域 <select id="q-region"><option value="">全部</option><option>华东</option><option>华北</option><option>华南</option></select></label>' +
        '  <button id="btn-query">查 询</button>' +
        '  <button id="btn-export" class="ghost">导 出</button>' +
        '</div>' +
        '<table id="tbl"><thead><tr><th>订单号</th><th>客户</th><th>金额</th><th>区域</th></tr></thead><tbody>' +
        '<tr><td colspan="4" style="color:#999">请点击「查询」加载数据</td></tr></tbody></table>' +
        '</div>');
      document.getElementById('btn-query').addEventListener('click', doQuery);
      document.getElementById('btn-export').addEventListener('click', doExport);
      document.getElementById('tbl').addEventListener('click', onRowClick);
    }
    async function doQuery() {
      const orderNo = document.getElementById('q-order').value || '';
      const customer = document.getElementById('q-customer').value || '';
      const region = document.getElementById('q-region').value || '';
      const params = new URLSearchParams({ page: 1, order_no: orderNo, customer: customer, region: region });
      const r = await fetch('/api/list?' + params.toString(), {
        headers: { 'Authorization': 'Bearer ' + getToken() },   // 高危头：Bearer JWT（13 阻断对象）
      });
      const j = await r.json();
      window.__lastRows = j.rows;   // 详情弹窗数据源（行点击 → openDetail）
      const tbody = document.querySelector('#tbl tbody');
      tbody.innerHTML = j.rows.map(function (x, i) {
        return '<tr class="clickable" data-idx="' + i + '"><td>' + x.no + '</td><td>' + x.customer + '</td><td>' + x.amount + '</td><td>' + x.region + '</td></tr>';
      }).join('');
    }
    async function doExport() {
      // 导出：GET /api/export?token=<jwt>&format=xlsx → 服务器返回 Content-Disposition: attachment
      // 用「无 download 属性」的 <a> 导航（对齐 15 场景 1 口径）：产生 document 型 net.request，
      // 浏览器因 CD attachment 转下载（download 事件 + 页面不导航走），对应 15 定案
      // 「下载请求有 net.request+net.response 但无 requestfinished」的 content-disposition 场景。
      const a = document.createElement('a');
      a.href = '/api/export?token=' + encodeURIComponent(getToken()) + '&format=xlsx';
      document.body.appendChild(a); a.click(); a.remove();
    }
    let currentRows = [];
    function onRowClick(ev) {
      const tr = ev.target.closest('tr.clickable'); if (!tr) return;
      const i = +tr.getAttribute('data-idx');
      const row = (window.__lastRows || [])[i];
      if (!row) return;
      openDetail(row);
    }
    function openDetail(row) {
      const old = document.getElementById('order-dialog');
      if (old) old.remove();
      const dlg = document.createElement('dialog');
      dlg.id = 'order-dialog';
      dlg.innerHTML = '<div class="dlg-head">订单详情</div><div class="dlg-body"><table>' +
        '<tr><td>订单号</td><td>' + row.no + '</td></tr>' +
        '<tr><td>客户</td><td>' + row.customer + '</td></tr>' +
        '<tr><td>金额</td><td>' + row.amount + '</td></tr>' +
        '<tr><td>区域</td><td>' + row.region + '</td></tr>' +
        '</table></div><div class="dlg-foot"><button id="dlg-close">关 闭</button></div>';
      document.body.appendChild(dlg);
      dlg.showModal();
      document.getElementById('dlg-close').addEventListener('click', function () { dlg.close(); dlg.remove(); });
    }

    function renderAbout() {
      renderInto('<h2>关于</h2><div class="panel"><p>DEMO 业务平台 · 关于页（静态演示）。</p>' +
        '<iframe id="cross-frame" src="' + iframeUrl + '" width="100%" height="160" style="border:1px solid #e6e9f0;border-radius:8px"></iframe></div>');
    }

    // 菜单切换（SPA route，pushState → path 变化）
    document.querySelectorAll('.menu-item').forEach(function (m) {
      m.addEventListener('click', function () {
        document.querySelectorAll('.menu-item').forEach(function (x) { x.classList.remove('active'); });
        m.classList.add('active');
        const route = m.getAttribute('data-route');
        history.pushState({}, '', route);         // pushState → action.route（path 变化）
        views[route]();
      });
    });
    // 顶部 Tab 切换（第二视图）
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () {
        document.querySelectorAll('.tab').forEach(function (x) { x.classList.remove('active'); x.setAttribute('aria-selected', 'false'); });
        t.classList.add('active'); t.setAttribute('aria-selected', 'true');
        currentTab = t.getAttribute('data-tab');
      });
    });
    // popstate（浏览器前进后退）
    window.addEventListener('popstate', function () {
      const route = location.pathname;
      (views[route] || renderDashboard)();
    });

    // 初始渲染
    (views[location.pathname] || renderDashboard)();
  </script></body></html>`;
}

function iframeHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DEMO iframe 子页（跨域）</title>
  <style>body{font:13px system-ui;padding:14px}</style></head><body>
  <p>这是跨域 iframe 子页（不同端口 = 不同 origin）。</p>
  <button id="f-inner" onclick="this.textContent='iframe 内按钮已点击'">iframe 内按钮</button>
  </body></html>`;
}

// ---------------------------------------------------------------- HTTP 服务
function startServer(port = 0, host = '127.0.0.1', opts = {}) {
  const iframeBase = opts.iframeBase || '';
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://' + host);
    const p = url.pathname;

    // ---- 登录接口 ----
    if (p === '/api/login' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
      req.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(body || '{}'); } catch (e) {}
        if (parsed.username === DEMO.username && parsed.password === DEMO.password) {
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + DEMO.jwt,                       // 响应头 Authorization（阻断样本）
            'Set-Cookie': 'session_id=' + DEMO.sessionCookie + '; HttpOnly; Path=/',  // Set-Cookie（阻断样本）
          });
          res.end(JSON.stringify({ ok: true, token: DEMO.jwt, user: DEMO.username }));
        } else {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'invalid credentials' }));
        }
      });
      return;
    }

    // ---- 查询列表接口（表格值变化型刷新）----
    if (p === '/api/list') {
      const page = +(url.searchParams.get('page') || 1);
      const orderNo = url.searchParams.get('order_no') || '';
      const rows = orderRows(page).map((r) => Object.assign({}, r, { no: r.no.slice(0, 6) + orderNo.slice(6) }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ page, total: 42, rows }));
      return;
    }

    // ---- 导出接口（Content-Disposition 附件下载）----
    if (p === '/api/export') {
      const fmt = url.searchParams.get('format') || 'xlsx';
      const token = url.searchParams.get('token') || '';
      // 生成一份最小 xlsx 文本（DEMO 假内容；真实导出器在此不做）
      const content = 'DEMO_EXPORT\t订单号\t客户\t金额\n' +
        DEMO.orderNo32 + '\t' + DEMO.customer + '\t' + DEMO.amount + '\n' +
        'DEMO20260910000000000000000002\t李思思\t9800.50\n';
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="DEMO_orders.' + fmt + '"',
      });
      res.end(content);
      return;
    }

    // ---- SSE 推送端点（eventsource 白名单样本）----
    if (p === '/api/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' });
      let n = 0;
      const iv = setInterval(() => {
        n++;
        res.write('data: DEMO 实时推送 ' + n + '（订单 ' + DEMO.orderNo32.slice(-8) + ' 已更新）\n\n');
        if (n >= 3) { clearInterval(iv); res.end(); }
      }, 900);
      req.on('close', () => clearInterval(iv));
      return;
    }

    // ---- 页面路由 ----
    if (p === '/login') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(loginHtml()); return; }
    if (p === '/' || p === '/query' || p === '/about') {
      // SPA 壳：服务端对三个 path 返回同一 SPA 壳（前端 pushState 渲染）；登录未带 token 时也可访问（演示用）
      const html = spaShellHtml(iframeBase);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404 not found');
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => resolve(server));
  });
}

// iframe 子站（跨域：不同端口）
function startIframeServer(host = '127.0.0.1') {
  const s = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(iframeHtml());
  });
  return new Promise((resolve) => {
    s.listen(0, host, () => resolve(s));
  });
}

/** 一键启动主靶场 + iframe 子站，返回 { mainServer, iframeServer, mainBase, iframeBase } */
async function startTarget() {
  const iframe = await startIframeServer();
  const iframeBase = 'http://127.0.0.1:' + iframe.address().port + '/';
  const main = await startServer(0, '127.0.0.1', { iframeBase });
  const mainBase = 'http://127.0.0.1:' + main.address().port + '/';
  return { mainServer: main, iframeServer: iframe, mainBase, iframeBase };
}

if (require.main === module) {
  (async () => {
    const { mainBase, iframeBase } = await startTarget();
    console.log('主靶场（登录/SPA/查询/导出/SSE）: ' + mainBase + 'login');
    console.log('iframe 子站（跨域）: ' + iframeBase);
    console.log('登录凭据: ' + DEMO.username + ' / ' + DEMO.password);
  })().catch((e) => { console.error('server error', e); process.exit(1); });
}

module.exports = { startServer, startIframeServer, startTarget, DEMO };
