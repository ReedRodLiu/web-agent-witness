/**
 * start-capture.js — 工单08 原型（throwaway）：操作-网络-页面变化 关联模型演示
 *
 * 复用底座（同 07）：01 buildGlue + 05 buildFloatUi + 06 buildSnapGlue，04 布局输出。
 *
 * 08 新增（throwaway 演示挂接，非 V1 框架代码）：
 *   - 最小网络采集（按 02 定案的 Playwright 高层事件通道）：
 *       net.request  @ 'request'        （ts = timing().startTime，epoch ms；byActionSeq = 最近操作 seq，到达序）
 *       net.response @ 'requestfinished'（演示简化：元数据 + 完整 timing 快照；responseStart/responseEnd 折算 epoch）
 *       net.failed   @ 'requestfailed'  （errorText）
 *     说明：02 §6 原文把 net.response 放在 'response' 事件写；完整 timing（responseEnd）要到 finish 才有，
 *     演示为让反向关联可离线复算，改在 finish 时写——此偏差作为设计观察呈报，不改 02 定案。
 *   - WS 帧（Playwright 原生通道，02 §3：无帧级时间戳，ts = Node 到达序 recv，仅演示用）
 *   - 确定性 fixture：/net-fixture（fetch 链 + submit url 证据 + WS 推送区）
 *   - selftest：确定性归因链断言（action → request → response → snap 全链 / url 证据 / WS 无操作推送）
 *   - 不采集 body（归因演示不需要；02 白名单 body 策略不在本演示范围）
 *
 * 运行：node src/start-capture.js [--url https://公开站点] | --selftest [--headless]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
// playwright 复用 07 的 node_modules（08 目录不重复安装）
const { chromium } = require(path.join(__dirname, '..', '..', '07-dom-semantic-format', 'node_modules', 'playwright'));

// ---- 复用 01 / 05 / 06 底座 ----
const AC_DIR = path.join(__dirname, '..', '..', '01-action-capture');
const FIVE_DIR = path.join(__dirname, '..', '..', '05-launch-stop-interactions');
const SIX_DIR = path.join(__dirname, '..', '..', '06-snapshot-triggering');
const { buildGlue } = require(path.join(AC_DIR, 'capture.js'));
const { buildFloatUi } = require(path.join(FIVE_DIR, 'src', 'float-ui-injection.js'));
const { buildSnapGlue } = require(path.join(SIX_DIR, 'src', 'snap-glue-injection.js'));

// ---- 07 结构序列化（链路"变化端"内容证据，沿用） ----
const { captureStruct, STRUCT_PARAMS } = require(path.join(__dirname, '..', '..', '07-dom-semantic-format', 'src', 'struct-walker.js'));

// ---------------------------------------------------------------- CLI
const argv = process.argv.slice(2);
function argVal(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}
const START_URL = argVal('--url', null);
const SELFTEST = argv.includes('--selftest');
const HEADLESS = argv.includes('--headless');

// ---------------------------------------------------------------- 触发策略参数（沿 06 定案）
const PARAMS = {
  QUIET_SIG_MS: 800, QUIET_ANY_MS: 300, MAX_WAIT_MS: 3000,
  NET_WAIT_CAP_MS: 2000, MIN_INTERVAL_MS: 2000, SIM_THRESHOLD: 0.92, POLL_MS: 300
};

// ---------------------------------------------------------------- 输出目录（04 布局）
function hex4() { return Math.random().toString(16).slice(2, 6); }
const TS = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const RUN_ID = 'run-' + TS + '-' + hex4();
const ROOT_OUT = 'D:/development/网页采集/out';
const RUN_ROOT = path.join(ROOT_OUT, RUN_ID);
const RAW_DIR = path.join(RUN_ROOT, 'raw');
const BLOBS_SHOT = path.join(RAW_DIR, 'blobs', 'shot');
const BLOBS_STRUCT = path.join(RAW_DIR, 'blobs', 'struct');
const LOGS_DIR = path.join(RAW_DIR, 'logs');
const META_DIR = path.join(RAW_DIR, 'meta');
const TIMELINE_FILE = path.join(RAW_DIR, 'timeline.ndjson');
const LOG_FILE = path.join(LOGS_DIR, 'console.log');
const STATS_FILE = path.join(META_DIR, 'snapshots.json');
[RAW_DIR, BLOBS_SHOT, BLOBS_STRUCT, LOGS_DIR, META_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

const PROFILE_DIR = path.join(__dirname, 'profile');
fs.mkdirSync(PROFILE_DIR, { recursive: true });

// ---------------------------------------------------------------- 日志双写
const logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
function log(...args) {
  const line = args.join(' ');
  console.log(line);
  try { if (logStream.writable) logStream.write(line + '\n'); } catch (e) {}
}

// ---------------------------------------------------------------- 时间线 writer（04 信封）
let seq = 0;
let count = 0;
let finalizing = false;
let stopResolve = null;
let lastActionSeq = null;   // 最近操作事件 seq（06 先例：snap.mark.byActionSeq 同源）
let lastActionTs = null;    // 最近操作事件的 Node 到达时刻（演示观察用）

function envelope(rec) {
  rec.v = 1;
  rec.seq = ++seq;
  rec.recv = Date.now();
  if (!rec.page) rec.page = { url: '', title: '' };
  fs.appendFileSync(TIMELINE_FILE, JSON.stringify(rec) + '\n');
  count++;
  return rec;
}
function writeMetaSession(targetUrl) {
  envelope({
    kind: 'meta.session', ts: Date.now(), page: { url: targetUrl || 'about:blank' },
    runId: RUN_ID, targetUrl: targetUrl || '',
    tool: { capture: 'v0.1-prototype-08-correlation' }, snapParams: PARAMS
  });
}

// ---------------------------------------------------------------- 校准数据 stats
const STATS = { params: PARAMS, decisions: [], netCounts: { request: 0, response: 0, failed: 0, wsOpen: 0, wsFrame: 0 }, summary: null };
function writeStats() {
  try { fs.writeFileSync(STATS_FILE, JSON.stringify(STATS, null, 1)); } catch (e) {}
}
function recordDecision(d) {
  d.ts = Date.now();
  STATS.decisions.push(d);
  writeStats();
}

// ---------------------------------------------------------------- 页面状态
const pageState = new Map();
let CAPTURE_CTX = null;
const pageList = new Set();

function newPs() {
  return { pending: null, prevSig: null, prevSeq: null, lastAutoTs: 0, lastUrl: '', lastRouteUrl: '', netInflight: 0, closed: false };
}
function findPageByUrl(url) {
  return [...pageList].find((p) => {
    try {
      if ((p.url() || '') === url) return true;
      return p.frames().some((f) => (f.url() || '') === url);
    } catch (e) { return false; }
  }) || null;
}

// ---------------------------------------------------------------- 指纹与相似度（沿 06/07，未改动）
function pageFingerprintFn() {
  const tags = {};
  let vis = 0;
  const els = document.body ? document.body.getElementsByTagName('*') : [];
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    const t = el.tagName ? el.tagName.toLowerCase() : '?';
    tags[t] = (tags[t] || 0) + 1;
    try {
      const r = el.getBoundingClientRect();
      if (r && r.width > 1 && r.height > 1) vis++;
    } catch (e) {}
  }
  const text = document.body && document.body.innerText ? document.body.innerText : '';
  let dialogOpen = false;
  try { dialogOpen = !!document.querySelector('[role=dialog]:not([hidden]),dialog[open],[role=alertdialog]:not([hidden])'); } catch (e) {}
  return { url: location.href, path: location.pathname, title: document.title, tags, vis, textLen: text.length, dialogOpen };
}
function similarity(a, b) {
  if (!a || !b) return 0;
  if (a.path !== b.path) return 0;
  const keys = new Set([...Object.keys(a.tags), ...Object.keys(b.tags)]);
  let dot = 0, na = 0, nb = 0;
  keys.forEach((k) => { const x = a.tags[k] || 0, y = b.tags[k] || 0; dot += x * y; na += x * x; nb += y * y; });
  let cos = (na && nb) ? dot / Math.sqrt(na * nb) : 0;
  if (a.title !== b.title) cos *= 0.85;
  const visRatio = Math.min(a.vis, b.vis) / Math.max(1, Math.max(a.vis, b.vis));
  const txtRatio = Math.min(a.textLen, b.textLen) / Math.max(1, Math.max(a.textLen, b.textLen));
  cos *= (0.5 + 0.25 * visRatio + 0.25 * txtRatio);
  return Math.max(0, Math.min(1, cos));
}
function classifyRoute(prevUrl, newUrl) {
  try {
    const a = new URL(prevUrl || 'about:blank'), b = new URL(newUrl);
    if (a.pathname !== b.pathname) return 'path';
    if (a.search !== b.search) return 'query';
    if (a.hash !== b.hash) return 'hash';
    return 'same';
  } catch (e) { return 'path'; }
}

// ---------------------------------------------------------------- 快照触发调度器（沿 06/07，未改动）
const PRIORITY = {
  'submit-before': 8, 'dialog-open': 6, 'dialog-close': 6, 'menu-open': 6, 'menu-close': 6,
  'expand-open': 6, 'expand-close': 6, 'tab-switch': 6, 'dropdown-change': 6,
  'edit-enter': 6, 'edit-exit': 6, 'route': 5, 'nav': 4, 'after-action': 3, 'dom-change': 2
};
const REPLACE_PAIR = {
  'dialog-close': 'dialog-open', 'menu-close': 'menu-open',
  'expand-close': 'expand-open', 'edit-exit': 'edit-enter'
};

function scheduleCandidate(page, why, extra) {
  if (finalizing || !page) return;
  if (why === 'route' && extra && extra.type === 'same') return;
  let ps = pageState.get(page);
  if (!ps) { ps = newPs(); pageState.set(page, ps); }
  const important = why === 'route' ? (extra.type === 'path' ? 1 : 0) : ((PRIORITY[why] || 0) >= 6 ? 1 : 0);
  if (ps.pending) {
    const cur = ps.pending;
    if (REPLACE_PAIR[why] && cur.why === REPLACE_PAIR[why]) cur.why = why;
    else if ((PRIORITY[why] || 0) > (PRIORITY[cur.why] || 0)) cur.why = why;
    if (important) cur.important = 1;
    if (extra && extra.type) cur.routeInfo = extra;
    return;
  }
  const cand = { page, why, important, sinceTs: Date.now(), routeInfo: extra && extra.type ? extra : null };
  ps.pending = cand;
  settleLoop(page, ps, cand).catch(() => { ps.pending = null; });
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function settleLoop(page, ps, cand) {
  const startWait = Date.now();
  let sinceSig = null, sinceAny = null, sinceLong = null, readyState = '';
  while (!finalizing) {
    await sleep(PARAMS.POLL_MS);
    if (ps.closed || page.isClosed()) { ps.pending = null; return; }
    const waited = Date.now() - startWait;
    let st = null;
    try {
      st = await page.evaluate(() => (window.__acSnapState || null));
      readyState = await page.evaluate(() => document.readyState);
    } catch (e) { ps.pending = null; return; }
    const now = Date.now();
    sinceSig = st && st.lastSig ? Math.max(0, now - st.lastSig) : null;
    sinceAny = st && st.lastAny ? Math.max(0, now - st.lastAny) : null;
    sinceLong = st && st.lastLongTask ? Math.max(0, now - st.lastLongTask) : null;
    const sinceOrInf = (v) => (v == null ? 1e9 : v);
    const netOk = ps.netInflight <= 0 || waited > PARAMS.NET_WAIT_CAP_MS;
    const quiet = sinceOrInf(sinceSig) >= PARAMS.QUIET_SIG_MS && sinceOrInf(sinceAny) >= PARAMS.QUIET_ANY_MS && sinceOrInf(sinceLong) >= PARAMS.QUIET_ANY_MS;
    if ((quiet || waited > PARAMS.MAX_WAIT_MS) && netOk && readyState !== 'loading') {
      ps.pending = null;
      await fireSnapshot(page, ps, cand, { waited, sinceSig, sinceAny, sinceLong, netInflight: ps.netInflight, readyState });
      return;
    }
  }
  ps.pending = null;
}

// ---------------------------------------------------------------- 结构序列化落盘（沿用 07）
async function captureStructToBlobs(page, baseName) {
  const struct = await captureStruct(page, STRUCT_PARAMS);
  const structPath = path.join(BLOBS_STRUCT, baseName + '.json');
  fs.writeFileSync(structPath, JSON.stringify(struct));
  const size = fs.statSync(structPath).size;
  return { file: 'raw/blobs/struct/' + baseName + '.json', size, format: 'struct-v0.1' };
}

// 拍照决策 + 落盘（06 去重/限流逻辑不动；07/08 挂接 struct ref）
async function fireSnapshot(page, ps, cand, stable) {
  if (finalizing || ps.closed) return;
  let url = ''; let title = '';
  try { url = page.url() || ''; title = await page.title(); } catch (e) { return; }
  if (!url || url.startsWith('about:')) return;

  const important = !!cand.important;
  const why = cand.why;

  const isAutoGeneric = why !== 'manual-save' && why !== 'submit-before' && !important;
  if (isAutoGeneric && ps.lastAutoTs && Date.now() - ps.lastAutoTs < PARAMS.MIN_INTERVAL_MS) {
    recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'min-interval', waited: stable.waited });
    return;
  }

  let sig = null, sim = null, prevSeqBak = ps.prevSeq;
  try { sig = await page.evaluate(pageFingerprintFn); } catch (e) { return; }
  if (!important) {
    sim = similarity(ps.prevSig, sig);
    if (ps.prevSig && sim >= PARAMS.SIM_THRESHOLD) {
      recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'dup', sim, threshold: PARAMS.SIM_THRESHOLD, prevSeq: prevSeqBak, waited: stable.waited });
      return;
    }
  }

  const baseName = 'snap-' + String(seq + 1).padStart(5, '0');
  const shotName = baseName + '.png';
  const shotPath = path.join(BLOBS_SHOT, shotName);
  let size = 0;
  try {
    await page.screenshot({ path: shotPath, fullPage: false });
    size = fs.statSync(shotPath).size;
  } catch (e) {
    recordDecision({ page: url, why, important, decision: 'fail', error: String(e.message || e) });
    return;
  }

  let structRef = null;
  try { structRef = await captureStructToBlobs(page, baseName); }
  catch (e) { log('  [warn] struct 失败 ' + baseName + ': ' + String((e && e.message) || e).slice(0, 120)); }

  const row = {
    kind: 'snap.mark', ts: Date.now(), page: { url, title },
    snapshotId: baseName,
    why, important: important ? 1 : 0,
    stable: { waitMs: stable.waited, quietSig: stable.sinceSig, quietAny: stable.sinceAny, longQuiet: stable.sinceLong, netInflight: stable.netInflight, readyState: stable.readyState },
    sim: { score: sim, threshold: PARAMS.SIM_THRESHOLD, decision: important ? (why === 'manual-save' ? 'bypass-manual' : 'bypass-important') : 'keep', prevSeq: prevSeqBak },
    shot: { file: 'raw/blobs/shot/' + shotName, size }
  };
  if (structRef) row.struct = structRef;
  if (cand.routeInfo) row.routeInfo = cand.routeInfo;
  if (lastActionSeq != null) row.byActionSeq = lastActionSeq;
  if (finalizing) return; // in-flight 快照不得越过 seal（06 S1 契约）
  envelope(row);

  if (why !== 'manual-save') { ps.lastAutoTs = Date.now(); }
  ps.prevSig = sig; ps.prevSeq = row.seq;
  recordDecision({ page: url, why, important, decision: important ? 'keep-important' : 'keep', sim, seq: row.seq, waited: stable.waited });
  log('  #' + String(row.seq).padStart(4) + ' snap.mark why=' + why + (important ? ' [重要]' : '') +
    ' sim=' + (sim == null ? '-' : sim.toFixed(3)) + ' wait=' + stable.waited + 'ms shot=' + shotName +
    (structRef ? ' struct=' + structRef.size + 'B' : ' struct=FAIL'));
}

async function fireNow(page, why, extra) {
  let ps = pageState.get(page);
  if (!ps) { ps = newPs(); pageState.set(page, ps); }
  await fireSnapshot(page, ps, { why, important: 1, routeInfo: extra || null }, { waited: 0, sinceSig: 0, sinceAny: 0, sinceLong: 0, netInflight: ps.netInflight, readyState: 'immediate' });
}

// ---------------------------------------------------------------- 08：网络 tap（02 高层事件最小挂接）
let COLLECTOR_BASE = '';          // http://127.0.0.1:<port>（排除自采通道）
let netRidSeq = 0;                // 演示期行内请求 id（自增；V1 应为 CDP requestId，见 02 §6）

function wireNetTap(page, ps) {
  const pageUrl = () => { try { return page.url() || ''; } catch (e) { return ''; } };
  const TRANSPORT = () => COLLECTOR_BASE + '/ac'; // 仅排除自采传输端点，fixture 同源请求照常留痕
  page.on('request', (req) => {
    const url = req.url() || '';
    if (url.startsWith(TRANSPORT()) || finalizing) return;
    ps.netInflight++;
    let timing = null;
    try { timing = req.timing(); } catch (e) {}
    const startEpoch = timing && timing.startTime > 0 ? Math.round(timing.startTime) : null;
    let postDataSize = null;
    try {
      const pd = req.postData();
      if (pd != null) postDataSize = Buffer.byteLength(pd, 'utf8');
    } catch (e) {}
    const rid = ++netRidSeq;
    req._c08Rid = rid;
    STATS.netCounts.request++;
    const row = {
      kind: 'net.request', ts: startEpoch || Date.now(),
      page: { url: pageUrl() },
      rid,
      url, method: req.method(), resourceType: req.resourceType(),
      isNav: !!req.isNavigationRequest(),
      tsSrc: startEpoch ? 'timing.start' : 'node-recv'
    };
    if (postDataSize != null) row.postSize = postDataSize;
    if (startEpoch) row.tStart = startEpoch;
    if (req.redirectedFrom && req.redirectedFrom()) {
      // 重定向链：前一跳的 rid（演示简化：链上逐跳各占一行；redirectedFrom 是方法）
      row.redirectFromRid = req.redirectedFrom()._c08Rid || null;
    }
    if (lastActionSeq != null) {
      row.byActionSeq = lastActionSeq;                    // 到达序"最近操作"（06 snap 先例同语义）
      row.byActionAgeMs = lastActionTs != null ? Date.now() - lastActionTs : null; // 演示观察：到达序年龄
    }
    envelope(row);
  });
  page.on('response', (resp) => { /* 元数据统一在 finish 时经 req.response() 取（跨事件包装对象不稳定，实测） */ });
  page.on('requestfinished', async (req) => {
    const url = req.url() || '';
    if (url.startsWith(TRANSPORT()) || finalizing) return;
    ps.netInflight = Math.max(0, ps.netInflight - 1);
    if (req.redirectedTo && req.redirectedTo()) return; // 中间跳收尾由最终跳记录（避免双计；注意 redirectedTo 是方法）
    let timing = null;
    try { timing = req.timing(); } catch (e) {}
    let meta = {};
    try {
      const resp = await req.response(); // Promise<Response>（异步 API，实测）
      if (resp) meta = {
        status: resp.status(),
        mimeType: (resp.headers()['content-type'] || '').split(';')[0] || '',
        fromDiskCache: resp.fromDiskCache() ? 1 : 0,
        fromServiceWorker: resp.fromServiceWorker() ? 1 : 0
      };
    } catch (e) {}
    const t = timing && timing.startTime > 0 ? timing : null;
    const ep = (rel) => (t && typeof rel === 'number' && rel >= 0 ? Math.round(t.startTime + rel) : null);
    const row = {
      kind: 'net.response', ts: ep(t && t.responseStart) || ep(0) || Date.now(),
      page: { url: pageUrl() },
      for: req._c08Rid || null,
      url, method: req.method(), resourceType: req.resourceType(),
      status: meta.status || null, mimeType: meta.mimeType || '',
      cache: { disk: meta.fromDiskCache || 0, sw: meta.fromServiceWorker || 0 },
      tsSrc: 'timing.responseStart'
    };
    if (t) {
      row.timing = { start: Math.round(t.startTime), requestStart: ep(t.requestStart), responseStart: ep(t.responseStart), responseEnd: ep(t.responseEnd) };
    }
    try {
      const sizes = req.sizes();
      if (sizes) row.sizes = { body: sizes.responseBody, headers: sizes.responseHeaders };
    } catch (e) {}
    STATS.netCounts.response++;
    envelope(row);
  });
  page.on('requestfailed', (req) => {
    const url = req.url() || '';
    if (url.startsWith(TRANSPORT()) || finalizing) return;
    ps.netInflight = Math.max(0, ps.netInflight - 1);
    let err = '';
    try { err = (req.failure() && req.failure().errorText) || ''; } catch (e) {}
    STATS.netCounts.failed++;
    envelope({
      kind: 'net.failed', ts: Date.now(), page: { url: pageUrl() },
      for: req._c08Rid || null, url, resourceType: req.resourceType(), errorText: err, tsSrc: 'node-recv'
    });
  });
  // WS：Playwright 原生通道（02 §3：帧无时间戳，ts=Node 到达序 recv，演示口径）
  page.on('websocket', (ws) => {
    if (finalizing) return;
    STATS.netCounts.wsOpen++;
    envelope({ kind: 'net.ws.open', ts: Date.now(), page: { url: pageUrl() }, wsUrl: ws.url(), tsSrc: 'node-recv' });
    ws.on('framereceived', (fr) => {
      if (finalizing) return;
      STATS.netCounts.wsFrame++;
      envelope({
        kind: 'net.ws.frame', ts: Date.now(), page: { url: pageUrl() },
        wsUrl: ws.url(), direction: 'received',
        payload: previewPayload(fr.payload), tsSrc: 'node-recv'
      });
    });
    ws.on('framesent', (fr) => {
      if (finalizing) return;
      envelope({
        kind: 'net.ws.frame', ts: Date.now(), page: { url: pageUrl() },
        wsUrl: ws.url(), direction: 'sent',
        payload: previewPayload(fr.payload), tsSrc: 'node-recv'
      });
    });
    ws.on('close', () => { if (!finalizing) envelope({ kind: 'net.ws.close', ts: Date.now(), page: { url: pageUrl() }, wsUrl: ws.url(), tsSrc: 'node-recv' }); });
  });
}
function safePageUrl(req) {
  try { return req.frame() && req.frame().page() ? req.frame().page().url() : ''; } catch (e) { return ''; }
}
function previewPayload(p) {
  try {
    if (p == null) return null;
    const s = typeof p === 'string' ? p : p.toString('utf8');
    return s.length > 200 ? s.slice(0, 200) + '…(' + s.length + 'B)' : s;
  } catch (e) { return '(binary)'; }
}

