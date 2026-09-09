'use strict';
/*
 * measure-settle-playwright.js — Q1 真实测量（Playwright + msedge headless）
 *
 * 驱动 fixtures/morphologies.html，对每类形态以「冻结默认 800/300/3000」与「候选 400 / 1500」
 * 真实测量 captureT（触发→拍照耗时），与 sim-quiet-sig.js 的确定性仿真交叉印证。
 * 纪律：本地靶场 127.0.0.1 / file://；DEMO_* 假值；不采内网；不写 V1 框架代码。
 */
const fs = require('fs');
const path = require('path');
const PW = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/06-snapshot-triggering/node_modules/playwright';
const { chromium } = require(PW);
const FIXTURE = 'file://' + path.resolve(__dirname, '..', 'fixtures', 'morphologies.html').replace(/\\/g, '/');
const OUT = path.join(__dirname, '..', 'out', 'q1-playwright-measure.json');

const MORPHS = ['heavyTable', 'longList', 'skeleton', 'chunked', 'lateSettle'];
const QS = [400, 800, 1500];

(async () => {
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: 'msedge' });
  } catch (e) {
    console.log('PLAYWRIGHT_LAUNCH_FAIL', e.message.split('\n')[0]);
    fs.writeFileSync(OUT, JSON.stringify({ degraded: true, reason: 'launch_fail', detail: e.message.split('\n')[0] }, null, 2));
    process.exit(0);
  }
  const page = await browser.newPage();
  await page.goto(FIXTURE);
  await page.waitForFunction('window.__ready === true', { timeout: 10000 });

  const results = {};
  for (const m of MORPHS) {
    results[m] = {};
    for (const qs of QS) {
      const r = await page.evaluate(([name, q]) => window.runMorphology(name, { QUIET_SIG: q }), [m, qs]);
      results[m][qs] = r;
      await page.waitForTimeout(200);
    }
  }
  await browser.close();
  fs.writeFileSync(OUT, JSON.stringify({ fixture: FIXTURE, params: { QUIET_ANY: 300, MAX_WAIT: 3000, QUIET_SIG: QS }, results }, null, 2));
  console.log(JSON.stringify({ fixture: FIXTURE, results }, null, 2));
})();
