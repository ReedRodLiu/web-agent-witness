// .scratch/t20-p1/drivers/float-prep-driver.js — A 路径（真人形态）复现工装（票 20 P-1 诊断）
// 作用：在**真实站点**上只等页面就绪，什么都不点；随后由 capture-child 的 `--demo-stop float` 分支
// 去点**真实的悬浮控件「结束采集」按钮**（capture-child.ts:1146-1166），从而走 `requestFinalize('float-stop')`。
// 这样 A 路径的四个要件全部成立：真实站点 + 真实浏览器 + 真实悬浮按钮 + float-stop 入口。
// 注意：本驱动**不自点按钮**，否则会与 capture-child 的 float 分支重复点击（多一次 5s 超时）。
'use strict';

module.exports = async function floatPrepDriver(page, d) {
  const url = d && d.url ? String(d.url) : '';
  const settleMs = Number(process.env.AC_P1_SETTLE_MS || 0);
  console.log('[float-prep] target=' + url + ' settle=' + settleMs + 'ms');
  try {
    console.log('[float-prep] 实际落地 url=' + page.url());
    console.log('[float-prep] 页面 title=' + (await page.title()));
  } catch (e) {
    console.log('[float-prep] 读取页面失败：' + String((e && e.message) || e));
  }
  // 可选：先静置一段时间，让「启动窗口」与「挂起候选的稳定窗口」之间发生不同交叠。
  if (settleMs > 0) await new Promise((r) => setTimeout(r, settleMs));
  // 若悬浮面板默认折叠，capture-child 的 float 分支自己会点 tab 展开——这里不碰 DOM，保持「真人只点结束」的纯净度。
  console.log('[float-prep] 交给 capture-child 的 float 分支点真实「结束采集」按钮');
};
