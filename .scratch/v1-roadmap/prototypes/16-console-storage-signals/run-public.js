'use strict';
/**
 * 工单 16 原型 —— 公开站采集脚本
 * 3–5 个真实公开站，每站一轮操作（加载 + 滚动/输入/等待），采集 4 通道 console + 3 时点 storage。
 * 不可达/超时 → 降级登记（写 degraded 标记行，不报错退出）。不采内网。
 */
const fs = require('fs');
const path = require('path');
const { chromium, TimelineWriter, installConsoleChannels, installStoragePatch, captureStorageSnapshot, captureStorageWrites, captureStorageCdp } = require('./lib/capture-lib');

const OUT = path.join(__dirname, 'out', 'public');
fs.mkdirSync(OUT, { recursive: true });

// 采集期关闭页面/浏览器后，CDP 事件可能异步回调并抛 TargetClosedError —— 数据已落盘，属良性，吞掉以免中断循环。
process.on('uncaughtException', (e) => {
  if (e && /TargetClosed|context or browser has been closed/i.test(String(e.message))) return;
  console.error('UNCAUGHT', e); process.exit(1);
});
process.on('unhandledRejection', (e) => {
  if (e && /TargetClosed|context or browser has been closed/i.test(String(e && e.message))) return;
});

const SITES = [
  { name: 'cn.bing.com', url: 'https://cn.bing.com', heavySPA: true, steps: 'search' },
  { name: 'react.dev', url: 'https://react.dev', heavySPA: false, steps: 'scroll' },
  { name: 'vuejs.org', url: 'https://vuejs.org', heavySPA: false, steps: 'scroll' },
  { name: 'github.com', url: 'https://github.com', heavySPA: true, steps: 'scroll' },
  { name: 'developer.mozilla.org', url: 'https://developer.mozilla.org', heavySPA: false, steps: 'scroll' },
];

async function doRound(page, steps) {
  // 通用一轮：加载后等待稳定 + 滚动态 + 视站点做一步交互
  await page.waitForTimeout(2500);
  if (steps === 'search') {
    try {
      const box = await page.$('input[type="search"], #sb_form_q, input[name="q"]');
      if (box) { await box.click({ trial: false }).catch(() => {}); await box.fill('demo 天气').catch(() => {}); await page.keyboard.press('Enter').catch(() => {}); await page.waitForTimeout(2000); }
    } catch (e) {}
  }
  // 滚动制造页面变化（部分 SPA 会在变化时报日志）
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 600).catch(() => {}); await page.waitForTimeout(500); }
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
  await page.waitForTimeout(1500);
}

async function runSite(browser, site) {
  const rawDir = path.join(OUT, 'raw-' + site.name.replace(/[^a-z0-9.]/gi, '_'));
  fs.mkdirSync(rawDir, { recursive: true });
  const writer = new TimelineWriter(rawDir);
  const meta = { site: site.name, url: site.url, status: 'ok', degraded: false, note: '' };
  writer.write({ v: 1, seq: writer.next(), kind: 'meta.session', ts: Date.now(), recv: Date.now(), page: { url: site.url }, runNote: '16-public-' + site.name });
  const context = await browser.newContext({ acceptDownloads: false });
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  let consoleChannels, collected;
  try {
    await client.send('Log.enable');
    await client.send('Runtime.enable');
    installStoragePatch(page);
    collected = installConsoleChannels(page, client, writer, { url: site.url, title: site.name });
    await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await doRound(page, site.steps);
    // 三时点 storage
    await captureStorageSnapshot(page, writer, { url: site.url, title: site.name }, 'after-round');
    await captureStorageWrites(page, writer, { url: site.url, title: site.name }, 'after-round');
    await captureStorageCdp(client, context, writer, { url: site.url, title: site.name }, 'after-round');
  } catch (e) {
    meta.status = 'degraded';
    meta.degraded = true;
    meta.note = String(e && e.message || e);
    writer.write({ v: 1, seq: writer.next(), kind: 'meta.policy', ts: Date.now(), recv: Date.now(), page: { url: site.url }, degraded: true, reason: meta.note });
  }
  writer.close();
  await page.close().catch(() => {});
  await context.close().catch(() => {});
  console.log(`[public] ${site.name} -> ${meta.status} (${rawDir})`);
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  for (const site of SITES) {
    try { await runSite(browser, site); } catch (e) { console.error(`[public] ${site.name} FATAL`, e && e.message); }
  }
  await browser.close().catch(() => {});
  console.log('[public] ALL DONE');
  process.exit(0);
})().catch((e) => { console.error('PUBLIC ERROR', e); process.exit(1); });
