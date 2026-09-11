/**
 * fixture/demo-driver.js — 本地靶场 demo 驱动（**测试脚手架**，非框架代码；票 03 扩展为全通道演练）
 *
 * 定位：仅用于 `npm run demo` 自动跑一轮「登录 → 业务查询 → 采集实验台全通道操作 → 悬浮控件业务备注」，
 * 便于无人工干预地验证端到端流程。本文件引用 fixture/server.js 的选择器（#username / #nav-lab /
 * #lab-icon …），这是**被操作对象驱动**，属脚手架许可；框架代码（src/）不得引用这些选择器，
 * 也不得假设站点形态（例如「登录页在 /login」——该假设只存在于本文件）。
 *
 * 契约（与 capture-child.ts 的 demo 路径对齐）：
 *   - 以 CommonJS 导出 `async function(page, d)`；由采集子进程 `require` 调用。
 *   - `page` 是已导航到 `d.url` 的 Playwright Page。
 *   - `d = { url, stopMode }`：`url` 为目标地址（框架只给地址，不给站点形态解释）；
 *     `stopMode` 为 --demo-stop（本驱动不负责结束，结束由采集子进程按 stopMode 统一走三入口同路 finalize）。
 *   - 仅执行业务操作（填表/点击/右键/粘贴/按键/提交），不接管采集器、不调用任何框架 API。
 *
 * 全通道覆盖（票 03 checklist①）：click / contextmenu / input / change / submit / focus / key / paste /
 * route（本文件驱动）+ nav / page-open / page-close（跨文档导航与弹窗生命周期）+ action.note（悬浮控件备注）。
 *
 * 剪贴板说明（重要、如实）：本机 Chromium 无系统剪贴板集成（探针实证：`navigator.clipboard` 往返为空、
 * Ctrl+C→Ctrl+V 得到空 clipboardData），机器演练无法产生「带内容的真实粘贴」。为让 paste 通道在机器演练里
 * 也能被真实触发并携带可核对的长度，本驱动在页内桩掉 `DataTransfer.prototype.getData`（**仅测试脚手架**，
 * 不进框架），事件本身仍是真实 `isTrusted` 的 paste 事件；真人 run 走真实剪贴板，无需本桩。
 */
'use strict';

/** 桩注入：受控剪贴板文本（长度可核对）。 */
function installClipboardStub(page, text) {
  return page.addInitScript(
    (t) => {
      const orig = DataTransfer.prototype.getData;
      DataTransfer.prototype.getData = function (type) {
        if (type === 'text' || type === 'text/plain') return t;
        return orig.call(this, type);
      };
    },
    text,
  );
}

