// 视频段体积实测：按 03 冻结档位 1280×720 / quality 80，本地靶场跑 N 秒动画内容，
// 量出字节/秒 → 外推 30min / 2h。仓库无视频产物，故此为「新实测」。
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { server, port } = require('../fixtures/local-server');

const DURATION_MS = parseInt(process.env.VID_DUR || '45000'); // 默认 45s
const OUT_DIR = path.resolve(__dirname, '../out/video-measure');
fs.mkdirSync(OUT_DIR, { recursive: true });

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  const videoPath = path.join(OUT_DIR, 'seg-test.webm');
  await page.screencast.start({ path: videoPath, size: { width: 1280, height: 720 }, quality: 80 });
  const stop = () => page.screencast.stop();
  const t0 = Date.now();
  // 持续滚动 + 制造活动，模拟真人操作视觉变化
  let i = 0;
  const timer = setInterval(async () => {
    try {
      i++;
      await page.mouse.wheel(0, 400 * (i % 3 + 1));
      if (i % 5 === 0) await page.evaluate(() => window.scrollTo(0, Math.random()*8000));
    } catch {}
  }, 700);
  await page.waitForTimeout(DURATION_MS);
  clearInterval(timer);
  await stop();
  const t1 = Date.now();
  await browser.close();
  server.close();

  const bytes = fs.statSync(videoPath).size;
  const secs = (t1 - t0) / 1000;
  const bps = bytes / secs;
  const result = {
    source: 'local range / (DEMO 重形态页, 1280x720 q80, 含滚动+canvas动画)',
    frozenTier: '03: 1280x720 / quality 80, 默认档约 ≤300MB/30min',
    durationSec: +secs.toFixed(1),
    bytes,
    bytesPerSec: Math.round(bps),
    kbps: +(bps * 8 / 1024).toFixed(1),
    extrapolate: {
      per10minMB: +(bps * 600 / 1024 / 1024).toFixed(1),
      per30minMB: +(bps * 1800 / 1024 / 1024).toFixed(1),
      per2hMB: +(bps * 7200 / 1024 / 1024).toFixed(1),
      per2hGB: +(bps * 7200 / 1024 / 1024 / 1024).toFixed(2),
    },
    note: '静态页 bitrate 极低；本测试含持续视觉变化，更接近真人操作上界。',
  };
  fs.writeFileSync(path.join(__dirname, '../data/stats-video.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
})().catch(e => { console.error('VIDEO ERR', e); process.exit(1); });
