/**
 * target/server.js — 工单21 实验用最小本地靶场（自建已授权；框架不对其硬编码）
 *
 * 提供多页导航 + 输入 + 按钮（fetch）+ JSON 接口，足够让 05 捕获通道产生
 * page-open / nav / action.click / action.input 行，驱动两次手动保存产生 snap.mark。
 * 全部假值 DEMO_*，不采内网、不上传外网。
 *
 * 用法：node target/server.js  → 打印 http://127.0.0.1:<port>/
 */
'use strict';
const http = require('http');

const pages = {
  '/': `<!doctype html><html><head><meta charset="utf-8"><title>靶场首页</title></head><body>
    <h1>DEMO 业务平台 · 首页</h1>
    <nav><a id="menu-list" href="/list">业务查询</a> | <a id="menu-about" href="/about">关于</a></nav>
    <p>演示用首页（DEMO_* 假值）。</p></body></html>`,
  '/list': `<!doctype html><html><head><meta charset="utf-8"><title>业务查询</title></head><body>
    <h1>DEMO 业务查询</h1>
    <nav><a href="/">首页</a></nav>
    <input id="kw" placeholder="输入查询条件">
    <button id="btn-query">查询</button>
    <table id="tbl" border="1"><thead><tr><th>单号</th><th>金额</th></tr></thead><tbody></tbody></table>
    <script>
      document.getElementById('btn-query').addEventListener('click', async () => {
        const r = await fetch('/api/list?q=' + encodeURIComponent(document.getElementById('kw').value || 'DEMO'));
        const j = await r.json();
        document.querySelector('#tbl tbody').innerHTML =
          j.rows.map(x => '<tr><td>' + x.no + '</td><td>' + x.amount + '</td></tr>').join('');
      });
    </script></body></html>`,
  '/about': `<!doctype html><html><head><meta charset="utf-8"><title>关于</title></head><body>
    <h1>DEMO 关于页</h1><nav><a href="/">首页</a></nav>
    <p>演示用静态页。</p></body></html>`,
};

http.createServer((q, res) => {
  if (q.url.startsWith('/api/list')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ rows: [{ no: 'DEMO-0001', amount: 100 }, { no: 'DEMO-0002', amount: 250 }] }));
    return;
  }
  const p = q.url.split('?')[0] || '/';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(pages[p] || pages['/']);
}).listen(0, '127.0.0.1', function () {
  console.log('http://127.0.0.1:' + this.address().port + '/');
});
