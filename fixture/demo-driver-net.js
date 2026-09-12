/**
 * fixture/demo-driver-net.js — 网络采集通道 demo 驱动（**测试脚手架**，非框架代码；票 04）
 *
 * 定位：仅用于自动跑一轮「网络采集实验台」的操作，让票 04 的四类白名单资源与 WS/SSE 通道在**真实
 * 浏览器 + 真实网络**下被驱动出来（供端到端断言）。本文件引用 fixture/server.js 的选择器
 * （`#net-echo` / `#net-ws` …），这是**被操作对象驱动**，属脚手架许可；框架代码（src/）不得引用
 * 这些选择器，也不得假设站点形态（例如「实验台在 /net-lab」——该假设只存在于本文件）。
 *
 * 契约（与 capture-child.ts 的 demo 路径对齐）：
 *   - CommonJS 导出 `async function(page, d)`；`page` 已导航到 `d.url`；
 *   - `d = { url, stopMode }`；结束由采集子进程按 stopMode 统一走三入口同路 finalize；
 *   - 只执行业务操作（点击 / 连接），不接管采集器、不调用任何框架 API。
 *
 * 覆盖（票 04 checklist①②③⑤⑥）：
 *   fetch / xhr / document（跨文档导航）/ eventsource / websocket（open+frame 双向+close）/
 *   大 body（1KB / 3KB / 8KB —— 配合测试注入的小阈值触发 body 降级码）。
 */
'use strict';

module.exports = async function demoDriverNet(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const base = new URL(url).origin;
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ step: name, ok: true });
      console.log('[driver-net] ✓ ' + name);
    } catch (e) {
      const msg = String((e && e.message) || e);
      results.push({ step: name, ok: false, error: msg.slice(0, 200) });
      console.log('[driver-net] ✗ ' + name + ' → ' + msg.slice(0, 160));
    }
  };

  await step('打开网络实验台', async () => {
    await page.goto(base + '/net-lab', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#net-echo', { timeout: 8000 });
  });

  // 1) fetch 型（xhr/fetch 白名单）
  await step('fetch 接口调用（fetch 型）', async () => {
    await page.click('#net-echo');
    await page.waitForTimeout(400);
  });

  // 2) XHR 型
  await step('XHR 接口调用（xhr 型）', async () => {
    await page.click('#net-xhr');
    await page.waitForTimeout(400);
  });

  // 2.5) 请求体（POST → net.body dir=request）
  await step('POST 请求体（请求体采集）', async () => {
    await page.click('#net-post');
    await page.waitForTimeout(400);
  });

  // 3) 大 body（三个体积档，配合注入阈值触发 cap-10mb / evicted / session-quota）
  await step('拉取 1KB body', async () => {
    await page.click('#net-big1');
    await page.waitForTimeout(400);
  });
  await step('拉取 3KB body', async () => {
    await page.click('#net-big3');
    await page.waitForTimeout(400);
  });
  await step('拉取 8KB body', async () => {
    await page.click('#net-big8');
    await page.waitForTimeout(400);
  });

  // 4) SSE（真实 EventSource 连接；服务端不关闭连接）
  await step('建立 SSE 连接并收消息（eventsource 型）', async () => {
    await page.click('#net-sse');
    await page.waitForTimeout(900);
  });

  // 5) WebSocket（真实握手 + 双向帧 + 关闭）
  await step('建立 WebSocket 并双向收发帧', async () => {
    await page.click('#net-ws');
    await page.waitForTimeout(600);
    await page.click('#net-ws-send');
    await page.waitForTimeout(600);
  });
  await step('关闭 WebSocket', async () => {
    await page.click('#net-ws-close');
    await page.waitForTimeout(500);
  });

  // 6) document 型（跨文档导航）
  await step('跨文档导航（document 型）', async () => {
    await page.click('#net-about-link');
    await page.waitForSelector('#net-back', { timeout: 8000 });
    await page.waitForTimeout(400);
  });

  console.log('[driver-net] 网络通道演练结束：' + JSON.stringify(results));
  // 结束方式由采集子进程按 --demo-stop 处理（float 会点真实「结束采集」按钮）。
};
