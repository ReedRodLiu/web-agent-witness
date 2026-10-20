/**
 * fixture/demo-driver-replica.js — 复刻补采形态页的 demo 驱动（**测试脚手架**；票 #65）
 *
 * 打开 `/replica-lab`，等待资源请求与首个稳定快照结算；再点一次主控件制造第二个候选。
 * 结束由采集子进程按 `--demo-stop` 统一走 finalize（不在此处收尾）。
 */
'use strict';

module.exports = async function demoDriverReplica(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const wait = (ms) => page.waitForTimeout(ms);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  // 资源（css/js/font/wasm/fetch/image）与 iframe 完成；稳定判据（QUIET_SIG_MS=800）后再留余量。
  await wait(3600);
  const primary = page.locator('[data-demo-primary]');
  if ((await primary.count()) > 0) {
    await primary.first().click({ timeout: 4000 }).catch(function () {});
  }
  await wait(1500);
  console.log('[driver-replica] 复刻补采演练结束');
};
