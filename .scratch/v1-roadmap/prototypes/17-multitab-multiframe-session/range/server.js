'use strict';
/**
 * range/server.js — 工单17 本地靶场（多端口，全部 127.0.0.1）
 *
 * 端口规划（origin = scheme+host+port，故不同端口 = 不同 origin = 跨域）：
 *   7124  origin-A：页面A(查询表格) / 页面B(列表) / popup(C) / iframe父页(同源iframe + 跨域iframe)
 *   7125  origin-B：跨域 iframe 内容页（被 7124 的父页以 <iframe src=7125> 嵌入）
 *
 * 全部为 DEMO_* 假数据；不采内网；不接真实凭证。
 *
 * 运行：node range/server.js   （后台常驻，harness 启动时也会自动拉起）
 */
const http = require('http');

const PORT_A = 7124;
const PORT_B = 7125;

function html(doc) {
  return `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${doc.title}</title>
<style>
  body{font:14px/1.6 system-ui,sans-serif;margin:0;padding:16px;color:#222}
  .bar{background:#2b6cff;color:#fff;padding:8px 12px;border-radius:6px;margin-bottom:12px}
  button{padding:6px 12px;margin:4px;cursor:pointer}
  input,select{padding:5px;margin:4px}
  table{border-collapse:collapse;margin-top:8px}
  td,th{border:1px solid #ccc;padding:4px 10px}
  .modal-mask{position:fixed;inset:0;background:rgba(0,0,0,.4);display:none;align-items:center;justify-content:center;z-index:1000}
  .modal{background:#fff;padding:20px;border-radius:8px;width:320px}
  iframe{border:1px solid #aaa;width:100%;height:160px;margin-top:8px}
  .tag{display:inline-block;background:#eef;padding:1px 6px;border-radius:4px;font-size:12px}
</style></head><body>${doc.body}</body></html>`;
}

// ---------- 页面A：查询表格（带查询按钮、输入框、模态弹窗） ----------
function pageA() {
  const rows = ['DEMO-订单A1', 'DEMO-订单A2', 'DEMO-订单A3', 'DEMO-订单A4']
    .map((t, i) => `<tr><td>${i + 1}</td><td>${t}</td><td>DEMO_状态${i % 2 ? '完成' : '处理中'}</td></tr>`).join('');
  return html({
    title: 'DEMO 页面A · 查询表格',
    body: `<div class="bar">DEMO 平台 · 页面A（查询表格）</div>
<p><span class="tag">origin-A 7124</span> 这是业务窗口 A。请在此操作，并可打开 B 标签对照，或点「弹窗」开业务弹窗。</p>
<input id="q" placeholder="DEMO_输入查询关键词" value="DEMO_q">
<button id="queryBtn">查询</button>
<button id="modalBtn">打开页内模态框</button>
<button id="popBtn">window.open 业务弹窗(C)</button>
<table id="tbl"><thead><tr><th>#</th><th>单号</th><th>状态</th></tr></thead><tbody>${rows}</tbody></table>
<div id="result" style="margin-top:8px;color:#066"></div>
<div class="modal-mask" id="mask"><div class="modal" role="dialog" aria-label="DEMO页内模态">
  <h3>DEMO 页内模态框</h3>
  <p>这是<strong>页内模态</strong>（DOM 结构内，非独立窗口），用 06 dialog-open 语义记录。</p>
  <input id="modalInput" placeholder="DEMO_模态内输入">
  <button id="modalClose">关闭</button>
</div></div>
<script>
  document.getElementById('queryBtn').onclick=function(){
    document.getElementById('result').textContent='DEMO 已查询：'+document.getElementById('q').value;
  };
  var mask=document.getElementById('mask');
  document.getElementById('modalBtn').onclick=function(){ mask.style.display='flex'; };
  document.getElementById('modalClose').onclick=function(){ mask.style.display='none'; };
  document.getElementById('popBtn').onclick=function(){ window.open('/popup','DEMO_popC','width=600,height=400'); };
</script>`
  });
}

// ---------- 页面B：列表（另一模块） ----------
function pageB() {
  const items = ['DEMO_模块B-条目1', 'DEMO_模块B-条目2', 'DEMO_模块B-条目3']
    .map((t, i) => `<li data-id="b${i}">${t} <button class="bBtn">操作${i}</button></li>`).join('');
  return html({
    title: 'DEMO 页面B · 模块列表',
    body: `<div class="bar">DEMO 平台 · 页面B（模块列表）</div>
<p><span class="tag">origin-A 7124</span> 这是业务窗口 B，与 A 并行对照。</p>
<ul id="list">${items}</ul>
<button id="addBtn">新增条目</button>
<div id="bResult" style="margin-top:8px;color:#066"></div>
<script>
  document.querySelectorAll('.bBtn').forEach(function(b){
    b.onclick=function(){ document.getElementById('bResult').textContent='DEMO 已操作 '+b.textContent; };
  });
  document.getElementById('addBtn').onclick=function(){
    var ul=document.getElementById('list');
    var li=document.createElement('li'); li.textContent='DEMO_新增条目'; ul.appendChild(li);
  };
</script>`
  });
}