// ---------------------------------------------------------------- collector（01 协议 + 08 fixture 路由 + WS 推送）
let PORT_B = 0;
let wsClients = new Set();
let wsTickTimer = null;
let wsTickN = 0;

function startCollector() {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Private-Network': 'true'
      });
      res.end();
      return;
    }
    if (req.method === 'GET' && req.url === '/net-fixture') {
      serveFile(res, path.join(__dirname, '..', 'fixture-net.html'));
      return;
    }
    if (req.method === 'GET' && req.url.startsWith('/api/data')) {
      const u = new URL(req.url, 'http://x');
      const delay = Math.min(3000, parseInt(u.searchParams.get('ms') || '150', 10) || 150);
      const rows = [];
      const n = Math.min(30, parseInt(u.searchParams.get('rows') || '8', 10) || 8);
      for (let i = 0; i < n; i++) {
        rows.push({ st: '站-' + String(i + 1).padStart(2, '0'), lvl: (Math.random() * 4).toFixed(2), q: u.searchParams.get('q') || '' });
      }
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: 1, q: u.searchParams.get('q') || '', rows, at: Date.now() }));
      }, delay);
      return;
    }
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
  // ---- 最小 WS 推送服务（RFC6455 服务器→客户端文本帧；演示用，非通用实现） ----
  server.on('upgrade', (req, socket) => {
    try {
      const key = req.headers['sec-websocket-key'];
      if (!key) { socket.destroy(); return; }
      const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
      wsClients.add(socket);
      wsSend(socket, JSON.stringify({ hello: 1, at: Date.now() }));
      socket.on('error', () => wsClients.delete(socket));
      socket.on('close', () => wsClients.delete(socket));
    } catch (e) { try { socket.destroy(); } catch (e2) {} }
  });
  // 周期推送（2.5s 一条：与 min-interval 2000ms 错开，制造"无操作页面变化"）
  wsTickTimer = setInterval(() => {
    wsTickN++;
    const msg = JSON.stringify({ tick: wsTickN, at: Date.now() });
    [...wsClients].forEach((s) => wsSend(s, msg));
  }, 2500);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}
