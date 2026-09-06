/** throwaway 探针：观察 Playwright 网络事件次序与 timing 可得性（用完即删） */
'use strict';
const path = require('path');
const http = require('http');
const { chromium } = require(path.join(__dirname, '..', '07-dom-semantic-format', 'node_modules', 'playwright'));

(async () => {
  const srv = http.createServer((q, s) => {
    if (q.url === '/api') { setTimeout(() => { s.writeHead(200, { 'Content-Type': 'application/json' }); s.end(JSON.stringify({ ok: 1 })); }, 200); return; }
    s.writeHead(200, { 'Content-Type': 'text/html' }); s.end('<html><body>probe</body></html>');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  const ctx = await chromium.launchPersistentContext(path.join(__dirname, 'profile'), { channel: 'msedge', headless: true });
  const page = ctx.pages()[0] || (await ctx.newPage());
  const ev = [];
  const T = (r) => { try { const t = r.timing(); return { start: t.startTime > 0 ? 1 : 0, reqStart: t.requestStart, respStart: t.responseStart, respEnd: t.responseEnd }; } catch (e) { return 'ERR:' + e.message.slice(0, 40); } };
  page.on('request', (r) => ev.push(['request', r.url().slice(-25), JSON.stringify(T(r))]));
  page.on('response', (r) => ev.push(['response', r.url().slice(-25), JSON.stringify(T(r.request()))]));
  page.on('requestfinished', (r) => {
    let st = 'NO-RESP';
    try { const resp = r.response(); st = resp ? ('status=' + resp.status() + ' mime=' + (resp.headers()['content-type'] || '')) : 'response()=null'; } catch (e) { st = 'ERR:' + e.message.slice(0, 40); }
    ev.push(['finished', r.url().slice(-25), JSON.stringify(T(r)), st]);
  });
  page.on('requestfailed', (r) => ev.push(['failed', r.url().slice(-25)]));
  await page.goto('http://127.0.0.1:' + port + '/probe');
  await page.evaluate((u) => fetch(u).then((r) => r.json()), 'http://127.0.0.1:' + port + '/api');
  await new Promise((r) => setTimeout(r, 900));
  ev.forEach((e) => console.log(e.join(' | ')));
  await ctx.close(); srv.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
