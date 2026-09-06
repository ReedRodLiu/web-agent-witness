/**
 * start-capture.js — 工单07 原型（throwaway）：页面结构序列化 最小闭环
 *
 * 复用底座（不另起炉灶）：
 *   - 第一段 addInitScript = 01 buildGlue（操作捕获）+ 第二段 05 buildFloatUi + 第三段 06 buildSnapGlue
 *   - 输出 = 04 布局 out/run-<UTC>-<4hex>/raw/timeline.ndjson（snap.mark 行）
 *
 * 07 新增：
 *   - 快照时同步产出结构序列化 → raw/blobs/struct/snap-<seq>.json（struct-v0.1 语义树），
 *     snap.mark 行追加 struct{file,size,format} ref（04 F7 只冻结 ref 机制，格式归本工单定）
 *   - --also-aria / --also-dom：体积对比样例（ariaSnapshot YAML / 完整 DOM outerHTML，Q1 三方对比数据）
 *   - --sample 模式：单页采样器（结构 + aria + DOM + 截图 + 体积 meta），供公开站点取证
 *   - selftest：语义树断言（landmark/交互/表格/弹窗/iframe 同源跨域/canvas/svg/截断/path 回环）
 *     + snap.mark.struct 挂接断言 + 06 关键回归（seal 末行 / stable 无哨兵）
 *
 * 运行：node src/start-capture.js [--url https://公开站点] | --selftest [--headless] | --sample <url|cross-fixture> --label <名>
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { chromium } = require('playwright');

// ---- 复用 01 / 05 / 06 底座 ----
const AC_DIR = path.join(__dirname, '..', '..', '01-action-capture');
const FIVE_DIR = path.join(__dirname, '..', '..', '05-launch-stop-interactions');
const SIX_DIR = path.join(__dirname, '..', '..', '06-snapshot-triggering');
const { buildGlue } = require(path.join(AC_DIR, 'capture.js'));
const { buildFloatUi } = require(path.join(FIVE_DIR, 'src', 'float-ui-injection.js'));
const { buildSnapGlue } = require(path.join(SIX_DIR, 'src', 'snap-glue-injection.js'));

// ---- 07 核心：结构序列化器 ----
const { captureStruct, captureComparison, STRUCT_PARAMS } = require('./struct-walker.js');

// ---------------------------------------------------------------- CLI
const argv = process.argv.slice(2);
function argVal(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}
const START_URL = argVal('--url', null);
const SELFTEST = argv.includes('--selftest');
const HEADLESS = argv.includes('--headless');
const SAMPLE_URL = argv.includes('--sample') ? argVal('--sample', '') : null;
const SAMPLE_LABEL = argVal('--label', 'sample');
const SAMPLE_OUTDIR = argVal('--outdir', null);
// 体积对比样例（Q1 三方数据）：CLI 可开；selftest 强制开启（断言依赖）
let ALSO_ARIA = argv.includes('--also-aria');
let ALSO_DOM = argv.includes('--also-dom');

// ---------------------------------------------------------------- 触发策略参数（沿 06 定案）
const PARAMS = {
  QUIET_SIG_MS: 800, QUIET_ANY_MS: 300, MAX_WAIT_MS: 3000,
  NET_WAIT_CAP_MS: 2000, MIN_INTERVAL_MS: 2000, SIM_THRESHOLD: 0.92, POLL_MS: 300
};

// ---------------------------------------------------------------- 输出目录（04 布局 + 07 struct）
function hex4() { return Math.random().toString(16).slice(2, 6); }
const TS = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const RUN_ID = 'run-' + TS + '-' + hex4();
const ROOT_OUT = 'D:/development/网页采集/out';
const RUN_ROOT = path.join(ROOT_OUT, RUN_ID);
const RAW_DIR = path.join(RUN_ROOT, 'raw');
const BLOBS_SHOT = path.join(RAW_DIR, 'blobs', 'shot');
const BLOBS_STRUCT = path.join(RAW_DIR, 'blobs', 'struct');
const BLOBS_ARIA = path.join(RAW_DIR, 'blobs', 'aria');
const BLOBS_DOM = path.join(RAW_DIR, 'blobs', 'dom');
const LOGS_DIR = path.join(RAW_DIR, 'logs');
const META_DIR = path.join(RAW_DIR, 'meta');
const TIMELINE_FILE = path.join(RAW_DIR, 'timeline.ndjson');
const LOG_FILE = path.join(LOGS_DIR, 'console.log');
const STATS_FILE = path.join(META_DIR, 'snapshots.json');
[RAW_DIR, BLOBS_SHOT, BLOBS_STRUCT, BLOBS_ARIA, BLOBS_DOM, LOGS_DIR, META_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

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
let lastActionSeq = null;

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
    tool: { capture: 'v0.1-prototype-07' }, snapParams: PARAMS, structParams: STRUCT_PARAMS
  });
}

// ---------------------------------------------------------------- 校准数据 stats
const STATS = { params: PARAMS, structParams: STRUCT_PARAMS, decisions: [], simScores: [], structSizes: [], summary: null };
function writeStats() {
  try { fs.writeFileSync(STATS_FILE, JSON.stringify(STATS, null, 1)); } catch (e) {}
}
function recordDecision(d) {
  d.ts = Date.now();
  STATS.decisions.push(d);
  if (typeof d.sim === 'number') STATS.simScores.push(Math.round(d.sim * 1000) / 1000);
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

// ---------------------------------------------------------------- 指纹与相似度（沿 06，未改动）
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

// ---------------------------------------------------------------- 快照触发调度器（沿 06）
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

// ---------------------------------------------------------------- 07 核心：结构序列化落盘
// 在截图之后、注册行落盘之前执行；文件名与快照同 base（snap-<seq>.json）。
async function captureStructToBlobs(page, baseName) {
  const struct = await captureStruct(page, STRUCT_PARAMS);
  const structPath = path.join(BLOBS_STRUCT, baseName + '.json');
  fs.writeFileSync(structPath, JSON.stringify(struct));
  const size = fs.statSync(structPath).size;
  STATS.structSizes.push(size);
  return { file: 'raw/blobs/struct/' + baseName + '.json', size, format: 'struct-v0.1' };
}
// 体积对比样例（Q1 三方数据；仅在 --also-aria/--also-dom 或 sample/selftest 开启）
async function captureComparisonToBlobs(page, baseName) {
  const aux = {};
  if (ALSO_ARIA) {
    try {
      const yaml = await page.locator('body').ariaSnapshot();
      const p = path.join(BLOBS_ARIA, baseName + '.yaml');
      fs.writeFileSync(p, yaml);
      aux.aria = { file: 'raw/blobs/aria/' + baseName + '.yaml', size: Buffer.byteLength(yaml, 'utf8') };
    } catch (e) { aux.aria = { error: String((e && e.message) || e).slice(0, 120) }; }
  }
  if (ALSO_DOM) {
    try {
      const html = await page.evaluate(() => document.documentElement.outerHTML);
      const p = path.join(BLOBS_DOM, baseName + '.html');
      fs.writeFileSync(p, html);
      aux.dom = { file: 'raw/blobs/dom/' + baseName + '.html', size: Buffer.byteLength(html, 'utf8') };
    } catch (e) { aux.dom = { error: String((e && e.message) || e).slice(0, 120) }; }
  }
  return aux;
}

// 拍照决策 + 落盘（06 去重/限流逻辑不动；07 挂接 struct ref）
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
      log('  [snap] 跳过（相似度 ' + sim.toFixed(3) + ' ≥ ' + PARAMS.SIM_THRESHOLD + '）why=' + why + ' @ ' + url);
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

  // ---- 07：结构序列化（失败不阻塞快照，仅告警） ----
  let structRef = null, structAux = null;
  try { structRef = await captureStructToBlobs(page, baseName); }
  catch (e) { log('  [warn] struct 失败 ' + baseName + ': ' + String((e && e.message) || e).slice(0, 120)); }
  try { structAux = await captureComparisonToBlobs(page, baseName); } catch (e) {}

  const row = {
    kind: 'snap.mark', ts: Date.now(), page: { url, title },
    snapshotId: baseName,
    why, important: important ? 1 : 0,
    stable: { waitMs: stable.waited, quietSig: stable.sinceSig, quietAny: stable.sinceAny, longQuiet: stable.sinceLong, netInflight: stable.netInflight, readyState: stable.readyState },
    sim: { score: sim, threshold: PARAMS.SIM_THRESHOLD, decision: important ? (why === 'manual-save' ? 'bypass-manual' : 'bypass-important') : 'keep', prevSeq: prevSeqBak },
    shot: { file: 'raw/blobs/shot/' + shotName, size }
  };
  if (structRef) row.struct = structRef;
  if (structAux && (structAux.aria || structAux.dom)) row.structAux = structAux;
  if (cand.routeInfo) row.routeInfo = cand.routeInfo;
  if (lastActionSeq != null) row.byActionSeq = lastActionSeq;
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

// ---------------------------------------------------------------- collector（01 协议 + 07 fixture 路由）
let PORT_B = 0; // 跨域端口（selftest 用）
function startStaticServer() {
  // 第二端口：与 portA 不同源，供 /fixture 内嵌跨域 iframe 用
  const srv = http.createServer((req, res) => {
    try {
      const html = fs.readFileSync(path.join(__dirname, '..', 'cross-inner.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (e) { res.writeHead(500); res.end('missing'); }
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}
function serveFile(res, file, transform) {
  try {
    let html = fs.readFileSync(file, 'utf8');
    if (transform) html = transform(html);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  } catch (e) {
    log('[serveFile] 异常 file=' + file + ' err=' + String((e && e.message) || e));
    try { res.writeHead(500); res.end('fixture missing: ' + String((e && e.message) || e)); } catch (e2) {}
  }
}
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
    if (req.method === 'GET' && req.url === '/fixture') {
      serveFile(res, path.join(__dirname, '..', 'fixture.html'), (html) => html.replace('__CROSS_URL__', 'http://127.0.0.1:' + PORT_B));
      return;
    }
    if (req.method === 'GET' && (req.url === '/fixture-inner' || req.url === '/fixture-inner.html')) {
      serveFile(res, path.join(__dirname, '..', 'fixture-inner.html'));
      return;
    }
    if (req.method === 'GET' && req.url === '/cross-fixture') {
      // 跨域公开 iframe 宿主页：内嵌 openstreetmap.org 真实公开站点 embed（跨域读取验证）
      serveFile(res, path.join(__dirname, '..', 'cross-fixture.html'));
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
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function handleRecord(rec) {
  if (!rec || !rec.kind) return;
  if (rec.kind === 'transport.probe') {
    log('[transport] probe 到达 collector @ ' + (rec.page && rec.page.url || ''));
    return;
  }
  // 手动保存（05 定案路径）：07 同步挂 struct
  if (rec.kind === 'snap.mark' && rec.why === 'manual-save') {
    const page = findPageByUrl(rec.page && rec.page.url) || [...pageList][0];
    if (page) {
      const baseName = 'snap-' + String(seq + 1).padStart(5, '0');
      const shotName = baseName + '.png';
      const shotPath = path.join(BLOBS_SHOT, shotName);
      let size = 0;
      try { await page.screenshot({ path: shotPath, fullPage: false }); size = fs.statSync(shotPath).size; } catch (e) {
        log('[warn] 手动保存截图失败: ' + e.message);
      }
      rec.snapshotId = baseName;
      if (size) rec.shot = { file: 'raw/blobs/shot/' + shotName, size };
      rec.important = 1;
      rec.sim = { score: null, threshold: PARAMS.SIM_THRESHOLD, decision: 'bypass-manual', prevSeq: null };
      try { rec.struct = await captureStructToBlobs(page, baseName); } catch (e) { log('[warn] 手动保存 struct 失败: ' + e.message); }
      envelope(rec);
      recordDecision({ page: rec.page && rec.page.url, why: 'manual-save', important: 1, decision: 'keep-important', seq: rec.seq });
      log('  #' + String(rec.seq).padStart(4) + ' snap.mark (手动保存) shot=' + shotName);
    }
    return;
  }
  if (rec.kind === 'action.note') { envelope(rec); log('  #' + String(rec.seq).padStart(4) + ' action.note'); return; }
  if (rec.kind === 'meta.stop') {
    envelope(rec); log('  #' + String(rec.seq).padStart(4) + ' meta.stop (悬浮按钮结束)');
    requestFinalize('float-stop'); return;
  }
  if (rec.kind === 'snap.suggest') {
    const page = findPageByUrl(rec.page && rec.page.url);
    if (page) scheduleCandidate(page, rec.why, null);
    return;
  }

  const enved = envelope(rec);
  if (['click', 'input', 'change', 'key', 'paste', 'focus', 'contextmenu', 'submit'].includes(rec.kind)) {
    lastActionSeq = enved.seq;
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
  log('\n[finalize] 触发原因=' + reason + '，正在收尾……');
  const kept = STATS.decisions.filter((d) => d.decision === 'keep' || d.decision === 'keep-important').length;
  const skipped = STATS.decisions.filter((d) => d.decision === 'skip').length;
  const bySkip = {};
  STATS.decisions.filter((d) => d.decision === 'skip').forEach((d) => { bySkip[d.skipReason] = (bySkip[d.skipReason] || 0) + 1; });
  const byWhy = {};
  STATS.decisions.forEach((d) => { byWhy[d.why] = (byWhy[d.why] || 0) + 1; });
  const ss = STATS.structSizes;
  const structStats = ss.length ? { count: ss.length, avg: Math.round(ss.reduce((a, b) => a + b, 0) / ss.length), max: Math.max.apply(null, ss), total: ss.reduce((a, b) => a + b, 0) } : null;
  STATS.summary = { totalDecisions: STATS.decisions.length, kept, skipped, bySkipReason: bySkip, byWhy, simScores: STATS.simScores, structSizes: structStats };
  writeStats();
  envelope({ kind: 'meta.seal', ts: Date.now(), page: { url: '' }, reason, count });
  log('共捕获 ' + count + ' 条事件 → ' + TIMELINE_FILE);
  log('快照决策 ' + STATS.decisions.length + ' 条（拍 ' + kept + ' / 跳 ' + skipped + '）→ ' + STATS_FILE);
  if (structStats) log('结构序列化 ' + structStats.count + ' 份 avg=' + structStats.avg + 'B max=' + structStats.max + 'B total=' + structStats.total + 'B');
  try { if (CAPTURE_CTX) await CAPTURE_CTX.close(); } catch (e) {}
  try { if (server) server.close(); } catch (e) {}
  try { if (staticServer) staticServer.close(); } catch (e) {}
  try { logStream.end(); } catch (e) {}
  if (stopResolve) stopResolve();
  if (!SELFTEST) setTimeout(() => process.exit(0), 200);
}
function requestFinalize(reason) { finalize(reason); }

// ---------------------------------------------------------------- 页面接线（沿 06）
let server = null;
let staticServer = null;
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
  page.on('request', (req) => { if (!req.url().startsWith(COLLECTOR_URL)) ps.netInflight++; });
  page.on('requestfinished', (req) => { if (!req.url().startsWith(COLLECTOR_URL)) ps.netInflight = Math.max(0, ps.netInflight - 1); });
  page.on('requestfailed', (req) => { if (!req.url().startsWith(COLLECTOR_URL)) ps.netInflight = Math.max(0, ps.netInflight - 1); });
  const transportProbe = () => {
    page.evaluate(() => typeof window.__acSend === 'function')
      .then((has) => log('[transport] bridge present=' + has + ' @ ' + (page.url() || '')))
      .catch(() => {});
  };
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) setTimeout(transportProbe, 1500); });
  setTimeout(transportProbe, 1500);
}

// ---------------------------------------------------------------- main
let COLLECTOR_URL = '';
let COLLECTOR_PORT = 0;
async function run() {
  staticServer = await startStaticServer();
  PORT_B = staticServer.address().port;
  server = await startCollector();
  const port = server.address().port;
  COLLECTOR_PORT = port;
  COLLECTOR_URL = 'http://127.0.0.1:' + port + '/ac';

  if (SAMPLE_URL) { await runSample(); return; }

  if (SELFTEST) { ALSO_ARIA = true; ALSO_DOM = true; } // 体积对比断言需要（Q1 三方数据）

  const glueAction = buildGlue(COLLECTOR_URL);
  const glueFloat = buildFloatUi(COLLECTOR_URL);
  const glueSnap = buildSnapGlue(COLLECTOR_URL);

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
  log('[ok] 三段注入已就绪（01 捕获 + 05 悬浮控件 + 06 快照触发）+ 07 Node 侧结构序列化');

  context.on('page', wirePage);
  context.pages().forEach(wirePage);
  context.on('close', () => { if (!finalizing) requestFinalize('context-close'); });
  context.on('disconnected', () => { if (!finalizing) requestFinalize('disconnected'); });

  if (SELFTEST) { await runSelfTest(context); return; }

  log('==============================================================');
  log('工单07 原型 · 页面结构序列化（复用 01/05/06 底座）');
  log('  runId     : ' + RUN_ID);
  log('  timeline  : ' + TIMELINE_FILE);
  log('  struct    : ' + BLOBS_STRUCT + '（snap-<seq>.json，struct-v0.1）');
  log('  参数      : struct=' + JSON.stringify(STRUCT_PARAMS));
  log('  对比样例  : aria=' + (ALSO_ARIA ? '开' : '关') + ' dom=' + (ALSO_DOM ? '开' : '关'));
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

// ---------------------------------------------------------------- sample 模式（单页采样器）
// 用法：node src/start-capture.js --sample <url|cross-fixture> --label <名> [--outdir <目录>]
// 产出 <outdir>/<label>/{struct.json, aria.yaml, dom.html, shot.png, meta.json}
async function runSample() {
  const outDir = SAMPLE_OUTDIR || path.join(ROOT_OUT, 't07-samples');
  const dir = path.join(outDir, SAMPLE_LABEL);
  fs.mkdirSync(dir, { recursive: true });
  const url = SAMPLE_URL === 'cross-fixture' ? 'http://127.0.0.1:' + COLLECTOR_PORT + '/cross-fixture' : SAMPLE_URL;
  log('[sample] ' + SAMPLE_LABEL + ' ← ' + url);

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'msedge',
    headless: true,
    viewport: { width: 1440, height: 900 }
  });
  const page = context.pages()[0] || (await context.newPage());
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  try { await page.waitForLoadState('load', { timeout: 15000 }); } catch (e) {}
  await page.waitForTimeout(2800);
  try { await page.waitForLoadState('networkidle', { timeout: 5000 }); } catch (e) {}
  await page.waitForTimeout(800);

  let cmp = await captureComparison(page);
  // 慢水合 SPA 护栏（echarts/baidu-map 首采实证：稳定等待后主文档仍可能是未水合空壳）：
  // 空树（无节点且无 kids）时追加等待重采，至多 3 轮；仍空则如实记录（空结构+截图互相印证）
  for (let retry = 0; retry < 2 && cmp.struct.meta.nodes === 0 &&
    (!cmp.struct.tree.kids || cmp.struct.tree.kids.length === 0); retry++) {
    log('[sample] ' + SAMPLE_LABEL + ' 空结构（疑似未水合），+5s 重采 #' + (retry + 1));
    await page.waitForTimeout(5000);
    cmp = await captureComparison(page);
  }
  const shotPath = path.join(dir, 'shot.png');
  await page.screenshot({ path: shotPath, fullPage: false });

  const structJson = JSON.stringify(cmp.struct);
  fs.writeFileSync(path.join(dir, 'struct.json'), structJson);
  const meta = {
    label: SAMPLE_LABEL,
    url, finalUrl: page.url(),
    title: cmp.struct.title,
    capturedAt: cmp.struct.capturedAt,
    sizes: {
      struct: Buffer.byteLength(structJson, 'utf8'),
      aria: Buffer.byteLength(cmp.ariaYaml || '', 'utf8'),
      dom: Buffer.byteLength(cmp.domHtml || '', 'utf8'),
      shot: fs.statSync(shotPath).size
    },
    gzip: {
      struct: zlib.gzipSync(Buffer.from(structJson, 'utf8')).length,
      aria: zlib.gzipSync(Buffer.from(cmp.ariaYaml || '', 'utf8')).length,
      dom: zlib.gzipSync(Buffer.from(cmp.domHtml || '', 'utf8')).length
    },
    structCounts: cmp.struct.meta,
    landmarkCount: (cmp.struct.landmarks || []).length,
    frameCount: (cmp.struct.frames || []).length,
    dialogOpen: cmp.struct.dialogOpen,
    errors: { aria: cmp.ariaError || null, dom: cmp.domError || null }
  };
  fs.writeFileSync(path.join(dir, 'aria.yaml'), cmp.ariaYaml || ('(aria 失败: ' + (cmp.ariaError || '') + ')'));
  fs.writeFileSync(path.join(dir, 'dom.html'), cmp.domHtml || ('(dom 失败: ' + (cmp.domError || '') + ')'));
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
  log('[sample] ' + SAMPLE_LABEL + ' sizes: struct=' + meta.sizes.struct + 'B aria=' + meta.sizes.aria + 'B dom=' + meta.sizes.dom + 'B shot=' + meta.sizes.shot + 'B');
  log('[sample] gzip: struct=' + meta.gzip.struct + 'B dom=' + meta.gzip.dom + 'B');
  await context.close();
  server.close(); staticServer.close();
  process.exit(0);
}

// ---------------------------------------------------------------- selftest（07 断言套件）
const FIXTURE_URL_BASE = () => 'http://127.0.0.1:' + COLLECTOR_PORT;
const pageErrors = [];

// 树搜索工具
function findNode(root, pred) {
  let hit = null;
  (function walk(n) {
    if (hit || !n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (pred(n)) { hit = n; return; }
    if (n.kids) n.kids.forEach(walk);
  })(root);
  return hit;
}
function collectPaths(root, limit) {
  const out = [];
  (function walk(n) {
    if (out.length >= limit || !n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.path && n.path.indexOf('…') !== 0) out.push({ path: n.path, tag: n.tag });
    // iframe 内嵌子树是独立文档：其 path 须在该 frame 上下文回环，不在主文档收集
    if (n.kids && n.tag !== 'iframe') n.kids.forEach(walk);
  })(root);
  return out;
}

async function runSelfTest(context) {
  writeMetaSession(FIXTURE_URL_BASE() + '/fixture');
  const page = context.pages()[0] || (await context.newPage());
  page.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
  const step = async (name, ms, fn) => {
    if (fn) await fn();
    await page.waitForTimeout(ms);
    log('[selftest] ' + name);
  };
  const checks = [];
  const chk = (name, ok, detail) => checks.push({ name, ok, detail: detail || '' });

  // ---- S1：初始结构 ----
  let s1 = null;
  await step('goto /fixture（预期 nav 快照带 struct）', 3000, () => page.goto(FIXTURE_URL_BASE() + '/fixture'));
  s1 = await captureStruct(page, STRUCT_PARAMS);

  // landmark 索引
  const lmRoles = (s1.landmarks || []).map((l) => l.role);
  chk('S1 landmark 索引含 banner/navigation/main/contentinfo',
    ['banner', 'navigation', 'main', 'contentinfo'].every((r) => lmRoles.includes(r)), lmRoles.join(','));
  // 标题大纲
  const h1 = findNode(s1.tree, (n) => n.role === 'heading' && n.level === 1);
  chk('S1 h1 大纲（雨情监测控制台）', !!h1 && (h1.text || '').indexOf('雨情监测控制台') === 0, h1 && h1.text);
  // 交互控件
  const btnGo = findNode(s1.tree, (n) => n.role === 'button' && n.name === '提交查询');
  chk('S1 button 提交查询（role+name+bbox+path）', !!btnGo && btnGo.bbox && btnGo.path && btnGo.path.length > 0, JSON.stringify(btnGo || {}));
  const link = findNode(s1.tree, (n) => n.role === 'link' && n.name === '首页');
  chk('S1 link 首页（含 href）', !!link && !!link.href && link.href.indexOf('#home') >= 0, JSON.stringify(link || {}));
  const q = findNode(s1.tree, (n) => n.tag === 'input' && n.path === 'body>main#app>section#sec-query:nth-of-type(2)>form#f:nth-of-type(1)>input#q:nth-of-type(1)') ||
    findNode(s1.tree, (n) => n.tag === 'input' && n.name === '站点关键字');
  chk('S1 textbox 站点关键字（label[for] 命名）', !!q && q.name === '站点关键字', JSON.stringify(q || {}));
  const sel = findNode(s1.tree, (n) => n.tag === 'select');
  chk('S1 select combobox（value+options 采样）', !!sel && sel.role === 'combobox' && Array.isArray(sel.options) && sel.options.length === 3 && sel.options[0] === '近24小时', JSON.stringify(sel && sel.options));
  const cb = findNode(s1.tree, (n) => n.role === 'checkbox');
  chk('S1 checkbox 包裹 label 命名（仅显示超警）', !!cb && cb.name === '仅显示超警', JSON.stringify(cb || {}));
  const radios = [];
  (function walkR(n) { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) return n.forEach(walkR); if (n.role === 'radio') radios.push(n); if (n.kids) n.kids.forEach(walkR); })(s1.tree);
  chk('S1 radio ×2', radios.length === 2, 'radio=' + radios.length);
  // 表格
  const table = findNode(s1.tree, (n) => n.tag === 'table');
  chk('S1 表格 rows/cols（thead+8 行 × 4 列）', !!table && table.table && table.table.rows === 9 && table.table.cols === 4, JSON.stringify(table && table.table && { rows: table.table.rows, cols: table.table.cols }));
  chk('S1 表头采样', !!table && JSON.stringify(table.table.header) === JSON.stringify(['测站', '水位', '流量', '趋势']), JSON.stringify(table && table.table.header));
  chk('S1 表格采样 3×4 且首格 石岩', !!table && table.table.sample.length === 3 && table.table.sample[0][0] === '石岩', JSON.stringify(table && table.table.sample));
  // 列表
  const list = findNode(s1.tree, (n) => n.tag === 'ul');
  const liCount = list && list.kids ? list.kids.filter((k) => k.role === 'listitem').length : 0;
  chk('S1 列表 count=6 且采样 ≤5（第 6 项文本上浮）', !!list && list.count === 6 && liCount === 5 &&
    list.kids.some((k) => k.t && k.t.indexOf('预警信息六') === 0), 'li=' + liCount);
  // 折叠面板（初始收起）
  const btnExpand = findNode(s1.tree, (n) => n.name === '展开面板');
  chk('S1 展开按钮初始 expanded=false', !!btnExpand && btnExpand.expanded === 'false', JSON.stringify(btnExpand && btnExpand.expanded));
  // 弹窗初始关闭
  chk('S1 弹窗关闭态不落节点', !findNode(s1.tree, (n) => n.role === 'dialog') && s1.dialogOpen === 0, 'dialogOpen=' + s1.dialogOpen);
  // canvas / svg
  const cv = findNode(s1.tree, (n) => n.tag === 'canvas');
  chk('S1 canvas 降级标注（320×200+aria-label+note）', !!cv && cv.w === 320 && cv.h === 200 && cv.name === '月度水位图表画布' && !!cv.note, JSON.stringify(cv || {}));
  const sv = findNode(s1.tree, (n) => n.tag === 'svg');
  chk('S1 svg 标注（role=img+text 图例）', !!sv && (sv.text || '').indexOf('一月') >= 0 && sv.name === '季度流量柱图', JSON.stringify(sv && sv.text));
  // iframe 同源
  const ifSame = findNode(s1.tree, (n) => n.tag === 'iframe' && (n.frameUrl || '').indexOf('fixture-inner.html') >= 0);
  const innerBtn = ifSame && findNode(ifSame, (n) => n.name === '内嵌按钮');
  chk('S1 同源 iframe contentDocument 内嵌（内嵌按钮可达）', !!ifSame && ifSame.sameOrigin === 1 && !!innerBtn, JSON.stringify(ifSame && { sameOrigin: ifSame.sameOrigin, kids: ifSame.kids && ifSame.kids.length }));
  // iframe 跨域
  const ifCross = findNode(s1.tree, (n) => n.tag === 'iframe' && (n.frameUrl || '').indexOf(':' + PORT_B) >= 0);
  chk('S1 跨域 iframe 页内标记 crossOrigin', !!ifCross && ifCross.crossOrigin === 1 && ifCross.frameRef, JSON.stringify(ifCross && { crossOrigin: ifCross.crossOrigin, frameRef: ifCross.frameRef }));
  const fEntry = (s1.frames || []).find((f) => (f.url || '').indexOf(':' + PORT_B) >= 0);
  const crossBtn = fEntry && fEntry.tree && findNode(fEntry.tree, (n) => n.name === '跨域挂件按钮');
  chk('S1 跨域 frame 经 Playwright 枚举合并（跨域挂件按钮可达）', !!fEntry && !!crossBtn, JSON.stringify(fEntry && fEntry.url));
  // 文本截断
  let maxT = 0;
  (function walkT(n) { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) return n.forEach(walkT); if (n.t) maxT = Math.max(maxT, n.t.length); if (n.kids) n.kids.forEach(walkT); })(s1.tree);
  chk('S1 文本块 ≤ maxTextPerNode=200', maxT > 0 && maxT <= STRUCT_PARAMS.maxTextPerNode, 'maxText=' + maxT);
  chk('S1 全页文本预算 ≤ maxTextTotal', s1.meta.textChars <= STRUCT_PARAMS.maxTextTotal, 'textChars=' + s1.meta.textChars);
  // path 回环定位（§5.2）
  const paths1 = collectPaths(s1.tree, 60);
  const resolved1 = await page.evaluate((ps) => ps.map((p) => {
    try {
      const el = document.querySelector(p.path);
      return { tag: el ? el.tagName.toLowerCase() : null, count: document.querySelectorAll(p.path).length };
    } catch (e) { return { tag: null, count: 0, err: 1 }; }
  }), paths1);
  chk('S1 path 回环定位唯一命中且 tag 一致（n=' + paths1.length + '）',
    paths1.length >= 20 && resolved1.every((r, i) => r.count === 1 && r.tag === paths1[i].tag),
    JSON.stringify(resolved1.map((r, i) => (!r || r.count !== 1 || r.tag !== paths1[i].tag) ? i : null).filter((v) => v !== null).slice(0, 5)));
  // frame 内 path 回环（同源/跨域 frame 各自在自身文档上下文回环）
  for (const fe of (s1.frames || [])) {
    const fr = page.frames().find((f) => (f.url() || '') === fe.url) ||
      page.frames().find((f) => (f.url() || '').indexOf((fe.url || '').split('/').pop()) >= 0);
    if (fe.tree && fr) {
      const fp = collectPaths(fe.tree, 20);
      const fres = await fr.evaluate((ps) => ps.map((p) => {
        try { const el = document.querySelector(p.path); return { tag: el ? el.tagName.toLowerCase() : null, count: document.querySelectorAll(p.path).length }; } catch (e) { return { tag: null, count: 0 }; }
      }), fp);
      const label = (fe.url || '').indexOf(':' + PORT_B) >= 0 ? '跨域' : '同源';
      chk('S1 ' + label + ' frame 内 path 回环（n=' + fp.length + ' @ ' + (fe.url || '').split('/').pop() + '）',
        fp.length >= 3 && fres.every((r, i) => r.count === 1 && r.tag === fp[i].tag), JSON.stringify(fres));
    } else {
      chk('S1 frame 内 path 回环（frame 未找到 ' + (fe.url || '?') + '）', false, '');
    }
  }

  // ---- S2：弹窗打开 ----
  let s2 = null;
  await step('点「帮助」开弹窗（预期 dialog-open 重要快照 + struct）', 2600, () => page.click('#btn-help'));
  s2 = await captureStruct(page, STRUCT_PARAMS);
  const dlg = findNode(s2.tree, (n) => n.role === 'dialog');
  const dlgOk = dlg && findNode(dlg, (n) => n.name === '确定');
  chk('S2 弹窗打开 → dialog 节点（name 确认对话框 + 子按钮 确定）', !!dlg && dlg.name === '确认对话框' && !!dlgOk && s2.dialogOpen === 1, JSON.stringify(dlg && dlg.name));

  // ---- S3：关闭弹窗 + 输入值 ----
  await step('关弹窗 + 填站点关键字（预期 value 采集）', 1200, async () => {
    await page.click('#dlg-ok');
    await page.fill('#q', '深圳雨量站');
  });
  const s3 = await captureStruct(page, STRUCT_PARAMS);
  const q3 = findNode(s3.tree, (n) => n.tag === 'input' && n.name === '站点关键字');
  chk('S3 input value 采集（深圳雨量站）', !!q3 && q3.value === '深圳雨量站', JSON.stringify(q3 && q3.value));

  // ---- S4：展开面板 + 表格行数变化 ----
  let s4 = null;
  await step('点「展开面板」（预期 expand-open 重要快照 + aria-expanded=true）', 2600, () => page.click('#btn-expand'));
  s4 = await captureStruct(page, STRUCT_PARAMS);
  const be4 = findNode(s4.tree, (n) => n.name === '展开面板');
  chk('S4 aria-expanded=true 落节点', !!be4 && be4.expanded === 'true', JSON.stringify(be4 && be4.expanded));
  const t4 = findNode(s4.tree, (n) => n.tag === 'table');
  chk('S4 表格 rows 总量字段反映真实行数（9）', !!t4 && t4.table.rows === 9, 'rows=' + (t4 && t4.table.rows));
  await step('点「追加20行」（预期 dom-change 快照 + rows=29）', 3200, () => page.click('#btn-rows'));
  s4 = await captureStruct(page, STRUCT_PARAMS);
  const t4b = findNode(s4.tree, (n) => n.tag === 'table');
  chk('S4 追加后 rows=29（总量字段不被采样截断）', !!t4b && t4b.table.rows === 29 && t4b.table.sample.length === 3, 'rows=' + (t4b && t4b.table.rows));

  // ---- S6：全页浮动布局容器（div 高 0 + fixed/absolute 后代；复现 echarts 编辑器 div#main 模式）----
  // 旧缺陷：isVisible 剪枝按容器自身 rect 判断，高 0 容器整树被剪（echarts 主文档 0 节点根因）。
  // 新逻辑：display:none 才剪枝；其余不可见容器 FLATTEN 透传，后代按自身可见性落树。
  const fBtn = findNode(s4.tree, (n) => n.tag === 'button' && n.name === '浮动布局按钮');
  const fLink = findNode(s4.tree, (n) => n.tag === 'a' && n.name === '绝对定位链接');
  const fRoot = findNode(s4.tree, (n) => n.path === 'div#float-layout-root');
  chk('S6 高0容器不剪枝：fixed 按钮落树（name+bbox）', !!fBtn && Array.isArray(fBtn.bbox) && fBtn.bbox[2] > 0, JSON.stringify(fBtn && fBtn.bbox));
  chk('S6 高0容器不剪枝：absolute 链接落树（含 href）', !!fLink && !!fLink.href, 'href=' + (fLink && fLink.href));
  chk('S6 高0容器自身透传不落节点（FLATTEN）', !fRoot, 'root=' + JSON.stringify(fRoot));

  await step('等待触发流收尾', 1500, async () => {});
  await finalize('selftest-done');

  // ---- 时间线/落盘断言 ----
  const lines = fs.readFileSync(TIMELINE_FILE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const snapRows = lines.filter((r) => r.kind === 'snap.mark');
  const stats = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
  const dec = stats.decisions;

  chk('T snap.mark 行均挂 struct ref（file/size/format）',
    snapRows.length >= 3 && snapRows.filter((r) => r.page.url.indexOf('/fixture') >= 0).every((r) => r.struct && r.struct.file && r.struct.size > 0 && r.struct.format === 'struct-v0.1'),
    'snapRows=' + snapRows.length + ' structMissing=' + snapRows.filter((r) => !(r.struct && r.struct.size > 0)).length);
  chk('T struct 文件真实落盘且 JSON 可解析',
    snapRows.filter((r) => r.struct).every((r) => {
      const p = path.join(ROOT_OUT, RUN_ID, r.struct.file);
      if (!fs.existsSync(p)) return false;
      try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); return j.format === 'struct-v0.1' && !!j.tree; } catch (e) { return false; }
    }));
  chk('T aria 对比样例落盘且含控件语义', (() => {
    const rows = snapRows.filter((r) => r.structAux && r.structAux.aria && r.structAux.aria.size > 0);
    if (!rows.length) return false;
    const p = path.join(ROOT_OUT, RUN_ID, rows[0].structAux.aria.file);
    return fs.existsSync(p) && fs.readFileSync(p, 'utf8').indexOf('提交查询') >= 0;
  })(), 'ariaRows=' + snapRows.filter((r) => r.structAux && r.structAux.aria && r.structAux.aria.size > 0).length);
  chk('T DOM 对比样例落盘非空（fixture 上语义树可大于 DOM：小页比值仅作记录）', (() => {
    const rows = snapRows.filter((r) => r.structAux && r.structAux.dom && r.structAux.dom.size > 0 && r.struct && r.struct.size > 0);
    if (!rows.length) return false;
    const ratio = rows.map((r) => (r.struct.size / r.structAux.dom.size).toFixed(2)).join(',');
    log('[selftest] fixture 结构/DOM 体积比: ' + ratio + '（真实站点比值见 sample 模式数据）');
    return rows.every((r) => fs.existsSync(path.join(ROOT_OUT, RUN_ID, r.structAux.dom.file)));
  })());
  chk('T 重要快照从不因去重/限流被跳过（06 回归）', !dec.some((d) => d.important && d.decision === 'skip'));
  chk('T seal 为 timeline 末行（06 S1 回归）', lines.length > 0 && lines[lines.length - 1].kind === 'meta.seal');
  chk('T stable 无 epoch 哨兵污染（06 S2 回归）', snapRows.length > 0 && snapRows.every((r) => !r.stable ||
    ['quietSig', 'quietAny', 'longQuiet'].every((k) => !(typeof r.stable[k] === 'number' && r.stable[k] > 1e12))));
  chk('T 注入无页内错误', pageErrors.length === 0, pageErrors.join('; ').slice(0, 200));

  const pass = checks.every((c) => c.ok);
  log('\n[selftest] struct 体积统计: ' + JSON.stringify(stats.summary && stats.summary.structSizes));
  checks.forEach((c) => log('   ' + (c.ok ? '✅' : '❌') + ' ' + c.name + (c.ok ? '' : ' — ' + c.detail)));
  log('[selftest] 结果: ' + (pass ? '✅ PASS (' + checks.filter((c) => c.ok).length + '/' + checks.length + ')' : '❌ FAIL'));
  setTimeout(() => process.exit(pass ? 0 : 1), 200);
}

if (require.main === module) {
  run().catch((err) => { console.error('\n[prototype 出错]', err); process.exit(1); });
}
