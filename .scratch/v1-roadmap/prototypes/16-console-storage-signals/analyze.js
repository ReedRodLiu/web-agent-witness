'use strict';
/**
 * 工单 16 原型 —— 统计 + 13 联动断言
 * 读取 out/ 下所有 timeline.ndjson，产出：
 *   out/analysis/console-stats.json      console 体量/级别/P50P95/价值判读
 *   out/analysis/storage-stats.json      storage 键数/体积/分类
 *   out/analysis/three-method-compare.json  三时点完整性对比
 *   out/analysis/assertion.json          13 零明文断言（复用 assertNoPlaintextSecrets）
 */
const fs = require('fs');
const path = require('path');
const { assertNoPlaintextSecrets } = require('D:/development/网页采集/.scratch/v1-roadmap/prototypes/13-capture-time-suppression/assert-no-plaintext.js');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'out');
const ANALYSIS = path.join(OUT, 'analysis');
fs.mkdirSync(ANALYSIS, { recursive: true });

// 递归找所有 timeline.ndjson
function findTimelines(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) findTimelines(p, acc);
    else if (e.name === 'timeline.ndjson') acc.push(p);
  }
  return acc;
}

function readLines(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

function pct(arr, q) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.floor((q / 100) * s.length));
  return s[idx];
}

