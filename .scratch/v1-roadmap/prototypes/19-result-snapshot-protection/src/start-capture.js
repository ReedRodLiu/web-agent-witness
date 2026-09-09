/**
 * start-capture.js — 工单19 原型（throwaway）：**采集侧结果态快照保护**（去重/限流不得吞掉结果）
 *
 * 定位：06 冻结定案之上的 **additive 叠加实验台**。
 *   - 冻结不动：01 buildGlue / 05 buildFloatUi / 06 buildSnapGlue 三段注入全部 **只读 require**（零改动）；
 *     06 的结构指纹与相似度公式逐行复制进 src/struct-fingerprint.js（一字未改）；
 *     冻结参数 SIM_THRESHOLD=0.92 / QUIET_SIG=800 / QUIET_ANY=300 / MIN_INTERVAL=2000 / MAX_WAIT=3000
 *     原样使用，19 不修改任何一个。
 *   - additive 叠加（可用 CLI 逐个开关，便于对照实验）：
 *       触发侧  --trigger  A（net.response 后强制建 why:'after-response' 候选）
 *                          B（白名单响应挂"待观察"标记，页面稳定后必拍；无变化则不拍）
 *                          C（submit-before 之后 SUBMIT_GRACE_MS 内免除 min-interval 压制 → 专修 F4）
 *                          可组合：BC / AC / ABC / off(=06 原样)
 *       去重侧  --dedup    off(=06 原样) / D1 值指纹严格 / D2 值相似度分层 / D3 结果窗口旁路
 *       限流兜底 --guards  on/off：同值不拍(same-value) + 极短合并(result-merge) + 每分钟上限(result-cap)
 *                          （只作用于结果态快照，不触碰 06 对其他 why 的限流语义）
 *
 * 输出：<原型目录>/out/run-<UTC>-<4hex>/（raw/timeline.ndjson + raw/blobs/shot + raw/meta/*.json + summary.json）
 * 运行：node src/start-capture.js --scenario fixtures|storm|target3|public [--trigger BC] [--dedup D2] [--guards on]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

// ---------------------------------------------------------------- 依赖解析（冻结原型只读引用）
const PROTO_ROOT = path.join(__dirname, '..', '..');
function resolvePlaywright() {
  const cands = [
    path.join(PROTO_ROOT, '07-dom-semantic-format', 'node_modules', 'playwright'),
    path.join(PROTO_ROOT, '06-snapshot-triggering', 'node_modules', 'playwright')
  ];
  for (const c of cands) { try { return require(c); } catch (e) {} }
  return require('playwright');
}
const { chromium } = resolvePlaywright();
const { buildGlue } = require(path.join(PROTO_ROOT, '01-action-capture', 'capture.js'));
const { buildFloatUi } = require(path.join(PROTO_ROOT, '05-launch-stop-interactions', 'src', 'float-ui-injection.js'));
const { buildSnapGlue } = require(path.join(PROTO_ROOT, '06-snapshot-triggering', 'src', 'snap-glue-injection.js'));
const { pageFingerprintFn, similarity, classifyRoute } = require('./struct-fingerprint.js');
// [19-ADD] struct 落盘（只读引用 07 struct-walker）：**仅为把 run 喂给 09 真实管线算 resultUnobserved**，
// 默认关闭（--struct on 才开），避免给 E1–E4 的触发/去重对照实验引入额外 evaluate 延迟。
const { captureStruct, STRUCT_PARAMS } = require(path.join(PROTO_ROOT, '07-dom-semantic-format', 'src', 'struct-walker.js'));
const { valueItemsFn, valueFingerprint, valueSimilarity, changedItems, ITEM_CAP } = require('./value-fingerprint.js');
const { startFixtureServer } = require('../fixture-server.js');

// ---------------------------------------------------------------- CLI
const argv = process.argv.slice(2);
function argVal(name, def) { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : def; }
const SCENARIO = argVal('--scenario', 'fixtures');
const TRIGGER = String(argVal('--trigger', 'off')).toUpperCase();  // off | A | B | C | 组合 BC/AC/ABC
const DEDUP = String(argVal('--dedup', 'off')).toUpperCase();      // OFF | D1 | D2 | D3
const GUARDS = String(argVal('--guards', 'off')).toLowerCase() === 'on';
const WITH_STRUCT = String(argVal('--struct', 'off')).toLowerCase() === 'on';
const PUBLIC_URL = argVal('--url', '');
const LABEL = argVal('--label', [TRIGGER === 'OFF' ? 'base' : 'T' + TRIGGER, DEDUP === 'OFF' ? 'd0' : DEDUP.toLowerCase(), GUARDS ? 'g1' : 'g0'].join('-'));
const MECH = {
  A: TRIGGER.includes('A'), B: TRIGGER.includes('B'), C: TRIGGER.includes('C'),
  dedup: DEDUP === 'OFF' ? 'off' : DEDUP, guards: GUARDS, label: LABEL, trigger: TRIGGER, withStruct: WITH_STRUCT
};

// ---------------------------------------------------------------- 参数
// 06 冻结参数（原样，19 不改）
const PARAMS = {
  QUIET_SIG_MS: 800, QUIET_ANY_MS: 300, MAX_WAIT_MS: 3000,
  NET_WAIT_CAP_MS: 2000, MIN_INTERVAL_MS: 2000, SIM_THRESHOLD: 0.92, POLL_MS: 300
};
// 19 新增参数（additive，全部待用户拍板）
const ADD = {
  RESULT_WATCH_MS: 3000,     // 响应后"结果窗口"：窗口内的候选视为结果态候选
  SUBMIT_GRACE_MS: 5000,     // 机制C：submit-before 之后免除 min-interval 的宽限期
  VALUE_SIM_TH: 0.98,        // D2 值相似度分层阈值（值相似度 < 此值 = 业务值变化）
  RESULT_MIN_GAP_MS: 1000,   // 兜底G2：两张结果态快照的极短合并间隔
  RESULT_CAP_PER_MIN: 15,    // 兜底G3：结果态快照每 60s 滚动上限
  RESP_WHITELIST: ['xhr', 'fetch']   // 结果态触发的响应白名单（08 白名单去掉 document：整页导航由 nav 触发覆盖）
};

// ---------------------------------------------------------------- 输出目录
function hex4() { return Math.random().toString(16).slice(2, 6); }
const TS = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const RUN_ID = 'run-' + TS + '-' + hex4();
const ROOT_OUT = path.join(__dirname, '..', 'out');      // 硬纪律：产物只落 19 原型目录
const RUN_ROOT = path.join(ROOT_OUT, RUN_ID);
const RAW_DIR = path.join(RUN_ROOT, 'raw');
const BLOBS_SHOT = path.join(RAW_DIR, 'blobs', 'shot');
const BLOBS_STRUCT = path.join(RAW_DIR, 'blobs', 'struct');
const LOGS_DIR = path.join(RAW_DIR, 'logs');
const META_DIR = path.join(RAW_DIR, 'meta');
const TIMELINE_FILE = path.join(RAW_DIR, 'timeline.ndjson');
const LOG_FILE = path.join(LOGS_DIR, 'console.log');
const STATS_FILE = path.join(META_DIR, 'snapshots.json');
const FP_FILE = path.join(META_DIR, 'fingerprints.json');
const SUMMARY_FILE = path.join(RUN_ROOT, 'summary.json');
[RAW_DIR, BLOBS_SHOT, LOGS_DIR, META_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));
if (WITH_STRUCT) fs.mkdirSync(BLOBS_STRUCT, { recursive: true });
const PROFILE_DIR = path.join(__dirname, 'profile', LABEL);
fs.mkdirSync(PROFILE_DIR, { recursive: true });

const logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
function log(...args) {
  const line = args.join(' ');
  console.log(line);
  try { if (logStream.writable) logStream.write(line + '\n'); } catch (e) {}
}

// ---------------------------------------------------------------- 时间线 writer（01 信封：每行带 seq）
let seq = 0, count = 0, finalizing = false, stopResolve = null;
let lastActionSeq = null, lastSubmitSeq = null;
function envelope(rec) {
  rec.v = 1; rec.seq = ++seq; rec.recv = Date.now();
  if (!rec.page) rec.page = { url: '', title: '' };
  fs.appendFileSync(TIMELINE_FILE, JSON.stringify(rec) + '\n');
  count++;
  return rec;
}

// ---------------------------------------------------------------- 决策留痕 / 指纹留痕
const STATS = { runId: RUN_ID, mech: MECH, params: PARAMS, addParams: ADD, decisions: [], simScores: [], summary: null };
const FPS = {};   // seq -> { sig, value }
function writeStats() { try { fs.writeFileSync(STATS_FILE, JSON.stringify(STATS, null, 1)); } catch (e) {} }
function writeFps() { try { fs.writeFileSync(FP_FILE, JSON.stringify(FPS, null, 1)); } catch (e) {} }
function recordDecision(d) {
  d.ts = Date.now();
  STATS.decisions.push(d);
  if (typeof d.sim === 'number') STATS.simScores.push(Math.round(d.sim * 1000) / 1000);
  writeStats();
}

// ---------------------------------------------------------------- 页面状态
const pageState = new Map();
const pageList = new Set();
let CAPTURE_CTX = null;
function newPs() {
  return {
    pending: null, prevSig: null, prevSeq: null, prevValue: null, lastAutoTs: 0, lastUrl: '', lastRouteUrl: '',
    netInflight: 0, closed: false,
    // [19-ADD]
    lastRespCtx: null, submitGraceUntil: 0, lastResultTs: 0, resultTimes: [], watchSeq: 0, watchDone: new Set()
  };
}
function findPageByUrl(url) {
  return [...pageList].find((p) => {
    try {
      if ((p.url() || '') === url) return true;
      return p.frames().some((f) => (f.url() || '') === url);
    } catch (e) { return false; }
  }) || null;
}

// ---------------------------------------------------------------- 触发优先级（06 表 + [19-ADD] after-response）
const PRIORITY = {
  'submit-before': 8, 'dialog-open': 6, 'dialog-close': 6, 'menu-open': 6, 'menu-close': 6,
  'expand-open': 6, 'expand-close': 6, 'tab-switch': 6, 'dropdown-change': 6,
  'edit-enter': 6, 'edit-exit': 6, 'route': 5, 'nav': 4,
  'after-response': 3.5,      // [19-ADD] 新 why 取值：generic（非 important），只争 why 标签优先级
  'after-action': 3, 'dom-change': 2
};
function isImportant(why) { return (PRIORITY[why] || 0) >= 6; }
const REPLACE_PAIR = { 'dialog-close': 'dialog-open', 'menu-close': 'menu-open', 'expand-close': 'expand-open', 'edit-exit': 'edit-enter' };

function scheduleCandidate(page, why, extra, resultCtx) {
  if (finalizing || !page) return;
  if (why === 'route' && extra && extra.type === 'same') return;
  let ps = pageState.get(page);
  if (!ps) { ps = newPs(); pageState.set(page, ps); }
  const important = why === 'route' ? (extra.type === 'path' ? 1 : 0) : (isImportant(why) ? 1 : 0);
  if (ps.pending) {
    const cur = ps.pending;
    if (REPLACE_PAIR[why] && cur.why === REPLACE_PAIR[why]) cur.why = why;
    else if ((PRIORITY[why] || 0) > (PRIORITY[cur.why] || 0)) cur.why = why;
    if (important) cur.important = 1;
    if (extra && extra.type) cur.routeInfo = extra;
    // [19-ADD] 窗口内多条响应合并进同一候选（机制B「一个待观察窗口只拍一张」的落点）
    if (resultCtx) {
      if (!cur.result) cur.result = Object.assign({ mergedResp: 1 }, resultCtx);
      else { cur.result.mergedResp = (cur.result.mergedResp || 1) + 1; cur.result.lastRespSeq = resultCtx.respSeq; }
      if (!resultCtx.conditional) cur.result.conditional = false;
    }
    return;
  }
  const cand = { page, why, important, sinceTs: Date.now(), routeInfo: extra && extra.type ? extra : null };
  if (resultCtx) cand.result = Object.assign({ mergedResp: 1 }, resultCtx);
  ps.pending = cand;
  settleLoop(page, ps, cand).catch(() => { ps.pending = null; });
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function row2StructName(shotName) { return shotName.replace(/\.png$/, '.json'); }

// 稳定判据轮询（06 原样）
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

// ---------------------------------------------------------------- 拍照决策（06 骨架 + [19-ADD] 三层叠加）
async function fireSnapshot(page, ps, cand, stable) {
  if (finalizing || ps.closed) return;
  let url = '', title = '';
  try { url = page.url() || ''; title = await page.title(); } catch (e) { return; }
  if (!url || url.startsWith('about:')) return;

  const important = !!cand.important;
  const why = cand.why;
  const now = Date.now();

  // [19-ADD] 结果态标记：候选自带 result（机制A/B），或落在最近一条白名单响应的结果窗口内（观测口径统一）
  // 08 口径：submit-before / manual-save 是「前置态 / 用户主动态」，不参与反向关联 → 不标结果态
  //（实测教训：api 秒回时 net.response 先于 submit-before 截图落地，不排除会把前置态误标成结果态）
  const PRE_STATE_WHY = why === 'submit-before' || why === 'manual-save';
  let resultCtx = PRE_STATE_WHY ? null : (cand.result || null);
  if (!PRE_STATE_WHY && !resultCtx && ps.lastRespCtx && now - ps.lastRespCtx.ts <= ADD.RESULT_WATCH_MS) {
    resultCtx = Object.assign({ via: 'window', mergedResp: 1 }, ps.lastRespCtx);
  }
  const isResult = !!resultCtx;

  // ---- 第一层：限流（06 冻结规则 + [19-ADD] 免除条件）----
  const isAutoGeneric = why !== 'manual-save' && why !== 'submit-before' && !important;
  let exempt = null;
  if (isAutoGeneric && ps.lastAutoTs && now - ps.lastAutoTs < PARAMS.MIN_INTERVAL_MS) {
    if (MECH.C && ps.submitGraceUntil && now <= ps.submitGraceUntil) exempt = 'submit-grace';
    else if ((MECH.A || MECH.B) && isResult) exempt = 'result-candidate';
    if (!exempt) {
      recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'min-interval', waited: stable.waited, isResult: isResult ? 1 : 0 });
      return;
    }
  }

  // ---- 指纹（结构=06 冻结公式；值=19 新维度，恒观测）----
  let sig = null, items = null;
  try {
    sig = await page.evaluate(pageFingerprintFn);
    items = await page.evaluate(valueItemsFn, ITEM_CAP);
  } catch (e) { return; }
  const value = valueFingerprint(items || []);
  const vSim = ps.prevValue ? valueSimilarity(ps.prevValue, value) : null;
  const vChanged = ps.prevValue ? (ps.prevValue.fp !== value.fp) : null;
  const nChanged = ps.prevValue ? changedItems(ps.prevValue, value) : null;

  // ---- 机制B 条件必拍：待观察窗口结束时"确实没变" → 不拍（误拍防线，B 的核心差异）----
  const structSim = ps.prevSig ? similarity(ps.prevSig, sig) : null;
  if (cand.result && cand.result.conditional && !important) {
    const noStructChange = structSim != null && structSim >= PARAMS.SIM_THRESHOLD;
    const noValueChange = vChanged === false;
    if (noStructChange && noValueChange) {
      recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'no-change', sim: structSim, valueSim: vSim, isResult: 1, respSeq: cand.result.respSeq, waited: stable.waited });
      return;
    }
  }

  // ---- 第二层：去重（06 冻结阈值 + [19-ADD] 旁路条件）----
  let sim = null, bypass = null, prevSeqBak = ps.prevSeq;
  if (!important) {
    sim = structSim == null ? similarity(ps.prevSig, sig) : structSim;
    if (ps.prevSig && sim >= PARAMS.SIM_THRESHOLD) {
      if (MECH.dedup === 'D1' && vChanged) bypass = 'value-fp';
      else if (MECH.dedup === 'D2' && vSim != null && vSim < ADD.VALUE_SIM_TH) bypass = 'value-layer';
      else if (MECH.dedup === 'D3' && isResult) bypass = 'result-window';
      if (!bypass) {
        recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'dup', sim, valueSim: vSim, valueChanged: vChanged ? 1 : 0, threshold: PARAMS.SIM_THRESHOLD, prevSeq: prevSeqBak, waited: stable.waited, isResult: isResult ? 1 : 0 });
        return;
      }
    }
  }

  // ---- 第三层：结果态限流兜底（[19-ADD]，只作用于结果态快照）----
  if (isResult && MECH.guards && !important) {
    if (vChanged === false && sim != null && sim >= PARAMS.SIM_THRESHOLD) {
      recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'same-value', sim, valueSim: vSim, isResult: 1, waited: stable.waited });
      return;
    }
    if (ps.lastResultTs && now - ps.lastResultTs < ADD.RESULT_MIN_GAP_MS) {
      recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'result-merge', gapMs: now - ps.lastResultTs, isResult: 1, waited: stable.waited });
      return;
    }
    ps.resultTimes = ps.resultTimes.filter((t) => now - t <= 60000);
    if (ps.resultTimes.length >= ADD.RESULT_CAP_PER_MIN) {
      recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'result-cap', inWindow: ps.resultTimes.length, isResult: 1, waited: stable.waited });
      return;
    }
  }

  // ---- 落盘 ----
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
  const decision = important ? (why === 'manual-save' ? 'bypass-manual' : 'bypass-important') : (bypass ? 'keep-' + bypass : 'keep');
  const row = {
    kind: 'snap.mark', ts: now, page: { url, title },
    snapshotId: 'snap-' + String(seq + 1).padStart(5, '0'),
    why, important: important ? 1 : 0,
    stable: { waitMs: stable.waited, quietSig: stable.sinceSig, quietAny: stable.sinceAny, longQuiet: stable.sinceLong, netInflight: stable.netInflight, readyState: stable.readyState },
    sim: { score: sim, threshold: PARAMS.SIM_THRESHOLD, decision, prevSeq: prevSeqBak },
    shot: { file: 'raw/blobs/shot/' + shotName, size },
    // [19-ADD] 值指纹维度（恒记录：观测与决策解耦）
    valueFp: { fp: value.fp, n: value.n, sim: vSim, changed: nChanged }
  };
  // [19-ADD] struct 落盘（--struct on 时）：09 M3 身份分组的载体，19 不参与任何拍照决策
  if (WITH_STRUCT) {
    try {
      const st = await captureStruct(page, STRUCT_PARAMS);
      const sName = row2StructName(shotName);
      fs.writeFileSync(path.join(BLOBS_STRUCT, sName), JSON.stringify(st));
      row.struct = { file: 'raw/blobs/struct/' + sName, size: fs.statSync(path.join(BLOBS_STRUCT, sName)).size, format: 'struct-v0.1' };
    } catch (e) { log('  [warn] struct 失败: ' + String((e && e.message) || e).slice(0, 120)); }
  }
  if (cand.routeInfo) row.routeInfo = cand.routeInfo;
  if (lastActionSeq != null) row.byActionSeq = lastActionSeq;
  if (isResult) {
    // [19-ADD] 结果态锚点：把「这是某响应之后的页面态」写成可核对的观察事实（不作因果断言，08 口径）
    row.result = {
      respSeq: resultCtx.respSeq || null, rid: resultCtx.rid || null,
      deltaMs: resultCtx.ts ? now - resultCtx.ts : null,
      via: resultCtx.via || (cand.result ? (cand.result.conditional ? 'watch' : 'forced') : 'window'),
      mergedResp: resultCtx.mergedResp || 1,
      urlPath: (() => { try { return new URL(resultCtx.url || '').pathname; } catch (e) { return null; } })(),
      bySubmitSeq: lastSubmitSeq, minIntervalExempt: exempt || null
    };
  }
  if (exempt) row.exempt = exempt;
  envelope(row);
  FPS[row.seq] = { sig, value: { fp: value.fp, n: value.n, items: value.items } };
  writeFps();

  if (why !== 'manual-save') ps.lastAutoTs = now;
  ps.prevSig = sig; ps.prevSeq = row.seq; ps.prevValue = value;
  if (isResult) { ps.lastResultTs = now; ps.resultTimes.push(now); }
  recordDecision({
    page: url, why, important, decision: important ? 'keep-important' : (bypass ? 'keep-' + bypass : 'keep'),
    sim, valueSim: vSim, valueChanged: vChanged ? 1 : 0, seq: row.seq, waited: stable.waited,
    isResult: isResult ? 1 : 0, exempt: exempt || null
  });
  log('  #' + String(row.seq).padStart(4) + ' snap.mark why=' + why + (important ? ' [重要]' : '') +
    ' sim=' + (sim == null ? '-' : sim.toFixed(3)) + ' vSim=' + (vSim == null ? '-' : vSim.toFixed(3)) +
    (isResult ? ' [结果态' + (exempt ? '/免限流:' + exempt : '') + ']' : '') + ' wait=' + stable.waited + 'ms');
}

async function fireNow(page, why, extra) {
  let ps = pageState.get(page);
  if (!ps) { ps = newPs(); pageState.set(page, ps); }
  await fireSnapshot(page, ps, { why, important: 1, routeInfo: extra || null }, { waited: 0, sinceSig: 0, sinceAny: 0, sinceLong: 0, netInflight: ps.netInflight, readyState: 'immediate' });
}

// ---------------------------------------------------------------- collector（06 原样，供 file:// 回退与探针）
function startCollector() {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Private-Network': 'true' });
      res.end(); return;
    }
    if (req.method === 'POST' && req.url === '/ac') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
      req.on('end', () => {
        res.writeHead(204); res.end();
        try { const arr = JSON.parse(body); if (Array.isArray(arr)) arr.forEach((e) => handleRecord(e)); } catch (err) {}
      });
      return;
    }
    res.writeHead(200); res.end('ok');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function handleRecord(rec) {
  if (!rec || !rec.kind) return;
  if (rec.kind === 'transport.probe') return;
  if (rec.kind === 'snap.mark' && rec.why === 'manual-save') {
    const page = findPageByUrl(rec.page && rec.page.url) || [...pageList][0];
    if (page) {
      const shotName = 'snap-' + String(seq + 1).padStart(5, '0') + '.png';
      let size = 0;
      try { await page.screenshot({ path: path.join(BLOBS_SHOT, shotName), fullPage: false }); size = fs.statSync(path.join(BLOBS_SHOT, shotName)).size; } catch (e) {}
      rec.snapshotId = 'snap-' + String(seq + 1).padStart(5, '0');
      if (size) rec.shot = { file: 'raw/blobs/shot/' + shotName, size };
      rec.important = 1;
      rec.sim = { score: null, threshold: PARAMS.SIM_THRESHOLD, decision: 'bypass-manual', prevSeq: null };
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
  if (['click', 'input', 'change', 'key', 'paste', 'focus', 'contextmenu', 'submit'].includes(rec.kind)) lastActionSeq = enved.seq;
  const page = findPageByUrl(rec.page && rec.page.url);
  if (!page) return;
  if (rec.kind === 'submit') {
    lastSubmitSeq = enved.seq;
    const ps = pageState.get(page) || newPs();
    await fireNow(page, 'submit-before', null);
    // [19-ADD] 机制C：submit-before 之后开宽限窗口（不改 MIN_INTERVAL_MS 值，只加免除条件）
    ps.submitGraceUntil = Date.now() + ADD.SUBMIT_GRACE_MS;
    scheduleCandidate(page, 'after-action', null);
    return;
  }
  if (rec.kind === 'change' && rec.target && rec.target.tag === 'select') { scheduleCandidate(page, 'dropdown-change', null); return; }
  if (rec.kind === 'route') {
    const ps = pageState.get(page) || newPs();
    const toUrl = rec.tgt && rec.tgt.url || '';
    const type = classifyRoute(ps.lastRouteUrl || ps.lastUrl, toUrl);
    scheduleCandidate(page, 'route', { type, from: ps.lastRouteUrl || ps.lastUrl, to: toUrl });
    ps.lastRouteUrl = toUrl || ps.lastRouteUrl;
    return;
  }
  if (['click', 'change', 'key'].includes(rec.kind)) scheduleCandidate(page, 'after-action', null);
}

// ---------------------------------------------------------------- [19-ADD] 网络 tap（挂接口径复制自 08 原型）
let COLLECTOR_URL = '';
let netRid = 0;
const NET_COUNT = { request: 0, response: 0, whitelisted: 0 };
function wireNetTap(page, ps) {
  const pageUrl = () => { try { return page.url() || ''; } catch (e) { return ''; } };
  page.on('request', (req) => {
    const url = req.url() || '';
    if (url.startsWith(COLLECTOR_URL) || finalizing) return;
    ps.netInflight++;
    req._rid19 = ++netRid;
    NET_COUNT.request++;
    envelope({ kind: 'net.request', ts: Date.now(), page: { url: pageUrl() }, rid: req._rid19, url, method: req.method(), resourceType: req.resourceType(), byActionSeq: lastActionSeq });
  });
  page.on('requestfinished', async (req) => {
    const url = req.url() || '';
    if (url.startsWith(COLLECTOR_URL) || finalizing) return;
    ps.netInflight = Math.max(0, ps.netInflight - 1);
    let status = null;
    try { const r = await req.response(); if (r) status = r.status(); } catch (e) {}
    NET_COUNT.response++;
    const row = envelope({ kind: 'net.response', ts: Date.now(), page: { url: pageUrl() }, for: req._rid19 || null, url, method: req.method(), resourceType: req.resourceType(), status, byActionSeq: lastActionSeq });
    // ---- 结果态触发挂接点（19 的核心）----
    if (!ADD.RESP_WHITELIST.includes(req.resourceType())) return;
    NET_COUNT.whitelisted++;
    const ctx = { respSeq: row.seq, rid: req._rid19, url, ts: row.ts };
    ps.lastRespCtx = ctx;                                  // 结果窗口锚点（观测口径，D3/guards/标注均用它）
    if (MECH.A) scheduleCandidate(page, 'after-response', null, Object.assign({ via: 'forced', conditional: false }, ctx));
    else if (MECH.B) scheduleCandidate(page, 'after-response', null, Object.assign({ via: 'watch', conditional: true }, ctx));
  });
  page.on('requestfailed', (req) => {
    const url = req.url() || '';
    if (url.startsWith(COLLECTOR_URL) || finalizing) return;
    ps.netInflight = Math.max(0, ps.netInflight - 1);
  });
}

// ---------------------------------------------------------------- finalize
async function finalize(reason) {
  if (finalizing) return;
  finalizing = true;
  log('\n[finalize] reason=' + reason);
  const kept = STATS.decisions.filter((d) => d.decision.startsWith('keep')).length;
  const skipped = STATS.decisions.filter((d) => d.decision === 'skip').length;
  const bySkip = {}, byWhy = {}, byDecision = {};
  STATS.decisions.forEach((d) => {
    byWhy[d.why] = (byWhy[d.why] || 0) + 1;
    byDecision[d.decision] = (byDecision[d.decision] || 0) + 1;
    if (d.decision === 'skip') bySkip[d.skipReason] = (bySkip[d.skipReason] || 0) + 1;
  });
  STATS.summary = { totalDecisions: STATS.decisions.length, kept, skipped, bySkipReason: bySkip, byWhy, byDecision, net: NET_COUNT };
  writeStats(); writeFps();
  envelope({ kind: 'meta.seal', ts: Date.now(), page: { url: '' }, reason, count });
  try { if (CAPTURE_CTX) await CAPTURE_CTX.close(); } catch (e) {}
  try { if (server) server.close(); } catch (e) {}
  try { if (FIX_SERVER) FIX_SERVER.close(); } catch (e) {}
  try { logStream.end(); } catch (e) {}
  if (stopResolve) stopResolve();
}
function requestFinalize(reason) { finalize(reason); }

// ---------------------------------------------------------------- 页面接线（06 原样 + net tap）
let server = null;
function wirePage(page) {
  pageList.add(page);
  const ps = newPs();
  pageState.set(page, ps);
  ps.lastUrl = page.url() || '';
  if (!finalizing) envelope({ kind: 'page-open', ts: Date.now(), page: { url: ps.lastUrl || '(new)', title: '' } });
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame() || finalizing) return;
    const url = frame.url() || '';
    envelope({ kind: 'nav', ts: Date.now(), page: { url, title: '' } });
    scheduleCandidate(page, 'nav', null);
    ps.lastUrl = url;
    // [19-ADD] 跨文档导航 = 新页面态，结果窗口与宽限期归零（防跨页误标）
    ps.lastRespCtx = null; ps.submitGraceUntil = 0;
  });
  page.on('domcontentloaded', () => { try { ps.lastRouteUrl = page.url() || ''; } catch (e) {} });
  page.on('close', () => {
    ps.closed = true; pageList.delete(page);
    if (finalizing) return;
    envelope({ kind: 'page-close', ts: Date.now(), page: { url: '(closed)' } });
  });
  wireNetTap(page, ps);
}

// ---------------------------------------------------------------- 场景驱动
let FIX_SERVER = null, FIX_BASE = '';
const SCEN = [];   // 场景窗口与期望值（断言基准）
async function probeValue(page) {
  try { return valueFingerprint(await page.evaluate(valueItemsFn, ITEM_CAP)); } catch (e) { return valueFingerprint([]); }
}
function scenMark(name, phase, extra) {
  envelope(Object.assign({ kind: 'meta.scenario', ts: Date.now(), page: { url: FIX_BASE }, scenario: name, phase }, extra || {}));
}

async function scenarioFixtures(page) {
  const cases = [
    { name: 'S1-F4-提交后1.2s刷新', url: '/f4?d=1200', wait: 6000, act: async () => { await page.fill('#q', 'DEMO_关键词'); await page.click('#f button[type=submit]'); } },
    { name: 'S1b-F4-提交后0.4s快返回', url: '/f4?d=400', wait: 6000, act: async () => { await page.fill('#q', 'DEMO_关键词B'); await page.click('#f button[type=submit]'); } },
    { name: 'S2-查询列表替换', url: '/query', wait: 5000, act: async () => { await page.fill('#q', 'DEMO_查询'); await page.click('#btn-query'); } },
    { name: 'S3-数值型刷新(F5难例)', url: '/numeric', wait: 5000, act: async () => { await page.click('#btn-num'); } },
    { name: 'S4-无变化重复提交(反例)', url: '/noop', wait: 4000, act: async () => { for (let i = 0; i < 3; i++) { await page.click('#f button[type=submit]'); await page.waitForTimeout(2500); } } }
  ];
  for (const c of cases) {
    await page.goto(FIX_BASE + c.url);
    await page.waitForTimeout(3500);           // 让 nav 快照落地、min-interval 自然过期
    const pre = await probeValue(page);
    scenMark(c.name, 'action-start', { preFp: pre.fp });
    const t0 = Date.now();
    await c.act();
    await page.waitForTimeout(c.wait);
    const post = await probeValue(page);
    scenMark(c.name, 'action-end', { postFp: post.fp });
    SCEN.push({ name: c.name, url: c.url, t0, t1: Date.now(), preFp: pre.fp, postFp: post.fp, changed: pre.fp !== post.fp });
    log('[场景] ' + c.name + ' 值指纹 ' + pre.fp + ' → ' + post.fp + (pre.fp !== post.fp ? '（页面确有变化）' : '（页面无变化）'));
  }
}

// [19-ADD] D1/D2 分水岭难例：大表只变 1 项。J1 = 无意义抖动，J2 = 业务值变化。
// 两者对值指纹的影响完全同形（1/184 项，vSim≈0.995），业务含义相反 → 实测值指纹能否区分二者。
async function scenarioJitter(page) {
  await page.goto(FIX_BASE + '/jitter');
  await page.waitForTimeout(3500);
  const cases = [
    { name: 'J1-大表只变1项(无意义抖动)', sel: '#btn-jit' },
    { name: 'J2-大表只变1项(业务值变化)', sel: '#btn-biz' }
  ];
  for (const c of cases) {
    const pre = await probeValue(page);
    scenMark(c.name, 'action-start', { preFp: pre.fp, items: pre.n });
    const t0 = Date.now();
    await page.click(c.sel);
    await page.waitForTimeout(5000);
    const post = await probeValue(page);
    scenMark(c.name, 'action-end', { postFp: post.fp });
    SCEN.push({ name: c.name, url: '/jitter', t0, t1: Date.now(), preFp: pre.fp, postFp: post.fp, changed: pre.fp !== post.fp });
    log('[场景] ' + c.name + ' 值项数=' + pre.n + ' 指纹 ' + pre.fp + ' → ' + post.fp);
  }
}

async function scenarioTarget3(page) {
  await page.goto(FIX_BASE + '/target');
  await page.waitForTimeout(3500);
  const regions = ['A', 'B', 'C'];
  for (let i = 0; i < regions.length; i++) {
    const pre = await probeValue(page);
    scenMark('T' + (i + 1) + '-查询' + regions[i], 'action-start', { preFp: pre.fp });
    const t0 = Date.now();
    await page.selectOption('#region', regions[i]).catch(() => {});
    await page.fill('#q', 'DEMO_查询' + regions[i]);
    await page.click('#f button[type=submit]');
    await page.waitForTimeout(5500);
    const post = await probeValue(page);
    scenMark('T' + (i + 1) + '-查询' + regions[i], 'action-end', { postFp: post.fp });
    SCEN.push({ name: 'T' + (i + 1) + '-查询' + regions[i], url: '/target', t0, t1: Date.now(), preFp: pre.fp, postFp: post.fp, changed: pre.fp !== post.fp });
    log('[靶场查询 ' + (i + 1) + '] 值指纹 ' + pre.fp + ' → ' + post.fp);
  }
}

async function scenarioStorm(page) {
  await page.goto(FIX_BASE + '/dashboard');
  const pre = await probeValue(page);
  const t0 = Date.now();
  scenMark('STORM-每秒看板60s', 'action-start', { preFp: pre.fp });
  await page.waitForTimeout(60000);
  const post = await probeValue(page);
  scenMark('STORM-每秒看板60s', 'action-end', { postFp: post.fp });
  SCEN.push({ name: 'STORM-每秒看板60s', url: '/dashboard', t0, t1: Date.now(), preFp: pre.fp, postFp: post.fp, changed: pre.fp !== post.fp, storm: true });
}

async function scenarioPublic(page) {
  const url = PUBLIC_URL;
  const rec = { name: 'PUB-公开站', url, t0: Date.now(), reachable: false };
  try {
    await page.goto(url, { timeout: 20000, waitUntil: 'domcontentloaded' });
    rec.reachable = true;
    await page.waitForTimeout(3000);
    // 尽量做「查询 → 结果变化」：优先找搜索框
    const pre = await probeValue(page);
    rec.preFp = pre.fp;
    rec.t0 = Date.now();
    scenMark('PUB-公开站', 'action-start', { preFp: pre.fp, url });
    const box = await page.$('input[type=search], input[name*=q], input[type=text]');
    rec.hasBox = !!box;
    if (box) { await box.click(); await box.type('DEMO'); await page.waitForTimeout(2500); await page.keyboard.press('Enter'); }
    await page.waitForTimeout(8000);
    const post = await probeValue(page);
    rec.postFp = post.fp; rec.changed = pre.fp !== post.fp;
    rec.t1 = Date.now();
    scenMark('PUB-公开站', 'action-end', { postFp: post.fp });
  } catch (e) { rec.error = String((e && e.message) || e).slice(0, 300); rec.t1 = Date.now(); }
  SCEN.push(rec);
  log('[公开站] ' + url + ' 可达=' + rec.reachable + (rec.error ? ' err=' + rec.error : ''));
}

// ---------------------------------------------------------------- 断言与 summary
function buildSummary() {
  const lines = fs.readFileSync(TIMELINE_FILE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const snaps = lines.filter((r) => r.kind === 'snap.mark');
  const dec = STATS.decisions;
  const perScenario = SCEN.map((s) => {
    const inWin = snaps.filter((r) => r.ts >= s.t0 && r.ts <= s.t1 + 1500);
    const decWin = dec.filter((d) => d.ts >= s.t0 && d.ts <= s.t1 + 1500);
    const covered = s.changed ? inWin.some((r) => r.valueFp && r.valueFp.fp === s.postFp) : null;
    const misfire = inWin.filter((r) => !r.important && r.valueFp && r.valueFp.fp === s.preFp).length;
    const skipBy = {};
    decWin.filter((d) => d.decision === 'skip').forEach((d) => { skipBy[d.skipReason] = (skipBy[d.skipReason] || 0) + 1; });
    return {
      name: s.name, url: s.url, changed: !!s.changed, reachable: s.reachable,
      keptTotal: inWin.length,
      keptGeneric: inWin.filter((r) => !r.important).length,
      keptImportant: inWin.filter((r) => r.important).length,
      resultSnaps: inWin.filter((r) => r.result).length,
      resultCovered: covered, misfire, skipBy,
      whys: inWin.reduce((m, r) => { m[r.why] = (m[r.why] || 0) + 1; return m; }, {}),
      snapSeqs: inWin.map((r) => r.seq),
      durationMs: s.t1 - s.t0
    };
  });
  const summary = {
    runId: RUN_ID, label: MECH.label, mech: { trigger: MECH.trigger, dedup: MECH.dedup, guards: MECH.guards },
    scenario: SCENARIO, params: PARAMS, addParams: ADD,
    totals: {
      timelineLines: lines.length, snapMarks: snaps.length,
      decisions: dec.length, kept: dec.filter((d) => d.decision.startsWith('keep')).length,
      skipped: dec.filter((d) => d.decision === 'skip').length,
      bySkipReason: STATS.summary ? STATS.summary.bySkipReason : {},
      byWhy: STATS.summary ? STATS.summary.byWhy : {}, net: NET_COUNT
    },
    perScenario, runRoot: RUN_ROOT
  };
  fs.writeFileSync(SUMMARY_FILE, JSON.stringify(summary, null, 1));
  log('\n[[SUMMARY]]' + JSON.stringify(summary));
  return summary;
}

// ---------------------------------------------------------------- main
async function run() {
  server = await startCollector();
  COLLECTOR_URL = 'http://127.0.0.1:' + server.address().port + '/ac';
  const fx = await startFixtureServer();
  FIX_SERVER = fx.server; FIX_BASE = fx.base;

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'msedge', headless: true, viewport: { width: 1280, height: 800 }
  });
  CAPTURE_CTX = context;
  await context.exposeBinding('__acSend', (source, payload) => {
    try { (Array.isArray(payload) ? payload : [payload]).forEach((r) => handleRecord(r)); } catch (e) {}
    return null;
  });
  await context.addInitScript(buildGlue(COLLECTOR_URL));
  await context.addInitScript(buildFloatUi(COLLECTOR_URL));
  await context.addInitScript(buildSnapGlue(COLLECTOR_URL));
  context.on('page', wirePage);
  context.pages().forEach(wirePage);

  envelope({
    kind: 'meta.session', ts: Date.now(), page: { url: FIX_BASE }, runId: RUN_ID,
    tool: { capture: 'v0.1-prototype-19' }, snapParams: PARAMS, addParams: ADD, mech: MECH, scenario: SCENARIO,
    fixtureBase: FIX_BASE
  });
  log('=============================================================');
  log('工单19 原型 · 结果态快照保护实验  label=' + MECH.label);
  log('  机制: trigger=' + MECH.trigger + ' dedup=' + MECH.dedup + ' guards=' + (MECH.guards ? 'on' : 'off'));
  log('  场景: ' + SCENARIO + '   靶场: ' + FIX_BASE);
  log('  产物: ' + RUN_ROOT);
  log('=============================================================');

  const page = context.pages()[0] || (await context.newPage());
  if (SCENARIO === 'fixtures') await scenarioFixtures(page);
  else if (SCENARIO === 'storm') await scenarioStorm(page);
  else if (SCENARIO === 'target3') await scenarioTarget3(page);
  else if (SCENARIO === 'jitter') await scenarioJitter(page);
  else if (SCENARIO === 'public') await scenarioPublic(page);
  else throw new Error('未知场景: ' + SCENARIO);

  await page.waitForTimeout(1500);
  await finalize('scenario-done');
  buildSummary();
  setTimeout(() => process.exit(0), 200);
}

if (require.main === module) {
  run().catch((err) => { console.error('\n[19 原型出错]', err); try { fs.writeFileSync(path.join(RUN_ROOT, 'ERROR.txt'), String(err && err.stack || err)); } catch (e) {} process.exit(1); });
}
