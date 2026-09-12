/**
 * fixture/demo-driver-snap.js — 快照触发 / 去重限流 / 手动保存 / 备注 的 demo 驱动（**测试脚手架**；票 05）
 *
 * 定位：在真实浏览器里按**固定节奏**驱动 `fixture/server.js` 的「快照实验台」（/snap-lab），使票 05 的
 * 每条判据都能被真实触发并被 run 目录产物断言：
 *   - 四触发：nav（进入页面即有）/ dom-change（#grow、#toggle-attr）/ submit-before（#noop-form）/
 *     route（#spa-query、#spa-path、#spa-hash、#spa-same）
 *   - 语义开合：dialog-open/close、menu-open/close、expand-open/close、tab-switch、dropdown-change、
 *     edit-enter/exit
 *   - 去重（dup）与限流（min-interval）各一例；important 旁路（手动保存连点两次 / route path 紧跟
 *     上一次 kept 快照）
 *   - 手动保存必截图、业务备注（含换行与超长截断）
 *
 * 本文件引用 fixture 的选择器（`#grow` / `#ac-float [data-act="save"]` …）——这是**被操作对象驱动**，
 * 属脚手架许可；框架代码（src/）不得引用这些选择器，也不得假设站点形态。
 *
 * 契约（与 capture-child.ts 的 demo 路径对齐）：CommonJS 导出 `async function(page, d)`；
 * `d = { url, stopMode }`；结束由采集子进程按 stopMode 统一走三入口同路 finalize。
 *
 * 节奏说明（为什么是这些等待值）：稳定判据 = 双静默窗口（QUIET_SIG_MS=800 / QUIET_ANY_MS=300）+
 * MAX_WAIT_MS=8000；相邻动作间隔 ≥1200ms 才能让上一候选结算完并落图（否则会被合并进同一候选）。
 * 「去重」用例（#toggle-attr）刻意安排在上一次 kept 快照 **2000ms 之后**（否则先被 min-interval 拦下）；
 * 「限流」用例（第二次 #grow）刻意安排在上一次 kept 快照后 ~1500ms（< MIN_INTERVAL_MS=2000）。
 */
'use strict';