// ---- console 价值判读关键词（对"理解平台"有用）----
const USEFUL_RE = /api|http|fetch|xhr|request|response|status|error|fail|exception|timeout|denied|forbidden|403|401|500|502|token|session|auth|tenant|feature|flag|config|abort|warn|deprecat|invalid|refused|reject/i;
// 框架/埋点噪声关键词
const NOISE_RE = /\[vue|\[react|\[demo-|vue-router|react-dom|analytics|track|perf|scheduler|trace|navigated|render |tick|state patch|hydrat|devtools|hMR|webpack|chunk|beat/i;

function analyzeConsole(files) {
  const perFile = [];
  for (const f of files) {
    const lines = readLines(f).filter((l) => l.kind === 'console.entry');
    if (!lines.length) continue;
    const levels = {};
    const channels = {};
    const valueLens = [];
    let useful = 0, noise = 0;
    for (const l of lines) {
      levels[l.level] = (levels[l.level] || 0) + 1;
      channels[l.channel] = (channels[l.channel] || 0) + 1;
      const len = l.valueLen || Buffer.byteLength(l.text || '');
      valueLens.push(len);
      const t = l.text || '';
      if (NOISE_RE.test(t)) noise++;
      else if (l.level === 'error' || l.level === 'warning' || USEFUL_RE.test(t)) useful++;
    }
    const bytes = fs.statSync(f).size;
    perFile.push({
      file: path.relative(ROOT, f),
      site: path.basename(path.dirname(f)),
      consoleLines: lines.length,
      bytes,
      levels,
      channels,
      valueLen: { p50: pct(valueLens, 50), p95: pct(valueLens, 95), max: Math.max(0, ...valueLens), sum: valueLens.reduce((a, b) => a + b, 0) },
      usefulGuess: useful,
      noiseGuess: noise,
      usefulRatio: lines.length ? +(useful / lines.length).toFixed(3) : 0,
    });
  }
  return perFile;
}

function classifyKey(key) {
  const k = String(key).toLowerCase();
  if (/password|passwd|pwd/.test(k)) return 'secret:password';
  if (/token|session|auth|jwt|ticket|credential|secret|key|sig|sign/.test(k)) return 'secret';
  if (/tenant|user|role|feature|flag|locale|theme|pref|current|org|account/.test(k)) return 'identity/state';
  if (/cache|dict|html|bundle|config|data/.test(k)) return 'business-cache';
  if (/__|ga_|client_id|visit|scroll|track|beacon/.test(k)) return 'telemetry/anon';
  return 'other';
}

function analyzeStorage(files) {
  const perFile = [];
  for (const f of files) {
    const lines = readLines(f).filter((l) => l.kind && l.kind.startsWith('storage.'));
    if (!lines.length) continue;
    const byMethod = { snapshot: new Set(), patch: new Set(), cdp: new Set() };
    const allEntries = [];
    let totalBytes = 0;
    for (const l of lines) {
      if (l.kind === 'storage.snapshot' && l.entries) { for (const e of l.entries) { byMethod.snapshot.add(e.key); allEntries.push(e); } }
      else if (l.kind === 'storage.write' && l.entries) { for (const e of l.entries) { byMethod.patch.add(e.key); allEntries.push(e); } }
      else if (l.kind === 'storage.cdp' && l.entries) { for (const e of l.entries) { byMethod.cdp.add(e.key); allEntries.push(e); } }
      else if (l.kind === 'storage.cookies' && l.cookies) { totalBytes += JSON.stringify(l.cookies).length; }
    }
    // 去重 entries（取首次出现）做分类
    const seen = {};
    for (const e of allEntries) { if (!seen[e.key]) seen[e.key] = e; }
    const entries = Object.values(seen);
    const cls = {};
    let secretCount = 0, identityCount = 0, cacheBytes = 0;
    for (const e of entries) {
      const c = classifyKey(e.key);
      cls[c] = (cls[c] || 0) + 1;
      if (c.startsWith('secret')) secretCount++;
      if (c === 'identity/state') identityCount++;
      if (c === 'business-cache') cacheBytes += (e.length || 0);
    }
    const distinct = new Set(entries.map((e) => e.key));
    perFile.push({
      file: path.relative(ROOT, f),
      site: path.basename(path.dirname(f)),
      distinctKeys: distinct.size,
      methods: {
        snapshot: byMethod.snapshot.size,
        patch: byMethod.patch.size,
        cdp: byMethod.cdp.size,
      },
      onlyByPatch: [...byMethod.patch].filter((k) => !byMethod.snapshot.has(k) && !byMethod.cdp.has(k)),
      onlyBySnapshot: [...byMethod.snapshot].filter((k) => !byMethod.patch.has(k) && !byMethod.cdp.has(k)),
      classification: cls,
      secretCount,
      identityCount,
      cacheBytes,
      identityUsefulRatio: entries.length ? +((secretCount + identityCount) / entries.length).toFixed(3) : 0,
    });
  }
  return perFile;
}

function threeMethodCompare(files) {
  // 跨 fixture + 公开站，汇总每站三时点键集合与完整性
  const rows = [];
  for (const f of files) {
    const lines = readLines(f).filter((l) => l.kind && l.kind.startsWith('storage.'));
    if (!lines.length) continue;
    const sets = { snapshot: new Set(), patch: new Set(), cdp: new Set() };
    let cookiesHttpOnly = 0, cookiesTotal = 0;
    for (const l of lines) {
      if (l.kind === 'storage.snapshot' && l.entries) l.entries.forEach((e) => sets.snapshot.add(e.key + '@' + e.medium));
      if (l.kind === 'storage.write' && l.entries) l.entries.forEach((e) => sets.patch.add(e.key + '@' + e.medium));
      if (l.kind === 'storage.cdp' && l.entries) l.entries.forEach((e) => sets.cdp.add(e.key + '@' + e.medium));
      if (l.kind === 'storage.cookies') { cookiesTotal = l.cdpCookieCount || 0; cookiesHttpOnly = l.cdpHttpOnlyCount || 0; }
    }
    const union = new Set([...sets.snapshot, ...sets.patch, ...sets.cdp]);
    rows.push({
      file: path.relative(ROOT, f),
      site: path.basename(path.dirname(f)),
      snapshot: sets.snapshot.size,
      patch: sets.patch.size,
      cdp: sets.cdp.size,
      union: union.size,
      cookiesCdpTotal: cookiesTotal,
      cookiesHttpOnly,
      snapshotCompleteness: union.size ? +(sets.snapshot.size / union.size).toFixed(3) : 0,
      patchCompleteness: union.size ? +(sets.patch.size / union.size).toFixed(3) : 0,
      cdpCompleteness: union.size ? +(sets.cdp.size / union.size).toFixed(3) : 0,
    });
  }
  return rows;
}

// ---- 13 联动断言 ----
// fixture 目录：用 DEMO 假值做完整「原值零明文 + 指纹落盘」断言（按 fixture 类型选对应秘密清单）；
// public 目录：无 DEMO 值，只校验「落盘形态合规（指纹无畸形）」—— 其 storage 值按设计只落长度占位/指纹，不落明文。
const STORAGE_SECRETS = [
  { name: 'localStorage access_token', value: 'DEMO_AT_8f3a2b9c1d4e5f60' },
  { name: 'localStorage refresh_token', value: 'DEMO_RT_1a2b3c4d5e6f7081' },
  { name: 'sessionStorage id_token', value: 'DEMO_IT_9z8y7x6w5v4u3t2s' },
  { name: 'localStorage session_id', value: 'DEMO_SESS_aa11bb22' },
  { name: 'localStorage password', value: 'DEMO_PW_qwe123rty456', mode: 'placeholder', placeholder: '<password>' },
  { name: 'runtime token', value: 'DEMO_RT_aa00bb11cc22' },
  { name: 'HttpOnly cookie', value: 'DEMO_HTTPONLY_abc123' },
];
const STORM_SECRETS = [
  { name: 'console token (key=value)', value: 'DEMO_CT_7a6b5c4d3e2f1g0h' },
];
function runAssertion(files) {
  const results = [];
  for (const f of files) {
    const dir = path.dirname(f);
    const isFixture = f.includes(path.sep + 'fixtures' + path.sep);
    if (isFixture) {
      const SECRETS = f.includes('raw-storm') ? STORM_SECRETS : STORAGE_SECRETS;
      const r = assertNoPlaintextSecrets(dir, SECRETS, { business: [] });
      results.push({
        file: path.relative(ROOT, f),
        site: path.basename(dir),
        scope: 'fixture-DEMO',
        pass: r.pass && r.summary.secretLeakTotal === 0,
        filesScanned: r.filesScanned,
        secretLeakTotal: r.summary.secretLeakTotal,
        secretResults: r.secretResults.map((s) => ({ name: s.name, leakHits: s.leakHits, fpPresent: s.fpPresent, pass: s.pass })),
        fingerprintForm: r.fingerprintForm,
      });
    } else {
      const r = assertNoPlaintextSecrets(dir, [], { business: [] });
      results.push({
        file: path.relative(ROOT, f),
        site: path.basename(dir),
        scope: 'public-shape',
        pass: r.fingerprintForm.malformed === 0,
        filesScanned: r.filesScanned,
        secretLeakTotal: r.summary.secretLeakTotal,
        secretResults: [],
        fingerprintForm: r.fingerprintForm,
      });
    }
  }
  return results;
}

// ---- 主流程 ----
const timelines = findTimelines(OUT);
console.log(`[analyze] 发现 timeline 文件: ${timelines.length}`);
const consoleStats = analyzeConsole(timelines);
const storageStats = analyzeStorage(timelines);
const threeMethod = threeMethodCompare(timelines);
const assertion = runAssertion(timelines);

fs.writeFileSync(path.join(ANALYSIS, 'console-stats.json'), JSON.stringify(consoleStats, null, 2));
fs.writeFileSync(path.join(ANALYSIS, 'storage-stats.json'), JSON.stringify(storageStats, null, 2));
fs.writeFileSync(path.join(ANALYSIS, 'three-method-compare.json'), JSON.stringify(threeMethod, null, 2));
fs.writeFileSync(path.join(ANALYSIS, 'assertion.json'), JSON.stringify(assertion, null, 2));

// ---- 打印摘要 ----
console.log('\n===== Console 体量 / 级别 / 价值判读 =====');
console.log('file | lines | bytes | levels | P50/P95(len) | usefulRatio');
for (const c of consoleStats) {
  console.log(`${c.file} | ${c.consoleLines} | ${c.bytes} | ${JSON.stringify(c.levels)} | ${c.valueLen.p50}/${c.valueLen.p95} | ${c.usefulRatio}`);
}
console.log('\n===== Storage 键数 / 分类 / 三时点 =====');
console.log('file | distinctKeys | methods(snap/patch/cdp) | secret/identity | identityUsefulRatio | cacheBytes');
for (const s of storageStats) {
  console.log(`${s.file} | ${s.distinctKeys} | ${s.methods.snapshot}/${s.methods.patch}/${s.methods.cdp} | ${s.secretCount}/${s.identityCount} | ${s.identityUsefulRatio} | ${s.cacheBytes}`);
}
console.log('\n===== 三时点完整性对比 =====');
for (const t of threeMethod) {
  console.log(`${t.file} | snap=${t.snapshot}(${t.snapshotCompleteness}) patch=${t.patch}(${t.patchCompleteness}) cdp=${t.cdp}(${t.cdpCompleteness}) union=${t.union} | cookies:${t.cookiesCdpTotal}(httpOnly=${t.cookiesHttpOnly})`);
}
console.log('\n===== 13 联动断言（storage/token 原值零明文）=====');
let allPass = true;
for (const a of assertion) {
  const ok = a.pass && a.secretLeakTotal === 0;
  if (!ok) allPass = false;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${a.file} leak=${a.secretLeakTotal} scans=${a.filesScanned} fpTotal=${a.fingerprintForm.total} malformed=${a.fingerprintForm.malformed}`);
}
console.log('\n结论: ' + (allPass ? '零明文断言全部 PASS ✅' : '存在泄漏 FAIL ❌'));
fs.writeFileSync(path.join(ANALYSIS, '_summary.txt'), `assertionAllPass=${allPass}\nconsoleFiles=${consoleStats.length}\nstorageFiles=${storageStats.length}\n`);
