/**
 * fixture/demo-driver-download-short.js — 下载通道的**极简**驱动（测试脚手架；票 10）
 *
 * 用途：为两类必须用注入驱动的断言提供快速 run（各 ~10s，避免整轮靶场）：
 *  ① **会话聚合配额**：注入小 `sessionQuotaBytes` 后连下两个文本白名单文件 → 第二个回落「不落完整文件」；
 *  ② **失败分支**：注入 `AC_DOWNLOAD_FAULT_JSON` 驱动 `failed(stage=archival)` / `failed(stage=browser)`
 *     （本环境真实 Chromium 把「服务端中途断开」一律报为 `canceled`，磁盘写失败也无法在靶场合成）。
 *
 * 只做两次小文本下载（快），返回后由采集子进程按 `--demo-stop float` 收尾。
 * 引用 fixture/server.js 的选择器属被操作对象驱动（脚手架许可）；框架不得引用。
 */
'use strict';

module.exports = async function demoDriverDownloadShort(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const base = new URL(url).origin;
  await page.goto(base + '/dl-lab', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#dl-csv', { timeout: 8000 });
  for (const sel of ['#dl-csv', '#dl-json']) {
    const dp = page.waitForEvent('download', { timeout: 30000 });
    await page.click(sel);
    const download = await dp;
    await download.path().catch(() => {});
    await page.waitForTimeout(500);
  }
  console.log('[driver-dl-short] 两次小文本下载演练结束');
};
