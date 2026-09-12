/**
 * fixture/demo-driver-struct.js — 结构序列化（struct-v0.1）形态页的 demo 驱动（**测试脚手架**；票 06）
 *
 * 定位：在真实浏览器里按**固定节奏**打开票 06 的结构形态页，使 `snap.mark` 建立带
 * `struct.ref` 的语义树快照，供 run 目录产物断言：
 *   ① 打开页面 → `nav` 自动快照（稳定判据结算后落图 + 落结构树）；
 *   ② 点一次悬浮「手动保存」→ 第二张 important 快照（时点精确、必截图、必落结构树）。
 *
 * 本文件引用 fixture 的选择器（`#ac-float [data-act="save"]` …）——这是**被操作对象驱动**，
 * 属脚手架许可；框架代码（src/）不得引用这些选择器，也不得假设站点形态。
 *
 * 契约（与 capture-child.ts 的 demo 路径对齐）：CommonJS 导出 `async function(page, d)`；
 * `d = { url, stopMode }`；结束由采集子进程按 stopMode 统一走三入口同路 finalize。
 *
 * 节奏说明：稳定判据 = 双静默窗口（QUIET_SIG_MS=800 / QUIET_ANY_MS=300）+ MAX_WAIT_MS=8000，
 * 故首个 nav 快照需等 ≥800ms 静默 + 轮询 + 截图 + 结构求值；此处留 3200ms 余量。
 */
'use strict';

module.exports = async function demoDriverStruct(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver-struct] ✓ ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver-struct] ✗ ' + name + ' → ' + msg.slice(0, 160));
    }
  };
  const wait = (ms) => page.waitForTimeout(ms);

  await step('打开结构形态页并等首个 nav 快照结算', async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await wait(3200);
  });

  // 点一次页面主控件（`[data-demo-primary]` 是**靶场脚手架约定**，不是框架假设）：
  // 让时间线上出现真实的 `action.click` 行，证明结构通道的接线没有破坏操作通道。
  await step('点击页面主控件（真实受信 click → action.click 落线）', async () => {
    const n = await page.locator('[data-demo-primary]').count();
    if (n > 0) {
      await page.locator('[data-demo-primary]').first().click({ timeout: 4000 });
      await wait(1400);
    } else {
      console.log('[driver-struct] 本页无 [data-demo-primary]，跳过点击');
    }
  });

  // 手动保存：目的一是取一张「时点精确」的额快照（important 旁路），二是验证手动保存路径同样落结构树。
  await step('手动保存（必截图 + 必落结构树）', async () => {
    const panelOpen = () =>
      page.evaluate(() => {
        const p = document.querySelector('#ac-float .ac-panel');
        return !!(p && p.style && p.style.display === 'block');
      });
    if (!(await panelOpen())) await page.click('#ac-float .ac-tab');
    await page.click('#ac-float [data-act="save"]');
    await wait(1200);
  });

  console.log('[driver-struct] 结构演练结束：' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
