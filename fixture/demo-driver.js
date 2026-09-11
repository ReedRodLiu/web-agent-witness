/**
 * fixture/demo-driver.js — 工单01 demo 驱动（测试脚手架，非框架代码）
 *
 * 定位：仅用于 `npm run demo` 自动跑一次「登录 → 业务查询 → 结束采集」的最小闭环，便于无人工干预地
 * 验证端到端流程。本文件引用 fixture/server.js 的选择器（#username / #btn-login / .menu-item / #btn-query …），
 * 这是**被操作对象驱动**，属脚手架许可；框架代码（src/）不得引用这些选择器。
 *
 * 约定（与 capture-child.ts 的 demo 路径对齐）：
 *   - 以 CommonJS 导出 `async function(page, d)`；由采集子进程 `require` 调用。
 *   - `page` 是已导航到 --url（登录页）的 Playwright Page。
 *   - `d.base` 为主站 base（已去掉 /login 与尾部斜杠），`d.stopMode` 为 --demo-stop（本驱动不负责结束，
 *     结束方式由采集子进程按 stopMode 统一走 requestFinalize 三入口同路 finalize）。
 *   - 仅执行业务操作（填表/点击/查询），不接管采集器、不调用任何框架 API。
 */
'use strict';

module.exports = async function demoDriver(page, d) {
  const base = d && d.base ? String(d.base) : '';
  const loginUrl = base + '/login';

  // 1) 打开登录页（若子进程尚未导航则补一次）
  if (!/login$/.test(page.url())) {
    await page.goto(loginUrl, { waitUntil: 'domcontentloaded' });
  }
  await page.waitForSelector('#username', { timeout: 8000 });

  // 2) 登录：填表 + 提交（登录表单 submit → fetch /api/login → 回跳主站 '/'）
  await page.fill('#username', 'demo_user');
  await page.fill('#password', 'Demo@Passw0rd#2026');
  await page.click('#btn-login');
  await page.waitForURL((url) => url.pathname === '/', { timeout: 8000 });
  await page.waitForSelector('.menu-item', { timeout: 5000 });

  // 3) 进入业务查询（菜单 click → history.pushState('/query')）
  await page.click('.menu-item[data-route="/query"]');
  await page.waitForURL((url) => url.pathname === '/query', { timeout: 8000 });
  await page.waitForSelector('#btn-query', { timeout: 5000 });

  // 4) 发起查询（fill + click → fetch /api/query → 渲染表格）
  await page.fill('#q-order', 'DEMO2026');
  await page.fill('#q-customer', '张三丰');
  await page.click('#btn-query');
  await page.waitForSelector('#result table', { timeout: 8000 });

  // 业务操作完成即返回；结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
