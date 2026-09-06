/**
 * probe-debug-suggests.js — 临时诊断（throwaway）：用真实 collector 抓 snap.suggest 序列
 */
'use strict';
const http = require('http');
const { chromium } = require('playwright');
const { buildSnapGlue } = require('./src/snap-glue-injection.js');

const FIXTURE = 'file:///D:/development/网页采集/.scratch/v1-roadmap/prototypes/06-snapshot-triggering/fixture.html';

(async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (req.method === 'POST' && req.url === '/ac') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        res.writeHead(204); res.end();
        try {
          const arr = JSON.parse(body);
          if (Array.isArray(arr)) arr.forEach((e) => seen.push({ t: Date.now(), kind: e.kind, why: e.why, mag: e.mag }));
        } catch (err) {}
      });
      return;
    }
    res.writeHead(200); res.end('ok');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/ac';

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  await context.addInitScript(buildSnapGlue(url));
  const t0 = Date.now();
  await page.goto(FIXTURE);
  await page.waitForTimeout(2500);
  console.log('载入期 suggests:', JSON.stringify(seen.map((s) => ({ dt: s.t - t0, why: s.why, mag: s.mag })), null, 1));
  await page.click('#ta');
  await page.type('#ta', 'hello');
  await page.click('h1');
  await page.waitForTimeout(2500);
  console.log('编辑态 suggests:', JSON.stringify(seen.slice(-6).map((s) => ({ dt: s.t - t0, why: s.why })), null, 1));
  console.log('errors:', errors);
  await browser.close();
  server.close();
  process.exit(0);
})().catch((e) => { console.error('DEBUG ERROR', e); process.exit(1); });
