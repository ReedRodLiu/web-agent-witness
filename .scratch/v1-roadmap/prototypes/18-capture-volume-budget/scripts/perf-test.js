// 性能实测（Q4）：本地靶场重形态页，基线 vs 带采集（注入监听 + 全量网络事件 + 视频编码）。
// 指标：页面响应延迟增量（eval round-trip，代理「不影响原业务系统」）、浏览器工作集内存、浏览器 CPU 时间。
// 公开站不可达 → 本地靶场构造（重表格10k行/长列表2k/canvas动画）。全 DEMO 假数据。
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { server, port } = require('../fixtures/local-server');

const PHASE_MS = 20000;
const OUT = path.resolve(__dirname, '../data/perf.json');

function sampleBrowser() {
  // 汇总本机全部 msedge 进程的 WorkingSet(MB) 与 CPU 秒。
  // 说明：msedge channel 不暴露 browser.process()，沙箱内本次测试独占 msedge；
  // 关键看 baseline→instrumented 的相对增量（同进程同基准），绝对叠加项在报告中注明。
  const ps = `powershell -NoProfile -Command "$procs=Get-Process msedge -ErrorAction SilentlyContinue; $ws=($procs|Measure-Object WorkingSet -Sum).Sum/1MB; $cpu=($procs|Measure-Object CPU -Sum).Sum; Write-Output ($ws.ToString('F1')+','+$cpu.ToString('F1'))"`;
  try {
    const out = execSync(ps, { encoding: 'utf8' }).trim();
    const [ws, cpu] = out.split(',').map(Number);
    return { wsMB: ws, cpuSec: cpu };
  } catch (e) { return { wsMB: null, cpuSec: null, err: e.message }; }
}

async function runPhase(label, page, instrumented) {
  const latencies = [];
  const t0 = Date.now();
  const s0 = sampleBrowser();
  let i = 0;
  const timer = setInterval(async () => {
    try {
      i++;
      const lt0 = Date.now();
      await page.evaluate(() => { const n = document.querySelectorAll('*').length; return n; }); // 模拟业务读取 DOM
      latencies.push(Date.now() - lt0);
      await page.mouse.wheel(0, 300 * (i % 4 + 1));
      if (i % 3 === 0) await page.evaluate(() => window.scrollTo(0, Math.random() * 8000));
    } catch {}
  }, 400);
  await page.waitForTimeout(PHASE_MS);
  clearInterval(timer);
  const s1 = sampleBrowser();
  const t1 = Date.now();
  const secs = (t1 - t0) / 1000;
  const avg = latencies.reduce((a, b) => a + b, 0) / (latencies.length || 1);
  const p95 = [...latencies].sort((a, b) => a - b)[Math.ceil(0.95 * latencies.length) - 1] || 0;
  return {
    label, instrumented,
    durationSec: +secs.toFixed(1),
    evalLatencyAvgMs: +avg.toFixed(2),
    evalLatencyP95Ms: +p95.toFixed(2),
    evalSamples: latencies.length,
    browserWsMB_start: s0.wsMB, browserWsMB_end: s1.wsMB,
    browserWsMB_delta: (s0.wsMB != null && s1.wsMB != null) ? +(s1.wsMB - s0.wsMB).toFixed(1) : null,
    browserCpuSec_start: s0.cpuSec, browserCpuSec_end: s1.cpuSec,
    browserCpuSec_total: (s0.cpuSec != null && s1.cpuSec != null) ? +(s1.cpuSec - s0.cpuSec).toFixed(2) : null,
  };
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });

  // ===== 阶段1：基线（不注入任何采集）=====
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  const baseline = await runPhase('baseline', page, false);

  // ===== 阶段2：带采集（复刻 V1 采集面）=====
  // 注入监听：捕获鼠标/键盘/滚动/输入/提交等用户事件
  await page.addInitScript(() => {
    const evs = ['mousemove', 'mousedown', 'mouseup', 'click', 'wheel', 'scroll', 'keydown', 'input', 'change', 'submit', 'focus', 'blur'];
    const buf = [];
    evs.forEach(ev => window.addEventListener(ev, (e) => { buf.push(ev); if (buf.length > 5000) buf.shift(); }, true));
    window.__capBuffer = buf;
  });
  // 全量网络事件
  const netCount = { req: 0, resp: 0, finished: 0, ws: 0 };
  page.on('request', () => netCount.req++);
  page.on('response', () => netCount.resp++);
  page.on('requestfinished', async (req) => { netCount.finished++; try { await req.response().body(); } catch {} });
  page.on('websocket', () => netCount.ws++);
  page.on('console', () => {});
  // 视频编码
  await page.screencast.start({ path: path.resolve(__dirname, '../out/perf-video.webm'), size: { width: 1280, height: 720 }, quality: 80 });

  const instrumented = await runPhase('instrumented', page, true);
  await page.screencast.stop();
  await browser.close();
  server.close();

  const result = {
    source: 'local range 重形态页(大表格10k行/长列表2k/canvas动画)', frozenRef: '03 视频编码 + 02 全量网络 + 06 注入监听',
    baseline, instrumented,
    delta: {
      evalLatencyAvgMs: +(instrumented.evalLatencyAvgMs - baseline.evalLatencyAvgMs).toFixed(2),
      evalLatencyP95Ms: +(instrumented.evalLatencyP95Ms - baseline.evalLatencyP95Ms).toFixed(2),
      browserCpuSec_total: (baseline.browserCpuSec_total != null && instrumented.browserCpuSec_total != null) ? +(instrumented.browserCpuSec_total - baseline.browserCpuSec_total).toFixed(2) : null,
      browserWsMB_delta: (baseline.browserWsMB_delta != null && instrumented.browserWsMB_delta != null) ? +(instrumented.browserWsMB_delta - baseline.browserWsMB_delta).toFixed(1) : null,
    },
    verdict: '由 eval 延迟增量 + CPU/内存增量判断「不影响原业务系统」守不守得住（见报告）',
  };
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
})().catch(e => { console.error('PERF ERR', e); process.exit(1); });
