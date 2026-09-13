/**
 * fixture/demo-driver-ambiguity.js — 票 11 验收探针的 demo 驱动（**测试脚手架**）
 *
 * 定位：在真实浏览器里按固定节奏对 `fixture/server.js` 的 `/ambiguity-lab` 依次真实点击：
 *   ① 「导出报表」（第一棵子树：#panel-export 内，业务语义 = 导出）；
 *   ② 「重置筛选」（第二棵子树：#panel-filters 内，业务语义 = 重置）——与 ① 的 `target.path`
 *      字面量同形碰撞（探针主场景，ground truth 由本驱动的点击动作本身承载）；
 *   ③ 两个「更多」（跨子树孪生对：同名、同形、对称效果 → 档案证据不足用例的采样）；
 *   ④ 第二个「关闭」（同父同类兄弟 → 03 修复后 `:nth-of-type` 消歧生效场景）；
 *   ⑤ 「应用全部」（id 锚定的简单唯一目标对照）；
 *   ⑥ 前提证明：把 ①/② 碰撞 path 的**反转形式**交给 `querySelector`，在真实 DOM 上
 *      打出它命中的按钮文本（应命中文档序靠前的「导出报表」——证明「单独消费 path 必然误命中」，
 *      该证明走页面 console 进入档案 console.entry，供测试断言）。
 *
 * 每步之间留出固定等待（配合测试注入的小静默窗口），让 dom-change 快照结算——不依赖墙钟竞态：
 * 消费端断言只读档案内容、按内容判定，不按到达顺序判定。
 *
 * 本文件引用 fixture 的按钮文案（导出报表/重置筛选/更多/关闭/应用全部）——被操作对象驱动，
 * 属脚手架许可；框架代码（src/）不得引用这些文案或假设站点形态。
 */
'use strict';

module.exports = async function demoDriverAmbiguity(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver-ambiguity] ok ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver-ambiguity] FAIL ' + name + ' → ' + msg.slice(0, 160));
    }
  };
  const wait = (ms) => page.waitForTimeout(ms);

  await step('打开消歧实验台（等首张 nav 快照结算：两棵子树的原始标签入库）', async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('button.tile', { timeout: 8000 });
    await wait(2400);
  });

  await step('点击「导出报表」（第一棵子树）', async () => {
    await page.getByRole('button', { name: '导出报表' }).click();
    await wait(2000);
  });

  await step('点击「重置筛选」（第二棵子树；与导出报表 target.path 同形碰撞）', async () => {
    await page.getByRole('button', { name: '重置筛选' }).click();
    await wait(2000);
  });

  await step('点击两个「更多」（跨子树孪生对：同名同形 → 档案证据不足用例）', async () => {
    await page.getByRole('button', { name: '更多', exact: true }).nth(0).click();
    await wait(1800);
    await page.getByRole('button', { name: '更多', exact: true }).nth(1).click();
    await wait(1800);
  });

  await step('点击第二个「关闭」（同父同类兄弟：nth-of-type 消歧场景）', async () => {
    await page.getByRole('button', { name: '关闭', exact: true }).nth(1).click();
    await wait(1800);
  });

  await step('点击两个「展开」（镜像匿名子树孪生对：同名同形且无任何区分性上下文 → 证据不足用例）', async () => {
    await page.getByRole('button', { name: '展开', exact: true }).nth(0).click();
    await wait(1800);
    await page.getByRole('button', { name: '展开', exact: true }).nth(1).click();
    await wait(1800);
  });

  await step('点击「应用全部」（id 锚定的简单唯一目标）', async () => {
    await page.getByRole('button', { name: '应用全部' }).click();
    await wait(1800);
  });

  await step('前提证明：反转 path 的 querySelector 在真实 DOM 上命中文档序第一个（错误）元素', async () => {
    // 碰撞 path = 'button.tile < div.action-slot < div.action-row < div.toolbar-zone < div.panel-body'
    // 的反转形式（与 tests/harness.ts pathToSelector 同一变换）；此处必须在**页面仍存活**时求值，
    // 故由驱动执行。命中文本经页面 console 进入档案，供测试断言「若只消费 path 会误命中」。
    await page.evaluate(() => {
      const sel = 'div.panel-body > div.toolbar-zone > div.action-row > div.action-slot > button.tile';
      const el = document.querySelector(sel);
      console.log('[probe-premise] REVERSED_PATH_HITS=' + (el ? el.textContent : '(null)'));
      const el2 = document.querySelector(
        'div.panel-body > div.toolbar-zone > div.more-row > div.action-slot > button.tile',
      );
      console.log('[probe-premise] REVERSED_PATH_MORE_HITS=' + (el2 ? el2.textContent : '(null)'));
    });
    await wait(600);
  });

  console.log('[driver-ambiguity] 完成：' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop 处理（float：点真实「结束采集」悬浮按钮）。
};
