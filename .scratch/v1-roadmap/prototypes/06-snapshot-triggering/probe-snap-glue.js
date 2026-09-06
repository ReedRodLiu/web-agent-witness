/**
 * probe-snap-glue.js — 06 注入层安全探针（throwaway，模式同 05 probe-float-init.js）
 *
 * 目的：实证 snap-glue（第三段注入）在 document-start 的行为安全——
 *   - 不触碰 DOM（无 appendChild），预期 pageerror = []；
 *   - __acSnapGlue 守卫生效、__acSnapState 存在（含 lastLongTask）；
 *   - 弹窗 hidden 切换后 800ms 内发出 dialog-open 建议（fetch 不可达静默失败，
 *     用 window.__acSnapState.lastWhy 观察）。
 *   - 回归背景（2026-09-05 首跑 FAIL 根因）：标准 MutationRecord 无 newValue 属性，
 *     需 attributeOldValue + oldValue/getAttribute 对比；rAF 帧数不可作活动判据（已弃用）。
 * 用法：cd 06DIR && node probe-snap-glue.js
 * 预期：PASS（errors=[]、flag=true、state 存在、lastWhy=dialog-open）
 */
'use strict';

const { chromium } = require('playwright');
const { buildSnapGlue } = require('./src/snap-glue-injection.js');

const FIXTURE = 'file:///D:/development/网页采集/.scratch/v1-roadmap/prototypes/06-snapshot-triggering/fixture.html';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));

  await context.addInitScript(buildSnapGlue('http://127.0.0.1:9/ac')); // 端口故意不可达：fetch 静默失败即可
  await page.goto(FIXTURE);
  await page.waitForTimeout(600);

  const before = await page.evaluate(() => ({
    flag: window.__acSnapGlue || null,
    state: window.__acSnapState ? {
      lastAny: window.__acSnapState.lastAny > 0,
      lastSig: window.__acSnapState.lastSig > 0,
      hasLongTaskField: 'lastLongTask' in window.__acSnapState
    } : null
  }));

  // 触发一次重要状态：打开弹窗（hidden 移除）
  await page.click('#btn-dialog');
  await page.waitForTimeout(1000); // 聚合窗口 400ms + 余量
  const after = await page.evaluate(() => ({
    lastWhy: window.__acSnapState.lastWhy,
    lastSigSet: window.__acSnapState.lastSig > 0
  }));

  const pass = errors.length === 0 && before.flag && before.state && before.state.lastAny &&
    before.state.hasLongTaskField && after.lastWhy === 'dialog-open';
  console.log(JSON.stringify({ pass, errors, before, after }, null, 2));
  console.log(pass ? 'PROBE: ✅ PASS' : 'PROBE: ❌ FAIL');
  await browser.close();
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error('PROBE ERROR', e); process.exit(1); });