function wsSend(socket, text) {
  try {
    const payload = Buffer.from(text, 'utf8');
    const len = payload.length;
    let header;
    if (len < 126) { header = Buffer.from([0x81, len]); }
    else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2); }
    else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 127; header.writeUInt32BE(0, 2); header.writeUInt32BE(len, 6); }
    socket.write(Buffer.concat([header, payload]));
  } catch (e) {}
}
function serveFile(res, file) {
  try {
    const html = fs.readFileSync(file, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  } catch (e) {
    try { res.writeHead(500); res.end('fixture missing'); } catch (e2) {}
  }
}

async function handleRecord(rec) {
  if (!rec || !rec.kind) return;
  if (rec.kind === 'transport.probe') return;
  // 手动保存（05 定案路径）
  if (rec.kind === 'snap.mark' && rec.why === 'manual-save') {
    const page = findPageByUrl(rec.page && rec.page.url) || [...pageList][0];
    if (page) {
      const baseName = 'snap-' + String(seq + 1).padStart(5, '0');
      const shotName = baseName + '.png';
      const shotPath = path.join(BLOBS_SHOT, shotName);
      let size = 0;
      try { await page.screenshot({ path: shotPath, fullPage: false }); size = fs.statSync(shotPath).size; } catch (e) {}
      rec.snapshotId = baseName;
      if (size) rec.shot = { file: 'raw/blobs/shot/' + shotName, size };
      rec.important = 1;
      rec.sim = { score: null, threshold: PARAMS.SIM_THRESHOLD, decision: 'bypass-manual', prevSeq: null };
      try { rec.struct = await captureStructToBlobs(page, baseName); } catch (e) {}
      envelope(rec);
      recordDecision({ page: rec.page && rec.page.url, why: 'manual-save', important: 1, decision: 'keep-important', seq: rec.seq });
    }
    return;
  }
  if (rec.kind === 'action.note') { envelope(rec); return; }
  if (rec.kind === 'meta.stop') { envelope(rec); requestFinalize('float-stop'); return; }
  if (rec.kind === 'snap.suggest') {
    const page = findPageByUrl(rec.page && rec.page.url);
    if (page) scheduleCandidate(page, rec.why, null);
    return;
  }

  const enved = envelope(rec);
  if (['click', 'input', 'change', 'key', 'paste', 'focus', 'contextmenu', 'submit'].includes(rec.kind)) {
    lastActionSeq = enved.seq;
    lastActionTs = Date.now();
  }
  const page = findPageByUrl(rec.page && rec.page.url);
  if (!page) return;

  if (rec.kind === 'submit') {
    await fireNow(page, 'submit-before', null);
    scheduleCandidate(page, 'after-action', null);
    return;
  }
  if (rec.kind === 'change' && rec.target && rec.target.tag === 'select') {
    scheduleCandidate(page, 'dropdown-change', null);
    return;
  }
  if (rec.kind === 'route') {
    const ps = pageState.get(page) || newPs();
    const toUrl = rec.tgt && rec.tgt.url || '';
    const type = classifyRoute(ps.lastRouteUrl || ps.lastUrl, toUrl);
    scheduleCandidate(page, 'route', { type, from: ps.lastRouteUrl || ps.lastUrl, to: toUrl });
    ps.lastRouteUrl = toUrl || ps.lastRouteUrl;
    return;
  }
  if (['click', 'change', 'key'].includes(rec.kind)) {
    scheduleCandidate(page, 'after-action', null);
  }
}

// ---------------------------------------------------------------- finalize
async function finalize(reason) {
  if (finalizing) return;
  finalizing = true;
  log('\n[finalize] 触发原因=' + reason);
  try { if (wsTickTimer) clearInterval(wsTickTimer); } catch (e) {}
  [...wsClients].forEach((s) => { try { s.destroy(); } catch (e) {} });
  const kept = STATS.decisions.filter((d) => d.decision === 'keep' || d.decision === 'keep-important').length;
  STATS.summary = {
    totalDecisions: STATS.decisions.length, kept,
    skipped: STATS.decisions.filter((d) => d.decision === 'skip').length,
    net: STATS.netCounts
  };
  writeStats();
  envelope({ kind: 'meta.seal', ts: Date.now(), page: { url: '' }, reason, count });
  log('共捕获 ' + count + ' 条事件 → ' + TIMELINE_FILE);
  log('网络行统计: ' + JSON.stringify(STATS.netCounts));
  try { if (CAPTURE_CTX) await CAPTURE_CTX.close(); } catch (e) {}
  try { if (server) server.close(); } catch (e) {}
  try { logStream.end(); } catch (e) {}
  if (stopResolve) stopResolve();
  if (!SELFTEST) setTimeout(() => process.exit(0), 200);
}
function requestFinalize(reason) { finalize(reason); }

// ---------------------------------------------------------------- 页面接线
let server = null;
function wirePage(page) {
  pageList.add(page);
  const ps = newPs();
  pageState.set(page, ps);
  ps.lastUrl = page.url() || '';
  if (!finalizing) envelope({ kind: 'page-open', ts: Date.now(), page: { url: ps.lastUrl || '(new)', title: '' } });
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return;
    if (finalizing) return;
    const url = frame.url() || '';
    envelope({ kind: 'nav', ts: Date.now(), page: { url, title: '' } });
    scheduleCandidate(page, 'nav', null);
    ps.lastUrl = url;
  });
  page.on('domcontentloaded', () => {
    try { ps.lastRouteUrl = page.url() || ''; } catch (e) {}
  });
  page.on('close', () => {
    ps.closed = true; pageList.delete(page);
    if (finalizing) return;
    envelope({ kind: 'page-close', ts: Date.now(), page: { url: '(closed)' } });
  });
  // 08：网络 tap（保留 06 的 netInflight 语义，同一批事件双用）
  wireNetTap(page, ps);
  const transportProbe = () => {
    page.evaluate(() => typeof window.__acSend === 'function')
      .then((has) => log('[transport] bridge present=' + has + ' @ ' + (page.url() || '')))
      .catch(() => {});
  };
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) setTimeout(transportProbe, 1500); });
  setTimeout(transportProbe, 1500);
}

