// .scratch/t20-review-4/slow-server.mjs — 第四轮复审自研「慢启动」靶场（只读复审工装）
// 目的：让 capture-child 的启动窗口（context 建立 → 首行 meta.session 落盘）稳定变长，
// 从而在**同一窗口长度**下做「修复态 vs 等价修复前态」的真机 A/B（否则窗口太短、复现靠运气）。
// 用法: SLOW_MS=6000 PORT=8791 node .scratch/t20-review-4/slow-server.mjs
import http from 'http';

const delay = Number(process.env.SLOW_MS || 6000);
const port = Number(process.env.PORT || 8791);

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>SLOW-TARGET</title></head>
<body>
<h1>slow target</h1>
<form id="f" method="post" action="/submitted">
  <input name="q" value="x">
  <button id="b" type="submit">go</button>
</form>
<script>
  // 载入后立即真实点击 submit 按钮（触发框架注入脚本的 submit 事件 → 派生 submit-before 快照）
  window.addEventListener('load', function () {
    setTimeout(function () { document.getElementById('b').click(); }, 30);
  });
</script>
</body></html>`;

http
  .createServer((req, res) => {
    const isDoc = req.url === '/' || req.url === '/index.html';
    const wait = isDoc ? delay : 0;
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(PAGE);
    }, wait);
  })
  .listen(port, '127.0.0.1', () => console.log('slow-server on ' + port + ' documentDelay=' + delay + 'ms'));
