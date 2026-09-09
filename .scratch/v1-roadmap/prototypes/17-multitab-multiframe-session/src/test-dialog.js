'use strict';
const http = require('http');
const { chromium } = require('D:/development/网页采集/.scratch/v1-roadmap/prototypes/07-dom-semantic-format/node_modules/playwright');
const { buildGlue } = require('./inject-glue.js');
const range = require('../range/server.js');
const BASE = `http://127.0.0.1:${range.PORT_A}`;

(async () => {
  const sA = http.createServer(range.makeHandler(range.PORT_A));
  const sB = http.createServer(range.makeHandler(range.PORT_B));
  await new Promise((r) => { sA.listen(range.PORT_A, '127.0.0.1', r); });
  await new Promise((r) => { sB.listen(range.PORT_B, '127.0.0.1', r); });

  // 简易 collector，抓 dialog 事件并打印
  const httpc = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/ac') {
      let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
        try { JSON.parse(b).forEach((e) => { console.log('RECV', e.kind, e.dialog ? JSON.stringify(e.dialog) : ''); }); } catch (e) {}
        res.writeHead(204); res.end();
      });
      return;
    }
    res.writeHead(200); res.end('ok');
  });
  await new Promise((r) => httpc.listen(7139, '127.0.0.1', r));
  const url = 'http://127.0.0.1:7139/ac';

  const ctx = await chromium.launchPersistentContext('/tmp/t-dialog', { channel: 'msedge', headless: true });
  await ctx.addInitScript(buildGlue(url));
  ctx.on('page', (p) => p.on('console', (m) => { if (/ac-glue|ac-float/.test(m.text())) console.log('PAGE>', m.text()); }));
  const page = await ctx.newPage();
  await page.goto(BASE + '/a');
  await page.click('#modalBtn');
  await new Promise((r) => setTimeout(r, 800));
  // 直接检查 DOM 状态 + 手动调一次 scan（不可见，改为读元素）
  const dom = await page.evaluate(() => {
    const m = document.getElementById('mask');
    const cs = getComputedStyle(m);
    return { display: cs.display, w: m.getBoundingClientRect().width, h: m.getBoundingClientRect().height, op: cs.opacity };
  });
  console.log('DOM mask=', JSON.stringify(dom));
  const probe = await page.evaluate(() => {
    const cands = document.querySelectorAll('[role="dialog"],[aria-modal="true"],.modal,.modal-mask');
    const out = [];
    cands.forEach((el) => {
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const vis = rect.width > 0 && rect.height > 0 && cs.display !== 'none' && parseFloat(cs.opacity || '1') > 0.01 && (el.offsetParent !== null || (el.className && /mask/.test(el.className)));
      out.push({ cls: el.className, w: rect.width, h: rect.height, disp: cs.display, off: el.offsetParent !== null, vis });
    });
    return { count: cands.length, out };
  });
  console.log('PROBE', JSON.stringify(probe));
  await page.click('#modalClose');
  await new Promise((r) => setTimeout(r, 500));
  await ctx.close();
  sA.close(); sB.close(); httpc.close();
  process.exit(0);
})();
