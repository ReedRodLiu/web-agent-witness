/**
 * start-capture.js — 工单05 原型（throwaway 脚手架）：启动/结束/手动补充 最小可运行闭环
 *
 * 复用 01 底座（不另起炉灶）：
 *   - require 01 的 buildGlue(collectorUrl) 作为第一段 addInitScript（操作捕获通道，已实证）
 *   - 本文件第二段 addInitScript = 05 的 buildFloatUi(collectorUrl)（悬浮控件：结束/保存/备注）
 *   - 输出切到 04 布局：out/run-<UTC>-<4hex>/raw/timeline.ndjson + raw/blobs/shot/ + raw/logs/
 *
 * 结束三入口（见 交互形态草案.md 子问题2）：
 *   ① 悬浮「结束采集」按钮 -> meta.stop 事件
 *   ② 关窗口 -> browserContext.on('close')
 *   ③ 终端回车 -> stdin 'line'
 *   三者都走同一 finalize()（flush 未发队列 -> meta.seal -> close context -> 退出）。
 *
 * 传输说明：原型期 UI 事件暂走 01 的 fetch(keepalive) collector 端点 /ac；
 *   V1 生产期据 01 定案改 CDP Runtime.addBinding（CSP 免疫），本脚手架无需改动即可平滑切换。
 *
 * 运行：node src/start-capture.js [--url https://公开站点]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

// ---- 复用 01 底座（相对路径）----
const AC_DIR = path.join(__dirname, '..', '..', '01-action-capture');
const { buildGlue } = require(path.join(AC_DIR, 'capture.js'));
const { buildFloatUi } = require('./float-ui-injection.js');

// ---------------------------------------------------------------- CLI
const argv = process.argv.slice(2);
function argVal(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}
const START_URL = argVal('--url', null);

// ---------------------------------------------------------------- 输出目录（04 布局）
function hex4() {
  return Math.random().toString(16).slice(2, 6);
}
const TS = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const RUN_ID = 'run-' + TS + '-' + hex4();
// 输出根 = 仓库 out/（与 04 布局一致：out/run-<id>/raw/timeline.ndjson）
const ROOT_OUT = 'D:/development/网页采集/out';
const RUN_ROOT = path.join(ROOT_OUT, RUN_ID);
const RAW_DIR = path.join(RUN_ROOT, 'raw');
const BLOBS_SHOT = path.join(RAW_DIR, 'blobs', 'shot');
const LOGS_DIR = path.join(RAW_DIR, 'logs');
const TIMELINE_FILE = path.join(RAW_DIR, 'timeline.ndjson');
const LOG_FILE = path.join(LOGS_DIR, 'console.log');
[RAW_DIR, BLOBS_SHOT, LOGS_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

const PROFILE_DIR = path.join(AC_DIR, 'profile'); // 复用 01 持久化用户目录
fs.mkdirSync(PROFILE_DIR, { recursive: true });

// ---------------------------------------------------------------- 日志双写（终端 + 文件）
const logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
function log(...args) {
  const line = args.join(' ');
  console.log(line);
  try { logStream.write(line + '\n'); } catch (e) {}
}

// ---------------------------------------------------------------- 时间线 writer（04 信封）
let seq = 0;
let count = 0;
let finalizing = false;
let stopResolve = null;

function envelope(rec) {
  rec.v = 1;
  rec.seq = ++seq;
  rec.recv = Date.now();
  if (!rec.page) rec.page = { url: '', title: '' };
  fs.appendFileSync(TIMELINE_FILE, JSON.stringify(rec) + '\n');
  count++;
  return rec;
}
function writeMetaSession() {
  envelope({
    kind: 'meta.session',
    ts: Date.now(),
    page: { url: START_URL || 'about:blank' },
    runId: RUN_ID,
    targetUrl: START_URL || '',
    tool: { capture: 'v0.1-prototype-05' }
  });
  log('[ok] meta.session 已写，runId=' + RUN_ID);
}

// 当前活跃 page 追踪（用于手动保存截图定位）
let CAPTURE_CTX = null;
const pageList = new Set();

// ---------------------------------------------------------------- collector（复用 01 协议）
function startCollector() {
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
          if (!Array.isArray(arr)) return;
          arr.forEach((e) => handleRecord(e));
        } catch (err) { /* 忽略坏包 */ }
      });
      return;
    }
    res.writeHead(200); res.end('ok');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function handleRecord(rec) {
  if (!rec || !rec.kind) return;
  if (rec.kind === 'snap.mark') {
    // 手动保存：对匹配 url 的页面截图，外置 blobs/shot，ref 进 snap.mark 行
    const shotName = 'snap-' + String(seq + 1).padStart(5, '0') + '.png';
    const shotPath = path.join(BLOBS_SHOT, shotName);
    const ref = { file: 'raw/blobs/shot/' + shotName };
    try {
      const page = [...pageList].find((p) => (p.url() || '') === (rec.page && rec.page.url)) ||
        [...pageList][0];
      if (page) { await page.screenshot({ path: shotPath, fullPage: false }); }
      rec.shot = ref;
    } catch (e) {
      log('[warn] 手动保存截图失败: ' + e.message);
    }
    envelope(rec);
    log('  #' + String(seq).padStart(4) + ' snap.mark (手动保存) shot=' + shotName + ' @ ' + (rec.page && rec.page.url || ''));
    return;
  }
  if (rec.kind === 'action.note') {
    envelope(rec);
    log('  #' + String(seq).padStart(4) + ' action.note: ' + (rec.note || '').slice(0, 40));
    return;
  }
  if (rec.kind === 'meta.stop') {
    envelope(rec);
    log('  #' + String(seq).padStart(4) + ' meta.stop (悬浮按钮结束)');
    requestFinalize('float-stop');
    return;
  }
  // 其余：01 操作事件（click/input/...）原样落盘（kind 沿用裸名，V1 映射 action.* 由 04/01 负责）
  envelope(rec);
  const what = (rec.target && rec.target.name) || rec.key || '';
  log('  #' + String(seq).padStart(4) + ' ' + String(rec.kind).padEnd(7) + ' ' +
    (what ? what + ' @ ' : '') + (rec.page ? rec.page.url : ''));
}