// ---------------------------------------------------------------- main
let COLLECTOR_PORT = 0;
async function run() {
  server = await startCollector();
  COLLECTOR_PORT = server.address().port;
  COLLECTOR_BASE = 'http://127.0.0.1:' + COLLECTOR_PORT;

  const glueAction = buildGlue(COLLECTOR_BASE + '/ac');
  const glueFloat = buildFloatUi(COLLECTOR_BASE + '/ac');
  const glueSnap = buildSnapGlue(COLLECTOR_BASE + '/ac');

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'msedge',
    headless: HEADLESS,
    viewport: null,
    args: HEADLESS ? [] : ['--start-maximized', '--disable-blink-features=AutomationControlled']
  });
  CAPTURE_CTX = context;

  await context.exposeBinding('__acSend', (source, payload) => {
    try {
      (Array.isArray(payload) ? payload : [payload]).forEach((r) => handleRecord(r));
    } catch (e) { log('[warn] bridge 处理失败: ' + (e && e.message || e)); }
    return null;
  });
  log('[ok] CDP bridge __acSend 已暴露');

  await context.addInitScript(glueAction);
  await context.addInitScript(glueFloat);
  await context.addInitScript(glueSnap);
  log('[ok] 三段注入已就绪（01 捕获 + 05 悬浮控件 + 06 快照触发）+ 08 Node 侧网络 tap');

  context.on('page', wirePage);
  context.pages().forEach(wirePage);
  context.on('close', () => { if (!finalizing) requestFinalize('context-close'); });
  context.on('disconnected', () => { if (!finalizing) requestFinalize('disconnected'); });

  if (SELFTEST) { await runSelfTest(context); return; }

  log('==============================================================');
  log('工单08 原型 · 操作-网络-页面变化关联演示（复用 01/05/06/07 底座）');
  log('  runId     : ' + RUN_ID);
  log('  timeline  : ' + TIMELINE_FILE);
  log('  net tap   : net.request / net.response / net.failed / net.ws.*（02 高层事件通道；无 body）');
  log('  结束方式  : 悬浮「结束采集」/ 关窗 / 终端回车');
  log('==============================================================');

  writeMetaSession(START_URL || '');

  if (START_URL) {
    const pages0 = context.pages();
    await (pages0[0] || (await context.newPage())).goto(START_URL);
  }

  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  process.stdin.resume();
  process.stdin.on('line', () => requestFinalize('stdin-enter'));
  process.stdin.on('data', (b) => { if (b[0] === 3) requestFinalize('Ctrl+C'); });
  process.on('SIGINT', () => requestFinalize('SIGINT'));
  process.on('SIGTERM', () => requestFinalize('SIGTERM'));

  await new Promise((resolve) => { stopResolve = resolve; });
}

