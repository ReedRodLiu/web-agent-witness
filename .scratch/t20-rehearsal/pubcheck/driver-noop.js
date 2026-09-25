/**
 * driver-noop.js —— 票 20 彩排用「无人工干预可达性探测」驱动（**一次性脚手架，不入库**）
 *
 * 定位：仅用于回答「`npm start -- --url <公开站>` 这条路径是否就绪——浏览器能否启动并进入目标页」。
 * 它**不执行任何业务操作**（不做登录/点击/提交），因此**不构成一次真人验收 run**，
 * 其结果不得作为 §14 十一条判据的证据。
 *
 * 契约（与 capture-child 的 demo 路径对齐）：CommonJS 导出 `async (page, d) => void`。
 * 结束方式由 `--demo-stop enter` 统一走 requestFinalize('stdin-enter')，无需人工干预。
 */
'use strict';

module.exports = async function probeDriver(page, d) {
  const target = d && d.url ? String(d.url) : '';
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForTimeout(2500);
  let title = '';
  try {
    title = await page.title();
  } catch {
    /* 标题取不到不影响可达性结论 */
  }
  console.log('[probe] target=' + target);
  console.log('[probe] 实际落地 url=' + page.url());
  console.log('[probe] 页面 title=' + title);
};
