// 长图（fullPage）单张体积实测：本地 20000px 长页，fullPage 截图量体积。仓库仅 2 张非采集 jpg → 此为「新实测」。
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { server, port } = require('../fixtures/local-server');

const OUT_DIR = path.resolve(__dirname, '../out/longshot-measure');
fs.mkdirSync(OUT_DIR, { recursive: true });

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`http://127.0.0.1:${port}/long`, { waitUntil: 'load' });
  const full = path.join(OUT_DIR, 'snap-full.jpg');
  await page.screenshot({ path: full, fullPage: true });
  const vp = path.join(OUT_DIR, 'snap-viewport.png');
  await page.screenshot({ path: vp });
  const docH = await page.evaluate(() => document.body.scrollHeight);
  await browser.close();
  server.close();
  const r = {
    source: 'local range /long (500区块×40px, DEMO 假文本)',
    docHeightPx: docH,
    fullPageJpgBytes: fs.statSync(full).size,
    fullPageJpgKB: +(fs.statSync(full).size / 1024).toFixed(1),
    viewportPngBytes: fs.statSync(vp).size,
    note: '单点实测；长图体积随页面像素高度线性增长，重页面(大表格/长列表)会显著更大。',
  };
  fs.writeFileSync(path.join(__dirname, '../data/stats-longshot.json'), JSON.stringify(r, null, 2));
  console.log(JSON.stringify(r, null, 2));
})().catch(e => { console.error('LONGSHOT ERR', e); process.exit(1); });
