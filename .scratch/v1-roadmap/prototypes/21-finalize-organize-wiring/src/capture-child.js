/**
 * capture-child.js — 工单21 接线原型：采集子进程（复用 05 收尾流程 + 01/05 注入通道）
 *
 * 复用与来源声明（硬纪律）：
 *  - 本文件由 05 的 src/start-capture.js 改编（collector / writer / finalize 主流程与其一致，
 *    约 60% 结构沿用；改编处逐段注明【21 改】），不改 05 原型目录任何文件；
 *  - buildGlue require 01 的 capture.js（只读复用）；buildFloatUi require 05 的 float-ui-injection.js（只读复用）；
 *  - playwright require 07 的 node_modules（环境既定，channel:'msedge'）。
 *
 * 【21 改】相对 05 start-capture.js 的差异（全部为接线需要）：
 *  1. manifest.json：启动时创建（schema §1 元数据单一落点），finalize 时回写 seal 状态；
 *  2. --stop float|close|manual 与 --demo-actions 实验驱动参数：float 模式由本进程用 Playwright
 *     真实点击注入的悬浮控件（走 CDP 输入管线，与人工点击同一事件路径）；close 模式 context.close()；
 *     manual（默认）= 人工操作（悬浮控件/关窗/终端回车三入口同 05）；
 *  3. 本地靶场（target/server.js）由外部启动，本进程不感知靶场（框架不对靶场硬编码）。
 *
 * 运行：node src/capture-child.js [--url <url>] [--stop float|close|manual] [--demo-actions]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require(path.join(__dirname, '..', '..', '07-dom-semantic-format', 'node_modules', 'playwright'));

// ---- 只读复用 01 / 05 资产 ----
const PROTOS = path.join(__dirname, '..', '..');
const { buildGlue } = require(path.join(PROTOS, '01-action-capture', 'capture.js'));
const { buildFloatUi } = require(path.join(PROTOS, '05-launch-stop-interactions', 'src', 'float-ui-injection.js'));
const { createManifest, updateManifest } = require('./manifest.js');

// ---------------------------------------------------------------- CLI
const argv = process.argv.slice(2);
function argVal(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}
const hasFlag = (name) => argv.includes(name);
const START_URL = argVal('--url', null);
const STOP_MODE = argVal('--stop', 'manual'); // float | close | manual
const DEMO_ACTIONS = hasFlag('--demo-actions');

// ---------------------------------------------------------------- 输出目录（04 布局，与 05 一致）
function hex4() { return Math.random().toString(16).slice(2, 6); }
const TS = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const RUN_ID = 'run-' + TS + '-' + hex4();
const ROOT_OUT = 'D:/development/网页采集/out';
const RUN_ROOT = path.join(ROOT_OUT, RUN_ID);
const RAW_DIR = path.join(RUN_ROOT, 'raw');
const BLOBS_SHOT = path.join(RAW_DIR, 'blobs', 'shot');
const LOGS_DIR = path.join(RAW_DIR, 'logs');
const TIMELINE_FILE = path.join(RAW_DIR, 'timeline.ndjson');
const LOG_FILE = path.join(LOGS_DIR, 'console.log');
[RAW_DIR, BLOBS_SHOT, LOGS_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

// 【21 改】原型期 profile 用 21 自己的目录，避免与 05 实验并发冲突（语义同 05：持久化用户目录）
const PROFILE_DIR = path.join(__dirname, '..', 'profile');
fs.mkdirSync(PROFILE_DIR, { recursive: true });

// 【21 改】manifest 创建（schema §1：capture 开始时创建）
createManifest(RUN_ROOT, {
  startedAt: Date.now(),
  targetUrl: START_URL || '',
  outRoot: ROOT_OUT,
  tool: { capture: 'v0.1-prototype-21-wiring (05 finalize 流程)', organize: '09-organize-pipeline', evidence: '14-evidence-bundle' },
  capture: { status: 'running', stopMode: STOP_MODE, demoActions: DEMO_ACTIONS },
});

// ---------------------------------------------------------------- 日志双写（同 05）
const logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
function log(...args) {
  const line = args.join(' ');
  console.log(line);
  try { logStream.write(line + '\n'); } catch (e) {}
}

// ---------------------------------------------------------------- 时间线 writer（04 信封，同 05）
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
    tool: { capture: 'v0.1-prototype-21-wiring' },
  });
  log('[ok] meta.session 已写，runId=' + RUN_ID);
}

let CAPTURE_CTX = null;
const pageList = new Set();

// ---------------------------------------------------------------- collector（复用 01 协议，同 05）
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
    const shotName = 'snap-' + String(seq + 1).padStart(5, '0') + '.png';
    const shotPath = path.join(BLOBS_SHOT, shotName);
    const ref = { file: 'raw/blobs/shot/' + shotName };
    try {
      const page = [...pageList].find((p) => (p.url() || '') === (rec.page && rec.page.url)) || [...pageList][0];
      if (page) { await page.screenshot({ path: shotPath, fullPage: false }); }
      rec.shot = ref;
    } catch (e) {
      log('[warn] 手动保存截图失败: ' + e.message);
    }
    envelope(rec);
    log('  #' + String(seq).padStart(4) + ' snap.mark (手动保存) shot=' + shotName);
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
  envelope(rec);
  const what = (rec.target && rec.target.name) || rec.key || '';
  log('  #' + String(seq).padStart(4) + ' ' + String(rec.kind).padEnd(7) + ' ' + (what ? what + ' @ ' : '') + (rec.page ? rec.page.url : ''));
}

// ---------------------------------------------------------------- 结束三入口统一 finalize（同 05 + manifest 回写）
async function finalize(reason) {
  if (finalizing) return;
  finalizing = true;
  log('\n[finalize] 触发原因=' + reason + '，正在收尾……');
  envelope({ kind: 'meta.seal', ts: Date.now(), page: { url: '' }, reason: reason, count: count });
  log('共捕获 ' + count + ' 条事件 → ' + TIMELINE_FILE);
  // 【21 改】manifest 回写 seal 状态（收尾阶段状态落点）
  try {
    updateManifest(RUN_ROOT, {
      capture: { status: 'sealed', sealReason: reason, events: count, sealedAt: Date.now() },
    });
  } catch (e) { log('[warn] manifest 回写失败: ' + e.message); }
  try { if (CAPTURE_CTX) await CAPTURE_CTX.close(); } catch (e) {}
  try { if (server) server.close(); } catch (e) {}
  try { logStream.end(); } catch (e) {}
  if (stopResolve) stopResolve();
  setTimeout(() => process.exit(0), 200);
}
function requestFinalize(reason) { finalize(reason); }

// ---------------------------------------------------------------- 实验驱动（【21 放】非框架逻辑）
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** 确保悬浮面板展开：已开则不再点 tab（再点会收起） */
async function ensurePanelOpen(page) {
  const open = await page.evaluate(() => {
    const p = document.querySelector('#ac-float .ac-panel');
    return !!(p && p.style.display === 'block');
  });
  log('[driver] ensurePanelOpen: open=' + open);
  if (!open) await page.click('#ac-float .ac-tab');
}
async function runDemoAndStop(page, context) {
  if (DEMO_ACTIONS) {
    // 模拟业务操作：导航链接点击 + 输入 + 再次点击（产生 action.click/input/nav/page-open）
    try {
      const link = page.locator('a#menu-list');
      if (await link.count()) { await link.click(); await sleep(1200); }
      const box = page.locator('#kw');
      if (await box.count()) { await box.fill('DEMO_业务查询词'); await sleep(400); }
      const btn = page.locator('#btn-query');
      if (await btn.count()) { await btn.click(); await sleep(1000); }
    } catch (e) { log('[driver] 业务操作驱动异常(忽略): ' + e.message); }
    // 手动保存两次 → 产生 snap.mark（09 管线的快照输入）；面板保持展开，无需重复点 tab
    try {
      await ensurePanelOpen(page);
      await page.click('#ac-float [data-act="save"]');
      await sleep(900);
      await page.click('#ac-float [data-act="save"]');
      await sleep(900);
    } catch (e) { log('[driver] 手动保存驱动异常(忽略): ' + e.message); }
  }
  if (STOP_MODE === 'float') {
    // float-stop：真实点击注入的悬浮「结束采集」（走 CDP 输入管线）
    await ensurePanelOpen(page);
    await page.click('#ac-float [data-act="stop"]');
    log('[driver] 已点击悬浮「结束采集」');
  } else if (STOP_MODE === 'close') {
    await sleep(300);
    await context.close();
    log('[driver] 已关闭 context（context-close 收尾）');
  }
  // manual / enter（enter 由父进程写 stdin）：不做额外动作
}

