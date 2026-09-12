/**
 * fixture/demo-driver-storage.js — Storage 实验台（票 09）的 demo 驱动（**测试脚手架**）
 *
 * 定位：打开存储取样页，等页内脚本写完 LocalStorage / SessionStorage 键，再留足静默窗口让
 * `nav` 触发的首个快照结算（稳定判据 QUIET_SIG_MS=800 + 轮询 + 截图 + 结构 + 随快照采 storage），
 * 然后交回采集子进程按 `--demo-stop` 收尾。
 *
 * 契约（与 capture-child.ts 的 demo 路径对齐）：CommonJS 导出 `async function(page, d)`；`d = { url, stopMode }`。
 * 本文件读写的是**靶场约定**的键名（脚手架许可）；框架代码（src/）不得引用这些键名。
 */
'use strict';

module.exports = async function demoDriverStorage(page, d) {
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
  // 等页内脚本写完业务键（幂等；写不完也如实继续）
  await page
    .waitForFunction(
      () => {
        try {
          return !!localStorage.getItem('access_token') && !!sessionStorage.getItem('session_id');
        } catch (e) {
          return false;
        }
      },
      undefined,
      { timeout: 10000 },
    )
    .catch(() => console.log('[driver-storage] 等待存储键超时（如实继续）'));
  // 留足静默窗口：nav 快照结算（800ms 静默 + 300ms 轮询）→ 截图 → 结构 → 随快照采 storage
  await wait(2600);
  // 点一次「记一条业务日志」按钮：点击触发的业务日志在单通道下应恰好一条（双开 CDP 会翻倍）
  await page.click('#log-once', { timeout: 4000 }).catch(() => console.log('[driver-storage] 未找到 #log-once（如实继续）'));
  await wait(800);
  console.log('[driver-storage] 存储取样演练结束');
  // 结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