// ---------------------------------------------------------------- 结束三入口统一 finalize
async function finalize(reason) {
  if (finalizing) return;
  finalizing = true;
  log('\n[finalize] 触发原因=' + reason + '，正在收尾……');
  // 兜底 flush：再写一条 seal 末行
  envelope({ kind: 'meta.seal', ts: Date.now(), page: { url: '' }, reason: reason, count: count });
  log('共捕获 ' + count + ' 条事件 → ' + TIMELINE_FILE);
  try { if (CAPTURE_CTX) await CAPTURE_CTX.close(); } catch (e) {}
  try { if (server) server.close(); } catch (e) {}
  try { logStream.end(); } catch (e) {}
  if (stopResolve) stopResolve();
  setTimeout(() => process.exit(0), 200);
}
function requestFinalize(reason) { finalize(reason); }

// ---------------------------------------------------------------- main
let server = null;
if (require.main === module) {
  (async () => {
    server = await startCollector();
    const port = server.address().port;
    const collectorUrl = `http://127.0.0.1:${port}/ac`;

    log('==============================================================');
    log('工单05 原型 · 启动/结束/手动补充 最小闭环（复用 01 底座）');
    log('  runId     : ' + RUN_ID);
    log('  timeline  : ' + TIMELINE_FILE);
    log('  结束方式  : ① 悬浮「结束采集」 ② 关浏览器窗口 ③ 终端回车');
    log('  操作说明  : 窗口打开后像平时浏览；右下角悬浮控件可手动保存/加备注。');
    log('==============================================================');

    const glueAction = buildGlue(collectorUrl);   // 第一段：01 操作捕获
    const glueFloat = buildFloatUi(collectorUrl);  // 第二段：05 悬浮控件

    const context = await chromium.launchPersistentContext(PROFILE_DIR, {
      channel: 'msedge',
      headless: false,
      viewport: null,
      args: ['--start-maximized', '--disable-blink-features=AutomationControlled']
    });
    CAPTURE_CTX = context;

    await context.addInitScript(glueAction);  // 复用 01 注入通道
    await context.addInitScript(glueFloat);    // 05 悬浮控件（同生命周期）
    log('[ok] 两段注入已就绪（01 捕获 + 05 悬浮控件）');

    writeMetaSession();

    function wirePage(page) {
      pageList.add(page);
      envelope({ kind: 'page-open', ts: Date.now(), page: { url: page.url() || '(new)', title: '' } });
      page.on('framenavigated', (frame) => {
        if (frame !== page.mainFrame()) return;
        envelope({ kind: 'nav', ts: Date.now(), page: { url: frame.url(), title: '' } });
      });
      page.on('close', () => { pageList.delete(page); envelope({ kind: 'page-close', ts: Date.now(), page: { url: '(closed)' } }); });
    }
    context.on('page', wirePage);
    context.pages().forEach(wirePage);

    // 结束入口②：关窗（context close 在 headful 可靠触发）
    context.on('close', () => { if (!finalizing) requestFinalize('context-close'); });
    context.on('disconnected', () => { if (!finalizing) requestFinalize('disconnected'); });

    if (START_URL) {
      const pages0 = context.pages();
      await (pages0[0] || (await context.newPage())).goto(START_URL);
    }

    // 结束入口③：终端回车
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdin.resume();
    process.stdin.on('line', () => requestFinalize('stdin-enter'));
    process.stdin.on('data', (b) => { if (b[0] === 3) requestFinalize('Ctrl+C'); }); // Ctrl+C

    process.on('SIGINT', () => requestFinalize('SIGINT'));
    process.on('SIGTERM', () => requestFinalize('SIGTERM'));

    await new Promise((resolve) => { stopResolve = resolve; });
  })().catch((err) => {
    console.error('\n[prototype 出错]', err);
    process.exit(1);
  });
}
