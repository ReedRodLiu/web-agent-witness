/**
 * probe-input-commit.js — F7 复验（无头、免人工、本地 fixture 页面）：
 * 验证「匿名 textarea（有 id 无 name，同 w3schools TryIt 编辑器形态）键入 → blur 提交」
 * 在 F7 修复后能产出 input 事件：
 *   - 目标无 name 仍以 path 身份落盘（path 含 #id 锚点）
 *   - value 含键入内容（截断 4000 内）
 * 复用 capture.js 的真实 glue（require('./capture.js').buildGlue），与人工轮同一注入脚本。
 *
 * 运行：node probe-input-commit.js   退出码 0 = PASS
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');
const { buildGlue } = require('./capture.js');

const OUT_DIR = path.join(__dirname, 'out');
const EVENTS_FILE = path.join(
  OUT_DIR,
  'probe-input-commit-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.ndjson'
);
let seq = 0;
function appendRecord(rec) { rec.sid = 'probe'; rec.seq = ++seq; rec.recv = Date.now(); fs.appendFileSync(EVENTS_FILE, JSON.stringify(rec) + '\n'); }

function startCollector() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      if (req.method === 'POST' && req.url === '/ac') {
        let body = '';
        req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
        req.on('end', () => {
          res.writeHead(204); res.end();
          try {
            const arr = JSON.parse(body);
            if (Array.isArray(arr)) arr.forEach((e) => appendRecord(e));
          } catch (e) { /* ignore */ }
        });
        return;
      }
      res.writeHead(200); res.end('ok');
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/ac` }));
  });
}

const NEEDLE = 'hello-probe-123';

(async () => {
  const { server, url } = await startCollector();
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(buildGlue(url));
  const page = await context.newPage();
  console.log('[probe] goto fixture …');
  await page.goto(pathToFileURL(path.join(OUT_DIR, 'probe-fixture.html')).href, { waitUntil: 'load' });
  await page.waitForSelector('#anonymousCode', { state: 'attached' });

  // 模拟真实用户：点入匿名 textarea → 键入（CDP 键盘 = trusted input）→ 点 Run 失焦
  await page.click('#anonymousCode');
  await page.keyboard.type(NEEDLE);
  await page.click('#runBtn');
  await page.waitForTimeout(1500); // 覆盖 600ms idle + 网络

  await context.close();
  await browser.close();
  server.close();

  const lines = fs.readFileSync(EVENTS_FILE, 'utf8').trim().split('\n').filter(Boolean);
  const recs = lines.map((l) => JSON.parse(l));
  const kinds = {};
  recs.forEach((r) => { kinds[r.kind] = (kinds[r.kind] || 0) + 1; });
  const hits = recs.filter(
    (r) => r.kind === 'input' && r.target && r.target.value !== undefined && String(r.target.value).includes(NEEDLE)
  );

  console.log('[probe] 事件文件:', EVENTS_FILE);
  console.log('[probe] kind 统计:', JSON.stringify(kinds));
  console.log('[probe] input 含探测串条数:', hits.length);
  if (hits.length) {
    const h = hits[0];
    console.log('[probe] 样例 input:', JSON.stringify({ target: h.target, valueLen: String(h.target.value).length }));
    const anonymous = h.target && !h.target.name && h.target.path && h.target.path.includes('#anonymousCode');
    console.log('[probe] 匿名(无 name)+path 定位:', anonymous, '| path:', h.target && h.target.path);
    console.log(anonymous ? '\n[probe] ✅ PASS — F7 闭环：匿名 textarea 键入→blur 已产出 input 提交（path 定位）' : '\n[probe] ❌ 匿名/path 判定失败');
    process.exit(anonymous ? 0 : 1);
  }
  console.log('\n[probe] ❌ FAIL — 未捕获到含探测串的 input 提交');
  process.exit(1);
})().catch((e) => { console.error('[probe 出错]', e); process.exit(1); });