module.exports = async function demoDriver(page, d) {
  const url = d && d.url ? String(d.url) : '';
  // 站点形态假设属于脚手架：登录页在 /login，主站 base = 去掉 /login 与尾斜杠
  const base = url.replace(/\/login$/, '').replace(/\/$/, '');
  const loginUrl = /login$/.test(url) ? url : base + '/login';
  const PASTE_TEXT = 'DEMO-PASTE-ABC123456';
  const results = [];

  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver] ✓ ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver] ✗ ' + name + ' → ' + msg.slice(0, 160));
    }
  };

  // 先装剪贴板桩：对本页之后的所有文档生效（粘贴步骤在 /lab 页）
  await installClipboardStub(page, PASTE_TEXT);

  // 1) 打开登录页
  await step('打开登录页', async () => {
    if (!/login$/.test(page.url())) await page.goto(loginUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#username', { timeout: 8000 });
  });

  // 2) 登录（input ×2 + click + submit → /api/login → nav）
  await step('登录（填表 + 提交）', async () => {
    await page.fill('#username', 'demo_user');
    await page.fill('#password', 'Demo@Passw0rd#2026');
    await page.click('#btn-login');
    await page.waitForURL((u) => u.pathname === '/', { timeout: 8000 });
    await page.waitForSelector('.menu-item', { timeout: 5000 });
  });

  // 3) 进入业务查询（SPA route）+ 发起查询（input + click）
  await step('点菜单「业务查询」（SPA route）', async () => {
    await page.click('.menu-item[data-route="/query"]');
    await page.waitForURL((u) => u.pathname === '/query', { timeout: 8000 });
    await page.waitForSelector('#btn-query', { timeout: 5000 });
  });
  await step('填查询条件并发起查询', async () => {
    await page.fill('#q-order', 'DEMO2026');
    await page.fill('#q-customer', '张三丰');
    await page.click('#btn-query');
    await page.waitForSelector('#result table', { timeout: 8000 });
  });

  // 4) 进入采集实验台（跨文档导航 → action.nav）
  await step('进入采集实验台（跨文档导航）', async () => {
    await page.click('#nav-lab');
    await page.waitForSelector('#lab-icon', { timeout: 8000 });
  });

  // 5) 点击：匿名图标按钮（F4：无 name，以 path + 区域文字补录）
  await step('点击匿名图标按钮', async () => {
    await page.click('#lab-icon');
  });

  // 6) 右键（action.contextmenu）
  await step('区域右键（contextmenu）', async () => {
    await page.click('#lab-ctx', { button: 'right' });
  });

  // 7) 聚焦输入类控件（action.focus）
  await step('聚焦输入控件（focus）', async () => {
    await page.click('#lab-focus-field');
  });

  // 8) 键入匿名控件（action.input，匿名 → 靠 target.path 定位）
  await step('键入匿名控件（input，无 name）', async () => {
    await page.fill('#anonymousCode', 'DEMO 匿名控件自动记录');
    await page.click('#lab-icon'); // 失焦 → 提交 input 缓冲
  });

  // 9) 改值：下拉 + 勾选（action.change ×2）
  // 下拉用**键盘**驱动：`selectOption` 派发的是 isTrusted=false 的合成 change，会被 F3 降噪正确拒收；
  // 真实用户改下拉走键盘/鼠标，产生受信 change，才能被采集。
  await step('下拉改值（change/select）', async () => {
    await page.focus('#lab-status');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(300);
  });
  await step('勾选复选框（change/checkbox）', async () => {
    await page.check('#lab-urgent');
  });

  // 10) 粘贴（action.paste：只记 valueLen，不记内容）
  await step('粘贴到输入框（paste）', async () => {
    await page.click('#lab-paste');
    await page.keyboard.press('Control+V');
    await page.waitForTimeout(400);
  });

  // 11) 组合键 / Escape（action.key）
  await step('按 Escape（key）', async () => {
    await page.keyboard.press('Escape');
  });

  // 12) 弹窗开合（page-open / page-close）
  await step('打开并关闭弹窗（page-open/page-close）', async () => {
    const popupPromise = page.waitForEvent('popup', { timeout: 8000 });
    await page.click('#lab-popup');
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(600);
    await popup.close();
    await page.waitForTimeout(400);
  });

  // 13) 原生表单提交（action.submit → 跨文档导航 action.nav）
  await step('提交原生表单（submit）', async () => {
    await page.fill('#lab-keyword', 'DEMO2026');
    await page.fill('#lab-pwd', 'Demo@Passw0rd#2026');
    const navPromise = page.waitForURL((u) => u.pathname === '/about' || u.pathname === '/lab', { timeout: 8000 });
    await page.click('#lab-submit');
    await navPromise;
    await page.waitForTimeout(400);
  });

  // 14) 悬浮控件：业务备注（action.note）
  await step('悬浮控件添加业务备注（action.note）', async () => {
    const open = await page.evaluate(() => {
      const p = document.querySelector('#ac-float .ac-panel');
      return !!(p && p.style.display === 'block');
    });
    if (!open) await page.click('#ac-float .ac-tab');
    await page.click('#ac-float [data-act="note"]');
    await page.fill('#ac-float textarea', '这是一条 DEMO 业务备注：核对订单 DEMO2026');
    await page.click('#ac-float .ac-ok');
    await page.waitForTimeout(400);
  });

  console.log('[driver] 全通道演练结束：' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
