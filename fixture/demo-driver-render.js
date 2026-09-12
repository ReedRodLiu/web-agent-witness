/**
 * fixture/demo-driver-render.js — 三类长渲染形态页的 demo 驱动（**测试脚手架**；票 05 判据⑪）
 *
 * 定位：依次打开 `fixture/server.js` 的三类长渲染形态页（骨架屏 / 懒加载长列表 / 分块渲染），
 * 每页等待其渲染完成（页面把 `document.title` 置为 `RENDER-DONE` 并显示标记色块），再留出稳定窗口，
 * 让采集器在**渲染完成之后**拍下快照。若快照在渲染中途拍下，则 `snap.mark.page.title` 仍是
 * `RENDER-RUNNING`、且截图里没有标记色块 —— 判据见 tests/snapshot-trigger.test.ts。
 *
 * 本文件引用 fixture 的 URL 形态与选择器（`#done`），属脚手架许可；框架代码（src/）不得引用。
 * 契约同其它驱动：CommonJS 导出 `async function(page, d)`；结束由采集子进程按 stopMode 走 finalize。
 */
'use strict';

module.exports = async function demoDriverRender(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const origin = new URL(url).origin;
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver-render] ✓ ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver-render] ✗ ' + name + ' → ' + msg.slice(0, 160));
    }
  };

  /** 打开某形态页 → 等渲染完成 → 再留 1500ms 让稳定判据结算并落图。 */
  const open = async (path, expectTitle, skipIfCurrent) => {
    const target = origin + path;
    // 首页可能已由采集子进程按 --url 打开（避免二次导航把首个候选打断）
    if (!(skipIfCurrent && page.url() === target)) {
      await page.goto(target, { waitUntil: 'domcontentloaded' });
    }
    // 渲染完成的判据 = 页面标题变 DONE + 标记色块可见（两者都由页面自身在渲染结束时设置）
    await page.waitForFunction(
      (t) => document.title === t,
      expectTitle,
      { timeout: 20000 },
    );
    await page.waitForSelector('#done', { state: 'visible', timeout: 5000 });
    await page.waitForTimeout(1500);
  };

  await step('骨架屏形态页（长任务阻塞后一次替换）', async () => {
    await open('/render-skeleton', 'RENDER-DONE', true);
  });
  await step('懒加载长列表形态页（每 250ms 追加一条）', async () => {
    await open('/render-longlist', 'RENDER-DONE');
  });
  await step('分块渲染形态页（每 500ms 渲染一块）', async () => {
    await open('/render-chunked', 'RENDER-DONE');
  });

  console.log('[driver-render] 长渲染形态演练结束：' + JSON.stringify(results));
};