module.exports = async function demoDriverSnap(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver-snap] ✓ ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver-snap] ✗ ' + name + ' → ' + msg.slice(0, 160));
    }
  };
  const wait = (ms) => page.waitForTimeout(ms);

  await step('打开快照实验台', async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#grow', { timeout: 8000 });
    // 等首个自动快照（nav）结算并落图：初始渲染静默 800ms + 轮询 + 截图，再留出余量
    await wait(2800);
  });

  // (B) 显著结构变化 → dom-change kept（与 nav 快照间隔已 > MIN_INTERVAL_MS）
  await step('显著结构变化 → dom-change 快照被保留', async () => {
    await page.click('#grow-big');
    await wait(1600);
  });

  // (C) 1500ms 后仅增一行 → 落在上一次 kept 快照的 MIN_INTERVAL 窗口内 → skip min-interval（留痕）
  await step('紧随其后的小变化 → 被最小间隔限流', async () => {
    await page.click('#grow');
    await wait(1600);
  });

  // (D) 属性变化（结构不变，且已过 MIN_INTERVAL）→ 结构指纹相同 → skip dup（被去重，留痕）
  await step('属性变化（结构不变）→ 被去重', async () => {
    await page.click('#toggle-attr');
    await wait(1400);
  });

  // (E)(F) 弹窗开合（important）
  await step('打开弹窗（dialog-open）', async () => {
    await page.click('#open-dialog');
    await wait(1400);
  });
  await step('关闭弹窗（dialog-close）', async () => {
    await page.click('#close-dialog');
    await wait(1400);
  });

  // (G) 菜单开合（important；role=menu + aria-hidden）
  await step('展开菜单（menu-open）', async () => {
    await page.click('#menu-btn');
    await wait(1400);
  });
  await step('收起菜单（menu-close）', async () => {
    await page.click('#menu-btn');
    await wait(1400);
  });

  // (H) 折叠面板开合（important；aria-expanded）
  await step('展开折叠面板（expand-open）', async () => {
    await page.click('#exp-btn');
    await wait(1400);
  });
  await step('收起折叠面板（expand-close）', async () => {
    await page.click('#exp-btn');
    await wait(1400);
  });

  // (I) Tab 切换（important）
  await step('切换 Tab（tab-switch）', async () => {
    await page.click('#tab-b');
    await wait(1400);
  });

  // (J) 下拉改值（important；键盘驱动真实受信 change）
  await step('键盘改下拉（dropdown-change）', async () => {
    await page.focus('#dd');
    await page.keyboard.press('ArrowDown');
    await wait(1400);
  });

  // (K) 编辑态进/出（important；contenteditable）
  await step('进入富文本编辑（edit-enter）', async () => {
    await page.click('#editor');
    await wait(1400);
  });
  await step('离开富文本编辑（edit-exit）', async () => {
    await page.click('#host');
    await wait(1400);
  });

  // (M) 显著结构变化 + query 路由（route/query 非重要；因结构已明显变化 → 未被去重，如实 kept）
  await step('换 query（route/query 记录，结构已变 → kept）', async () => {
    await page.click('#grow-big');
    await wait(250);
    await page.click('#spa-query');
    await wait(1700);
  });

  // (L) path 路由（important）+ 与上一次 kept 快照间隔 <2000ms 且结构相同 → 旁路限流与去重
  await step('换 path（route/path 重要态，600ms 内紧跟上一张）', async () => {
    await page.click('#spa-path');
    await wait(1600);
  });

  // (N) hash 变化（不触发）与同 URL（same，丢弃）
  await step('换 hash（不触发快照）', async () => {
    await page.click('#spa-hash');
    await wait(1200);
  });
  await step('同 URL pushState（same，丢弃）', async () => {
    await page.click('#spa-same');
    await wait(1200);
  });

  // 悬浮控件辅助：面板/备注框按页面实际状态开合（不盲点）
  const panelOpen = () =>
    page.evaluate(() => {
      const p = document.querySelector('#ac-float .ac-panel');
      return !!(p && p.style.display === 'block');
    });
  const ensurePanel = async () => {
    if (!(await panelOpen())) await page.click('#ac-float .ac-tab');
  };
  const ensureNoteBox = async () => {
    await ensurePanel();
    const shown = await page.evaluate(() => {
      const p = document.querySelector('#ac-float .ac-note');
      return !!(p && p.style.display === 'block');
    });
    if (!shown) await page.click('#ac-float [data-act="note"]');
  };

  // (O) 手动保存连点两次：第二次在 2000ms 内且 DOM 未变 → 旁路限流 + 旁路去重，两张都必须落图
  await step('手动保存（连续两次，均必截图）', async () => {
    await page.evaluate(() => window.scrollTo(0, 0)); // 回到页首：保证截图含顶部标记色横幅
    await ensurePanel();
    await page.click('#ac-float [data-act="save"]');
    await wait(400);
    await page.click('#ac-float [data-act="save"]');
    await wait(1000);
    // 收起面板：避免遮挡后续页面元素的点击（悬浮面板固定在右下角）
    await page.click('#ac-float .ac-x');
    await wait(200);
  });

  // (P) submit-before：本页内 preventDefault 的提交（不导航，确定性触发）
  await step('表单提交（submit-before 必拍）', async () => {
    await page.fill('#noop-field', 'DEMO-提交前');
    await page.click('#noop-submit');
    await wait(1200);
  });

  // (Q) 业务备注：多行（换行保留）+ 超长（2000 截断）
  await step('业务备注（多行，保留换行）', async () => {
    await ensureNoteBox();
    await page.fill('#ac-float textarea', 'DEMO 业务备注：第一行\n第二行（换行应保留）');
    await page.click('#ac-float .ac-ok');
    await wait(600);
  });
  await step('业务备注（超长 2100 字符 → 截断到 2000）', async () => {
    await ensureNoteBox();
    await page.fill('#ac-float textarea', 'x'.repeat(2100));
    await page.click('#ac-float .ac-ok');
    await wait(600);
  });

  console.log('[driver-snap] 快照演练结束：' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
