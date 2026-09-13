/**
 * fixture/demo-driver-suppress.js — 票 11「采集期高危秘密源头阻断」的 demo 驱动（**测试脚手架**）
 *
 * 定位：在真实浏览器里驱动 `fixture/server.js` 的 `/secret-lab`，使票 11 的各判据都能被真实触发：
 *  - 页面加载时自动跑全通道取样（请求头 / 请求侧 Cookie / URL query / 请求体 / 响应体 /
 *    超 128KB 两个 body / Console / Storage——见 secretLabHtml 注释）；
 *  - 驱动再向 #secret-field 输入共享 JWT（action.input.value 的值形态阻断样本）并点「标记完成」
 *    （触发 dom-change 快照 → storage.snapshot 随快照采）。
 *
 * 节奏：固定等待 + 注入小静默窗口（测试经 AC_PARAMS_JSON），断言只读档案内容、不依赖到达顺序
 * （禁墙钟竞态，07-D7 / 票 08 教训）。/api/secret-echo 的 150ms 服务端确定性延迟保证请求行的
 * Cookie 补捕获窗口（不依赖时序竞态）。
 *
 * 本文件引用 fixture 的选择器（#secret-field / #mark-btn）——被操作对象驱动，属脚手架许可；
 * 框架代码（src/）不得引用这些选择器，也不得假设站点形态。
 */
'use strict';

module.exports = async function demoDriverSuppress(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver-suppress] ok ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver-suppress] FAIL ' + name + ' → ' + msg.slice(0, 160));
    }
  };
  const wait = (ms) => page.waitForTimeout(ms);

  await step('打开秘密实验台（页面自动跑全通道取样）', async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#secret-field', { timeout: 8000 });
    await page.waitForFunction(() => document.title === 'SECRET-LAB-DONE', null, { timeout: 15000 }).catch(() => {});
    await wait(2200); // 等首张 nav 快照与加载期请求的行结算
  });

  await step('输入共享 JWT（action.input.value 值形态阻断样本）', async () => {
    const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJERU1PLTExMSJ9.cFJvYmVfQ2FwdHVyZU1hc3RlclNpZ25hdHVyZUZvcjExMjM0NQ';
    await page.fill('#secret-field', JWT);
    await page.click('#mark-btn');
    await wait(2200); // 等输入缓冲（600ms idle）与 dom-change 快照（含 storage.snapshot）结算
  });

  console.log('[driver-suppress] 完成：' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop 处理（float：点真实「结束采集」悬浮按钮）。
};