// ---------------------------------------------------------------- main
let server = null;
if (require.main === module) {
  (async () => {
    server = await startCollector();
    const port = server.address().port;
    const collectorUrl = `http://127.0.0.1:${port}/ac`;

    log('==============================================================');
    log('工单21 接线原型 · 采集子进程（复用 05 收尾 + 01/05 注入）');
    log('  runId     : ' + RUN_ID);
    log('  timeline  : ' + TIMELINE_FILE);
    log('  stopMode  : ' + STOP_MODE + (DEMO_ACTIONS ? ' + demo-actions' : ''));
    log('==============================================================');

    const glueAction = buildGlue(collectorUrl);
    const glueFloat = buildFloatUi(collectorUrl);

    const context = await chromium.launchPersistentContext(PROFILE_DIR, {
      channel: 'msedge',
      headless: false,
      viewport: null,
      args: ['--start-maximized', '--disable-blink-features=AutomationControlled'],
    });
    CAPTURE_CTX = context;

    await context.addInitScript(glueAction);
    await context.addInitScript(glueFloat);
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

    context.on('close', () => { if (!finalizing) requestFinalize('context-close'); });
    context.on('disconnected', () => { if (!finalizing) requestFinalize('disconnected'); });

    let mainPage = context.pages()[0] || (await context.newPage());
    if (START_URL) { await mainPage.goto(START_URL); }

    // 结束入口③：终端回车（stdin-enter）
    // 【21 修复·Q7 实验发现】05 start-capture.js 原写法 `process.stdin.on('line', …)` 在 Node 中
    // 永远不会触发（'line' 事件由 readline 接口发出，裸 stdin 流不发）——05 遗留"未实测"掩盖的缺陷，
    // 本票实测时暴露。此处改用 readline（不改 05 文件）。
    const readline = require('readline');
    const rl = readline.createInterface({ input: process.stdin, terminal: false });
    rl.on('line', () => requestFinalize('stdin-enter'));
    process.stdin.on('data', (b) => { if (b[0] === 3) requestFinalize('Ctrl+C'); });
    process.on('SIGINT', () => requestFinalize('SIGINT'));
    process.on('SIGTERM', () => requestFinalize('SIGTERM'));

    // 【21 改】manifest 标记就绪（父进程据此判断采集链路已可用）
    updateManifest(RUN_ROOT, { capture: { ready: true } });
    log('[ok] 采集就绪（manifest.capture.ready=true）');

    // 【21 放】实验驱动：demo 操作 + float/close 自动收尾（manual 模式交人工）
    if (STOP_MODE !== 'manual' || DEMO_ACTIONS) {
      runDemoAndStop(mainPage, context).catch((e) => log('[driver] 驱动失败: ' + e.message));
    }

    await new Promise((resolve) => { stopResolve = resolve; });
  })().catch((err) => {
    // 【21 修复·复测 NOTE】子进程出错同样不向业务人员终端漏英文堆栈：
    // 终端打中文一行 + 补救；英文技术细节写入内网诊断日志（out/p21-diagnostic.log）。
    const stack = (err && err.stack) || String(err);
    try {
      fs.appendFileSync('D:/development/网页采集/out/p21-diagnostic.log',
        '\n==== ' + new Date().toISOString() + ' 采集子进程出错 ====\n' + stack + '\n');
    } catch (e2) { /* 日志失败不阻塞 */ }
    console.error('\n ❌ 采集过程出现问题：' + ((err && err.message) || String(err)));
    console.error('    • 已经录到的原始数据不会丢（按已落盘内容留存）；');
    console.error('    • 补救：在原型目录执行  npm run organize -- <runId>  可对已录内容单独整理；');
    console.error('    • 技术细节（给开发看）已记录到 out/p21-diagnostic.log');
    try { updateManifest(RUN_ROOT, { capture: { status: 'error', error: String(err && err.message || err) } }); } catch (e) {}
    process.exit(1);
  });
}
