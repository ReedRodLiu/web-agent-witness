/**
 * probe-float-init.js — 临时诊断探针（throwaway，不入库交付物）
 *
 * 目的：实证 float-ui-injection.js 在 document-start 注入阶段的真实行为——
 *   假设：head/documentElement 为 null 时 appendChild(style) 抛 TypeError，
 *   整个 uiBody IIFE 中止 → 悬浮控件从未渲染。
 * 用法：cd 05DIR && node probe-float-init.js
 * 预期：
 *   - 修复前：errors 含 TypeError；hasRoot=false
 *   - 修复后：errors=[]；hasRoot=true；tabText="录"
 */
'use strict';

const { chromium } = require('playwright');
const { buildFloatUi } = require('./src/float-ui-injection.js');

const FIXTURE = 'file:///D:/development/网页采集/.scratch/v1-roadmap/prototypes/01-action-capture/out/probe-fixture.html';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleLines = [];
  const errors = [];
  page.on('console', (m) => consoleLines.push(m.type() + ': ' + m.text()));
  page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));

  await context.addInitScript(buildFloatUi('http://127.0.0.1:9/ac')); // 端口故意不可达：fetch 静默失败即可
  await page.goto(FIXTURE);
  await page.waitForTimeout(800);

  const state = await page.evaluate(() => ({
    readyState: document.readyState,
    flag: window.__acFloatUi || null,
    hasRoot: !!document.getElementById('ac-float'),
    tabText: (document.querySelector('#ac-float .ac-tab') || {}).textContent || null,
  }));
  console.log(JSON.stringify({ state, errors, consoleLines }, null, 2));
  await browser.close();
})().catch((e) => { console.error('PROBE ERROR', e); process.exit(1); });