// ---------- popup C：独立业务弹窗（window.open 打开） ----------
function pagePopup() {
  return html({
    title: 'DEMO 弹窗C · 业务子窗',
    body: `<div class="bar">DEMO 弹窗C（window.open 打开的独立 page）</div>
<p><span class="tag">origin-A 7124</span> 这是 window.open 弹出的<strong>独立窗口</strong>，归属用 page-open 记录。</p>
<input id="cInput" placeholder="DEMO_弹窗内输入">
<button id="cBtn">弹窗内提交</button>
<div id="cResult" style="margin-top:8px;color:#066"></div>
<script>
  document.getElementById('cBtn').onclick=function(){
    document.getElementById('cResult').textContent='DEMO 弹窗已提交：'+document.getElementById('cInput').value;
  };
</script>`
  });
}

// ---------- iframe 父页：同源 iframe + 跨域 iframe ----------
function iframeParent() {
  return html({
    title: 'DEMO iframe 父页',
    body: `<div class="bar">DEMO iframe 父页（顶部 frame 渲染采集控件，iframe 内不渲染）</div>
<p><span class="tag">origin-A 7124</span> 顶部 frame 应只渲染 1 个采集控件；下方两个 iframe 内不应渲染（frame 门禁）。</p>
<h4>同源 iframe（7124，注入生效，内部点击应被捕获）</h4>
<iframe id="sameFrame" src="/iframe-same"></iframe>
<h4>跨域 iframe（7125，注入按冻结边界不生效，内部点击不进时间线）</h4>
<iframe id="crossFrame" src="http://127.0.0.1:${PORT_B}/cross-inner"></iframe>
<button id="parentBtn">父页按钮（顶部 frame 点击）</button>`
  });
}
function iframeSame() {
  return html({
    title: 'DEMO 同源 iframe',
    body: `<div style="padding:8px"><p>同源 iframe 内容</p>
<button id="sameBtn">同源iframe内按钮</button>
<input id="sameInput" placeholder="DEMO_iframe内输入"></div>`
  });
}
function iframeCross() {
  return html({
    title: 'DEMO 跨域 iframe',
    body: `<div style="padding:8px"><p>跨域 iframe 内容（origin-B 7125）</p>
<button id="crossBtn">跨域iframe内按钮</button>
<input id="crossInput" placeholder="DEMO_cross内输入"></div>`
  });
}

// ---------- 后台 timer 节流测量页 ----------
function throttlePage() {
  return html({
    title: 'DEMO 后台 timer 测量',
    body: `<div class="bar">DEMO 后台标签 setTimeout 节流测量</div>
<p>打开后本页会在前台/后台两种状态下各跑一串 setTimeout，把实测间隔回传 collector。</p>
<div id="out">running…</div>
<script>
(function(){
  var CFG = window.__acCfg || { url: 'http://127.0.0.1:${PORT_A}/ac' }; // 优先复用 glue 注入的 collector 地址
  function post(o){ try{ if(window.__acSend) return window.__acSend([o]); }catch(e){}
    fetch(CFG.url,{method:'POST',body:JSON.stringify([o]),keepalive:true,headers:{'Content-Type':'text/plain'}}).catch(function(){}); }
  function run(label, n){
    var t0=Date.now(), gaps=[], count=0;
    function step(){
      var now=Date.now(); var g=now-t0; t0=now;
      if(count>0) gaps.push(g);
      count++;
      document.getElementById('out').textContent=label+' count='+count;
      post({kind:'throttle.sample', label:label, gap:g, count:count, ts:Date.now(), page:{url:location.href}});
      if(count<n) setTimeout(step, 50);
      else post({kind:'throttle.done', label:label, gaps:gaps, min:Math.min.apply(null,gaps), max:Math.max.apply(null,gaps), avg:Math.round(gaps.reduce(function(a,b){return a+b;},0)/gaps.length), ts:Date.now(), page:{url:location.href}});
    }
    setTimeout(step, 50);
  }
  // 前台先跑，后台由 harness 切走焦点后调用 window.__runBg()
  window.__runFg=function(){ run('foreground', 20); };
  window.__runBg=function(){ run('background', 20); };
  if(window.__autoFg) window.__runFg();
})();
</script>`
  });
}

// ---------- 路由分发 ----------
function makeHandler(port) {
  return function (req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const u = req.url.split('?')[0];
    const send = (body, type) => {
      res.writeHead(200, { 'Content-Type': type || 'text/html; charset=utf-8' });
      res.end(body);
    };
    if (port === PORT_A) {
      if (u === '/' || u === '/a') return send(pageA());
      if (u === '/b') return send(pageB());
      if (u === '/popup') return send(pagePopup());
      if (u === '/iframe-parent') return send(iframeParent());
      if (u === '/iframe-same') return send(iframeSame());
      if (u === '/throttle') return send(throttlePage());
      if (u === '/ac') return send('collector-ok'); // collector 由 harness 另起
      return send('<h1>DEMO 404</h1>');
    } else {
      if (u === '/cross-inner') return send(iframeCross());
      if (u === '/ac') return send('collector-ok');
      return send('<h1>DEMO 404 (origin-B)</h1>');
    }
  };
}

if (require.main === module) {
  const sA = http.createServer(makeHandler(PORT_A));
  const sB = http.createServer(makeHandler(PORT_B));
  sA.listen(PORT_A, '127.0.0.1', () => console.log('[range] origin-A on http://127.0.0.1:' + PORT_A));
  sB.listen(PORT_B, '127.0.0.1', () => console.log('[range] origin-B on http://127.0.0.1:' + PORT_B));
}

module.exports = { PORT_A, PORT_B, makeHandler };
