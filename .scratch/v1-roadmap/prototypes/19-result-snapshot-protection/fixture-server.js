/**
 * fixture-server.js — 工单19 本地靶场（throwaway，127.0.0.1 only）
 *
 * 六个页面（全 DEMO_* 假值，无真实凭证、无内网地址）：
 *   /f4        F4 专测：表单提交 → fetch 返回 → **?d= 毫秒后**表格整体刷新（默认 1200ms；行数变化，结构差异明显）
 *   /query     查询 → 列表整体替换（3 项 → 7 项，结构差异明显）
 *   /numeric   F5 难例：数值型刷新（结构完全不变，只有单元格数字变）
 *   /noop      反例：重复提交但页面完全不变（不该多拍）
 *   /dashboard 风暴测试：每秒 fetch + 数值刷新（值每次都变）
 *   /jitter    D1/D2 分水岭：60 行大表，两个按钮各只变 1/184 项（一个无意义抖动、一个业务值变化）
 *   /target    靶场查询页：查询表单 + 结果表格（供「人工点查询 3 次」核对结果态覆盖）
 *
 * 全部数据变化都由 fetch(xhr/fetch resourceType) 响应驱动 —— 复刻《开发计划》§5.7
 * 「用户点查询 → 发请求 → 返回结果 → 页面表格变化」链路的变化端。
 */
'use strict';
const http = require('http');

function rows(n, salt, label) {
  let out = '';
  for (let i = 0; i < n; i++) {
    out += '<tr><td>DEMO_测站-' + (100 + i) + '</td><td>' + ((i * 7 + salt * 13) % 97 + 0.5).toFixed(2) +
      '</td><td>DEMO_' + label + '</td></tr>';
  }
  return out;
}

const HEAD = '<!doctype html><meta charset="utf-8"><style>body{font:14px/1.5 system-ui;margin:16px}' +
  'table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:2px 8px}</style>';

const PAGES = {
  '/f4': HEAD + '<h1>DEMO 工单提交（F4 专测）</h1>' +
    '<form id="f"><label>关键词 <input id="q" name="q" value=""></label> <button type="submit">提交</button></form>' +
    '<p id="st">DEMO_状态：待提交</p>' +
    '<table id="t"><thead><tr><th>站点</th><th>水位</th><th>备注</th></tr></thead><tbody id="tb">' + rows(8, 1, '初始态') + '</tbody></table>' +
    '<script>\n' +
    'var f=document.getElementById("f"),tb=document.getElementById("tb"),st=document.getElementById("st");\n' +
    'var DLY=parseInt((location.search.match(/d=(\\d+)/)||[])[1]||"1200",10);\n' +
    'f.addEventListener("submit",function(e){e.preventDefault();\n' +
    '  fetch("/api/submit?q="+encodeURIComponent(document.getElementById("q").value)).then(function(r){return r.json()}).then(function(d){\n' +
    '    setTimeout(function(){ tb.innerHTML=d.html; st.textContent="DEMO_状态：已提交 "+d.token; }, DLY);\n' +
    '  });});\n' +
    '</script>',

  '/query': HEAD + '<h1>DEMO 列表查询</h1>' +
    '<div><label>关键词 <input id="q" value=""></label> <button id="btn-query" type="button">查询</button></div>' +
    '<ul id="ul"><li>DEMO_条目 A</li><li>DEMO_条目 B</li><li>DEMO_条目 C</li></ul>' +
    '<script>\n' +
    'document.getElementById("btn-query").addEventListener("click",function(){\n' +
    '  fetch("/api/query?q="+encodeURIComponent(document.getElementById("q").value)).then(function(r){return r.json()}).then(function(d){\n' +
    '    setTimeout(function(){ document.getElementById("ul").innerHTML=d.html; }, 600);\n' +
    '  });});\n' +
    '</script>',

  '/numeric': HEAD + '<h1>DEMO 数值刷新（F5 难例：结构不变、只有数字变）</h1>' +
    '<button id="btn-num" type="button">刷新数值</button>' +
    '<table id="t"><thead><tr><th>站点</th><th>水位</th><th>备注</th></tr></thead><tbody id="tb">' + rows(8, 2, '常态') + '</tbody></table>' +
    '<script>\n' +
    'document.getElementById("btn-num").addEventListener("click",function(){\n' +
    '  fetch("/api/numeric").then(function(r){return r.json()}).then(function(d){\n' +
    '    setTimeout(function(){ var tds=document.querySelectorAll("#tb tr td:nth-child(2)");\n' +
    '      for(var i=0;i<tds.length;i++){ tds[i].textContent=d.vals[i]; } }, 300);\n' +
    '  });});\n' +
    '</script>',

  '/noop': HEAD + '<h1>DEMO 空提交（反例：页面不变，不该多拍）</h1>' +
    '<form id="f"><button type="submit">提交</button></form>' +
    '<table id="t"><thead><tr><th>站点</th><th>水位</th><th>备注</th></tr></thead><tbody id="tb">' + rows(6, 3, '恒定') + '</tbody></table>' +
    '<script>\n' +
    'document.getElementById("f").addEventListener("submit",function(e){e.preventDefault();\n' +
    '  fetch("/api/noop").then(function(r){return r.json()}).then(function(){ /* 刻意不改页面 */ });});\n' +
    '</script>',

  '/dashboard': HEAD + '<h1>DEMO 实时看板（每秒刷新）</h1>' +
    '<table id="t"><thead><tr><th>指标</th><th>值</th></tr></thead><tbody id="tb">' +
    '<tr><td>DEMO_流量</td><td id="v1">0</td></tr><tr><td>DEMO_压力</td><td id="v2">0</td></tr>' +
    '<tr><td>DEMO_水位</td><td id="v3">0</td></tr><tr><td>DEMO_闸门</td><td id="v4">0</td></tr>' +
    '<tr><td>DEMO_电流</td><td id="v5">0</td></tr><tr><td>DEMO_温度</td><td id="v6">0</td></tr>' +
    '</tbody></table>' +
    '<script>\n' +
    'setInterval(function(){ fetch("/api/tick").then(function(r){return r.json()}).then(function(d){\n' +
    '  for(var i=1;i<=6;i++){ document.getElementById("v"+i).textContent=d.vals[i-1]; } }); },1000);\n' +
    '</script>',

  // D1/D2 分水岭难例：**大表格里只变 1 项**。两个按钮对值指纹的影响完全同形（都只变 1/184 项），
  // 但业务含义相反：一个是无意义抖动（页脚"更新时间"），一个是业务值变化（第 7 行水位）。
  // 用来实测「值指纹能否区分抖动与业务变化」——这是 Q2 的真实边界。
  '/jitter': HEAD + '<h1>DEMO 大表（60 行）· 只变一项</h1>' +
    '<button id="btn-jit" type="button">无意义抖动（只改页脚更新时间）</button> ' +
    '<button id="btn-biz" type="button">业务值变化（只改第 7 行水位）</button>' +
    '<table id="t"><thead><tr><th>站点</th><th>水位</th><th>备注</th></tr></thead><tbody id="tb">' + rows(60, 6, '常态') + '</tbody>' +
    '<tfoot><tr><td id="upd" colspan="3">DEMO_更新时间：T0</td></tr></tfoot></table>' +
    '<script>\n' +
    'document.getElementById("btn-jit").addEventListener("click",function(){\n' +
    '  fetch("/api/jitter?kind=noise").then(function(r){return r.json()}).then(function(d){\n' +
    '    setTimeout(function(){ document.getElementById("upd").textContent="DEMO_更新时间："+d.v; },300);\n' +
    '  });});\n' +
    'document.getElementById("btn-biz").addEventListener("click",function(){\n' +
    '  fetch("/api/jitter?kind=biz").then(function(r){return r.json()}).then(function(d){\n' +
    '    setTimeout(function(){ document.querySelectorAll("#tb tr")[6].children[1].textContent=d.v; },300);\n' +
    '  });});\n' +
    '</script>',

  '/target': HEAD + '<h1>DEMO 业务查询靶场</h1>' +
    '<form id="f"><label>区域 <select id="region"><option value="A">DEMO_区域A</option>' +
    '<option value="B">DEMO_区域B</option><option value="C">DEMO_区域C</option></select></label> ' +
    '<label>关键词 <input id="q" value=""></label> <button type="submit">查询</button></form>' +
    '<p id="st">DEMO_状态：未查询</p>' +
    '<table id="t"><thead><tr><th>站点</th><th>水位</th><th>备注</th></tr></thead><tbody id="tb">' + rows(6, 4, '默认') + '</tbody></table>' +
    '<script>\n' +
    'document.getElementById("f").addEventListener("submit",function(e){e.preventDefault();\n' +
    '  var rg=document.getElementById("region").value;\n' +
    '  fetch("/api/target?region="+rg).then(function(r){return r.json()}).then(function(d){\n' +
    '    setTimeout(function(){ document.getElementById("tb").innerHTML=d.html;\n' +
    '      document.getElementById("st").textContent="DEMO_状态：已查询 "+rg+" 共 "+d.n+" 行"; }, 700);\n' +
    '  });});\n' +
    '</script>'
};

