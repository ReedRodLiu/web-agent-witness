/**
 * probe-pna-https.js —（2026-09-05 改造）传输桥验证探针
 *
 * 历史：本探针原名 PNA 验证——实证 https 公开源 → 127.0.0.1 的 fetch 被 Chromium Private
 * Network Access 硬拦（collector 预检响应加 Access-Control-Allow-Private-Network 亦无效，
 * direct: "fail: Failed to fetch"），由此把 01 定案的 V1 终态传输（CDP Runtime.addBinding）
 * 提前落到 06 原型：context.exposeBinding('__acSend')，三段 glue bridge 优先、fetch 回退。
 *
 * 现验证：https 公开源上 bridge 通路对 01（操作事件）/06（snap.suggest）两段 glue 均可达。
 * 预期：PASS（bridge present=true、direct=received、dom-change≥1、click≥1）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

const AC_DIR = path.join(__dirname, '..', '01-action-capture');
const { buildGlue } = require(path.join(AC_DIR, 'capture.js'));
const { buildSnapGlue } = require('./src/snap-glue-injection.js');

(async () => {
  const got = [];
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext();
  await context.exposeBinding('__acSend', (source, payload) => {
    (Array.isArray(payload) ? payload : [payload]).forEach((r) => got.push(r));
    return null;
  });

  const page = await context.newPage();
  await context.addInitScript(buildGlue('http://127.0.0.1:9/ac')); // fallback 端口故意不可达
  await context.addInitScript(buildSnapGlue('http://127.0.0.1:9/ac'));
  await page.goto('https://example.com/');
  await page.waitForTimeout(800);

  const bridgePresent = await page.evaluate(() => typeof window.__acSend === 'function');
  await page.evaluate(() => window.__acSend([{ kind: 'bridge.probe.direct' }]));
  await page.mouse.click(200, 200); // trusted 点击 → 01 glue click 事件
  await page.evaluate(() => {
    const d = document.createElement('div');
    for (let i = 0; i < 10; i++) d.appendChild(document.createElement('p'));
    document.body.appendChild(d);
  }); // 显著 DOM 变化 → 06 glue dom-change suggest
  await page.waitForTimeout(1800);

  const kinds = {};
  got.forEach((r) => {
    const k = r.kind === 'snap.suggest' ? 'snap.suggest:' + r.why : r.kind;
    kinds[k] = (kinds[k] || 0) + 1;
  });
  const pass = bridgePresent && kinds['bridge.probe.direct'] >= 1 && kinds['click'] >= 1 && kinds['snap.suggest:dom-change'] >= 1;
  console.log(JSON.stringify({ bridgePresent, totalReceived: got.length, kinds }, null, 1));
  console.log(pass ? 'BRIDGE-PROBE: ✅ PASS（https 上 01/06 双段 glue 经 bridge 可达）' : 'BRIDGE-PROBE: ❌ FAIL');
  await browser.close();
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error('PROBE ERROR', e); process.exit(1); });
