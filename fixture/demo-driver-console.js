/**
 * fixture/demo-driver-console.js — Console 实验台（票 09）的 demo 驱动（**测试脚手架**）
 *
 * 定位：在真实浏览器里打开话痨页，等页面把分级日志输出完毕（`document.title === 'CONSOLE-DONE'`），
 * 再留一段静默让 Node 侧 console 事件结算，然后交回采集子进程按 `--demo-stop` 收尾。
 *
 * **不重复导航**：采集子进程已在驱动之前导航到目标页（页内脚本随解析同步执行完毕），故此处仅在
 * URL 不一致时才导航——避免二次加载把分级日志翻倍，保证「全留级别计数」「单通道计数」可精确断言。
 *
 * 契约（与 capture-child.ts 的 demo 路径对齐）：CommonJS 导出 `async function(page, d)`；`d = { url, stopMode }`。
 * 本文件引用的是**靶场约定**（页面标题），不是框架假设；框架代码（src/）不得引用。
 */
'use strict';

module.exports = async function demoDriverConsole(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const wait = (ms) => page.waitForTimeout(ms);

  const cur = (() => {
    try {
      return page.url() || '';
    } catch (e) {
      return '';
    }
  })();
  if (url && cur !== url) await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});
  // 等页面输出完毕（输出完毕才置 CONSOLE-DONE）
  await page
    .waitForFunction(() => document.title === 'CONSOLE-DONE', undefined, { timeout: 30000 })
    .catch(() => console.log('[driver-console] 等待 CONSOLE-DONE 超时（如实继续）'));
  // 让 Node 侧 console/pageerror 事件结算（避免收尾抢先丢尾部日志）
  await wait(1500);
  console.log('[driver-console] 话痨输出演练结束');
  // 结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