let tick = 0;
function apiHandle(url, res) {
  const u = new URL(url, 'http://127.0.0.1');
  const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/submit') return json({ token: 'DEMO_TOKEN_' + (++tick), html: rows(14, 5 + tick, '提交结果') });
  if (u.pathname === '/api/query') return json({ html: Array.from({ length: 7 }, (_, i) => '<li>DEMO_结果条目 ' + (i + 1) + '（' + (++tick) + '）</li>').join('') });
  if (u.pathname === '/api/numeric') { tick++; return json({ vals: Array.from({ length: 8 }, (_, i) => ((i * 3 + tick * 11) % 89 + 0.5).toFixed(2)) }); }
  if (u.pathname === '/api/noop') return json({ ok: 1 });
  if (u.pathname === '/api/jitter') { tick++; return json({ kind: u.searchParams.get('kind'), v: u.searchParams.get('kind') === 'biz' ? (tick * 3.7).toFixed(2) : 'T' + tick }); }
  if (u.pathname === '/api/tick') { tick++; return json({ vals: Array.from({ length: 6 }, (_, i) => ((i * 5 + tick * 17) % 993 + 0.5).toFixed(2)) }); }
  if (u.pathname === '/api/target') {
    const rg = u.searchParams.get('region') || 'A';
    const n = rg === 'B' ? 7 : 6;   // 刻意让结构差异很小（行数 6/7）→ 结构相似度落在 0.92 以上的难例区
    tick++;
    return json({ n, html: rows(n, 20 + tick, '查询-' + rg) });
  }
  res.writeHead(404); res.end('no api');
}

function startFixtureServer() {
  const server = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0];
    if (p.startsWith('/api/')) return apiHandle(req.url, res);
    const html = PAGES[p];
    if (html) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); return; }
    res.writeHead(404); res.end('no page');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ server, base: 'http://127.0.0.1:' + server.address().port });
  }));
}

module.exports = { startFixtureServer };

if (require.main === module) {
  startFixtureServer().then(({ base }) => console.log('靶场已启动: ' + base + ' （页面 /f4 /query /numeric /noop /dashboard /target）'));
}
