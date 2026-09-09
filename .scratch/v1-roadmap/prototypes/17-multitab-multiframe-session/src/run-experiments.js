'use strict';
/**
 * run-experiments.js — 工单17 原型：多标签/多窗口/多 frame 归属与门禁 实验编排
 *
 * 纪律（见工单硬纪律）：
 *   - 仅落盘本目录 prototypes/17-multitab-multiframe-session/（含 out/）
 *   - 冻结原型 01/05/06/07 只 require，不改；注入思路复用，frame 门禁为本原型新增开关
 *   - 全 DEMO_* 假值；靶场 127.0.0.1；headless + channel:'msedge'
 *
 * 场景：
 *   S1 multitab  多标签归属 + popup/modal 区分 + 结束语义 + 快照归属
 *   S2 gate-off  复现 buildFloatUi 无门禁 → iframe 页 3 控件
 *   S3 gate-on   加门禁 → iframe 页 1 控件 + iframe 内点击仍捕获
 *   S4 video-1p  单 page 录屏体积
 *   S5 video-2p  双 page 录屏体积（与 18 预算联动）
 *   S6 throttle  后台标签 setTimeout 节流实测
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('D:/development/网页采集/.scratch/v1-roadmap/prototypes/07-dom-semantic-format/node_modules/playwright');
const { buildGlue } = require('./inject-glue.js');
const { buildFloatUi } = require('./inject-float.js');
const range = require('../range/server.js');

const OUT_ROOT = path.join(__dirname, '..', 'out');
const COLLECTOR_PORT = 7131;
const BASE_A = `http://127.0.0.1:${range.PORT_A}`;

// ---------------- 靶场 + collector ----------------
let currentSession = null;          // handleRecord 写入目标
const sessions = {};                // runTag -> session

function startRange() {
  const sA = http.createServer(range.makeHandler(range.PORT_A));
  const sB = http.createServer(range.makeHandler(range.PORT_B));
  return new Promise((resolve) => {
    sA.listen(range.PORT_A, '127.0.0.1', () => {});
    sB.listen(range.PORT_B, '127.0.0.1', () => resolve());
  });
}

function startCollector() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      if (req.method === 'POST' && req.url === '/ac') {
        let body = '';
        req.on('data', (c) => { body += c; if (body.length > 4e6) req.destroy(); });
        req.on('end', () => {
          res.writeHead(204); res.end();
          try { const arr = JSON.parse(body); if (Array.isArray(arr)) arr.forEach(handleRecord); } catch (e) {}
        });
        return;
      }
      res.writeHead(200); res.end('ok');
    });
    server.listen(COLLECTOR_PORT, '127.0.0.1', () => resolve(server));
  });
}

function handleRecord(rec) {
  const s = currentSession;
  if (!s || !rec || !rec.kind) return;
  // 路由
  if (rec.kind === 'throttle.sample' || rec.kind === 'throttle.done') {
    s.throttle.push(rec);
    return;
  }
  if (rec.kind === 'dialog.open') {
    // 06 语义：页内模态 → 对该 page 触发快照（归属到触发页）
    const p = (rec.pageId && s.pageById[rec.pageId]) || s.pageByUrl[rec.page && rec.page.url] || s.activePage;
    s.envelope(rec);
    if (p) s.takeSnapshot(p, 'dialog-open', rec.seq).catch(() => {});
    return;
  }
  if (rec.kind === 'snap.mark') {
    // 手动保存：归属到触发页
    const p = (rec.pageId && s.pageById[rec.pageId]) || s.activePage;
    s.takeSnapshot(p, rec.why || 'manual-save', rec.seq).catch(() => {});
    return;
  }
  if (rec.kind === 'meta.stop') {
    s.envelope(rec);
    s.requestFinalize('float-stop');
    return;
  }
  s.envelope(rec);
}

// ---------------- 会话 ----------------
function pad(n) { return String(n).padStart(5, '0'); }

async function launchSession(runTag, opts) {
  opts = opts || {};
  const runId = 'run-' + runTag + '-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const runDir = path.join(OUT_ROOT, runId);
  const rawDir = path.join(runDir, 'raw');
  const shotDir = path.join(rawDir, 'blobs', 'shot');
  const videoDir = path.join(rawDir, 'blobs', 'video');
  fs.mkdirSync(shotDir, { recursive: true });
  fs.mkdirSync(videoDir, { recursive: true });
  const tlFile = path.join(rawDir, 'timeline.ndjson');

  const s = {
    runTag, runId, runDir, tlFile, shotDir, videoDir,
    seq: 0, count: 0, finalizing: false, stopResolve: null,
    pageById: {}, pageByUrl: {}, pageList: new Set(),
    activePage: null, snapshotTriggers: [], throttle: [],
    pageOpenClose: { opens: [], closes: [] }, ownershipChecks: [],
    meta: null,
  };
  const stream = fs.createWriteStream(tlFile, { flags: 'a' });

  s.envelope = function (rec) {
    rec.v = 1; rec.seq = ++s.seq; rec.recv = Date.now();
    if (!rec.page) rec.page = { url: '', title: '' };
    if (rec.pageId === undefined && rec.page && rec.page.url && s.pageByUrl[rec.page.url]) {
      // 尽力补 pageId（Node 侧已知 url→page 映射时）
      rec.pageId = s.pageByUrl[rec.page.url].__acId;
    }
    stream.write(JSON.stringify(rec) + '\n');
    s.count++;
    return rec;
  };
  s.takeSnapshot = async function (page, why, bySeq) {
    const shotName = 'snap-' + pad(s.seq + 1) + '.png';
    const shotPath = path.join(s.shotDir, shotName);
    try { await page.screenshot({ path: shotPath, fullPage: false }); } catch (e) { return; }
    const ref = { file: 'raw/blobs/shot/' + shotName, size: (fs.existsSync(shotPath) ? fs.statSync(shotPath).size : 0) };
    const purl = page.url();
    s.envelope({ kind: 'snap.mark', why: why, byActionSeq: bySeq || null, shot: ref, page: { url: purl, title: '' }, activePageStrategy: true });
    s.snapshotTriggers.push({ why, triggeredPageUrl: purl, pageCountAtTrigger: s.pageList.size, shot: shotName, size: ref.size });
  };

  s.requestFinalize = function (reason) { s.finalize(reason); };
  s.finalize = async function (reason) {
    if (s.finalizing) return;
    s.finalizing = true;
    s.envelope({ kind: 'meta.seal', ts: Date.now(), page: { url: '' }, reason: reason, count: s.count });
    // 断言
    const asserts = computeAssertions(s);
    fs.writeFileSync(path.join(runDir, 'assertions.json'), JSON.stringify(asserts, null, 2));
    fs.writeFileSync(path.join(runDir, 'meta.json'), JSON.stringify({
      runTag, runId, frameGate: !!opts.frameGate, recordVideo: !!opts.recordVideo,
      pageIdMap: Object.keys(s.pageById).map((k) => ({ pageId: k, url: s.pageById[k].url() })),
      snapshotTriggers: s.snapshotTriggers, ownershipChecks: s.ownershipChecks,
      throttle: s.throttle, asserts,
    }, null, 2));
    try { stream.end(); } catch (e) {}
    if (s.stopResolve) s.stopResolve();
  };

  currentSession = s;
  sessions[runTag] = s;

  const contextOpts = {
    channel: 'msedge', headless: true, viewport: { width: 1280, height: 800 },
    args: ['--disable-blink-features=AutomationControlled'],
  };
  if (opts.recordVideo) contextOpts.recordVideo = { dir: videoDir, size: { width: 1280, height: 720 } };

  const context = await chromium.launchPersistentContext(path.join(runDir, 'profile'), contextOpts);
  s.context = context;

  const collectorUrl = `http://127.0.0.1:${COLLECTOR_PORT}/ac`;
  const glue = buildGlue(collectorUrl);
  const float = buildFloatUi(collectorUrl, { frameGate: !!opts.frameGate });
  await context.addInitScript(glue);
  await context.addInitScript(float);

  s.envelope({ kind: 'meta.session', ts: Date.now(), page: { url: '(start)' }, runId, frameGate: !!opts.frameGate, recordVideo: !!opts.recordVideo, tool: { capture: 'v0.1-prototype-17', playwright: '1.63.0' } });

  let pageCounter = 0;
  s.wirePage = async function (page, isInitial) {
    const id = 'p' + (++pageCounter);
    page.__acId = id;
    s.pageById[id] = page;
    s.pageList.add(page);
    // 在 page 顶层 window 写入 pageId（同源 iframe 经 top 继承）
    try { await page.addInitScript((pid) => { window.__acPageId = pid; }, id); } catch (e) {}
    s.envelope({ kind: 'page-open', ts: Date.now(), page: { url: page.url() || '(new)', title: '' }, pageId: id, isInitial: !!isInitial });
    s.pageOpenClose.opens.push({ seq: s.seq, pageId: id, url: page.url() });
    s.pageByUrl[page.url()] = page;
    page.on('framenavigated', (frame) => {
      if (frame !== page.mainFrame()) return;
      s.pageByUrl[frame.url()] = page;
      s.envelope({ kind: 'nav', ts: Date.now(), page: { url: frame.url(), title: '' }, pageId: id });
    });
    page.on('close', () => {
      s.pageList.delete(page);
      s.envelope({ kind: 'page-close', ts: Date.now(), page: { url: page.url() || '(closed)' }, pageId: id });
      s.pageOpenClose.closes.push({ seq: s.seq, pageId: id, url: page.url() });
    });
    // 焦点跟踪（active-page 策略）
    page.on('load', () => { s.activePage = page; });
  };

  context.on('page', (page) => { s.wirePage(page, false); });
  for (const p of context.pages()) await s.wirePage(p, true);
  // 关闭初始 about:blank 页（仅用于净化视频文件计数：避免空白页产生无意义录像）
  for (const p of [...context.pages()]) {
    if ((p.url() || '') === 'about:blank') { try { await p.close(); } catch (e) {} }
  }

  s.focus = async function (page) { s.activePage = page; try { await page.bringToFront(); } catch (e) {} };
  s.newPage = async function (url) {
    const p = await context.newPage();
    if (url) await p.goto(url);
    return p;
  };
  // 工具：在 page 上点并按其 pageId 记一条归属校验预期
  s.act = async function (page, label, fn) {
    const expectedUrl = page.url();
    const pid = page.__acId;
    await fn();
    s.ownershipChecks.push({ label, expectedUrl, pageId: pid });
  };
  s.close = async function () {
    // 关闭全部 page 再关 context → context close 触发 seal
    for (const p of [...context.pages()]) { try { await p.close(); } catch (e) {} }
    await context.close().catch(() => {});
    if (!s.finalizing) s.finalize('context-close');
  };
  return s;
}

function computeAssertions(s) {
  const tl = fs.readFileSync(s.tlFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const opens = tl.filter((r) => r.kind === 'page-open');
  const closes = tl.filter((r) => r.kind === 'page-close');
  const seal = tl.filter((r) => r.kind === 'meta.seal');
  // 幽灵页：每个 close 都有对应 open（同 pageId）
  const openIds = new Set(opens.map((o) => o.pageId));
  const ghostCloses = closes.filter((c) => !openIds.has(c.pageId));
  const unclosedOpens = opens.filter((o) => !closes.some((c) => c.pageId === o.pageId));
  // seal 末行
  const lastLine = tl[tl.length - 1];
  const sealIsLast = seal.length > 0 && lastLine && lastLine.kind === 'meta.seal';
  const sealCount = seal.length ? seal[0].count : null;
  const countMatch = sealCount === (tl.length - 1); // seal 末行自身不计入其 count
  // 归属抽检：每个 ownershipCheck，找其后最近该 pageId 的 action.click，确认 page.url 一致
  const clickRows = tl.filter((r) => r.kind === 'action.click' || r.kind === 'action.input' || r.kind === 'action.change');
  const ownershipOk = s.ownershipChecks.every((c) => {
    const after = clickRows.filter((r) => r.seq > 0 && (r.pageId === c.pageId));
    if (after.length === 0) return true; // 该步未产生 action 事件则跳过（如纯 nav）
    return after.every((r) => r.page && r.page.url === c.expectedUrl);
  });
  return {
    pageOpens: opens.length, pageCloses: closes.length,
    ghostCloses: ghostCloses.length, unclosedOpens: unclosedOpens.length,
    noGhost: ghostCloses.length === 0 && unclosedOpens.length === 0,
    sealPresent: seal.length > 0, sealIsLast, countMatch,
    ownershipChecksTotal: s.ownershipChecks.length, ownershipOk,
    pass: ghostCloses.length === 0 && unclosedOpens.length === 0 && sealIsLast && countMatch && ownershipOk,
  };
}

// ---------------- 场景 ----------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function scenarioMultitab() {
  const s = await launchSession('S1-multitab', { recordVideo: true });
  // 页面A
  const A = await s.newPage(BASE_A + '/a');
  await s.focus(A);
  await s.act(A, 'A-查询点击', async () => { await A.click('#queryBtn'); });
  await s.act(A, 'A-输入查询词', async () => { await A.fill('#q', 'DEMO_北京'); });
  await s.takeSnapshot(A, 'nav-a', null);
  // 页面B
  const B = await s.newPage(BASE_A + '/b');
  await s.focus(B);
  await s.act(B, 'B-列表按钮', async () => { await B.click('.bBtn'); });
  // 来回切换
  await s.focus(A); await sleep(300); await s.focus(B); await sleep(300); await s.focus(A);
  // 页内模态（06 dialog-open）区别于 popup
  await s.act(A, 'A-打开页内模态', async () => { await A.click('#modalBtn'); await sleep(400); });
  await s.act(A, 'A-模态内输入', async () => { await A.fill('#modalInput', 'DEMO_模态值'); });
  await s.act(A, 'A-关闭模态', async () => { await A.click('#modalClose'); await sleep(300); });
  // window.open 业务弹窗 C
  await s.act(A, 'A-打开window.open弹窗', async () => { await A.click('#popBtn'); await sleep(800); });
  const C = [...s.context.pages()].find((p) => p.url().endsWith('/popup')) || null;
  if (C) {
    await s.focus(C);
    await s.act(C, 'C-弹窗内提交', async () => { await C.click('#cBtn'); });
    await s.act(C, 'C-弹窗内输入', async () => { await C.fill('#cInput', 'DEMO_弹窗内容'); });
    await s.takeSnapshot(C, 'popup-operate', null);
  }
  await s.focus(A);
  // 关 B（不应 seal，只记 page-close）
  await s.act(B, '关闭B(只记page-close)', async () => { await B.close(); });
  await sleep(400);
  const sealAfterB = fs.readFileSync(s.tlFile, 'utf8').includes('meta.seal');
  // 关 C
  if (C) await s.act(C, '关闭C', async () => { await C.close(); });
  await sleep(300);
  // 关最后窗 A → context close → seal
  await s.act(A, '关闭A(末窗→seal)', async () => { await A.close(); });
  await s.close();
  // 记录中间断言：关 B 后是否误触发 seal
  const tlAfterB = fs.readFileSync(s.tlFile, 'utf8');
  s.meta = { sealTriggeredAfterClosingOnlyB: sealAfterB };
  fs.writeFileSync(path.join(s.runDir, 'meta.json'), JSON.stringify({
    runTag: s.runTag, runId: s.runId, frameGate: false, recordVideo: true,
    pageIdMap: Object.keys(s.pageById).map((k) => ({ pageId: k, url: s.pageById[k].url() })),
    snapshotTriggers: s.snapshotTriggers, ownershipChecks: s.ownershipChecks,
    sealTriggeredAfterClosingOnlyB: sealAfterB, assertions: computeAssertions(s),
  }, null, 2));
  console.log('[S1] done. sealAfterB=' + sealAfterB + ' asserts=' + JSON.stringify(computeAssertions(s)));
}

async function scenarioFrameGate(frameGate) {
  const tag = frameGate ? 'S3-gate-on' : 'S2-gate-off';
  const s = await launchSession(tag, { frameGate, recordVideo: true });
  const P = await s.newPage(BASE_A + '/iframe-parent');
  await s.focus(P);
  await sleep(600); // 等 iframe 加载 + 注入
  // 数控件：遍历所有 frame 统计 #ac-float
  let controlCounts = [];
  const frames = P.frames();
  for (const f of frames) {
    let n = 0;
    try { n = await f.evaluate(() => document.querySelectorAll('#ac-float').length); } catch (e) { n = -1; } // 跨域 frame 取不到 → -1
    controlCounts.push({ frameUrl: f.url().slice(0, 60), depth: f.parentFrame() ? 1 : 0, controls: n });
  }
  const totalControls = controlCounts.filter((c) => c.controls > 0).reduce((a, c) => a + c.controls, 0);
  // 顶部 frame 点父页按钮（frameDepth=0）
  await s.act(P, '父页按钮(顶部frame)', async () => { await P.click('#parentBtn'); });
  // 同源 iframe 内点击（应被捕获，frameDepth>0）
  const sameFrame = P.frames().find((f) => f.url().endsWith('/iframe-same'));
  if (sameFrame) {
    await s.act(P, '同源iframe内按钮', async () => { await sameFrame.click('#sameBtn'); });
    await s.act(P, '同源iframe内输入', async () => { await sameFrame.fill('#sameInput', 'DEMO_iframe内'); });
  }
  // 跨域 iframe 内点击（冻结边界：注入可能不生效）
  const crossFrame = P.frames().find((f) => f.url().includes(':' + range.PORT_B));
  let crossClicked = false;
  if (crossFrame) {
    try { await crossFrame.click('#crossBtn'); crossClicked = true; } catch (e) { crossClicked = 'err:' + e.message.slice(0, 40); }
  }
  await s.takeSnapshot(P, 'iframe-parent', null);
  await s.close();
  const tl = fs.readFileSync(s.tlFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const iframeClicks = tl.filter((r) => /click|input|change/.test(r.kind) && r.frameDepth && r.frameDepth > 0);
  const crossClicks = tl.filter((r) => (r.kind === 'action.click' || r.kind === 'action.input') && r.page && r.page.url && r.page.url.includes(':' + range.PORT_B));
  fs.writeFileSync(path.join(s.runDir, 'framegate.json'), JSON.stringify({
    tag, frameGate, controlCounts, totalControls,
    sameFrameClicksCaptured: iframeClicks.length, crossClicked, crossClicksCaptured: crossClicks.length,
    iframeClickSample: iframeClicks.slice(0, 3),
    asserts: computeAssertions(s),
  }, null, 2));
  console.log('[framegate ' + tag + '] controls=' + totalControls + ' sameFrameCaptured=' + iframeClicks.length + ' crossCaptured=' + crossClicks.length);
}

async function scenarioVideo(pagesN, tag) {
  const s = await launchSession(tag, { recordVideo: true });
  const pages = [];
  for (let i = 0; i < pagesN; i++) {
    const p = await s.newPage(BASE_A + (i % 2 === 0 ? '/a' : '/b'));
    pages.push(p);
    await s.focus(p);
    await p.click(i % 2 === 0 ? '#queryBtn' : '.bBtn').catch(() => {});
  }
  // 录 ~18s
  await sleep(18000);
  await s.close();
  // 量体积
  const files = fs.readdirSync(s.videoDir).filter((f) => f.endsWith('.webm'));
  let total = 0; for (const f of files) total += fs.statSync(path.join(s.videoDir, f)).size;
  fs.writeFileSync(path.join(s.runDir, 'video.json'), JSON.stringify({
    tag, pagesN, videoFiles: files.length, totalBytes: total, perSecKB: +(total / 18 / 1024).toFixed(1),
    asserts: computeAssertions(s),
  }, null, 2));
  console.log('[video ' + tag + '] pages=' + pagesN + ' files=' + files.length + ' totalMB=' + (total / 1048576).toFixed(2));
}

async function scenarioThrottle() {
  const s = await launchSession('S6-throttle', { recordVideo: false });
  const T = await s.newPage(BASE_A + '/throttle');
  await s.focus(T);
  await T.evaluate(() => window.__runFg());
  await sleep(4000);
  // 后台化：把另一页提到前台
  const other = await s.newPage(BASE_A + '/b');
  await s.focus(other);
  await sleep(300);
  await T.evaluate(() => window.__runBg());
  await sleep(5000);
  await s.close();
  const fg = s.throttle.find((r) => r.kind === 'throttle.done' && r.label === 'foreground');
  const bg = s.throttle.find((r) => r.kind === 'throttle.done' && r.label === 'background');
  fs.writeFileSync(path.join(s.runDir, 'throttle.json'), JSON.stringify({
    foreground: fg ? { min: fg.min, max: fg.max, avg: fg.avg, n: fg.gaps.length } : null,
    background: bg ? { min: bg.min, max: bg.max, avg: bg.avg, n: bg.gaps.length } : null,
    note: '后台标签 setTimeout 实测最小间隔（浏览器节流）',
    asserts: computeAssertions(s),
  }, null, 2));
  console.log('[throttle] fg.min=' + (fg && fg.min) + ' bg.min=' + (bg && bg.min));
}

// ---------------- 主流程 ----------------
(async () => {
  try {
    await startRange();
    await startCollector();
    console.log('[ok] 靶场 + collector 就绪');
    await scenarioMultitab();
    await scenarioFrameGate(false);
    await scenarioFrameGate(true);
    await scenarioVideo(1, 'S4-video-1p');
    await scenarioVideo(2, 'S5-video-2p');
    await scenarioThrottle();
    console.log('\n[done] 全部场景完成。产物在 out/');
    process.exit(0);
  } catch (e) {
    console.error('[实验出错]', e);
    process.exit(1);
  }
})();
