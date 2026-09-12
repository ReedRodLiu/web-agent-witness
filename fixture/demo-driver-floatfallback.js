/**
 * fixture/demo-driver-floatfallback.js — B1 收口专用 demo 驱动（**测试脚手架**）
 *
 * 目的：让采集子进程在 demo 模式 `--demo-stop float` 下**无法点中悬浮「结束采集」按钮**，
 * 从而走到 capture-child.ts 的兜底入口 `requestFinalize('float-stop-fallback')`，
 * 与「真点了悬浮按钮」（页面内 meta.stop → `float-stop`）区分开（A9 门禁薄弱面）。
 *
 * 做法：等浮层初始化后，把 `#ac-float [data-act="stop"]` 从 DOM 移除。capture-child 随后
 * `mainPage.click('#ac-float [data-act="stop"]')` 超时抛错 → 被 catch → float-stop-fallback。
 *
 * 常规业务操作一概不做（本场景只验证门禁兜底分支，不关心采集内容）。
 * 契约见 demo-driver.js 头部：CommonJS 导出 `async function(page, d)`。
 */
'use strict';

module.exports = async function (page, d) {
  await page.waitForSelector('#ac-float', { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => {
    const el = document.querySelector('#ac-float [data-act="stop"]');
    if (el) el.remove();
  });
};
