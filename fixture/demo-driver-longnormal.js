/**
 * fixture/demo-driver-longnormal.js — 票 07 修复「普通页面也补长图」的 demo 驱动（**测试脚手架**）
 *
 * 定位：在真实浏览器里打开 `fixture/server.js` 的**普通长页面**（`/long-normal`，文档高约 2400px，
 * **> 视口高度但 < 16384px**），使「普通页面（文档高度 > 视口高度）也应低频补一张 fullPage 长图」
 * 这一裁定口径可被 run 目录产物断言（`snap.mark.longShot.chunkCount = 1`、`pageHeightPx < 16384`）。
 *
 * 契约（与 capture-child.ts 的 demo 路径对齐）：CommonJS 导出 `async function(page, d)`；
 * `d = { url, stopMode }`；结束由采集子进程按 stopMode 统一走三入口同路 finalize。
 * 本文件引用 fixture 的选择器 —— 属**被操作对象驱动**（脚手架许可）；框架代码（src/）不得引用。
 */
'use strict';

module.exports = async function demoDriverLongNormal(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver-longnormal] ✓ ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver-longnormal] ✗ ' + name + ' → ' + msg.slice(0, 160));
    }
  };

  await step('打开普通长页面', async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#ln-tail', { timeout: 8000 });
    // 等首个自动快照（nav）结算：稳定判据（~800ms）+ 轮询 + 截图 + 长图补拍
    await page.waitForTimeout(3200);
  });

  console.log('[driver-longnormal] 演练结束：' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
