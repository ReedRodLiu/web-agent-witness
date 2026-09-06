/**
 * start-capture.js — 工单06 原型（throwaway 脚手架）：状态快照自动触发 + 限流去重 最小闭环
 *
 * 复用底座（不另起炉灶）：
 *   - 第一段 addInitScript = 01 buildGlue（操作捕获，已实证）
 *   - 第二段 addInitScript = 05 buildFloatUi（悬浮控件：手动保存/备注/结束，已实证）
 *   - 第三段 addInitScript = 06 buildSnapGlue（页内触发信号：MutationObserver 聚合/重要状态/编辑态）
 *   - 输出 = 04 布局 out/run-<UTC>-<4hex>/raw/timeline.ndjson（snap 行落 snap.* 命名空间）
 *
 * Node 侧职责（本文件核心）：
 *   - 触发调度：nav / 01 操作事件(after-action) / 01 route 事件(SPA 分类) / snap.suggest(页内信号)
 *     / submit-before(立即拍) / manual-save(05 已定案，立即拍不去重)
 *   - 稳定判据：双静默窗口（显著/任意 mutation）+ longtask 主线程静默 + 网络在途数 + MAX_WAIT 上限
 *     （rAF 帧数经实证只反映刷新率，弃用；见 snap-glue-injection.js 注释）
 *   - 快照风暴防护：结构指纹余弦相似度去重（仅 generic，important 旁路）+ 最小间隔限流
 *   - 校准数据：raw/meta/snapshots.json（每次拍/跳决策留痕 + 相似度分布 + 汇总）
 *
 * 传输说明：原型期沿用 01/05 fetch(keepalive) collector /ac（Q9 过渡定案）。
 * 运行：node src/start-capture.js [--url https://公开站点] | --selftest | --headless(selftest 用)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

// ---- 复用 01 / 05 底座 ----
const AC_DIR = path.join(__dirname, '..', '..', '01-action-capture');
const FIVE_DIR = path.join(__dirname, '..', '..', '05-launch-stop-interactions');
const { buildGlue } = require(path.join(AC_DIR, 'capture.js'));
const { buildFloatUi } = require(path.join(FIVE_DIR, 'src', 'float-ui-injection.js'));
const { buildSnapGlue } = require('./snap-glue-injection.js');

// ---------------------------------------------------------------- CLI
const argv = process.argv.slice(2);
function argVal(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}
const START_URL = argVal('--url', null);
const SELFTEST = argv.includes('--selftest');
const HEADLESS = argv.includes('--headless');

// ---------------------------------------------------------------- 触发策略参数（06 待定案，数据供 HITL 校准）
const PARAMS = {
  QUIET_SIG_MS: 800,      // 距上次显著/重要变化的静默窗口
  QUIET_ANY_MS: 300,      // 距上次任意 mutation 的静默窗口（防半渲染）
  MAX_WAIT_MS: 3000,      // 稳定等待硬上限（超时也拍，宁可稍晚不拍半渲染）
  NET_WAIT_CAP_MS: 2000,  // 网络在途等待上限（轮询页永不静默的兜底）
  MIN_INTERVAL_MS: 2000,  // 同页两次 generic 自动快照最小间隔（限流）
  SIM_THRESHOLD: 0.92,    // 相似度 ≥ 此值且 generic → 去重跳过（HITL 待拍板）
  POLL_MS: 300            // 稳定判据轮询周期
};

// ---------------------------------------------------------------- 输出目录（04 布局）
function hex4() { return Math.random().toString(16).slice(2, 6); }
const TS = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const RUN_ID = 'run-' + TS + '-' + hex4();
const ROOT_OUT = 'D:/development/网页采集/out';
const RUN_ROOT = path.join(ROOT_OUT, RUN_ID);
const RAW_DIR = path.join(RUN_ROOT, 'raw');
const BLOBS_SHOT = path.join(RAW_DIR, 'blobs', 'shot');
const LOGS_DIR = path.join(RAW_DIR, 'logs');
const META_DIR = path.join(RAW_DIR, 'meta');
const TIMELINE_FILE = path.join(RAW_DIR, 'timeline.ndjson');
const LOG_FILE = path.join(LOGS_DIR, 'console.log');
const STATS_FILE = path.join(META_DIR, 'snapshots.json');
[RAW_DIR, BLOBS_SHOT, LOGS_DIR, META_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

const PROFILE_DIR = path.join(__dirname, 'profile'); // 06 独立 profile（避免与 01/05 锁冲突）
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
let lastActionSeq = null; // 最近一条 01 操作事件的 seq（snap 行 byActionSeq 用）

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
    tool: { capture: 'v0.1-prototype-06' }, snapParams: PARAMS
  });
}

// ---------------------------------------------------------------- 校准数据 stats（raw/meta/snapshots.json）
const STATS = { params: PARAMS, decisions: [], simScores: [], summary: null };
function writeStats() {
  try { fs.writeFileSync(STATS_FILE, JSON.stringify(STATS, null, 1)); } catch (e) {}
}
function recordDecision(d) {
  d.ts = Date.now();
  STATS.decisions.push(d);
  if (typeof d.sim === 'number') STATS.simScores.push(Math.round(d.sim * 1000) / 1000);
  writeStats();
}

// ---------------------------------------------------------------- 页面状态（调度器每页状态）
// ps = { pending, prevSig, prevSeq, lastAutoTs, lastUrl, netInflight, closed }
const pageState = new Map(); // Playwright Page -> ps
let CAPTURE_CTX = null;
const pageList = new Set();

function newPs() {
  return { pending: null, prevSig: null, prevSeq: null, lastAutoTs: 0, lastUrl: '', lastRouteUrl: '', netInflight: 0, closed: false };
}
function findPageByUrl(url) {
  // R2 教训（2026-09-05）：iframe 内文档产生的 suggest/action/route 携带 frame URL，
  // 若只按顶层 page.url() 匹配会静默丢弃（jqueryui 演示区 iframe 内 dialog-open 即此丢失）。
  // 改为「任一 frame URL 命中即宿主页」：快照截的是宿主 viewport，iframe 画面天然在内。
  return [...pageList].find((p) => {
    try {
      if ((p.url() || '') === url) return true;
      return p.frames().some((f) => (f.url() || '') === url);
    } catch (e) { return false; }
  }) || null;
}

// ---------------------------------------------------------------- 指纹与相似度（Node 侧）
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
  return {
    url: location.href, path: location.pathname, title: document.title,
    tags, vis, textLen: text.length, dialogOpen
  };
}
function similarity(a, b) {
  if (!a || !b) return 0;
  if (a.path !== b.path) return 0; // 路径不同 = 不同页面，不去重（06 子问题 4：SPA 语义切换）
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

// ---------------------------------------------------------------- 快照触发调度器
const PRIORITY = {
  'submit-before': 8, 'dialog-open': 6, 'dialog-close': 6, 'menu-open': 6, 'menu-close': 6,
  'expand-open': 6, 'expand-close': 6, 'tab-switch': 6, 'dropdown-change': 6,
  'edit-enter': 6, 'edit-exit': 6, 'route': 5, 'nav': 4, 'after-action': 3, 'dom-change': 2
};
function isImportant(why) { return (PRIORITY[why] || 0) >= 6; }

// 开合对替换：同一 pending 窗口内 enter/open 先到、close/exit 后到时，以终态替换
// （edit-enter 后 35ms 即 edit-exit → 快照记录结算态 edit-exit，含最终编辑内容）
const REPLACE_PAIR = {
  'dialog-close': 'dialog-open', 'menu-close': 'menu-open',
  'expand-close': 'expand-open', 'edit-exit': 'edit-enter'
};

function scheduleCandidate(page, why, extra) {
  if (finalizing || !page) return;
  if (why === 'route' && extra && extra.type === 'same') return; // 无效路由变化
  let ps = pageState.get(page);
  if (!ps) { ps = newPs(); pageState.set(page, ps); }
  const important = why === 'route'
    ? (extra.type === 'path' ? 1 : 0)   // path 变化 = 业务页面语义切换（06 子问题 4 定案素材）
    : (isImportant(why) ? 1 : 0);
  if (ps.pending) {
    // 合并：开合对以终态替换；否则保留更高优先级 why；important 取或
    const cur = ps.pending;
    if (REPLACE_PAIR[why] && cur.why === REPLACE_PAIR[why]) {
      cur.why = why;
    } else if ((PRIORITY[why] || 0) > (PRIORITY[cur.why] || 0)) {
      cur.why = why;
    }
    if (important) cur.important = 1;
    if (extra && extra.type) cur.routeInfo = extra;
    return;
  }
  const cand = { page, why, important, sinceTs: Date.now(), routeInfo: extra && extra.type ? extra : null };
  ps.pending = cand;
  settleLoop(page, ps, cand).catch(() => { ps.pending = null; });
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// 稳定判据轮询（06 子问题 2）：双静默窗口 + longtask 静默 + 网络在途 + 硬上限
// （rAF 帧数经实证只反映刷新率而非页面活动，不作判据；longtask=主线程仍在渲染/计算）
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
    } catch (e) { ps.pending = null; return; } // 导航中执行环境销毁：放弃，nav 事件会重新调度
    const now = Date.now();
    // S2（独立审查 2026-09-05）：状态为 0 =「从未发生」而非「0ms 前」，记 null（判定侧按无穷静默处理）。
    // 旧写法 now-0 产生 epoch 量级哨兵值并原样写入 snap.mark.stable，污染校准读数（R2 实证 14/18 条 longQuiet 为 13 位 epoch）。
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

// 拍照决策 + 落盘（06 子问题 3：去重仅作用 generic，important 旁路）
async function fireSnapshot(page, ps, cand, stable) {
  if (finalizing || ps.closed) return;
  let url = ''; let title = '';
  try { url = page.url() || ''; title = await page.title(); } catch (e) { return; }
  if (!url || url.startsWith('about:')) return;

  const important = !!cand.important;
  const why = cand.why;

  // 限流：generic 自动快照最小间隔
  const isAutoGeneric = why !== 'manual-save' && why !== 'submit-before' && !important;
  if (isAutoGeneric && ps.lastAutoTs && Date.now() - ps.lastAutoTs < PARAMS.MIN_INTERVAL_MS) {
    recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'min-interval', waited: stable.waited });
    return;
  }

  // 结构指纹 + 相似度去重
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

  // 截图外置 blobs/shot + 注册行
  const shotName = 'snap-' + String(seq + 1).padStart(5, '0') + '.png';
  const shotPath = path.join(BLOBS_SHOT, shotName);
  let size = 0;
  try {
    await page.screenshot({ path: shotPath, fullPage: false });
    size = fs.statSync(shotPath).size;
  } catch (e) {
    recordDecision({ page: url, why, important, decision: 'fail', error: String(e.message || e) });
    return;
  }

  const row = {
    kind: 'snap.mark', ts: Date.now(), page: { url, title },
    snapshotId: 'snap-' + String(seq + 1).padStart(5, '0'),
    why, important: important ? 1 : 0,
    stable: { waitMs: stable.waited, quietSig: stable.sinceSig, quietAny: stable.sinceAny, longQuiet: stable.sinceLong, netInflight: stable.netInflight, readyState: stable.readyState },
    sim: { score: sim, threshold: PARAMS.SIM_THRESHOLD, decision: important ? (why === 'manual-save' ? 'bypass-manual' : 'bypass-important') : 'keep', prevSeq: prevSeqBak },
    shot: { file: 'raw/blobs/shot/' + shotName, size }
  };
  if (cand.routeInfo) row.routeInfo = cand.routeInfo;
  if (lastActionSeq != null) row.byActionSeq = lastActionSeq;
  envelope(row);

  if (why !== 'manual-save') { ps.lastAutoTs = Date.now(); }
  ps.prevSig = sig; ps.prevSeq = row.seq;
  recordDecision({ page: url, why, important, decision: important ? 'keep-important' : 'keep', sim, seq: row.seq, waited: stable.waited });
  log('  #' + String(row.seq).padStart(4) + ' snap.mark why=' + why + (important ? ' [重要]' : '') +
    ' sim=' + (sim == null ? '-' : sim.toFixed(3)) + ' wait=' + stable.waited + 'ms shot=' + shotName);
}

// 立即拍（不经稳定等待）：submit-before / manual-save —— 用户即将离开或显式要求的当前状态
async function fireNow(page, why, extra) {
  let ps = pageState.get(page);
  if (!ps) { ps = newPs(); pageState.set(page, ps); }
  await fireSnapshot(page, ps, { why, important: 1, routeInfo: extra || null }, { waited: 0, sinceSig: 0, sinceAny: 0, sinceLong: 0, netInflight: ps.netInflight, readyState: 'immediate' });
}

// ---------------------------------------------------------------- collector（复用 01 协议）
function startCollector() {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    // PNA（Private Network Access）修复（2026-09-05 Cua R1 实证）：https 公开源 → 127.0.0.1 的
    // fetch 会发预检，响应缺 Access-Control-Allow-Private-Network: true 时被 Chromium 静默拦截，
    // 页内事件全丢且无报错（.catch 吞掉）。file:// 不受影响，故 fixture 自测全绿而实跑失效。
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Private-Network': 'true'
      });
      res.end();
      return;
    }
    // 自测专用（P2，独立审查 2026-09-05）：经 HTTP 暴露 fixture——file:// 上 pushState 换 path
    // 会 SecurityError，route path/query 分类用例须在 http 同源下跑。
    if (req.method === 'GET' && req.url === '/fixture') {
      try {
        const html = fs.readFileSync(path.join(__dirname, '..', 'fixture.html'));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      } catch (e) { res.writeHead(500); res.end('fixture missing'); }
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
    // 页内 fetch 同通路探针的到达侧证据（Node 侧只打日志不进 timeline）
    log('[transport] probe 到达 collector @ ' + (rec.page && rec.page.url || ''));
    return;
  }
  // 手动保存（05 定案路径：立即截图，不去重不等待）
  if (rec.kind === 'snap.mark' && rec.why === 'manual-save') {
    const page = findPageByUrl(rec.page && rec.page.url) || [...pageList][0];
    if (page) {
      const shotName = 'snap-' + String(seq + 1).padStart(5, '0') + '.png';
      const shotPath = path.join(BLOBS_SHOT, shotName);
      let size = 0;
      try { await page.screenshot({ path: shotPath, fullPage: false }); size = fs.statSync(shotPath).size; } catch (e) {
        log('[warn] 手动保存截图失败: ' + e.message);
      }
      rec.snapshotId = 'snap-' + String(seq + 1).padStart(5, '0');
      if (size) rec.shot = { file: 'raw/blobs/shot/' + shotName, size };
      rec.important = 1; // P4（独立审查 2026-09-05）：行内补 important，与 bypass-manual 决策口径对齐
      rec.sim = { score: null, threshold: PARAMS.SIM_THRESHOLD, decision: 'bypass-manual', prevSeq: null };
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

  // 06 触发源：页内 snap.suggest（重要状态 / 显著 DOM 变化）
  if (rec.kind === 'snap.suggest') {
    const page = findPageByUrl(rec.page && rec.page.url);
    if (page) scheduleCandidate(page, rec.why, null);
    return;
  }

  // 其余 = 01 操作事件（裸 kind）
  const enved = envelope(rec);
  if (['click', 'input', 'change', 'key', 'paste', 'focus', 'contextmenu', 'submit'].includes(rec.kind)) {
    lastActionSeq = enved.seq;
  }
  const page = findPageByUrl(rec.page && rec.page.url);
  if (!page) return;

  if (rec.kind === 'submit') {
    // 提交前状态立即拍（§5.3 提交前后需独立记录），随后调度提交后候选
    await fireNow(page, 'submit-before', null);
    scheduleCandidate(page, 'after-action', null);
    return;
  }
  if (rec.kind === 'change' && rec.target && rec.target.tag === 'select') {
    scheduleCandidate(page, 'dropdown-change', null); // 下拉选择 = 重要业务状态
    return;
  }
  if (rec.kind === 'route') {
    // SPA 路由分类用独立 lastRouteUrl：route 记录经桥异步晚到，且 framenavigated 对 pushState
    // 也会触发并同步更新 lastUrl——若复用 lastUrl 会把 hash/path/query 变化误判成 'same'
    // 丢弃（首跑实证 seq25 nav → seq26 route 被丢）。基准重置只在 domcontentloaded（跨文档），
    // 见 wirePage 注释（P2 用例 2026-09-05：framenavigated 内重置会让 path pushState 的
    // route 记录误判 'same' 被丢）。
    const ps = pageState.get(page) || newPs();
    const toUrl = rec.tgt && rec.tgt.url || '';
    const type = classifyRoute(ps.lastRouteUrl || ps.lastUrl, toUrl);
    scheduleCandidate(page, 'route', { type, from: ps.lastRouteUrl || ps.lastUrl, to: toUrl });
    ps.lastRouteUrl = toUrl || ps.lastRouteUrl;
    return;
  }
  if (['click', 'change', 'key'].includes(rec.kind)) {
    scheduleCandidate(page, 'after-action', null); // 用户操作后（input 由 change/click 覆盖，避免逐键触发）
  }
}

// ---------------------------------------------------------------- finalize
async function finalize(reason) {
  if (finalizing) return;
  finalizing = true;
  log('\n[finalize] 触发原因=' + reason + '，正在收尾……');
  // 汇总校准数据
  const kept = STATS.decisions.filter((d) => d.decision === 'keep' || d.decision === 'keep-important').length;
  const skipped = STATS.decisions.filter((d) => d.decision === 'skip').length;
  const bySkip = {};
  STATS.decisions.filter((d) => d.decision === 'skip').forEach((d) => { bySkip[d.skipReason] = (bySkip[d.skipReason] || 0) + 1; });
  const byWhy = {};
  STATS.decisions.forEach((d) => { byWhy[d.why] = (byWhy[d.why] || 0) + 1; });
  STATS.summary = { totalDecisions: STATS.decisions.length, kept, skipped, bySkipReason: bySkip, byWhy, simScores: STATS.simScores };
  writeStats();
  envelope({ kind: 'meta.seal', ts: Date.now(), page: { url: '' }, reason, count });
  log('共捕获 ' + count + ' 条事件 → ' + TIMELINE_FILE);
  log('快照决策 ' + STATS.decisions.length + ' 条（拍 ' + kept + ' / 跳 ' + skipped + '）→ ' + STATS_FILE);
  try { if (CAPTURE_CTX) await CAPTURE_CTX.close(); } catch (e) {}
  try { if (server) server.close(); } catch (e) {}
  try { logStream.end(); } catch (e) {}
  if (stopResolve) stopResolve();
  // selftest 模式下退出由断言块控制（否则 200ms exit 抢在断言前杀进程——首跑实证竞态）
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
    if (finalizing) return; // S1（独立审查 2026-09-05）：seal 之后不再落行，保住「meta.seal=末行」契约
    const url = frame.url() || '';
    envelope({ kind: 'nav', ts: Date.now(), page: { url, title: '' } });
    scheduleCandidate(page, 'nav', null);   // 整页导航 → 导航后快照候选
    // 注意：此处不得按 URL 对比重置 ps.lastRouteUrl —— framenavigated 对同文档 pushState
    // （含 path/query 变化）也会触发，提前刷新基准会让随后到达的 route 记录被 classifyRoute
    // 误判 'same' 静默丢弃（P2 用例 2026-09-05 实证）。重置点移至 domcontentloaded（见下）。
    ps.lastUrl = url;
  });
  // SPA 路由基准重置：仅真实跨文档加载时执行（domcontentloaded 对 pushState 不触发），
  // 使其后到达的 route 记录仍能对「上一基准」正确分类出 path/query/hash。
  page.on('domcontentloaded', () => {
    try { ps.lastRouteUrl = page.url() || ''; } catch (e) {}
  });
  page.on('close', () => {
    ps.closed = true; pageList.delete(page);
    if (finalizing) return; // S1：ctx.close() 触发的 page-close 不得越过 meta.seal（R2 实证 seq126 越过 seq125 seal）
    envelope({ kind: 'page-close', ts: Date.now(), page: { url: '(closed)' } });
  });
  // 网络在途计数（稳定判据之一）；排除自身 collector 流量
  page.on('request', (req) => { if (!req.url().startsWith(COLLECTOR_URL)) ps.netInflight++; });
  page.on('requestfinished', (req) => { if (!req.url().startsWith(COLLECTOR_URL)) ps.netInflight = Math.max(0, ps.netInflight - 1); });
  page.on('requestfailed', (req) => { if (!req.url().startsWith(COLLECTOR_URL)) ps.netInflight = Math.max(0, ps.netInflight - 1); });

  // 传输健康探针（2026-09-05 R1 教训：PNA/CSP 静默拦截曾致整轮数据无效且无任何报错）：
  // 每次主文档导航后 1.5s 双查——① bridge 是否在位（主通道）；② 页内 fetch 回退通路是否可达。
  const transportProbe = () => {
    page.evaluate(() => typeof window.__acSend === 'function')
      .then((has) => log('[transport] bridge present=' + has + ' @ ' + (page.url() || '')))
      .catch(() => {});
    page.evaluate((u) =>
      fetch(u, { method: 'POST', body: JSON.stringify([{ kind: 'transport.probe', ts: Date.now(), page: { url: location.href } }]), keepalive: true, headers: { 'Content-Type': 'text/plain' } })
        .then((r) => 'http-' + r.status)
        .catch((e) => 'fail: ' + String((e && e.message) || e)), COLLECTOR_URL
    ).then((r) => log('[transport] probe 发送侧 ' + r + ' @ ' + (page.url() || ''))).catch(() => {});
  };
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) setTimeout(transportProbe, 1500); });
  setTimeout(transportProbe, 1500);
}

// ---------------------------------------------------------------- main
let COLLECTOR_URL = '';
let COLLECTOR_PORT = 0;
async function run() {
  server = await startCollector();
  const port = server.address().port;
  COLLECTOR_PORT = port;
  COLLECTOR_URL = 'http://127.0.0.1:' + port + '/ac';

  const glueAction = buildGlue(COLLECTOR_URL);
  const glueFloat = buildFloatUi(COLLECTOR_URL);
  const glueSnap = buildSnapGlue(COLLECTOR_URL);

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'msedge',
    headless: HEADLESS, // selftest 可 --headless；默认 headful 与生产行为一致
    viewport: null,
    args: HEADLESS ? [] : ['--start-maximized', '--disable-blink-features=AutomationControlled']
  });
  CAPTURE_CTX = context;

  // CDP bridge（01 定案的 V1 终态传输，提前落原型）：页内三段 glue（01/05/06）优先调用
  // window.__acSend —— 不走网络，https 公开源上 PNA 硬拦 fetch 的 R1 失效根因就此消除。
  // collector HTTP 服务保留作 file:// / 探针的回退通道。
  await context.exposeBinding('__acSend', (source, payload) => {
    try {
      (Array.isArray(payload) ? payload : [payload]).forEach((r) => handleRecord(r));
    } catch (e) { log('[warn] bridge 处理失败: ' + (e && e.message || e)); }
    return null;
  });
  log('[ok] CDP bridge __acSend 已暴露（addBinding，PNA/CSP 免疫）');

  await context.addInitScript(glueAction);
  await context.addInitScript(glueFloat);
  await context.addInitScript(glueSnap);
  log('[ok] 三段注入已就绪（01 捕获 + 05 悬浮控件 + 06 快照触发）');

  context.on('page', wirePage);
  context.pages().forEach(wirePage);
  context.on('close', () => { if (!finalizing) requestFinalize('context-close'); });
  context.on('disconnected', () => { if (!finalizing) requestFinalize('disconnected'); });

  if (SELFTEST) { await runSelfTest(context); return; }

  log('==============================================================');
  log('工单06 原型 · 状态快照自动触发 + 限流去重（复用 01/05 底座）');
  log('  runId     : ' + RUN_ID);
  log('  timeline  : ' + TIMELINE_FILE);
  log('  快照决策  : ' + STATS_FILE);
  log('  参数      : ' + JSON.stringify(PARAMS));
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

// ---------------------------------------------------------------- selftest（fixture 确定性验证）
const FIXTURE_URL = 'file:///' + path.join(__dirname, '..', 'fixture.html').replace(/\\/g, '/');
const pageErrors = [];
async function runSelfTest(context) {
  writeMetaSession(FIXTURE_URL);
  const page = context.pages()[0] || (await context.newPage());
  page.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
  const step = async (name, ms, fn) => {
    if (fn) await fn();
    await page.waitForTimeout(ms);
    log('[selftest] ' + name);
  };

  await step('goto fixture（预期 nav 快照）', 2500, () => page.goto(FIXTURE_URL));
  await step('点「追加20行」1.5s 后渲染（预期 dom-change 快照 kept）', 3800, () => page.click('#btn-rows'));
  await step('点「重放同样20行」（预期指纹相同 → dup 跳过）', 4200, () => page.click('#btn-replay'));
  await step('打开弹窗（预期 dialog-open 重要快照）', 2200, () => page.click('#btn-dialog'));
  await step('关闭弹窗（预期 dialog-close 重要快照）', 2200, () => page.click('#dlg-close'));
  await step('切 Tab2（预期 tab-switch 重要快照）', 2200, () => page.click('[role=tab][data-tab="t2"]'));
  // P1（独立审查 2026-09-05）：expand-open/close 此前零验证（fixture 无用例、实跑零命中）——补确定性用例
  await step('展开折叠面板再收起（预期 expand-open / expand-close 重要快照）', 5200, async () => {
    await page.click('#btn-expand');
    await page.waitForTimeout(2600);
    await page.click('#btn-expand');
  });
  // 下拉用键盘操作：page.selectOption 派发的 change 事件 isTrusted=false，会被 01 glue
  // F3 防线过滤（01 自测同款先例：keyboard 才是 trusted 输入路径）
  await step('下拉键盘选 b（预期 dropdown-change 重要快照）', 2200, async () => {
    await page.focus('#sel');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
  });
  await step('textarea 输入后点空白（预期 edit-enter / edit-exit）', 2600, async () => {
    await page.click('#ta'); await page.type('#ta', 'hello 编辑'); await page.click('h1');
  });
  await step('提交表单（预期 submit-before 立即拍 + 结果渲染后 after 快照）', 3200, async () => {
    await page.fill('#q', '查询词'); await page.click('#f button[type=submit]');
  });
  await step('pushState #/page2 并渲染完整视图（预期 route hash-only 快照）', 3200, async () => {
    await page.evaluate(() => {
      history.pushState({}, '', '#/page2');
      const sec = document.createElement('section'); sec.id = 'page2-view';
      sec.innerHTML = '<h2>SPA 第二页：水情趋势</h2><p>本视图由前端路由渲染，含独立数据表格。</p>' +
        '<table><tbody>' +
        Array.from({ length: 6 }, (_, i) => '<tr><td>测站-' + (200 + i) + '</td><td>水位 ' + (i * 1.3 + 2).toFixed(2) + 'm</td><td>趋势 ' + ['涨', '落', '平'][i % 3] + '</td></tr>').join('') +
        '</tbody></table>';
      document.body.appendChild(sec);
    });
  });
  // P2（独立审查 2026-09-05）：route path/query 分类此前零样本 → http 同源 fixture 上补确定性用例
  // （file:// 上 pushState 换 path 抛 SecurityError，故经 collector 暴露 /fixture）。
  // path 步刻意不渲染差异内容：同 DOM + path 变化若被去重误伤，即证明 important 旁路失效——反向验证。
  await step('HTTP fixture：pushState 换 path（预期 route type=path → important，同 DOM 不被去重）', 3600, async () => {
    await page.goto('http://127.0.0.1:' + COLLECTOR_PORT + '/fixture');
    await page.waitForTimeout(1400);
    await page.evaluate(() => { history.pushState({}, '', '/spa-page3?src=06'); });
  });
  await step('同 path 换 query + 渲染差异视图（预期 route type=query → generic 快照）', 3600, async () => {
    await page.evaluate(() => {
      history.pushState({}, '', '/spa-page3?src=06-query');
      var sec = document.createElement('section'); sec.id = 'page3-query-view';
      sec.innerHTML = '<h2>Query 路由视图：闸门状态</h2><table><tbody>' +
        Array.from({ length: 6 }, function (_, i) { return '<tr><td>闸门-' + i + '</td><td>开度 ' + (i * 0.7).toFixed(1) + 'm</td></tr>'; }).join('') +
        '</tbody></table>';
      document.body.appendChild(sec);
    });
  });
  await step('悬浮控件手动保存（预期 manual-save + 截图）', 1800, async () => {
    await page.click('#ac-float .ac-tab');
    await page.click('#ac-float [data-act="save"]');
    await page.click('#ac-float .ac-x');
  });
  // R2 教训回归（F2）：iframe 内文档的 suggest 携带 frame URL → 须定位宿主页拍照
  const FRAME_URL = 'file:///' + path.join(__dirname, '..', 'fixture-inner.html').replace(/\\/g, '/');
  await step('进 iframe 宿主页，点击 frame 内按钮开/关弹窗（预期 dialog-open/close 快照，截宿主页）', 5200, async () => {
    await page.goto('file:///' + path.join(__dirname, '..', 'fixture-iframe.html').replace(/\\/g, '/'));
    await page.waitForTimeout(1200);
    const frame = page.frames().find((f) => f !== page.mainFrame() && (f.url() || '').includes('fixture-inner.html'));
    if (!frame) throw new Error('iframe frame 未找到');
    await frame.click('#btn-dialog');
    await page.waitForTimeout(2200);
    await frame.click('#dlg-close');
  });
  await page.waitForTimeout(1200);
  await finalize('selftest-done');

  // ---- 断言 ----
  const lines = fs.readFileSync(TIMELINE_FILE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const snapRows = lines.filter((r) => r.kind === 'snap.mark');
  const whys = {};
  snapRows.forEach((r) => { whys[r.why] = (whys[r.why] || 0) + 1; });
  const stats = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
  const dec = stats.decisions;
  const shotFiles = snapRows.filter((r) => r.shot && r.shot.file).map((r) => r.shot.file);

  const checks = [];
  const chk = (name, ok, detail) => checks.push({ name, ok, detail: detail || '' });
  const hasKeep = (why) => dec.some((d) => d.why === why && (d.decision === 'keep' || d.decision === 'keep-important'));

  chk('注入无页内错误', pageErrors.length === 0, pageErrors.join('; ').slice(0, 200));
  chk('nav 快照', hasKeep('nav'));
  chk('dom-change 快照（异步渲染）', hasKeep('dom-change'));
  chk('去重跳过生效（dup 且 sim≥阈值）', dec.some((d) => d.decision === 'skip' && d.skipReason === 'dup' && d.sim >= PARAMS.SIM_THRESHOLD),
    'dup 跳过数=' + dec.filter((d) => d.skipReason === 'dup').length);
  chk('dialog-open 重要快照', hasKeep('dialog-open'));
  chk('dialog-close 重要快照', hasKeep('dialog-close'));
  chk('tab-switch 重要快照', hasKeep('tab-switch'));
  chk('dropdown-change 重要快照', hasKeep('dropdown-change'));
  chk('编辑态开合（开合对替换 → 结算态 edit-exit 落行）', hasKeep('edit-exit') &&
    !dec.some((d) => d.why === 'edit-enter' && d.decision !== 'skip'));
  chk('submit-before 立即拍', hasKeep('submit-before'));
  chk('route(hash) 快照（classifyRoute=hash → generic 可去重）', dec.some((d) => d.why === 'route' && (d.decision === 'keep' || d.decision === 'keep-important')) &&
    snapRows.some((r) => r.why === 'route' && r.routeInfo && r.routeInfo.type === 'hash'));
  // ---- 审查修复锁门（2026-09-05，S1/S2/P1/P2）----
  chk('expand-open/close 重要快照（P1 锁门）', hasKeep('expand-open') && hasKeep('expand-close'));
  chk('route path 变化 → important 且同 DOM 不被去重（P2 锁门）', snapRows.some((r) => r.why === 'route' && r.routeInfo && r.routeInfo.type === 'path' && r.important === 1));
  chk('route query 变化分类正确（P2 锁门）', snapRows.some((r) => r.why === 'route' && r.routeInfo && r.routeInfo.type === 'query'));
  chk('stable 无 epoch 哨兵污染（S2 修复锁门）', snapRows.length > 0 && snapRows.every((r) => !r.stable ||
    ['quietSig', 'quietAny', 'longQuiet'].every((k) => !(typeof r.stable[k] === 'number' && r.stable[k] > 1e12))));
  chk('seal 为 timeline 末行（S1 修复锁门）', lines.length > 0 && lines[lines.length - 1].kind === 'meta.seal');
  chk('manual-save + 截图落盘', snapRows.some((r) => r.why === 'manual-save' && r.shot && r.shot.size > 0) &&
    shotFiles.some((f) => f.includes('shot/') && fs.existsSync(path.join(ROOT_OUT, RUN_ID, f))));
  chk('重要状态从不因去重/限流被跳过', !dec.some((d) => d.important && d.decision === 'skip'));
  chk('重要快照全部带截图', snapRows.filter((r) => r.important).every((r) => r.shot && r.shot.size > 0));
  chk('snap 行均含 stable/sim 内容字段（06 定稿素材）', snapRows.filter((r) => r.why !== 'manual-save').every((r) => r.stable && r.sim && r.snapshotId));
  chk('iframe 内弹窗 → 宿主页快照（F2 回归）', snapRows.filter((r) => (r.why === 'dialog-open' || r.why === 'dialog-close') &&
    r.page && r.page.url && r.page.url.includes('fixture-iframe.html')).length >= 1);

  const pass = checks.every((c) => c.ok);
  log('\n[selftest] 触发统计 why → 条数: ' + JSON.stringify(whys));
  log('[selftest] 决策统计: ' + JSON.stringify(stats.summary || { total: dec.length }));
  checks.forEach((c) => log('   ' + (c.ok ? '✅' : '❌') + ' ' + c.name + (c.ok ? '' : ' — ' + c.detail)));
  log('[selftest] 结果: ' + (pass ? '✅ PASS' : '❌ FAIL'));
  setTimeout(() => process.exit(pass ? 0 : 1), 200);
}

if (require.main === module) {
  run().catch((err) => { console.error('\n[prototype 出错]', err); process.exit(1); });
}
module.exports = { buildSnapGlue };
