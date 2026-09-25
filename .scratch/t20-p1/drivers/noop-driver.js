// .scratch/t20-p1/drivers/noop-driver.js — 不做任何业务的探测驱动（票 20 P-1 诊断工装）
// 契约与 fixture/demo-driver.js 一致：module.exports = async (page, d) => {...}
// 仅打印探测读数，不接管采集器、不调用框架 API（与 R3 彩排用的 driver-noop 同形）。
'use strict';

module.exports = async function noopDriver(page, d) {
  const url = d && d.url ? String(d.url) : '';
  console.log('[probe] target=' + url);
  try {
    console.log('[probe] 实际落地 url=' + page.url());
    console.log('[probe] 页面 title=' + (await page.title()));
  } catch (e) {
    console.log('[probe] 读取页面失败：' + String((e && e.message) || e));
  }
};
