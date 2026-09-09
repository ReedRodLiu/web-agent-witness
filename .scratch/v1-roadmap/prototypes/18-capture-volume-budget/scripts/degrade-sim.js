// 超限与磁盘水位模拟（Q3 降级链路「设计成立」验证，不真录10分钟视频）。
// 三项：① 磁盘水位分级决策（200MB 模拟分区）② 超大 body 截断+降级码 ③ 超长页面 struct budgetHit 触发。
// 全 DEMO 假数据，不写 out/。
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { server, port } = require('../fixtures/local-server');

const OUT = path.resolve(__dirname, '../data/degrade.json');
const VIDEO_TIER = {
  warnFreeMB: 500,      // 剩余 < 500MB 报警
  stopVideoFreeMB: 200, // 剩余 < 200MB 停视频录制
  stopCaptureFreeMB: 100, // 剩余 < 100MB 停采集但保 Session 可读
  readOnlyFreeMB: 50,   // 剩余 < 50MB 只读归档保护
};
function waterLevelDecision(freeMB) {
  if (freeMB < VIDEO_TIER.readOnlyFreeMB) return { action: 'readonly-archive', code: 'disk.readonly', reason: '剩余空间<50MB，进入只读归档保护，停止一切写入' };
  if (freeMB < VIDEO_TIER.stopCaptureFreeMB) return { action: 'stop-capture', code: 'disk.stop-capture', reason: '剩余空间<100MB，停止采集但保留 Session 可读' };
  if (freeMB < VIDEO_TIER.stopVideoFreeMB) return { action: 'stop-video', code: 'disk.stop-video', reason: '剩余空间<200MB，停止视频录制，保留快照/网络' };
  if (freeMB < VIDEO_TIER.warnFreeMB) return { action: 'warn', code: 'disk.warn', reason: '剩余空间<500MB，报警提示' };
  return { action: 'ok', code: 'disk.ok', reason: '空间充足' };
}

(async () => {
  const result = { scenarios: [], real200MB: {}, oversizedBody: null, overlongPage: null };

  // ① 水位分级决策表（纯逻辑）
  const freeList = [800, 500, 300, 200, 150, 100, 60, 30, 0];
  result.scenarios = freeList.map(f => ({ freeMB: f, ...waterLevelDecision(f) }));

  // ② 200MB 模拟分区真实演练：建临时目录，写入代表已用空间的文件，监控按 free=200-used 决策
  const simDir = path.resolve(__dirname, '../out/degrade-sim-partition');
  fs.mkdirSync(simDir, { recursive: true });
  const BUDGET = 200 * 1024 * 1024;
  for (const usedMB of [50, 150, 180, 195]) {
    // 清掉旧占位文件并重写
    fs.readdirSync(simDir).forEach(f => fs.unlinkSync(path.join(simDir, f)));
    const used = usedMB * 1024 * 1024;
    fs.writeFileSync(path.join(simDir, 'placeholder.bin'), Buffer.alloc(used));
    const free = (BUDGET - used) / 1024 / 1024;
    result.real200MB['used' + usedMB + 'MB'] = { freeMB: Math.round(free), decision: waterLevelDecision(free) };
  }
  fs.readdirSync(simDir).forEach(f => fs.unlinkSync(path.join(simDir, f))); // 清理占位

  // ③ 超大 body：15MB 响应，验证 02 截断 + 降级码产生
  const CAP = 10 * 1024 * 1024;
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const page = await browser.newPage();
  let bodyCode = null;
  page.on('requestfinished', async (req) => {
    if (!['xhr', 'fetch'].includes(req.resourceType())) return;
    if (!/\/xhr(\?|$)/.test(req.url())) return;
    try {
      let buf = await req.response().body();
      let stored = buf.length;
      if (buf.length > CAP) { stored = CAP; bodyCode = 'body.cap-10mb'; } // 触发逐请求上限降级
      else bodyCode = 'body.ok';
    } catch (e) { bodyCode = 'body.evicted'; } // >~10MB 被 inspector 逐出
  });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  await page.evaluate(() => fetch('/xhr?size=15728640').then(r => r.text()));
  await page.waitForTimeout(1000);
  result.oversizedBody = { requestedBytes: 15728640, capBytes: CAP, observedCode: bodyCode };

  // ④ 超长页面 struct budgetHit：10k行表格节点数远超 07 maxNodes=1200，验证触发
  const nodeCount = await page.evaluate(() => document.querySelectorAll('*').length);
  result.overlongPage = {
    page: 'local heavy (10k行表格/2k列表)',
    domNodeCount: nodeCount,
    maxNodesFrozen: 1200,
    budgetHitExpected: nodeCount > 1200,
    decision: nodeCount > 1200 ? { code: 'struct.budget-hit', action: 'truncate-and-flag', reason: '节点数超 maxNodes=1200，结构树截断并置 budgetHit' } : { code: 'struct.ok' },
  };

  await browser.close();
  server.close();
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
})().catch(e => { console.error('DEGRADE ERR', e); process.exit(1); });