// ---------------------------------------------------------------- selftest（08 确定性归因链断言）
const pageErrors = [];
const checks = [];
const chk = (name, ok, detail) => checks.push({ name, ok, detail: detail || '' });

async function runSelfTest(context) {
  writeMetaSession(COLLECTOR_BASE + '/net-fixture');
  const page = context.pages()[0] || (await context.newPage());
  page.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));

  // ---- 步骤 1：打开 fixture（nav 链） ----
  await page.goto(COLLECTOR_BASE + '/net-fixture');
  await page.waitForTimeout(2500);

  // ---- 步骤 2：点击「加载数据」→ fetch 链（action.click → net.request → net.response → snap） ----
  await page.click('#btn-load');
  await page.waitForTimeout(3200);

  // ---- 步骤 3：填表单 + 提交 → submit url 证据链 ----
  await page.fill('#q', '深圳雨量');
  await page.waitForTimeout(400);
  await page.click('#btn-submit');
  await page.waitForTimeout(3200);

  // ---- 步骤 4：慢查询（responseEnd − start ≈ 1200ms 的 timing 证据） ----
  await page.click('#btn-slow');
  await page.waitForTimeout(4200);

  // ---- 步骤 5：什么都不做，等 WS 推送制造两轮"无操作页面变化" ----
  await page.waitForTimeout(8500);

  await finalize('selftest-done');

  // ---- 时间线断言 ----
  const lines = fs.readFileSync(TIMELINE_FILE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const kinds = {};
  lines.forEach((r) => { kinds[r.kind] = (kinds[r.kind] || 0) + 1; });
  const acts = lines.filter((r) => r.kind === 'click');
  const reqs = lines.filter((r) => r.kind === 'net.request');
  const resps = lines.filter((r) => r.kind === 'net.response');
  const snaps = lines.filter((r) => r.kind === 'snap.mark');
  const wsFrames = lines.filter((r) => r.kind === 'net.ws.frame' && r.direction === 'received');
  const apiReqs = reqs.filter((r) => r.url.indexOf('/api/data') >= 0);

  chk('K net.* 四类行均落时间线', (kinds['net.request'] || 0) >= 3 && (kinds['net.response'] || 0) >= 3 && !!kinds['net.ws.frame'] && !!kinds['net.ws.open'], JSON.stringify(kinds));
  chk('R /api/data 请求 ≥3（load/submit/slow 各一）', apiReqs.length >= 3, 'apiReqs=' + apiReqs.length);
  const apiResp = resps.filter((r) => r.url && r.url.indexOf('/api/data') >= 0);
  chk('R net.request 时刻 timing 不可得（探针实证 startTime=-1 → tsSrc=node-recv；请求起点 epoch 由 net.response.timing.start 权威承载）',
    apiReqs.length > 0 && apiReqs.every((r) => r.tsSrc === 'node-recv') && apiResp.length >= 3 && apiResp.every((r) => r.timing && r.timing.start > 1708000000000),
    JSON.stringify(apiReqs[0] && apiReqs[0].tsSrc));
  chk('R net.request 带 byActionSeq（到达序最近操作）', apiReqs.length > 0 && apiReqs.every((r) => typeof r.byActionSeq === 'number'), 'missing=' + apiReqs.filter((r) => r.byActionSeq == null).length);
  chk('P net.response timing 完整（start<responseStart<=responseEnd）',
    apiResp.length >= 3 && apiResp.every((r) => r.timing && r.timing.start > 0 && r.timing.responseStart >= r.timing.start && r.timing.responseEnd >= r.timing.responseStart),
    JSON.stringify(apiResp[0] && apiResp[0].timing));
  const slowResp = apiResp.find((r) => r.timing && (r.timing.responseEnd - r.timing.start) > 900);
  chk('P 慢查询 timing 证据（responseEnd-start ≥ 900ms）', !!slowResp, slowResp ? JSON.stringify(slowResp.timing) : '未找到慢响应');

  // 确定性正向归因：load 点击 → 其后第一条 /api/data 请求
  const clickLoad = acts.find((a) => a.target && a.target.name === '加载数据');
  const reqAfterLoad = apiReqs.find((r) => clickLoad && r.seq > clickLoad.seq && r.method === 'GET');
  chk('A 正向：load 点击后首条 /api/data 请求 byActionSeq = 点击 seq（到达序）',
    !!clickLoad && !!reqAfterLoad && reqAfterLoad.byActionSeq === clickLoad.seq,
    clickLoad ? ('clickSeq=' + clickLoad.seq + ' byActionSeq=' + (reqAfterLoad && reqAfterLoad.byActionSeq)) : '未找到点击');

  // submit url 证据：form action="/api/data" 与请求 URL 同路
  const clickSubmit = acts.find((a) => a.target && a.target.name === '提交查询');
  const reqSubmit = apiReqs.find((r) => r.url.indexOf('q=') >= 0);
  chk('A submit url 证据素材齐备（submit 行 tgt.action=…/api/data ∩ 请求 URL）',
    lines.some((r) => r.kind === 'submit' && r.tgt && r.tgt.action && r.tgt.action.indexOf('/api/data') >= 0) && !!reqSubmit,
    JSON.stringify(reqSubmit && reqSubmit.url));

  // WS 推送行
  chk('W WS 收到 ≥2 帧推送（2.5s 周期 × 等待 8.5s）', wsFrames.length >= 2, 'frames=' + wsFrames.length);
  // WS 引起的 dom-change 快照：无 /api 响应在窗口内（由分析器复核，此处查存在性）
  const domSnaps = snaps.filter((s) => s.why === 'dom-change');
  chk('W 存在 dom-change 快照（WS 推送区变化）', domSnaps.length >= 1, 'domSnaps=' + domSnaps.length);
  // 归因分析器复核（离线规则）
  const { analyzeRun } = require('./analyze-attribution.js');
  const report = analyzeRun(lines, { logFn: () => {} });
  const wsSnapsClassified = report.snapDetails.filter((s) => s.why === 'dom-change' && s.rev.cls === 'ws');
  chk('W 分析器：≥1 条 dom-change 快照反归因为 ws（窗口内 0 响应 + WS 帧）', wsSnapsClassified.length >= 1,
    'classified=' + wsSnapsClassified.length + '/' + domSnaps.length);
  const loadChain = report.chains.find((c) => c.actionSeq === (clickLoad && clickLoad.seq));
  chk('C 全链：分析器组装「click 加载数据 → /api/data 请求 → 响应 → 快照」', !!loadChain && loadChain.complete === 1,
    JSON.stringify(loadChain || null));
  const chainOk = report.chains.filter((c) => c.complete === 1).length;
  chk('C 全链完整样本 ≥2（load + submit 慢链）', chainOk >= 2, 'chains=' + chainOk);
  chk('T seal 为 timeline 末行', lines.length > 0 && lines[lines.length - 1].kind === 'meta.seal');
  chk('T 注入无页内错误', pageErrors.length === 0, pageErrors.join('; ').slice(0, 200));

  const pass = checks.every((c) => c.ok);
  checks.forEach((c) => log('   ' + (c.ok ? '✅' : '❌') + ' ' + c.name + (c.ok ? '' : ' — ' + c.detail)));
  log('[selftest] 结果: ' + (pass ? '✅ PASS (' + checks.filter((c) => c.ok).length + '/' + checks.length + ')' : '❌ FAIL'));
  writeStats();
  setTimeout(() => process.exit(pass ? 0 : 1), 200);
}

if (require.main === module) {
  run().catch((err) => { console.error('\n[prototype 出错]', err); process.exit(1); });
}
