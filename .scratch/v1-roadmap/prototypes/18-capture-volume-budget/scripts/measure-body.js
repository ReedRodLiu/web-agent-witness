// body 单条体积实测：按 02 冻结策略（白名单 xhr/fetch + 逐请求 10MB 上限 + 256KB 内联阈值），
// 本地靶场请求不同体积 XHR 响应，量出「实际落到 blobs/body 的字节数」与 10MB 截断行为。
// 仓库 0 条 body 产物 → 此为「新实测」。DEMO 假负载，无真实凭证。
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { server, port } = require('../fixtures/local-server');

const PER_REQ_CAP = 10 * 1024 * 1024; // 02: 逐请求 10MB
const INLINE_THRESHOLD = 256 * 1024;  // 02: >256KB 外置 blob
const OUT_DIR = path.resolve(__dirname, '../out/body-measure');
fs.mkdirSync(path.join(OUT_DIR, 'blobs', 'body'), { recursive: true });

const SIZES = [100 * 1024, 500 * 1024, 1 * 1024 * 1024, 5 * 1024 * 1024, 10 * 1024 * 1024, 15 * 1024 * 1024];

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const page = await browser.newPage();
  const recorded = []; // {urlSize, storedBytes, capped, truncated}

  // 02 策略复刻：response.body() 在 requestfinished 后异步读，>256KB 写 blob，>10MB 截断
  page.on('requestfinished', async (req) => {
    const rt = req.resourceType();
    const url = req.url();
    if (!['xhr', 'fetch'].includes(rt)) return;
    if (!/\/xhr(\?|$)/.test(url)) return;
    try {
      const resp = await req.response();
      let buf;
      try { buf = await resp.body(); } catch (e) { recorded.push({ url, error: 'body-read-fail:' + e.message }); return; }
      let stored = buf.length;
      let capped = false;
      if (buf.length > PER_REQ_CAP) { buf = buf.subarray(0, PER_REQ_CAP); stored = PER_REQ_CAP; capped = true; }
      if (buf.length > INLINE_THRESHOLD) {
        const fn = path.join(OUT_DIR, 'blobs', 'body', 'body-' + recorded.length + '.bin');
        fs.writeFileSync(fn, buf);
      }
      recorded.push({ requestBytes: buf.length, storedBytes: stored, capped });
    } catch (e) { recorded.push({ url, error: String(e.message) }); }
  });

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  for (const sz of SIZES) {
    await page.evaluate((size) => fetch('/xhr?size=' + size).then(r => r.text()), sz);
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(800);
  await browser.close();
  server.close();

  const summary = {
    source: 'local range /xhr?size=N (DEMO 假负载)',
    frozenPolicy: '02: 白名单 xhr/fetch + 逐请求 10MB + 256KB 内联阈值 + requestfinished 后异步读',
    perRequestCapBytes: PER_REQ_CAP,
    inlineThresholdBytes: INLINE_THRESHOLD,
    samples: recorded.map((r, i) => ({ idx: i, size: SIZES[i], storedBytes: r.storedBytes, capped: !!r.capped, error: r.error || null })),
    storedFileBytes: recorded.filter(r => !r.error && r.storedBytes > INLINE_THRESHOLD).length,
  };
  fs.writeFileSync(path.join(__dirname, '../data/stats-body.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
})().catch(e => { console.error('BODY ERR', e); process.exit(1); });
