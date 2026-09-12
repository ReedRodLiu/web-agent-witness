/**
 * fixture/demo-driver-download.js — 下载通道 demo 驱动（**测试脚手架**，非框架代码；票 10）
 *
 * 定位：仅用于自动跑一轮「下载实验台」的操作，让 `download.record` 的完整生命周期（finished /
 * canceled / interrupted / 可疑）、四类 sourceType、三档保存策略（默认嗅探 / 白名单完整落盘 / 采样兜底）
 * 在**真实浏览器 + 真实 Playwright 下载通道**下被驱动出来（供只读 run 目录产物的端到端断言）。
 *
 * 本文件引用 fixture/server.js 的选择器（`#dl-csv` / `#dl-blob` …），属**被操作对象驱动**（脚手架许可）；
 * 框架代码（src/）不得引用这些选择器，也不得假设站点形态（「实验台在 /dl-lab」这一假设只存在于本文件）。
 *
 * 契约（与 capture-child.ts 的 demo 路径对齐）：
 *   - CommonJS 导出 `async function(page, d)`；`page` 已导航到 `d.url`；
 *   - `d = { url, stopMode }`；结束由采集子进程按 stopMode 统一走三入口同路 finalize；
 *   - 只执行业务操作（点击 / 取消），不接管采集器、不调用任何框架 API。
 *
 * 顺序有讲究：**「会话结束仍未完成」的下载放在最后一步**——驱动返回后采集立即收尾，
 * 该下载仍在进行中 → 框架如实记 `interrupted`（不确定终态不伪装成 finished）。
 */
'use strict';

module.exports = async function demoDriverDownload(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const base = new URL(url).origin;
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver-dl] ✓ ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver-dl] ✗ ' + name + ' → ' + msg.slice(0, 160));
    }
  };

  /** 点一个会触发下载的元素，等浏览器写盘完成（让框架能记到 finished）。 */
  const fire = async (selector, settleMs) => {
    const dp = page.waitForEvent('download', { timeout: 60000 });
    await page.click(selector);
    const download = await dp;
    await download.path().catch(() => {});
    await page.waitForTimeout(settleMs || 400);
  };

  await step('打开下载实验台', async () => {
    await page.goto(base + '/dl-lab', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#dl-csv', { timeout: 8000 });
  });

  // ---- 四类 sourceType ----
  await step('CSV 附件（content-disposition / 文本白名单完整落盘）', async () => { await fire('#dl-csv'); });
  await step('JSON 附件（content-disposition）', async () => { await fire('#dl-json'); });
  await step('XML 附件（content-disposition）', async () => { await fire('#dl-xml'); });
  await step('二进制附件（默认校验和+嗅探，不存完整文件）', async () => { await fire('#dl-bin'); });
  await step('文件名含身份标识（suggestedFilenameRedacted 掩码预览）', async () => { await fire('#dl-name'); });
  await step('带鉴权参数下载（token-url + capture-time 阻断）', async () => { await fire('#dl-token'); });
  await step('表单提交导出（form-submit）', async () => { await fire('#dl-form-btn', 600); });
  await step('页面内 Blob 下载（a-download-blob / requestSeq=null）', async () => { await fire('#dl-blob'); });

  // ---- 三档保存策略中的「采样兜底」（52MB ≥ 冻结阈值 50MB）----
  await step('52MB 大文件（≥50MB 采样截断 ≤1MB）', async () => { await fire('#dl-big', 1500); });

  // ---- 用户取消 ----
  await step('慢速大文件 → 取消（canceled）', async () => {
    const dp = page.waitForEvent('download', { timeout: 60000 });
    await page.click('#dl-slow');
    const download = await dp;
    await download.cancel();
    await page.waitForTimeout(800); // 让框架记到 canceled 终态
  });

  // ---- 浏览器拦截（sandbox iframe 内导航到附件：不派发 download 事件）----
  await step('沙箱 iframe 内下载（浏览器拦截：无 download 事件）', async () => {
    await page.click('#dl-blocked');
    await page.waitForTimeout(2400); // 超过框架的预期下载宽限（1500ms）
  });

  // ---- 会话结束仍未完成（驱动返回后立即收尾 → interrupted）----
  await step('慢速大文件 → 不等待（会话收尾时记为 interrupted）', async () => {
    const dp = page.waitForEvent('download', { timeout: 60000 });
    await page.click('#dl-slow');
    await dp; // 只要 download 事件已派发（框架已落 started），**不**等下载完成
  });

  console.log('[driver-dl] 下载通道演练结束：' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
