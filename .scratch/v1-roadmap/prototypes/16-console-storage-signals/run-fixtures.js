'use strict';
/**
 * 工单 16 原型 —— 本地 fixture 运行器
 * 内嵌本地 http 服务（localhost）以激活 CDP DOMStorage / Network.getCookies（含 HttpOnly 对照）。
 * 全 DEMO_* 假值，不引入真实凭证、不采内网。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, TimelineWriter, installConsoleChannels, installStoragePatch, captureStorageSnapshot, captureStorageWrites, captureStorageCdp } = require('./lib/capture-lib');

const FIXTURE_DIR = path.join(__dirname, 'fixtures');
const OUT = path.join(__dirname, 'out', 'fixtures');

// 简易静态服务：serve fixtures/；对 storage-page.html 额外下发一个 HttpOnly Cookie（仅 CDP 能读）
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/console-storm.html';
      const fp = path.join(FIXTURE_DIR, path.basename(p));
      fs.readFile(fp, (err, buf) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        if (p === '/storage-page.html') {
          res.setHeader('Set-Cookie', 'demo_httponly=DEMO_HTTPONLY_abc123; Path=/; HttpOnly; Max-Age=3600');
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buf);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function run(url, rawSub, opts) {
  const rawDir = path.join(OUT, rawSub);
  fs.mkdirSync(rawDir, { recursive: true });
  const writer = new TimelineWriter(rawDir);
  const pageInfo = { url, title: 'DEMO-fixture' };
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('Log.enable');
  await client.send('Runtime.enable');
  installStoragePatch(page);
  installConsoleChannels(page, client, writer, pageInfo);

  await page.goto(url, { waitUntil: 'load' });
  // 等待 fixture 自标记完成
  await page.waitForFunction(() => window.__DEMO_STORM_DONE__ !== undefined || window.__DEMO_STORAGE_DONE__ === true, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400); // 让 runtime token / pageerror 落盘

  // 三时点 storage 采集
  await captureStorageSnapshot(page, writer, pageInfo, 'after-load');
  await captureStorageWrites(page, writer, pageInfo, 'after-load');
  await captureStorageCdp(client, context, writer, pageInfo, 'after-load');

  writer.close();
  await page.close();
  console.log(`[fixture] ${rawSub} 完成 -> ${rawDir}`);
}

let browser, context;
(async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  browser = await chromium.launch({ headless: true, channel: 'msedge' });
  context = await browser.newContext();

  await run(`${base}/console-storm.html?n=3000`, 'raw-storm');
  await run(`${base}/storage-page.html`, 'raw-storage');

  await context.close();
  await browser.close();
  server.close();
  console.log('[fixture] ALL DONE');
})().catch((e) => { console.error('FIXTURE ERROR', e); process.exit(1); });
