// .scratch/t20-p1/drivers/slow-driver.js — 慢节奏驱动（票 20 P-1「快速收尾假说」单变量对照用）
// 复用 fixture/demo-driver.js 的全部业务步骤，只在「每步之间」加节流 sleep；
// 结尾可选 `--extra-ms` 兜底停顿，让收尾前挂起候选有机会完成（用于对照「快速收尾抢先」）。
// 用法: --demo .scratch/t20-p1/drivers/slow-driver.js   （节流与停顿由 env 控制）
//   AC_P1_TICK_MS   每步之间的 sleep（默认 1500）
//   AC_P1_TAIL_MS   全部步骤后的兜底 sleep（默认 3000）
'use strict';
const path = require('path');
const repoRoot = process.cwd();
const baseDriver = require(path.join(repoRoot, 'fixture', 'demo-driver.js'));

module.exports = async function slowDriver(page, d) {
  const tick = Number(process.env.AC_P1_TICK_MS || 1500);
  const tail = Number(process.env.AC_P1_TAIL_MS || 3000);
  console.log('[slow-driver] tick=' + tick + 'ms tail=' + tail + 'ms');
  // 用 page 事件/求值无关的方式节流：包一层 page.waitForTimeout 不可行（baseDriver 自己控步骤），
  // 故改为「在 baseDriver 的步骤之间插入 sleep」——通过包装 page.click / page.fill 前的 sleep 实现。
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const wrap = (name) => {
    const orig = page[name].bind(page);
    page[name] = async (...args) => { await sleep(tick); return orig(...args); };
  };
  for (const n of ['click', 'fill', 'check', 'goto', 'keyboard']) {
    try { wrap(n); } catch { /* 某些方法不可写则跳过 */ }
  }
  await baseDriver(page, d);
  console.log('[slow-driver] 业务步骤结束，兜底停顿 ' + tail + 'ms（让挂起候选收尾）');
  await sleep(tail);
};
