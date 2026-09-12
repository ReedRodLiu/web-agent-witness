/**
 * fixture/demo-driver-av.js — 票 07「视频与长图；体积预算与 degrade[]」的 demo 驱动（**测试脚手架**）
 *
 * 定位：在真实浏览器里按**固定节奏**驱动 `fixture/server.js` 的「超长页面」（`/long-lab`），
 * 使票 07 的每条判据都能在真实 run 里被触发并被 run 目录产物断言：
 *   - 视频（`video.seg` 分段注册行）：会话持续足够长，轮转阈值被注入调小时可产出多段；
 *   - 长图（fullPage 分块补拍）：页面高度 ≥16384px（`#tall` 默认 20000px），
 *     `#long-grow` 每次 +2000px 触发 dom-change → 新快照 → 长图补拍窗口；
 *   - 截图/结构照常（`snap.mark` 行内 `longShot` 字段可选出现）。
 *
 * 本文件引用 fixture 的选择器（`#long-grow` / `#ac-float [data-act="save"]` …）——这是**被操作对象驱动**，
 * 属脚手架许可；框架代码（src/）不得引用这些选择器，也不得假设站点形态。
 *
 * 契约（与 capture-child.ts 的 demo 路径对齐）：CommonJS 导出 `async function(page, d)`；
 * `d = { url, stopMode }`；结束由采集子进程按 stopMode 统一走三入口同路 finalize。
 */
'use strict';

module.exports = async function demoDriverAv(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver-av] ✓ ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver-av] ✗ ' + name + ' → ' + msg.slice(0, 160));
    }
  };
  const wait = (ms) => page.waitForTimeout(ms);

  await step('打开超长页面', async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#long-top', { timeout: 8000 });
    // 等首个自动快照（nav）结算并落图（稳定判据 800ms + 轮询 + 截图）
    await wait(1900);
  });

  // 逐次加高页面：每次都是一次显著结构变化 → 新快照 → 长图补拍窗口（低频闸门在测试中调小）
  for (let i = 1; i <= 3; i++) {
    await step('加高页面（第 ' + i + ' 次，+2000px）', async () => {
      await page.click('#long-grow');
      await wait(1900);
    });
  }

  // 手动保存：important 快照必截图/不必去重（顺带覆盖「重要态也走长图补拍」）
  await step('手动保存（重要态）', async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    const panelOpen = await page.evaluate(() => {
      const p = document.querySelector('#ac-float .ac-panel');
      return !!(p && p.style.display === 'block');
    });
    if (!panelOpen) await page.click('#ac-float .ac-tab');
    await page.click('#ac-float [data-act="save"]');
    await wait(1200);
    // 收起面板：避免遮挡页面元素
    await page.click('#ac-float .ac-x').catch(() => {});
    await wait(600);
  });

  // 再等一段：为视频轮转（注入的小阈值）留出足够录制时长
  await step('收尾前静置（保证视频录制时长）', async () => {
    await wait(1000);
  });

  console.log('[driver-av] 演练结束：' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
