// 本地靶场 HTTP 服务（throwaway 原型用，绝不写 out/）
// 提供：重形态页（大表格/长列表/canvas地图）、长页面（fullPage截图测试）、XHR body 端点（body测试）
const http = require('http');

function heavyTable(rows) {
  let r = '';
  for (let i = 0; i < rows; i++) {
    r += `<tr><td>${i}</td><td>用户DEMO_${i}</td><td>字段${i % 7}</td><td>${(Math.random()*1000).toFixed(2)}</td><td>状态${i % 3}</td><td>备注文本DEMO_${i * 13}</td></tr>`;
  }
  return `<table id="big"><thead><tr><th>序号</th><th>名称</th><th>类型</th><th>数值</th><th>状态</th><th>备注</th></tr></thead><tbody>${r}</tbody></table>`;
}
function longList(n) {
  let r = '';
  for (let i = 0; i < n; i++) r += `<li>列表项DEMO_${i} 内容填充文本用于体积演示 ${Math.random().toString(36).slice(2,10)}</li>`;
  return `<ul id="list">${r}</ul>`;
}
function canvasMap() {
  return `<canvas id="map" width="1280" height="720"></canvas><script>
    const c=document.getElementById('map');const x=c.getContext('2d');
    function draw(t){x.clearRect(0,0,1280,720);x.fillStyle='#0a3';x.fillRect(0,0,1280,720);
      for(let i=0;i<200;i++){x.fillStyle='hsl('+((t/10+i*7)%360)+',60%,50%)';x.beginPath();
      x.arc(((i*53+t)%1280),((i*97+t*0.7)%720),8+ (i%5),0,7);x.fill();}
      requestAnimationFrame(draw);}
    requestAnimationFrame(draw);
  <\/script>`;
}

const PAGE = (opts) => `<!doctype html><html><head><meta charset="utf-8"><title>DEMO靶场</title>
<style>body{font-family:sans-serif}#big{width:100%;border-collapse:collapse}#big td,#big th{border:1px solid #ccc;padding:2px 6px}li{padding:2px}</style></head>
<body>
<h1>DEMO 重形态靶场（全假数据）</h1>
<h2>canvas 地图</h2>${canvasMap()}
<h2>大表格 ${opts.rows} 行</h2>${heavyTable(opts.rows)}
<h2>长列表 ${opts.list} 项</h2>${longList(opts.list)}
<div style="height:4000px"></div>
<button id="btn">DEMO按钮</button>
<script>document.getElementById('btn').addEventListener('click',()=>console.log('DEMO_click'));
  // 制造持续 DOM 变化（供视频/监听测试）
  setInterval(()=>{const d=document.createElement('div');d.textContent='tick '+Date.now();d.className='tick';document.body.appendChild(d);},200);
</script>
</body></html>`;

const LONG = `<!doctype html><html><head><meta charset="utf-8"><title>DEMO长页</title>
<style>body{margin:0} .b{height:40px;border-bottom:1px solid #eee}</style></head>
<body><h1>DEMO 长页面 fullPage 测试</h1>${Array.from({length:500},(_,i)=>`<div class="b">区块DEMO_${i} 填充文本 ${i} ${(i*7919).toString(36)} 用于体积演示</div>`).join('')}</body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/') { res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}); res.end(PAGE({rows:10000, list:2000})); return; }
  if (u.pathname === '/long') { res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}); res.end(LONG); return; }
  if (u.pathname === '/xhr') {
    const n = Math.max(0, Math.min(20*1024*1024, parseInt(u.searchParams.get('size')||'1024')));
    const payload = JSON.stringify({ seq: 'DEMO_'+Date.now(), data: 'X'.repeat(Math.max(0,n-40)) , note:'DEMO假负载全为填充字符无真实凭证'});
    res.writeHead(200,{'Content-Type':'application/json'}); res.end(payload); return;
  }
  if (u.pathname === '/ws-info') { res.writeHead(200,{'Content-Type':'text/plain'}); res.end('DEMO'); return; }
  res.writeHead(404); res.end('not found');
});

const port = process.env.PORT || 18775;
server.listen(port, () => console.log('DEMO range listening on http://127.0.0.1:'+port));
module.exports = { server, port };
if (require.main === module) { /* keep alive handled by listen */ }
