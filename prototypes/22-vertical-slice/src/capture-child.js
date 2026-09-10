/**
 * capture-child.js — 工单22 Vertical Slice 采集子进程（多通道完整档案）
 *
 * 定位：以 21 的 capture-child.js 为骨架，以 19 的 start-capture.js 为「快照调度 + 结果态保护 + 网络 tap」
 * 的完整实现参考，把 01/02/03/06/07/13/15/16/19 各原型已暴露的可复用函数逐步 require 进来，
 * 让一次操作产生**多通道完整档案**：
 *   动作(01 buildGlue) + 网络(02 net.*，capture-time 抑制) + 视频(03 screencast) +
 *   快照(06 四触发 + snap.mark) + 结构(07 struct-v0.1) + 下载(15 download.record) +
 *   console/storage(16 console.entry / storage.snapshot / storage.cookies) + 结果态(19 after-response + 值指纹)。
 *
 * 复用纪律（硬纪律，不改 01–21 任何原型文件）：
 *   - playwright require 07 的 node_modules（环境既定，channel:'msedge'）。
 *   - buildGlue=01；buildFloatUi=05；buildSnapGlue=06；captureStruct=07；
 *     suppress* / fingerprint / shapeOf=13；pageFingerprintFn/similarity/classifyRoute=19 struct-fingerprint；
 *     valueItemsFn/valueFingerprint/valueSimilarity/changedItems=19 value-fingerprint；
 *     storageForm=16 capture-lib；redactFilename=15 redact-filename。
 *   - 快照调度 / 稳定判据 / 结果态三层机制 / 网络 tap 的核心逻辑**逐段改写自 19 start-capture.js**（其未 export），
 *     本文件作为 22 侧薄封装（注明「抽自 19」），不改 19 原文件。
 *   - kind 口径：沿用 19/21/14/09 原型互通用的**裸 kind**（click/input/submit/route/nav/page-open/…），
 *     net.*、snap.*、meta.*、video.*、download.record、console.entry、storage.* 已前缀。
 *     schema 附录 D2 的「裸 kind → action.* 前缀化」属 V1 实现期统一项（回指 04 D2 + 09/14 kind 消费方），
 *     本切片为复用 09/14 管线不改其消费逻辑，暂不前缀化，登记为 Known Limitation。
 *
 * 用法：node src/capture-child.js [--url <url>] [--stop float|close|manual] [--demo-actions] [--headless]
 *   --demo-actions：Automated GUI rehearsal（Playwright CDP 驱动十步操作脚本，非真人、非 Cua）。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

// ---------------------------------------------------------------- 依赖（只读引用既有原型）
const PROTOS = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes';
const { chromium } = require(path.join(PROTOS, '07-dom-semantic-format', 'node_modules', 'playwright'));
const { buildGlue } = require(path.join(PROTOS, '01-action-capture', 'capture.js'));
const { buildFloatUi } = require(path.join(PROTOS, '05-launch-stop-interactions', 'src', 'float-ui-injection.js'));
const { buildSnapGlue } = require(path.join(PROTOS, '06-snapshot-triggering', 'src', 'snap-glue-injection.js'));
const { captureStruct, STRUCT_PARAMS } = require(path.join(PROTOS, '07-dom-semantic-format', 'src', 'struct-walker.js'));
const SUP13 = require(path.join(PROTOS, '13-capture-time-suppression', 'rules-capture-time.js'));
const { pageFingerprintFn, similarity, classifyRoute } = require(path.join(PROTOS, '19-result-snapshot-protection', 'src', 'struct-fingerprint.js'));
const { valueItemsFn, valueFingerprint, valueSimilarity, changedItems, ITEM_CAP } = require(path.join(PROTOS, '19-result-snapshot-protection', 'src', 'value-fingerprint.js'));
const { storageForm } = require(path.join(PROTOS, '16-console-storage-signals', 'lib', 'capture-lib.js'));
const { redactFilename } = require(path.join(PROTOS, '15-download-artifact-capture', 'redact-filename.js'));
const { createManifest, updateManifest } = require('./manifest.js');

// ---------------------------------------------------------------- CLI
const argv = process.argv.slice(2);
function argVal(name, def) { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : def; }
const hasFlag = (n) => argv.includes(n);
const START_URL = argVal('--url', null);
const STOP_MODE = argVal('--stop', 'manual');   // float | close | manual
const DEMO_ACTIONS = hasFlag('--demo-actions');
const DEMO_PUBLIC = hasFlag('--demo-public');   // 【辅靶场】公开站驱动（saucedemo：表格+菜单+弹窗+多页面）
const HEADLESS = hasFlag('--headless');

// ---------------------------------------------------------------- 输出目录（04 布局）
function hex4() { return Math.random().toString(16).slice(2, 6); }
const TS = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const RUN_ID = 'run-' + TS + '-' + hex4();
const ROOT_OUT = 'D:/development/网页采集/out';
const RUN_ROOT = path.join(ROOT_OUT, RUN_ID);
const RAW_DIR = path.join(RUN_ROOT, 'raw');
const BLOBS_SHOT = path.join(RAW_DIR, 'blobs', 'shot');
const BLOBS_STRUCT = path.join(RAW_DIR, 'blobs', 'struct');
const BLOBS_BODY = path.join(RAW_DIR, 'blobs', 'body');
const BLOBS_VIDEO = path.join(RAW_DIR, 'blobs', 'video');
const LOGS_DIR = path.join(RAW_DIR, 'logs');
const META_DIR = path.join(RAW_DIR, 'meta');
const TIMELINE_FILE = path.join(RAW_DIR, 'timeline.ndjson');
const LOG_FILE = path.join(LOGS_DIR, 'console.log');
const STATS_FILE = path.join(META_DIR, 'snapshots.json');
const CLOCK_FILE = path.join(META_DIR, 'clock.json');
[RAW_DIR, BLOBS_SHOT, BLOBS_STRUCT, BLOBS_BODY, BLOBS_VIDEO, LOGS_DIR, META_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

// 【22 改】profile 用 22 自己目录
// 【22 改】profile 用 22 自己目录；【D4/D7 加固】正式 run 用**全新 profile**——
// 复用的 Edge profile 会残留 downloads-hub 内部页/下载设置，实测导致下载后 context 被外部关闭
// （run 4b83 复用了上一轮 profile 即于导出后异常收尾）。每次清空保证 headful run 可重复。
const PROFILE_DIR = path.join(__dirname, '..', 'profile');
try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE_DIR, { recursive: true });

createManifest(RUN_ROOT, {
  startedAt: Date.now(),
  targetUrl: START_URL || '',
  outRoot: ROOT_OUT,
  tool: { capture: 'v0.1-prototype-22-vertical-slice', organize: '09-organize-pipeline', evidence: '14-evidence-bundle' },
  capture: { status: 'running', stopMode: STOP_MODE, demoActions: DEMO_ACTIONS, headless: HEADLESS },
});

// ---------------------------------------------------------------- 日志双写
const logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
logStream.on('error', () => {});   // 【D5 加固】流关闭后写入不再抛出未处理 error
function log(...args) {
  const line = args.join(' ');
  console.log(line);
  try { if (logStream.writable && !logStream.destroyed) logStream.write(line + '\n'); } catch (e) {}
}

// ---------------------------------------------------------------- 参数（20 校准后 + 19 additive）
const PARAMS = {
  QUIET_SIG_MS: 800, QUIET_ANY_MS: 300, MAX_WAIT_MS: 8000,     // MAX_WAIT 按 20 定案修订为 8000
  NET_WAIT_CAP_MS: 2000, MIN_INTERVAL_MS: 2000, SIM_THRESHOLD: 0.92, POLL_MS: 300,
};
const ADD = {
  RESULT_WATCH_MS: 3000, SUBMIT_GRACE_MS: 5000, VALUE_SIM_TH: 0.98,
  RESULT_MIN_GAP_MS: 1000, RESULT_CAP_PER_MIN: 15, RESP_WHITELIST: ['xhr', 'fetch'],
};
// 机制：trigger=BC（after-response 条件必拍 + submit-grace），dedup=D1（值指纹旁路），guards=on（兜底三件套）
const MECH = { trigger: 'BC', dedup: 'D1', guards: true };

// ---------------------------------------------------------------- 时间线 writer（单 writer 全序 seq）
// 【D1 修复】envelope 只负责「提交已完整构造好的行」——所有字段必须在调用前拼好。
//            早期版本允许调用方先 envelope(row) 再 row.x = ...，一旦 stringify 已写盘，后续赋值静默丢失
//            （run 7e61 的 net.response 因此全部没有 timing）。
// 【D3 修复】seal 之后 sealed=true，envelope 直接丢弃（不再写盘），保证「meta.seal = 时间线末行」契约。
let seq = 0, count = 0, finalizing = false, sealed = false, stopResolve = null;
let lastActionSeq = null, lastSubmitSeq = null;
const pendingDownloads = new Set();
function envelope(rec) {
  if (sealed || !rec) return null;                 // D3：seal 之后一律不落盘
  rec.v = 1;
  rec.seq = ++seq;
  rec.recv = Date.now();
  if (!rec.page) rec.page = { url: '', title: '' };
  fs.appendFileSync(TIMELINE_FILE, JSON.stringify(rec) + '\n');
  count++;
  return rec;
}

// ---------------------------------------------------------------- 决策/指纹留痕
const STATS = { runId: RUN_ID, mech: MECH, params: PARAMS, addParams: ADD, decisions: [], simScores: [], summary: null };
const FPS = {};
function writeStats() { try { fs.writeFileSync(STATS_FILE, JSON.stringify(STATS, null, 1)); } catch (e) {} }
function writeFps() { try { fs.writeFileSync(path.join(META_DIR, 'fingerprints.json'), JSON.stringify(FPS, null, 1)); } catch (e) {} }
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
    lastRespCtx: null, submitGraceUntil: 0, lastResultTs: 0, resultTimes: [], watchSeq: 0, watchDone: new Set(),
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

// ---------------------------------------------------------------- 触发优先级（06 表 + 19 after-response）
const PRIORITY = {
  'submit-before': 8, 'dialog-open': 6, 'dialog-close': 6, 'menu-open': 6, 'menu-close': 6,
  'expand-open': 6, 'expand-close': 6, 'tab-switch': 6, 'dropdown-change': 6,
  'edit-enter': 6, 'edit-exit': 6, 'route': 5, 'nav': 4,
  'after-response': 3.5, 'after-action': 3, 'dom-change': 2,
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

// 【A1 修复】07 struct-v0.1 会把 input/textarea 的 value 原样序列化——13 capture-time 的三个拦截点
// （request headers/url/postData、response 头、body 落盘前）不覆盖 struct 介质，实测密码明文因此进 raw。
// 这里在 struct 写盘前对 value 走 13 规则：密码类控件走 <password> 占位符，其余走 applyValueRules
// （JWT/Bearer/key=value 形态）。普通业务字段（订单号/人名/金额）不在规则范围，保持原值（A11 反证）。
function sanitizeStructValues(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(sanitizeStructValues); return; }
  if (typeof node.value === 'string' && node.value.length) {
    const key = String(node.path || '') + ' ' + String(node.name || '') + ' ' + String(node.role || '');
    if (/password|passwd|pwd|密码/i.test(key)) node.value = '<password>';
    else node.value = SUP13.applyValueRules(node.value, { medium: 'struct' });
  }
  for (const k of Object.keys(node)) {
    if (k === 'value') continue;
    const v = node[k];
    if (v && typeof v === 'object') sanitizeStructValues(v);
  }
  return node;
}

// 稳定判据轮询（抽自 19）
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

// ---------------------------------------------------------------- 拍照决策（06 骨架 + 19 三层叠加 + 22 恒落 struct/storage）
async function fireSnapshot(page, ps, cand, stable) {
  if (finalizing || ps.closed) return;
  let url = '', title = '';
  try { url = page.url() || ''; title = await page.title(); } catch (e) { return; }
  if (!url || url.startsWith('about:')) return;

  const important = !!cand.important;
  const why = cand.why;
  const now = Date.now();

  const PRE_STATE_WHY = why === 'submit-before' || why === 'manual-save';
  let resultCtx = PRE_STATE_WHY ? null : (cand.result || null);
  if (!PRE_STATE_WHY && !resultCtx && ps.lastRespCtx && now - ps.lastRespCtx.ts <= ADD.RESULT_WATCH_MS) {
    resultCtx = Object.assign({ via: 'window', mergedResp: 1 }, ps.lastRespCtx);
  }
  const isResult = !!resultCtx;

  // 第一层：限流
  const isAutoGeneric = why !== 'manual-save' && why !== 'submit-before' && !important;
  let exempt = null;
  if (isAutoGeneric && ps.lastAutoTs && now - ps.lastAutoTs < PARAMS.MIN_INTERVAL_MS) {
    if (MECH.trigger.includes('C') && ps.submitGraceUntil && now <= ps.submitGraceUntil) exempt = 'submit-grace';
    else if ((MECH.trigger.includes('A') || MECH.trigger.includes('B')) && isResult) exempt = 'result-candidate';
    if (!exempt) {
      recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'min-interval', waited: stable.waited, isResult: isResult ? 1 : 0 });
      return;
    }
  }

  // 指纹（结构 + 值）
  let sig = null, items = null;
  try {
    sig = await page.evaluate(pageFingerprintFn);
    items = await page.evaluate(valueItemsFn, ITEM_CAP);
  } catch (e) { return; }
  const value = valueFingerprint(items || []);
  const vSim = ps.prevValue ? valueSimilarity(ps.prevValue, value) : null;
  const vChanged = ps.prevValue ? (ps.prevValue.fp !== value.fp) : null;
  const nChanged = ps.prevValue ? changedItems(ps.prevValue, value) : null;

  // 机制 B 条件必拍：待观察窗口结束「确实没变」→ 不拍
  const structSim = ps.prevSig ? similarity(ps.prevSig, sig) : null;
  if (cand.result && cand.result.conditional && !important) {
    const noStructChange = structSim != null && structSim >= PARAMS.SIM_THRESHOLD;
    const noValueChange = vChanged === false;
    if (noStructChange && noValueChange) {
      recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'no-change', sim: structSim, valueSim: vSim, isResult: 1, respSeq: cand.result.respSeq, waited: stable.waited });
      return;
    }
  }

  // 第二层：去重（06 阈值 + 19 D1 值指纹旁路）
  let sim = null, bypass = null, prevSeqBak = ps.prevSeq;
  if (!important) {
    sim = structSim == null ? similarity(ps.prevSig, sig) : structSim;
    if (ps.prevSig && sim >= PARAMS.SIM_THRESHOLD) {
      if (MECH.dedup === 'D1' && vChanged) bypass = 'value-fp';
      if (!bypass) {
        recordDecision({ page: url, why, important, decision: 'skip', skipReason: 'dup', sim, valueSim: vSim, valueChanged: vChanged ? 1 : 0, threshold: PARAMS.SIM_THRESHOLD, prevSeq: prevSeqBak, waited: stable.waited, isResult: isResult ? 1 : 0 });
        return;
      }
    }
  }

  // 第三层：结果态限流兜底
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

  // 落盘：截图 + 结构 + 注册行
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
    valueFp: { fp: value.fp, n: value.n, sim: vSim, changed: nChanged },
  };
  // 【22 加】结构树恒落盘（07 struct-v0.1，供 09 身份分组 / A4 ref 可达 / A11 业务字段）
  try {
    const st = await captureStruct(page, STRUCT_PARAMS);
    sanitizeStructValues(st);   // 【A1】struct 写盘前走 13 规则（密码占位符 + 高置信形态）
    const sName = row2StructName(shotName);
    fs.writeFileSync(path.join(BLOBS_STRUCT, sName), JSON.stringify(st));
    row.struct = { file: 'raw/blobs/struct/' + sName, size: fs.statSync(path.join(BLOBS_STRUCT, sName)).size, format: 'struct-v0.1' };
  } catch (e) { log('  [warn] struct 失败: ' + String((e && e.message) || e).slice(0, 120)); }
  if (cand.routeInfo) row.routeInfo = cand.routeInfo;
  if (lastActionSeq != null) row.byActionSeq = lastActionSeq;
  if (isResult) {
    row.result = {
      respSeq: resultCtx.respSeq || null, rid: resultCtx.rid || null,
      deltaMs: resultCtx.ts ? now - resultCtx.ts : null,
      via: resultCtx.via || (cand.result ? (cand.result.conditional ? 'watch' : 'forced') : 'window'),
      mergedResp: resultCtx.mergedResp || 1,
      urlPath: (() => { try { return new URL(resultCtx.url || '').pathname; } catch (e) { return null; } })(),
      bySubmitSeq: lastSubmitSeq, minIntervalExempt: exempt || null,
    };
  }
  if (exempt) row.exempt = exempt;
  envelope(row);
  FPS[row.seq] = { sig, value: { fp: value.fp, n: value.n, items: value.items } };
  writeFps();

  // 【22 加】随快照采 storage（16 时点②：localStorage/sessionStorage，秘密键落指纹/占位符）
  try { await captureStorageSnapshot(page, row.seq); } catch (e) { log('  [warn] storage 失败: ' + String((e && e.message) || e).slice(0, 80)); }

  if (why !== 'manual-save') ps.lastAutoTs = now;
  ps.prevSig = sig; ps.prevSeq = row.seq; ps.prevValue = value;
  if (isResult) { ps.lastResultTs = now; ps.resultTimes.push(now); }
  recordDecision({
    page: url, why, important, decision: important ? 'keep-important' : (bypass ? 'keep-' + bypass : 'keep'),
    sim, valueSim: vSim, valueChanged: vChanged ? 1 : 0, seq: row.seq, waited: stable.waited,
    isResult: isResult ? 1 : 0, exempt: exempt || null,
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

// ---------------------------------------------------------------- storage 随快照采（16 时点②）
async function captureStorageSnapshot(page, snapSeq) {
  const map = await page.evaluate(() => {
    const out = { localStorage: {}, sessionStorage: {} };
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); out.localStorage[k] = localStorage.getItem(k); } } catch (e) {}
    try { for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); out.sessionStorage[k] = sessionStorage.getItem(k); } } catch (e) {}
    return out;
  });
  const entries = [];
  for (const medium of ['localStorage', 'sessionStorage']) {
    for (const [k, v] of Object.entries(map[medium] || {})) {
      const f = storageForm(k, v);
      entries.push({ key: k, medium, valueType: typeof v, length: String(v).length, form: f.form, secret: !!f.secret });
    }
  }
  envelope({
    kind: 'storage.snapshot', ts: Date.now(), page: { url: page.url() }, method: 'snapshot', snapSeq, entries,
  });
}

// ---------------------------------------------------------------- collector + CDP bridge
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

// ---------------------------------------------------------------- action 记录 capture-time 抑制（13 兜底）
function sanitizeActionRecord(rec) {
  // 密码类：01 glue 已掩码为 ••••••(len=N)，这里统一为 <password>（13 assert 期望占位符）
  const toPlaceholder = (v) => '<password>';
  if (rec.target) {
    if (rec.target.ctrlType === 'password') { if (rec.target.value != null) rec.target.value = toPlaceholder(rec.target.value); }
    else if (typeof rec.target.value === 'string' && rec.target.value.length) rec.target.value = SUP13.applyValueRules(rec.target.value, { medium: 'action' });
  }
  if (Array.isArray(rec.fields)) {
    for (const f of rec.fields) {
      if (f.type === 'password') { if (f.value != null) f.value = toPlaceholder(f.value); }
      else if (typeof f.value === 'string' && f.value.length) f.value = SUP13.applyValueRules(f.value, { medium: 'action' });
    }
  }
  return rec;
}

// ---------------------------------------------------------------- handleRecord（01/05/06 页内事件）
async function handleRecord(rec) {
  if (!rec || !rec.kind) return;
  if (sealed || finalizing) return;   // 【D3】收尾开始后不再接受页内事件，杜绝 seal 后追加
  if (rec.kind === 'transport.probe') return;

  // 手动保存（05 定案：立即截图，不去重不等待）
  if (rec.kind === 'snap.mark' && rec.why === 'manual-save') {
    const page = findPageByUrl(rec.page && rec.page.url) || [...pageList][0];
    if (page) {
      const shotName = 'snap-' + String(seq + 1).padStart(5, '0') + '.png';
      const shotPath = path.join(BLOBS_SHOT, shotName);
      let size = 0;
      try { await page.screenshot({ path: shotPath, fullPage: false }); size = fs.statSync(shotPath).size; } catch (e) {}
      rec.snapshotId = 'snap-' + String(seq + 1).padStart(5, '0');
      if (size) rec.shot = { file: 'raw/blobs/shot/' + shotName, size };
      rec.important = 1;
      rec.sim = { score: null, threshold: PARAMS.SIM_THRESHOLD, decision: 'bypass-manual', prevSeq: null };
      // 【22 加】手动保存也补 struct
      try {
        const st = await captureStruct(page, STRUCT_PARAMS);
        sanitizeStructValues(st);   // 【A1】同上
        const sName = row2StructName(shotName);
        fs.writeFileSync(path.join(BLOBS_STRUCT, sName), JSON.stringify(st));
        rec.struct = { file: 'raw/blobs/struct/' + sName, size: fs.statSync(path.join(BLOBS_STRUCT, sName)).size, format: 'struct-v0.1' };
      } catch (e) {}
      envelope(rec);
      recordDecision({ page: rec.page && rec.page.url, why: 'manual-save', important: 1, decision: 'keep-important', seq: rec.seq });
      log('  #' + String(rec.seq).padStart(4) + ' snap.mark (手动保存) shot=' + shotName);
    }
    return;
  }
  if (rec.kind === 'action.note') { envelope(rec); log('  #' + String(seq).padStart(4) + ' action.note'); return; }
  if (rec.kind === 'meta.stop') { envelope(rec); requestFinalize('float-stop'); return; }
  if (rec.kind === 'snap.suggest') {
    const page = findPageByUrl(rec.page && rec.page.url);
    if (page) scheduleCandidate(page, rec.why, null);
    return;
  }

  // 其余 = 01 裸 action 事件：capture-time 抑制后落行
  sanitizeActionRecord(rec);
  const enved = envelope(rec);
  if (['click', 'input', 'change', 'key', 'paste', 'focus', 'contextmenu', 'submit'].includes(rec.kind)) lastActionSeq = enved.seq;
  const page = findPageByUrl(rec.page && rec.page.url);
  if (!page) return;

  if (rec.kind === 'submit') {
    lastSubmitSeq = enved.seq;
    const ps = pageState.get(page) || newPs();
    await fireNow(page, 'submit-before', null);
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

// ---------------------------------------------------------------- 网络 tap（02，抽自 19 + 13 抑制）
let COLLECTOR_URL = '';
let netRid = 0;
const NET_COUNT = { request: 0, response: 0, body: 0, whitelisted: 0 };
const netReqByUrl = new Map();   // suppressedUrl -> {seq, resourceType, method}
const respByReq = new WeakMap(); // 【D2 修复】req -> Response（page.on('response') 时记录真实响应对象）

function wireNetTap(page, ps) {
  const pageUrl = () => { try { return page.url() || ''; } catch (e) { return ''; } };
  // 【D2 修复】真实 status/headers 只在 response 事件可得；requestfinished 阶段 req.response() 可能为 null
  //            （实测 run 7e61 全部 status=null）。这里按 request 记录 Response，落行时回取。
  page.on('response', (r) => {
    try { respByReq.set(r.request(), r); } catch (e) {}
  });
  page.on('request', (req) => {
    const url = req.url() || '';
    if (url.startsWith(COLLECTOR_URL) || finalizing) return;
    ps.netInflight++;
    req._rid22 = ++netRid;
    NET_COUNT.request++;
    const supUrl = SUP13.suppressUrl(url);
    // request.headers() 同步（不含自动附加 Cookie；Cookie 由 storage.cookies 通道补捕获，13 定案）
    let headers = null;
    try { headers = req.headers(); } catch (e) {}
    let postData = null;
    try { postData = req.postData(); } catch (e) {}
    const row = {
      kind: 'net.request', ts: Date.now(), page: { url: SUP13.suppressUrl(pageUrl()) },
      rid: req._rid22, url: supUrl, method: req.method(), resourceType: req.resourceType(), byActionSeq: lastActionSeq,
    };
    if (headers && Object.keys(headers).length) row.headers = SUP13.suppressHeaders(headers);
    if (postData) row.postData = SUP13.suppressBody(postData, req.headers()['content-type'] || '');
    envelope(row);   // D1：字段已在上面拼好，提交即完整
    netReqByUrl.set(supUrl, { seq: row.seq, resourceType: req.resourceType(), method: req.method() });
  });
  page.on('requestfinished', async (req) => {
    const url = req.url() || '';
    if (url.startsWith(COLLECTOR_URL) || finalizing) return;
    ps.netInflight = Math.max(0, ps.netInflight - 1);
    // 【D2 修复】优先取 response 事件记录的 Response；缺失时 await req.response()（异步 API）
    let resp = null;
    try { resp = respByReq.get(req) || null; } catch (e) {}
    if (!resp) { try { resp = await req.response(); } catch (e) {} }
    if (finalizing) return;                         // await 期间可能已进入收尾
    let status = null, timing = null, respHeaders = null;
    if (resp) {
      try { status = resp.status(); } catch (e) {}
      try { respHeaders = resp.headers(); } catch (e) {}
    }
    // 【D2/D1 修复】timing 取 req.timing()——实测 resp.timing() 返回 null（v1.63），req.timing() 才是完整刻度
    try { timing = req.timing(); } catch (e) {}
    NET_COUNT.response++;
    // 【D1 修复】先构造完整行（含 timing/headers），最后一次性 envelope
    const ep = (rel) => (timing && typeof rel === 'number' && rel >= 0 ? Math.round(timing.startTime + rel) : null);
    const row = {
      kind: 'net.response', ts: Date.now(), page: { url: SUP13.suppressUrl(pageUrl()) },
      for: req._rid22 || null, url: SUP13.suppressUrl(url), method: req.method(), resourceType: req.resourceType(),
      status, byActionSeq: lastActionSeq,
    };
    if (timing && typeof timing.startTime === 'number' && timing.startTime > 0) {
      row.timing = {
        start: Math.round(timing.startTime),
        requestStart: ep(timing.requestStart),
        responseStart: ep(timing.responseStart),
        responseEnd: ep(timing.responseEnd),
      };
    }
    if (respHeaders && Object.keys(respHeaders).length) row.headers = SUP13.suppressHeaders(respHeaders);
    envelope(row);
    // ---- 结果态触发挂接点（19 核心）----
    if (ADD.RESP_WHITELIST.includes(req.resourceType())) {
      NET_COUNT.whitelisted++;
      const ctx = { respSeq: row.seq, rid: req._rid22, url, ts: row.ts };
      ps.lastRespCtx = ctx;
      scheduleCandidate(page, 'after-response', null, Object.assign({ via: 'watch', conditional: true }, ctx));
    }
    // ---- body 白名单外置（02 F5：requestfinished 后异步读盘 + 13 抑制）----
    if (ADD.RESP_WHITELIST.includes(req.resourceType()) && resp) {
      readAndEmitBody(req, resp, row.seq).catch(() => {});
    }
  });
  page.on('requestfailed', (req) => {
    const url = req.url() || '';
    if (url.startsWith(COLLECTOR_URL) || finalizing) return;
    ps.netInflight = Math.max(0, ps.netInflight - 1);
    let failureText = null;
    try { failureText = req.failure() ? req.failure().errorText : null; } catch (e) {}
    envelope({ kind: 'net.failed', ts: Date.now(), page: { url: SUP13.suppressUrl(pageUrl()) }, url: SUP13.suppressUrl(url), failureText, byActionSeq: lastActionSeq });
  });
}

async function readAndEmitBody(req, resp, forSeq) {
  let buf = null, contentType = null;
  try { contentType = resp.headers()['content-type'] || ''; } catch (e) {}
  try { buf = await resp.body(); } catch (e) { return; }
  const text = buf.toString('utf8');
  const suppressed = SUP13.suppressBody(text, contentType);
  const BODY_INLINE_LIMIT = 256 * 1024;
  if (Buffer.byteLength(suppressed) <= BODY_INLINE_LIMIT) {
    envelope({ kind: 'net.body', ts: Date.now(), page: { url: '' }, for: forSeq, url: SUP13.suppressUrl(req.url()), size: buf.length, body: suppressed, contentType });
  } else {
    const h = SUP13.sha8(suppressed);
    const f = 'body-' + h + '.json';
    fs.writeFileSync(path.join(BLOBS_BODY, f), suppressed);
    envelope({ kind: 'net.body', ts: Date.now(), page: { url: '' }, for: forSeq, url: SUP13.suppressUrl(req.url()), size: buf.length, contentType, ref: { file: 'raw/blobs/body/' + f } });
  }
  NET_COUNT.body++;
}

// ---------------------------------------------------------------- 下载（15）
function detectSourceType(rawUrl, method) {
  if (rawUrl.startsWith('blob:')) return 'a-download-blob';
  if (method === 'POST') return 'form-submit';
  if (/[?&](token|signature|sign|secret|auth)=/i.test(rawUrl)) return 'token-url';
  return 'content-disposition';
}
async function handleDownload(download) {
  const rawUrl = download.url();
  const supUrl = SUP13.suppressUrl(rawUrl);
  const sug = download.suggestedFilename();
  const redName = redactFilename(sug);
  const reqInfo = netReqByUrl.get(supUrl);
  const sourceType = detectSourceType(rawUrl, reqInfo ? reqInfo.method : null);
  const dlId = 'dl-' + seq + '-' + Date.now().toString(36);
  // 【D1】started 行先构造完整再 envelope
  const started = envelope({
    kind: 'download.record', ts: Date.now(), downloadId: dlId, page: { url: supUrl }, url: supUrl,
    suggestedFilename: sug, suggestedFilenameRedacted: redName, sourceType,
    triggerSeq: lastActionSeq, requestSeq: reqInfo ? reqInfo.seq : null,
    requestResourceType: reqInfo ? reqInfo.resourceType : null, state: 'started',
  });
  try {
    const p = await download.path();
    const st = fs.statSync(p);
    const magic = (() => { const fd = fs.openSync(p, 'r'); const b = Buffer.alloc(16); fs.readSync(fd, b, 0, 16, 0); fs.closeSync(fd); return b.toString('hex'); })();
    envelope({
      kind: 'download.record', ts: Date.now(), downloadId: dlId, page: { url: supUrl }, url: supUrl,
      size: st.size, magicBytes: magic, state: 'finished', follows: started ? started.seq : null,
    });
  } catch (e) {
    const msg = String(e && e.message || e);
    const state = /cancel/i.test(msg) ? 'canceled' : /(context|page|closed|browser)/i.test(msg) ? 'interrupted' : 'failed';
    envelope({ kind: 'download.record', ts: Date.now(), downloadId: dlId, page: { url: supUrl }, url: supUrl, state, error: msg.slice(0, 200), follows: started ? started.seq : null });
  }
}

// ---------------------------------------------------------------- console（16 单通道）
function wireConsole(page) {
  const pageInfo = () => ({ url: SUP13.suppressUrl(page.url()) });
  page.on('console', (msg) => {
    if (finalizing) return;
    const level = msg.type();
    const text = msg.text();
    let location = null;
    try { const loc = msg.location(); if (loc && loc.url) location = { url: loc.url, line: loc.lineNumber, col: loc.columnNumber }; } catch (e) {}
    envelope({
      kind: 'console.entry', ts: Date.now(), page: pageInfo(), channel: 'page.on/console',
      level, text: SUP13.applyValueRules(text, { medium: 'console' }), location, valueLen: Buffer.byteLength(text),
    });
  });
  page.on('pageerror', (err) => {
    if (finalizing) return;
    const text = err && err.message ? err.message : String(err);
    envelope({
      kind: 'console.entry', ts: Date.now(), page: pageInfo(), channel: 'page.on/pageerror', level: 'error',
      text: SUP13.applyValueRules(text, { medium: 'console' }), valueLen: Buffer.byteLength(text),
    });
  });
}

// ---------------------------------------------------------------- 视频（03 screencast 分段）
let videoActive = false;
let videoStartedAt = 0;
let videoSeg = 0;
async function ensureVideo(page) {
  if (videoActive || HEADLESS) return;   // headless 下 screencast 不启用（如实记录为「未启用/降级」）
  try {
    const segPath = path.join(BLOBS_VIDEO, 'seg-00001.webm');
    await page.screencast.start({ path: segPath, size: { width: 1280, height: 720 }, quality: 80 });
    videoActive = true;
    videoStartedAt = Date.now();
    videoSeg = 1;
    log('[video] screencast 已启动（1280x720 q80）');
  } catch (e) {
    log('[video] screencast 启动失败（降级，如实记录）: ' + String((e && e.message) || e).slice(0, 120));
    updateManifest(RUN_ROOT, { capture: { video: 'degraded', videoError: String((e && e.message) || e).slice(0, 200) } });
  }
}
async function stopVideo() {
  if (!videoActive) return;
  try {
    const page = [...pageList][0];
    if (page) await page.screencast.stop();
    const segPath = path.join(BLOBS_VIDEO, 'seg-00001.webm');
    const sz = fs.existsSync(segPath) ? fs.statSync(segPath).size : 0;
    envelope({
      kind: 'video.seg', ts: Date.now(), page: { url: '' }, seg: videoSeg, path: 'raw/blobs/video/seg-00001.webm',
      startMs: videoStartedAt, endMs: Date.now(), size: sz,
    });
    videoActive = false;
    log('[video] screencast 已停止，分段落盘 ' + sz + ' 字节');
  } catch (e) { log('[video] screencast 停止失败: ' + String((e && e.message) || e).slice(0, 120)); }
}

// ---------------------------------------------------------------- storage.cookies（16 CDP Network.getCookies，含 HttpOnly）
async function captureStorageCookies(context, page) {
  try {
    const client = await context.newCDPSession(page);
    await client.send('Network.enable');
    const gc = await client.send('Network.getCookies', {});
    const cookies = (gc.cookies || []).map((c) => ({
      name: c.name, domain: c.domain, httpOnly: !!c.httpOnly, secure: !!c.secure, sameSite: c.sameSite || null, path: c.path,
      valueType: typeof c.value, length: String(c.value).length, valueForm: SUP13.fingerprint(c.value, SUP13.shapeOf(c.value)),
    }));
    envelope({
      kind: 'storage.cookies', ts: Date.now(), page: { url: SUP13.suppressUrl(page.url()) }, method: 'cdp-network',
      cdpCookieCount: cookies.length, cookies,
    });
  } catch (e) { log('[warn] storage.cookies 失败: ' + String((e && e.message) || e).slice(0, 120)); }
}

// ---------------------------------------------------------------- finalize
async function finalize(reason) {
  if (finalizing) return;
  finalizing = true;
  log('\n[finalize] 触发原因=' + reason + '，正在收尾……');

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

  // 停止视频（落 video.seg——必须在 seal 之前）
  await stopVideo();
  // 采一次 cookies（含 HttpOnly）
  try {
    const page = [...pageList][0];
    if (page) await captureStorageCookies(CAPTURE_CTX, page);
  } catch (e) {}
  // clock.json（04 Q6 最小样本）
  try {
    fs.writeFileSync(CLOCK_FILE, JSON.stringify({ v: 1, runId: RUN_ID, sessionStartMs: SESSION_START_MS, note: '最小校准样本（epoch ms 主轴）' }, null, 1));
  } catch (e) {}

  // 【D3 修复】关闭 context 会让在途下载以 interrupted/failed 结算；先把这些异步结算行写掉，
  // 再写 meta.seal。否则下载 catch 会在 seal 之后追加一行，破坏「seal = 末行」契约（run 7e61 seq59）。
  try { if (CAPTURE_CTX) await CAPTURE_CTX.close(); } catch (e) {}
  if (pendingDownloads.size) {
    const waiters = [...pendingDownloads].map((p) => Promise.resolve(p).catch(() => {}));
    await Promise.race([Promise.allSettled(waiters), sleep(3000)]);
  }

  // 【D3】seal 真为末行：envelope 之后置 sealed，其后任何回调写入都被丢弃
  envelope({ kind: 'meta.seal', ts: Date.now(), page: { url: '' }, reason, count });
  sealed = true;
  log('共捕获 ' + count + ' 条事件 → ' + TIMELINE_FILE);
  log('快照决策 ' + STATS.decisions.length + ' 条（拍 ' + kept + ' / 跳 ' + skipped + '）');
  try {
    updateManifest(RUN_ROOT, {
      capture: {
        status: 'sealed', sealReason: reason, events: count, sealedAt: Date.now(),
        channels: { action: true, network: NET_COUNT, video: videoSeg > 0 ? 'enabled' : 'degraded', snapshot: kept, struct: true, download: true, console: true, storage: true, resultProtection: MECH },
      },
    });
  } catch (e) { log('[warn] manifest 回写失败: ' + e.message); }
  try { if (server) server.close(); } catch (e) {}
  try { logStream.end(); } catch (e) {}
  if (stopResolve) stopResolve();
  setTimeout(() => process.exit(0), 200);
}
function requestFinalize(reason) { finalize(reason); }

// ---------------------------------------------------------------- 页面接线
let server = null;
let SESSION_START_MS = 0;
// 【D7 加固】浏览器内置页（edge://downloads-hub 等）不是业务页面：不接线、不采其资源，
// 否则下载完成后 Edge 会新开 downloads-hub 标签，其 40+ 内部 CSS/JS 会污染时间线。
// 保留 about:blank 接线（window.open 的业务弹窗先 about:blank 再导航，需捕获其后续导航）。
const INTERNAL_PAGE_RE = /^(edge|chrome|devtools|chrome-extension|edge-extension|view-source):/i;
function wirePage(page) {
  let cur = '';
  try { cur = page.url() || ''; } catch (e) {}
  if (INTERNAL_PAGE_RE.test(cur)) { log('[skip] 忽略浏览器内置页：' + cur.slice(0, 60)); return; }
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
    ps.lastRespCtx = null; ps.submitGraceUntil = 0;
  });
  page.on('domcontentloaded', () => { try { ps.lastRouteUrl = page.url() || ''; } catch (e) {} });
  page.on('close', () => {
    ps.closed = true; pageList.delete(page);
    if (finalizing) return;
    envelope({ kind: 'page-close', ts: Date.now(), page: { url: '(closed)' } });
  });
  wireNetTap(page, ps);
  wireConsole(page);
}

// ---------------------------------------------------------------- 自动化操作脚本（Automated GUI rehearsal，Playwright CDP 驱动）
async function runDemoActions(page) {
  log('[driver] 开始 Automated GUI rehearsal（Playwright 驱动，非真人、非 Cua）');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const DEMO_ORDER = 'DEMO20260910000000000000000001';
  const results = [];
  // 【D5 修复】每一步独立 try/catch：单步失败只记录、继续后续步骤（旧版一处异常吞掉第 7–8 步）
  const step = async (name, fn) => {
    try { await fn(); results.push({ step: name, ok: true }); log('[driver] ✓ ' + name); }
    catch (e) { const msg = String((e && e.message) || e); results.push({ step: name, ok: false, error: msg.slice(0, 200) }); log('[driver] ✗ ' + name + ' → ' + msg.slice(0, 160)); }
  };

  await step('1 打开登录页', async () => { await page.goto(START_URL, { waitUntil: 'domcontentloaded' }); await wait(1500); });
  await step('2 输入用户名/密码并登录', async () => {
    await page.fill('#username', 'demo_user');
    await page.fill('#password', 'Demo@Passw0rd#2026');
    await wait(300);
    await page.click('#btn-login');
    await wait(2500);   // 登录 → 跳转首页（nav + dom-change）
  });
  await step('3 点左侧菜单「业务查询」（SPA route）', async () => { await page.click('.menu-item[data-route="/query"]'); await wait(1800); });
  await step('4 填查询条件（含订单号）→ 点查询 → 等表格刷新', async () => {
    await page.fill('#q-order', DEMO_ORDER);
    await page.fill('#q-customer', '张三丰');
    await wait(300);
    await page.click('#btn-query');
    await wait(3000);   // 表格值变化型刷新（结果态 after-response 应被拍到）
  });
  await step('5 点表格行 → 打开详情弹窗 → 关闭', async () => {
    await page.click('#tbl tbody tr.clickable');
    await wait(1600);
    await page.click('#dlg-close');
    await wait(1200);
  });
  await step('6 切换顶部 Tab（第二视图）', async () => { await page.click('.tab[data-tab="view2"]'); await wait(1200); });
  await step('7 点「导出」并等待下载真正完成', async () => {
    // 【D5 修复】先挂 waitForEvent 再点击，await 到 download 且 path() 结算，确保下载链路完整
    const dlPromise = page.waitForEvent('download', { timeout: 15000 });
    await page.click('#btn-export');
    const dl = await dlPromise;
    try { await dl.path(); } catch (e) { log('[driver]   （download.path() 未就绪，交由 context 结算）: ' + String((e && e.message) || e).slice(0, 100)); }
    await wait(1500);
  });
  await step('8 回首页 → 展开折叠面板（重要态 expand）', async () => {
    await page.click('.menu-item[data-route="/"]');
    await wait(1500);
    const summary = page.locator('details summary');
    if (await summary.count()) { await summary.first().click(); await wait(1500); }
    else throw new Error('未找到 details summary');
  });
  await step('9 手动保存一次 + 加一条业务备注', async () => {
    await ensurePanelOpen(page);
    await page.click('#ac-float [data-act="save"]');
    await wait(1200);
    await page.click('#ac-float [data-act="note"]');
    await wait(500);
    await page.fill('#ac-float textarea', '这是一条 DEMO 业务备注：核对订单 ' + DEMO_ORDER);
    await page.click('#ac-float .ac-ok');
    await wait(800);
  });
  log('[driver] 操作脚本结束：' + JSON.stringify(results));
  STATS.driverResults = results;
  writeStats();
}

// ---------------------------------------------------------------- 辅靶场（公开站，只验 P1/P2/P4）
// saucedemo：登录 + 多商品列表（表格形态）+ 汉堡菜单展开 + 商品详情页（多页面）。
// 目的仅证明框架没有过拟合本地靶场；不要求下载。
async function runPublicDemo(page) {
  log('[driver] 开始公开站（辅靶场）Automated GUI rehearsal：saucedemo');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const results = [];
  const step = async (name, fn) => {
    try { await fn(); results.push({ step: name, ok: true }); log('[driver] ✓ ' + name); }
    catch (e) { const msg = String((e && e.message) || e); results.push({ step: name, ok: false, error: msg.slice(0, 160) }); log('[driver] ✗ ' + name + ' → ' + msg.slice(0, 140)); }
  };
  await step('1 打开 saucedemo 登录页', async () => { await page.goto(START_URL, { waitUntil: 'domcontentloaded' }); await wait(1200); });
  await step('2 输入标准用户并登录（多页面/表格形态）', async () => {
    await page.fill('#user-name', 'standard_user');
    await page.fill('#password', 'secret_sauce');
    await wait(200);
    await page.click('#login-button');
    await wait(2000);
  });
  await step('3 打开排序下拉并改值（change / 列表重排）', async () => {
    await page.selectOption('.product_sort_container', 'za');
    await wait(1200);
  });
  await step('4 打开汉堡菜单（menu-open 重要态）', async () => {
    await page.click('#react-burger-menu-btn');
    await wait(1200);
  });
  await step('5 进入商品详情页（多页面导航）', async () => {
    await page.click('.inventory_item_name');
    await wait(1500);
    await page.goBack();
    await wait(1200);
  });
  log('[driver] 辅靶场脚本结束：' + JSON.stringify(results));
  STATS.driverResults = results;
  writeStats();
}

async function ensurePanelOpen(page) {
  try {
    const open = await page.evaluate(() => {
      const p = document.querySelector('#ac-float .ac-panel');
      return !!(p && p.style.display === 'block');
    });
    if (!open) await page.click('#ac-float .ac-tab');
  } catch (e) {}
}

// ---------------------------------------------------------------- main
async function run() {
  server = await startCollector();
  COLLECTOR_URL = 'http://127.0.0.1:' + server.address().port + '/ac';

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'msedge',
    headless: HEADLESS,
    viewport: HEADLESS ? { width: 1280, height: 800 } : null,
    args: HEADLESS ? ['--disable-features=msDownloadsHub,DownloadBubble'] : ['--start-maximized', '--disable-blink-features=AutomationControlled', '--disable-features=msDownloadsHub,DownloadBubble'],
    acceptDownloads: true,
  });
  CAPTURE_CTX = context;

  await context.exposeBinding('__acSend', (source, payload) => {
    try { (Array.isArray(payload) ? payload : [payload]).forEach((r) => handleRecord(r)); } catch (e) {}
    return null;
  });
  await context.addInitScript(buildGlue(COLLECTOR_URL));
  await context.addInitScript(buildFloatUi(COLLECTOR_URL));
  await context.addInitScript(buildSnapGlue(COLLECTOR_URL));
  log('[ok] 三段注入已就绪（01 捕获 + 05 悬浮控件 + 06 快照触发）+ CDP bridge');

  // meta.session 首行（A4：首行必须是 meta.session）
  SESSION_START_MS = Date.now();
  envelope({
    kind: 'meta.session', ts: SESSION_START_MS, page: { url: START_URL || 'about:blank' },
    runId: RUN_ID, targetUrl: START_URL || '',
    tool: { capture: 'v0.1-prototype-22-vertical-slice', playwright: require(path.join(PROTOS, '07-dom-semantic-format', 'node_modules', 'playwright', 'package.json')).version },
    snapParams: PARAMS, addParams: ADD, mech: MECH,
  });
  log('[ok] meta.session 已写，runId=' + RUN_ID);

  // 下载监听（context 级，15）——【D3】登记在途下载，finalize 会等它们结算后再 seal
  context.on('download', (dl) => {
    const p = handleDownload(dl).catch((e) => log('[warn] 下载处理失败: ' + String((e && e.message) || e).slice(0, 120)));
    pendingDownloads.add(p);
    p.finally(() => pendingDownloads.delete(p));
  });

  // 页面接线
  context.on('page', wirePage);
  context.pages().forEach(wirePage);
  context.on('close', () => { log('[ctx] close 事件（剩余页数=' + pageList.size + '）'); if (!finalizing) requestFinalize('context-close'); });
  context.on('disconnected', () => { log('[ctx] disconnected 事件'); if (!finalizing) requestFinalize('disconnected'); });

  log('==============================================================');
  log('工单22 Vertical Slice · 采集子进程（多通道完整档案）');
  log('  runId     : ' + RUN_ID);
  log('  timeline  : ' + TIMELINE_FILE);
  log('  stopMode  : ' + STOP_MODE + (DEMO_ACTIONS ? ' + demo-actions' : '') + (HEADLESS ? ' + headless' : ' (headful)'));
  log('  机制      : trigger=BC dedup=D1 guards=on（19 结果态保护）');
  log('==============================================================');

  const mainPage = context.pages()[0] || (await context.newPage());
  if (START_URL) { await mainPage.goto(START_URL, { waitUntil: 'domcontentloaded' }); }
  await ensureVideo(mainPage);

  // manifest 就绪标记（父进程轮询）
  updateManifest(RUN_ROOT, { capture: { ready: true } });
  log('[ok] 采集就绪（manifest.capture.ready=true）');

  // 结束入口：stdin-enter（readline，21 修复）
  const readline = require('readline');
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', () => requestFinalize('stdin-enter'));
  process.stdin.on('data', (b) => { if (b[0] === 3) requestFinalize('Ctrl+C'); });
  process.on('SIGINT', () => requestFinalize('SIGINT'));
  process.on('SIGTERM', () => requestFinalize('SIGTERM'));

  if (DEMO_ACTIONS) {
    await runDemoActions(mainPage);
    if (STOP_MODE !== 'manual') {
      if (STOP_MODE === 'float') { await ensurePanelOpen(mainPage); await mainPage.click('#ac-float [data-act="stop"]'); }
      else if (STOP_MODE === 'close') { await sleep(300); await context.close(); }
    }
    // manual 模式：demo 后仍等 stdin/浮点/关窗
  }
  if (DEMO_PUBLIC) {
    await runPublicDemo(mainPage);
    if (STOP_MODE !== 'manual') {
      if (STOP_MODE === 'float') { await ensurePanelOpen(mainPage); await mainPage.click('#ac-float [data-act="stop"]'); }
      else if (STOP_MODE === 'close') { await sleep(300); await context.close(); }
    }
  }

  await new Promise((resolve) => { stopResolve = resolve; });
}

if (require.main === module) {
  run().catch((err) => {
    const stack = (err && err.stack) || String(err);
    try { fs.appendFileSync('D:/development/网页采集/out/p22-diagnostic.log', '\n==== ' + new Date().toISOString() + ' 采集子进程出错 ====\n' + stack + '\n'); } catch (e) {}
    console.error('\n ❌ 采集过程出现问题：' + ((err && err.message) || String(err)));
    try { updateManifest(RUN_ROOT, { capture: { status: 'error', error: String(err && err.message || err) } }); } catch (e) {}
    process.exit(1);
  });
}
