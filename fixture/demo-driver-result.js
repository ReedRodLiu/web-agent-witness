/**
 * fixture/demo-driver-result.js — 结果态快照保护（票 08）的 demo 驱动（**测试脚手架**）
 *
 * 定位：在真实浏览器里按**固定节奏**驱动 `fixture/server.js` 的两个结果态页面，使票 08 的
 * 每条判据都能被真实触发并被 run 目录产物断言：
 *
 *  ① document 型提交（Ticket 22 carry-over「结果态白名单纳入 document 型提交」）：
 *     /submit-refresh 填关键字 → 原生 GET 提交 → **整页刷新**到 /submit-refresh/result（含
 *     `RESULT-MARKER-<q>` 哨兵）→ 断言结果态行携带 bySubmitSeq 且 struct 含哨兵。
 *
 *  ② 连续查询刷新（19 定案「连续刷新型页面实测」）：/result-lab 上以 1.4s 固定节奏连续点「查询」
 *     （STORM_CLICKS 次）。服务端对每次查询响应加 300ms 确定性延迟（与原型 19 S1/S1b fixture
 *     方法一致——消除「api 秒回先于提交前快照落地」的渲染竞态，见 start-capture.js 实测教训）。
 *     预期：值变化的结果态被 after-response + 值指纹旁路拍到；同一分钟内 kept 结果态不超过
 *     RESULT_CAP_PER_MIN=15（冻结值）；多余的查询被 result-cap 如实留痕压制。
 *     判据确定性来源：固定点击节奏 + 固定服务端延迟 + AC_PARAMS_JSON 注入的小静默窗口
 *     （QUIET_SIG_MS=200 / QUIET_ANY_MS=100）与小合并间隔（RESULT_MIN_GAP_MS=500，必须小于
 *     点击间隔 1400ms，否则 result-merge 会先于 result-cap 把结果态全部合并）。
 *     MIN_INTERVAL_MS 与 RESULT_CAP_PER_MIN 保持冻结默认（2000 / 15）——快返回结果不被
 *     min-interval 吞掉**只能**靠 submit 宽限，cap 上限**必须**由冻结值自身约束。
 *
 *  ③ 无变化轮询（B 路径 no-change 前置门）：#poll-nochange 只发 fetch、不改 DOM →
 *     after-response 候选应以 skipReason='no-change' 如实留痕（不拍）。
 *
 * 本文件引用 fixture 的选择器（#q-submit / #poll-nochange …）——被操作对象驱动，属脚手架许可；
 * 框架代码（src/）不得引用这些选择器，也不得假设站点形态。
 *
 * 节奏说明：静默窗口被注入为 200/100ms，候选在响应渲染后 ~300–600ms 内稳定落图；
 * 点击间隔 1400ms > 结算耗时（全量套件并行 headful run 共存时仍留余量——判据 flaky 防护，
 * 07-D7 / 06-WS 教训），下一轮点击到达时上一候选已结算（偶发合并不影响判据：
 * 候选总数只要 ≥16 即可让 cap 绑定，STORM_CLICKS=32 提供足量余量）。
 */
'use strict';

const STORM_CLICKS = 32;
const CLICK_INTERVAL_MS = 1400;

module.exports = async function demoDriverResult(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver-result] ✓ ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver-result] ✗ ' + name + ' → ' + msg.slice(0, 160));
    }
  };
  const wait = (ms) => page.waitForTimeout(ms);

  // ① document 型提交：填关键字 → 原生 GET 提交（整页刷新）
  await step('打开提交跳转页', async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#nav-submit', { timeout: 8000 });
    await wait(1800); // 等首个 nav 快照结算
  });

  await step('document 型提交（整页刷新到结果页）', async () => {
    await page.fill('#nav-q', 'DEMO_Q_123');
    await page.click('#nav-submit');
    await page.waitForSelector('text=RESULT-MARKER-DEMO_Q_123', { timeout: 8000 });
    await wait(5600); // 等结果态快照结算；并让 submit 宽限窗口（5s）过期——后续导航不得再带旧 submit 锚点
  });

  // ② 连续查询刷新（结果态风暴：cap 绑定 + 值指纹旁路）
  await step('打开结果态实验台', async () => {
    const labUrl = new URL(url).origin + '/result-lab';
    await page.goto(labUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#q-submit', { timeout: 8000 });
    await wait(2000); // 等首个 nav 快照结算（prevSig/prevValue = 空表格基线）
  });

  await step('首查（结果态基线：空表 → 3 行）', async () => {
    await page.click('#q-submit');
    // 等结果态快照结算，且距该次 keep ≥ 2s（MIN_INTERVAL_MS 冻结值）——
    // 让随后的无变化轮询走 no-change 前置门，而不是先被 min-interval 拦下（06 既有行为）。
    await wait(3000);
  });

  await step('无变化轮询 ×2（no-change 前置门）', async () => {
    await page.click('#poll-nochange');
    await wait(2200);
    await page.click('#poll-nochange');
    await wait(2200);
  });

  await step('连续查询刷新 ×' + STORM_CLICKS + '（间隔 ' + CLICK_INTERVAL_MS + 'ms）', async () => {
    for (let i = 0; i < STORM_CLICKS; i++) {
      await page.click('#q-submit');
      await wait(CLICK_INTERVAL_MS);
    }
    await wait(2500); // 等最后一轮结果态候选结算
  });

  console.log('[driver-result] 结果态演练结束：' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
