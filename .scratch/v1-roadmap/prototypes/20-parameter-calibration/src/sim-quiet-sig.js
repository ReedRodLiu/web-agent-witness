'use strict';
/*
 * sim-quiet-sig.js — Q1 快照稳定判据敏感性扫描（确定性仿真，可复算）
 *
 * 目的：在「重表格 / 长列表懒加载 / 骨架屏 / 半渲染分块 / 正常页」五类形态下，
 *       扫描 QUIET_SIG ∈ {400, 800, 1500} 对「提前拍照(半渲染) / 漏拍(最终态未完整) / 正确」的计数，
 *       画分离度。仿真口径：复刻 06 稳定判据（双静默窗 + MAX_WAIT 硬上限），不依赖浏览器。
 *
 * 场景用「渲染事件时间线」建模：bursts=DOM 仍在变更的毫秒时刻；trueStable=内容真正就绪时刻。
 * 判定（captureT = 满足双静默窗的最早时刻，封顶 MAX_WAIT）：
 *   - 半渲染(误拍) = captureT < trueStable  （在内容就绪前就拍了，或封顶时仍在渲染）
 *   - 漏拍       = captureT == MAX_WAIT 且 trueStable > MAX_WAIT （最终态被硬上限截断，没拍到完整态）
 *   - 正确       = captureT >= trueStable 且 not 漏拍
 * 纪律：不改动冻结值，只产出扫描证据；真实 waitMs 分布由 aggregate-real 提供作交叉印证。
 */
const QUIET_SIG_CANDIDATES = [400, 800, 1500];
const QUIET_ANY = 300, MAX_WAIT = 3000, NET_WAIT = 2000;

// 形态场景：bursts=变更时刻数组(ms)；trueStable=内容真正就绪(ms)
const SCENARIOS = [
  { name: '正常页(轻量)', bursts: range(0, 500, 60), trueStable: 500 },
  { name: '重表格同步渲染(10000行)', bursts: range(0, 4000, 25), trueStable: 4000 },
  { name: '长列表懒加载(滚动触发连续加载)', bursts: [...range(0, 2000, 50), ...range(2200, 4000, 80)], trueStable: 4000 },
  { name: '骨架屏→真内容', bursts: range(1000, 1500, 40), trueStable: 1500, skeletonQuiet: [0, 1000] },
  { name: '半渲染分块(>MAX_WAIT仍在变)', bursts: range(0, 6000, 90), trueStable: 6000 },
  { name: 'DOM变更后仍有视觉稳定延迟(图片解码/过渡+600ms)', bursts: range(0, 2000, 50), trueStable: 2600 },
  { name: '慢接口回填(请求2s后大段DOM)', bursts: range(2000, 2400, 30), trueStable: 2400 }
];

function range(a, b, step) { const r = []; for (let t = a; t <= b; t += step) r.push(t); return r; }

// 复刻 06 稳定判据（精简但保真）：快照由触发事件启动，随后页面持续变更（bursts），
// 直至最后一次变更后再静默 QUIET_SIG（显著窗，≥ QUIET_ANY）才拍照；封顶 MAX_WAIT。
// 真实实现中任何后续 burst 都会重置静默计时，故 captureT = lastBurst + QUIET_SIG，封顶 MAX_WAIT。
function settleTime(scn, QUIET_SIG) {
  const lastBurst = scn.bursts.length ? Math.max(...scn.bursts) : 0;
  const candidate = lastBurst + Math.max(QUIET_SIG, QUIET_ANY);
  return Math.min(MAX_WAIT, candidate);
}

function classify(captureT, trueStable) {
  if (captureT === MAX_WAIT && trueStable > MAX_WAIT) return '漏拍';
  if (captureT < trueStable) return '半渲染';
  return '正确';
}

function main() {
  const table = [];
  for (const scn of SCENARIOS) {
    const row = { scenario: scn.name, trueStable: scn.trueStable };
    for (const QS of QUIET_SIG_CANDIDATES) {
      const ct = settleTime(scn, QS);
      const cls = classify(ct, scn.trueStable);
      row['QS' + QS] = { captureT: ct, verdict: cls };
    }
    table.push(row);
  }
  // 汇总计数
  const counts = {};
  for (const QS of QUIET_SIG_CANDIDATES) {
    const c = { 半渲染: 0, 漏拍: 0, 正确: 0 };
    for (const row of table) c[row['QS' + QS].verdict]++;
    counts[QS] = c;
  }
  const out = { params: { QUIET_ANY, MAX_WAIT, NET_WAIT, QUIET_SIG_CANDIDATES }, scenarios: table, summaryCounts: counts };
  require('fs').writeFileSync(require('path').join(__dirname, '..', 'out', 'q1-quiet-sig-sweep.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}
main();
