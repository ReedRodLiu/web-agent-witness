/**
 * fixture/demo-driver-quick.js — 极短驱动（**测试脚手架**）
 *
 * 定位：只等页面就绪便交还控制权，供「不需要业务操作、只需一次完整 run」的用例使用
 * （例如票 07 的 `video.encoder-fail` 注入分支：只要求真实浏览器的启动/收尾链路，
 * 不需要长会话或多次操作）。属于**被操作对象驱动**，框架代码不得引用本文件的任何假设。
 *
 * 契约：CommonJS 导出 `async function(page, d)`；`d = { url, stopMode }`。
 */
'use strict';

module.exports = async function demoDriverQuick(page, d) {
  const url = d && d.url ? String(d.url) : '';
  try {
    if (url) await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 8000 });
  } catch (e) {
    console.log('[driver-quick] 导航未完成（不阻塞）：' + String((e && e.message) || e).slice(0, 120));
  }
  await page.waitForTimeout(1200);
  console.log('[driver-quick] 已完成（等待采集子进程按 stopMode 收尾）');
};
