/**
 * assert-a1-a12.js — 工单22 Vertical Slice 放行闸机器断言 A1–A12（plan §4）
 *
 * 复用纪律（不复制既有断言实现）：
 *   - A1/A2 零明文：require 工单13 `assert-no-plaintext.js` 的 `assertNoPlaintextSecrets`；
 *   - A3 证据可达：require 工单14 `assert-evidence-reachable.js` 的 `assertEvidenceReachable`；
 *   - A4/A5/A6/A7/A8/A9/A11/A12 本脚本按 schema-v0.1 契约自行实现（seq 单调、首行 meta.session、
 *     ref 可达、download 回指、resultUnobserved 不出现、meta.seal 自洽、普通业务字段仍在、体积/耗时统计）；
 *   - A10 kill -9 强杀：**独立起一次采集**（不污染主 run），中途 taskkill /F 强杀，再整理，验证 Session 可读。
 *
 * 每条断言输出**具体数值**（不是只有 PASS/FAIL）。
 *
 * 用法：
 *   node scripts/assert-a1-a12.js <runId|runDir> [--skip-a10] [--json <报告文件>]
 * 产物：控制台逐条数值报告；--json 时同时落盘结构化 JSON。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const PROTOS = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes';
const ROOT_OUT = 'D:/development/网页采集/out';
const HERE = path.join(__dirname, '..');

const { assertNoPlaintextSecrets } = require(path.join(PROTOS, '13-capture-time-suppression', 'assert-no-plaintext.js'));
const { assertEvidenceReachable } = require(path.join(PROTOS, '14-evidence-bundle', 'assert-evidence-reachable.js'));
const { DEMO } = require(path.join(HERE, 'target', 'server.js'));

// ---------------------------------------------------------------- 工具
function readManifest(runDir) {
  try { return JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')); } catch (e) { return null; }
}
function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function exists(p) { try { fs.statSync(p); return true; } catch (e) { return false; } }
function readTimeline(runDir) {
  const f = path.join(runDir, 'raw', 'timeline.ndjson');
  const rows = [];
  let bad = 0;
  if (!exists(f)) return { rows, bad, file: f };
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch (e) { bad++; }
  }
  return { rows, bad, file: f };
}
function dirSize(target) {
  let total = 0, files = 0;
  if (!exists(target)) return { bytes: 0, files: 0 };
  const st0 = fs.statSync(target);
  if (st0.isFile()) return { bytes: st0.size, files: 1 };
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p); else { total += st.size; files++; }
    }
  };
  walk(target);
  return { bytes: total, files };
}
function sha8(v) { return crypto.createHash('sha256').update(String(v)).digest('hex').slice(0, 8); }
function countOccurrences(hay, needle) {
  if (!needle) return 0;
  let n = 0, i = hay.indexOf(needle);
  while (i !== -1) { n++; i = hay.indexOf(needle, i + needle.length); }
  return n;
}
function collectText(dir, acc) {
  acc = acc || { text: '', files: 0 };
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) collectText(p, acc);
    else if (e.isFile()) {
      const buf = fs.readFileSync(p);
      if (buf.includes(0x00)) continue;   // 二进制跳过（截图/视频）
      acc.text += buf.toString('utf8') + '\n';
      acc.files++;
    }
  }
  return acc;
}
function resolveRunDir(arg) {
  if (!arg) return null;
  if (exists(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(ROOT_OUT, arg);
  return exists(p) ? p : null;
}

// ---------------------------------------------------------------- 断言结果容器
const RESULTS = [];
function record(id, title, pass, numbers, note, ref, degraded) {
  RESULTS.push({ id, title, pass, degraded: !!degraded, numbers, note: note || '', ref: ref || '' });
  const tag = pass === true ? 'PASS' : pass === false ? 'FAIL' : (degraded ? 'DEGRADED' : 'N/A');
  console.log('\n[' + id + '] ' + title + '  → ' + tag);
  console.log('     数值: ' + JSON.stringify(numbers));
  if (note) console.log('     说明: ' + note);
  if (ref && pass === false) console.log('     回指: ' + ref);
}

// ---------------------------------------------------------------- 秘密/业务样本（取自靶场真值）
const SECRET_CHECKS = [
  { name: 'Authorization Bearer JWT', value: DEMO.jwt, canonical: 'Bearer ' + DEMO.jwt, shape: 'bearer' },
  { name: '登录响应 JWT', value: DEMO.jwt, canonical: DEMO.jwt, shape: 'jwt' },
  { name: '会话 Cookie session_id', value: DEMO.sessionCookie, canonical: DEMO.sessionCookie, shape: null },
  { name: '登录密码（占位符）', value: DEMO.password, mode: 'placeholder', placeholder: '<password>' },
];
const BUSINESS_CHECKS = [
  { name: '订单号 order_no(32位)', value: DEMO.orderNo32 },
  { name: '客户名', value: DEMO.customer },
  { name: '金额', value: DEMO.amount },
];

// 高危秘密类目「零明文」独立全量扫描集合（含未实际发送的 API Key，作纯明文反证）
const ALL_SECRET_VALUES = [
  { name: 'password', value: DEMO.password },
  { name: 'jwt', value: DEMO.jwt },
  { name: 'jwt_signature', value: 'DEMO_SIGNATURE_0000' },
  { name: 'session_cookie', value: DEMO.sessionCookie },
  { name: 'api_key', value: DEMO.apiKey },
];

// ---------------------------------------------------------------- A1 / A2
function runZeroPlaintext(dir, label, business) {
  const r = assertNoPlaintextSecrets(dir, SECRET_CHECKS, { business: business || [] });
  // 独立全量明文扫描（不依赖指纹存在性）
  const scan = collectText(dir);
  const leaks = ALL_SECRET_VALUES.map((s) => ({ name: s.name, hits: countOccurrences(scan.text, s.value) }));
  const leakTotal = leaks.reduce((a, x) => a + x.hits, 0);
  const numbers = {
    dir,
    filesScanned: r.filesScanned, binarySkipped: r.binarySkipped,
    secretLeakTotal: r.summary.secretLeakTotal,
    independentLeakTotal: leakTotal,
    perSecret: r.secretResults.map((s) => ({ name: s.name, leak: s.leakHits, fpPresent: s.fpPresent, mediaWithFp: s.mediaWithFp })),
    fingerprints: r.fingerprintForm,
    business: r.businessResults.map((b) => ({ name: b.name, hits: b.hits })),
    independentLeaks: leaks,
  };
  return { pass: r.pass && leakTotal === 0, numbers, r };
}

// ---------------------------------------------------------------- A3
function runEvidence(runDir, bundleAnalysisDir) {
  if (!exists(bundleAnalysisDir)) return { pass: false, numbers: { bundleAnalysisDir, exists: false } };
  // 【D3】提供 A 类时间线，启用 14 的 H 项（raw→包 kind 覆盖，堵「raw 有、包内缺」盲区）。
  const rawTimeline = path.join(runDir, 'raw', 'timeline.ndjson');
  const r = assertEvidenceReachable(bundleAnalysisDir, { rawTimeline });
  return {
    pass: !!r.pass,
    numbers: {
      bundleAnalysisDir,
      filesScanned: r.filesScanned,
      checks: (r.checks || []).map((c) => ({ name: c.name, pass: c.pass, detail: c.detail })),
      danglingRefs: (r.danglingRefs || []).length,
      seqRefDangling: (r.seqRefDangling || []).length,
      seqRefDanglingDetail: (r.seqRefDangling || []).map((d) => ({ from: d.from, seq: d.seq })),
      actionKindMismatches: (r.actionKindMismatches || []).length,
      actionKindMismatchDetail: (r.actionKindMismatches || []).map((d) => ({ from: d.from, declared: d.declared, bundleRows: d.bundleRows })),
      // H 项（raw→包 kind 覆盖）：rawKindMissing=kind 级缺失；rawKindMissingSeqs=seq 级缺失
      rawKindsEnumerated: r.rawKindsEnumerated,
      rawKindMissing: (r.rawKindMissing || []).length,
      rawKindMissingDetail: (r.rawKindMissing || []).map((m) => ({ kind: m.kind, file: m.file, rawCount: m.rawCount, rawSeqs: m.rawSeqs })),
      rawKindMissingSeqs: (r.rawKindMissingSeqs || []).length,
      rawKindMissingSeqsDetail: (r.rawKindMissingSeqs || []).map((m) => ({ kind: m.kind, missingCount: m.missingCount, rawSeqs: m.rawSeqs })),
      unanchoredShots: (r.unanchoredShots || []).length,
      unlistedScreenshots: (r.unlistedScreenshots || []).length,
      rawPointerHits: (r.rawPointerHits || []).length,
      seqIndexMismatches: (r.seqIndexMismatches || []).length,
      secretShapedHits: (r.secretShapedHits || []).length,
    },
  };
}

// ---------------------------------------------------------------- A4
function runTimelineIntegrity(runDir, rows) {
  const first = rows[0];
  const last = rows[rows.length - 1];
  // seq 单调
  let monotonic = true, seqBreaks = 0;
  for (let i = 0; i < rows.length; i++) { if (rows[i].seq !== i + 1) { monotonic = false; seqBreaks++; } }
  // 信封字段齐备
  const missing = rows.filter((r) => r.v !== 1 || typeof r.seq !== 'number' || !r.kind || typeof r.ts !== 'number' || typeof r.recv !== 'number' || !r.page);
  // ref 可达：shot.ref / struct.file / video.path / body ref.file / (shot.file)
  const refs = [];
  for (const r of rows) {
    if (r.shot && r.shot.file) refs.push({ seq: r.seq, kind: r.kind, ref: r.shot.file });
    if (r.struct && r.struct.file) refs.push({ seq: r.seq, kind: r.kind, ref: r.struct.file });
    if (r.kind === 'video.seg' && r.path) refs.push({ seq: r.seq, kind: r.kind, ref: r.path });
    if (r.kind === 'net.body' && r.ref && r.ref.file) refs.push({ seq: r.seq, kind: r.kind, ref: r.ref.file });
  }
  const dangling = refs.filter((x) => !exists(path.join(runDir, x.ref)));
  const numbers = {
    totalRows: rows.length, badJsonRows: rowsBadCount,
    firstKind: first && first.kind, lastKind: last && last.kind,
    seqMonotonic: monotonic, seqBreaks, envelopeMissing: missing.length,
    refsChecked: refs.length, refsDangling: dangling.length,
    kinds: rows.reduce((a, r) => (a[r.kind] = (a[r.kind] || 0) + 1, a), {}),
  };
  const pass = first && first.kind === 'meta.session' && monotonic && missing.length === 0 && dangling.length === 0;
  return { pass, numbers, dangling };
}
let rowsBadCount = 0;

// ---------------------------------------------------------------- A5
function runVideo(runDir, rows, sessionStartTs, sealTs) {
  const segs = rows.filter((r) => r.kind === 'video.seg');
  if (!segs.length) {
    // 【22 修复·R4/S3】去掉「无视频即 N/A 逃逸口」：未启用必须核 manifest 降级声明
    // （工单18 `manifest.degrade[]` / 工单04「通道启停与降级写明原因」；验收清单 §2.9）。
    const m = readManifest(runDir);
    const degrade = (m && Array.isArray(m.degrade)) ? m.degrade : [];
    const videoDegrades = degrade.filter((d) => d && /video/i.test(String(d.code || '') + ' ' + String(d.reason || '')));
    const videoChan = m && m.capture && m.capture.channels && m.capture.channels.video;
    // 仅「带原因的字符串档位」或 degrade[] 视频码算降级声明；裸 false（无原因）不算 ——
    // 21 定案「通道启停与降级须写明原因」，未启用却无原因 = FAIL。
    const channelDeclared = typeof videoChan === 'string' && videoChan !== 'enabled' && videoChan.trim() !== '';
    const declared = videoDegrades.length > 0 || channelDeclared;
    if (!declared) {
      return {
        pass: false,
        numbers: { videoEnabled: false, segs: 0, manifestDegrade: degrade.map((d) => d && d.code), videoChannel: videoChan },
        note: '视频未启用且 manifest 无降级声明（degrade[] 无 video.* 码、channels.video 未标停用）→ 判 FAIL',
        ref: '验收清单 §2.9 + 工单18 degrade[] + 工单04 Q1（通道启停须写明原因）',
      };
    }
    return {
      pass: null,
      degraded: true,
      numbers: { videoEnabled: false, segs: 0, manifestDegrade: videoDegrades.map((d) => ({ code: d.code, reason: d.reason, action: d.action })), videoChannel: videoChan },
      note: 'DEGRADED：视频未启用，manifest 已声明降级（' + (videoDegrades.map((d) => d.code).join(',') || 'channels.video=' + videoChan) + '）→ 降级通过（不判 FAIL，但非全通道成立）',
      ref: '验收清单 §2.9 + 工单18 degrade[]',
    };
  }
  const details = segs.map((s) => ({
    seg: s.seg, path: s.path, size: s.size, startMs: s.startMs, endMs: s.endMs,
    fileExists: exists(path.join(runDir, s.path)),
    fileBytes: exists(path.join(runDir, s.path)) ? fs.statSync(path.join(runDir, s.path)).size : 0,
    durationMs: s.endMs - s.startMs,
  }));
  // 相邻段间隔（单段时为 0）
  let maxGapMs = 0, gaps = [];
  for (let i = 1; i < segs.length; i++) {
    const g = segs[i].startMs - segs[i - 1].endMs;
    gaps.push(g); if (g > maxGapMs) maxGapMs = g;
  }
  const videoSpanMs = segs.length ? (segs[segs.length - 1].endMs - segs[0].startMs) : 0;
  const sessionMs = (sealTs && sessionStartTs) ? (sealTs - sessionStartTs) : null;
  const coveragePct = sessionMs ? Math.round((videoSpanMs / sessionMs) * 1000) / 10 : null;
  const allFilesOk = details.every((d) => d.fileExists && d.fileBytes > 0 && d.durationMs > 0);
  const gapOk = maxGapMs <= 1000;
  const covOk = coveragePct == null ? true : coveragePct >= 90;
  const numbers = {
    videoEnabled: true, segs: segs.length, maxAdjacentGapMs: maxGapMs, gaps,
    videoSpanMs, sessionMs, coveragePct,
    segments: details,
  };
  return { pass: allFilesOk && gapOk && covOk, numbers };
}

// ---------------------------------------------------------------- A6
function runDownload(runDir, rows) {
  const dl = rows.filter((r) => r.kind === 'download.record');
  if (!dl.length) return { pass: false, numbers: { downloadRows: 0 }, note: '未发现 download.record 行', ref: '工单15 可观测性（page/context on download）' };
  const byId = {};
  for (const r of dl) { (byId[r.downloadId] = byId[r.downloadId] || []).push(r); }
  const terminalStates = new Set(['finished', 'canceled', 'interrupted', 'failed']);
  const actionKinds = new Set(['click', 'input', 'change', 'submit', 'key', 'paste', 'focus', 'contextmenu', 'route', 'nav']);
  const rowsBySeq = new Map(rows.map((r) => [r.seq, r]));
  const perDownload = Object.entries(byId).map(([id, list]) => {
    const start = list.find((x) => x.state === 'started');
    const term = list.find((x) => terminalStates.has(x.state));
    const trig = start && start.triggerSeq != null ? rowsBySeq.get(start.triggerSeq) : null;
    const req = start && start.requestSeq != null ? rowsBySeq.get(start.requestSeq) : null;
    return {
      downloadId: id,
      states: list.map((x) => x.state),
      sourceType: start && start.sourceType,
      triggerSeq: start && start.triggerSeq,
      triggerKind: trig && trig.kind,
      triggerOk: !!trig && actionKinds.has(trig.kind),
      requestSeq: start && start.requestSeq,
      requestKind: req && req.kind,
      requestOk: start && start.requestSeq == null ? true : (!!req && req.kind === 'net.request'),
      terminal: term && term.state,
      size: (list.find((x) => x.state === 'finished') || {}).size || null,
    };
  });
  const ok = perDownload.some((d) => d.terminal === 'finished' && d.triggerOk && d.requestOk);

  // 【D3】A6 扩：raw 有下载 ⇒ 包内必须有（downloads.ndjson 行 + 六清单/coverage 可解析引用）
  const ba = path.join(runDir, 'bundle', 'analysis');
  const bundleCheck = checkDownloadInBundle(ba, rows);
  const numbers = { downloadRows: dl.length, downloads: perDownload, bundle: bundleCheck };
  return { pass: ok && bundleCheck.pass, numbers };
}

/** 【D3】包内下载证据与可解析引用核查（downloads.ndjson / coverage.downloads[].evidencePack / flows 步）。 */
function checkDownloadInBundle(bundleAnalysisDir, rows) {
  const out = { bundleAnalysisDir, bundleDownloadsFileExists: false, bundleRows: 0,
    bundleStates: [], coverageDownloads: 0, coverageRefsResolvable: 0, coverageRefsDangling: 0,
    flowsAnnotatedSteps: 0, downloadStateMismatches: [], pass: false };
  const rawDl = rows.filter((r) => r.kind === 'download.record');
  if (!rawDl.length) { out.note = 'raw 无 download.record，包内免检'; out.pass = true; return out; }
  const dlFile = path.join(bundleAnalysisDir, 'evidence', 'downloads.ndjson');
  out.bundleDownloadsFileExists = exists(dlFile);
  const bundleRowObjs = [];
  if (out.bundleDownloadsFileExists) {
    const txt = fs.readFileSync(dlFile, 'utf8').split('\n').filter((l) => l.trim());
    out.bundleRows = txt.length;
    for (const l of txt) {
      try { const j = JSON.parse(l); bundleRowObjs.push(j); out.bundleStates.push(j.state); }
      catch (e) { out.bundleStates.push(null); }
    }
  }
  const covPath = path.join(bundleAnalysisDir, 'coverage.json');
  if (exists(covPath)) {
    const cov = readJson(covPath);
    const dls = Array.isArray(cov.downloads) ? cov.downloads : [];
    out.coverageDownloads = dls.length;
    for (const d of dls) {
      for (const ref of d.evidencePack || []) {
        const m = String(ref).match(/^evidence\/([^#]+)#(\d+)$/);
        let ok = false;
        if (m) {
          const f = path.join(bundleAnalysisDir, 'evidence', m[1]);
          if (exists(f)) {
            ok = fs.readFileSync(f, 'utf8').split('\n').some((l) => { try { return JSON.parse(l).seq === Number(m[2]); } catch (e) { return false; } });
          }
        }
        if (ok) out.coverageRefsResolvable++; else out.coverageRefsDangling++;
      }
    }
  }
  const flowsPath = path.join(bundleAnalysisDir, 'flows.json');
  if (exists(flowsPath)) {
    const fl = readJson(flowsPath);
    for (const f of fl.flows || []) for (const s of f.steps || []) if (Array.isArray(s.downloads) && s.downloads.length) out.flowsAnnotatedSteps++;
  }
  // 【S-2/F-5】包内终态与 raw 一致：按 downloadId 比对状态序列——
  // ① 包内每个 downloadId 必须有行；② 终态必须与 raw 终态一致（raw finished ⇒ 包内也须 finished）；
  // ③ started/终态不得颠倒（包内 started 必须出现在终态之前）。堵「包内 finished 被改成 started」的逃逸口。
  const TERMINAL = new Set(['finished', 'canceled', 'interrupted', 'failed']);
  const orderStates = (list) => [...list].sort((a, b) => (a.seq || 0) - (b.seq || 0)).map((x) => x.state);
  const terminalOf = (states) => {
    const ts = [...states].reverse().find((s) => TERMINAL.has(s));
    return ts !== undefined ? ts : (states[states.length - 1] || null);
  };
  const byIdRaw = new Map();
  for (const r of rawDl) { if (!byIdRaw.has(r.downloadId)) byIdRaw.set(r.downloadId, []); byIdRaw.get(r.downloadId).push(r); }
  const byIdBundle = new Map();
  for (const r of bundleRowObjs) { if (!byIdBundle.has(r.downloadId)) byIdBundle.set(r.downloadId, []); byIdBundle.get(r.downloadId).push(r); }
  for (const [id, rawList] of byIdRaw) {
    const rawStates = orderStates(rawList);
    const bList = byIdBundle.get(id) || [];
    const bStates = orderStates(bList);
    const rawTerminal = terminalOf(rawStates), bTerminal = terminalOf(bStates);
    if (!bStates.length) { out.downloadStateMismatches.push({ downloadId: id, reason: '包内无该 downloadId 行', rawStates, bundleStates: bStates }); continue; }
    if (rawTerminal !== bTerminal) {
      out.downloadStateMismatches.push({ downloadId: id, reason: `终态不一致：raw=${rawTerminal} 包内=${bTerminal}`, rawStates, bundleStates: bStates });
      continue;
    }
    const bStart = bStates.indexOf('started'), bTerm = bStates.findIndex((s) => TERMINAL.has(s));
    if (bStart !== -1 && bTerm !== -1 && bStart > bTerm) {
      out.downloadStateMismatches.push({ downloadId: id, reason: '包内 started 晚于终态（started→finished 颠倒）', rawStates, bundleStates: bStates });
    }
  }
  // 通过 = 包内有 downloads.ndjson 行（含 raw 各态）+ coverage 至少一条引用且全可解析 + 包内终态与 raw 一致
  out.pass = out.bundleRows >= rawDl.length && out.coverageDownloads > 0 && out.coverageRefsDangling === 0
    && out.coverageRefsResolvable > 0 && out.downloadStateMismatches.length === 0;
  return out;
}

// ---------------------------------------------------------------- A7
function runResultObserved(runDir, rows) {
  const flowsPath = path.join(runDir, 'analysis', 'flows.json');
  const covPath = path.join(runDir, 'analysis', 'coverage.json');
  if (!exists(flowsPath)) return { pass: false, numbers: { flowsExists: false }, ref: '工单09 M3 / 19 / 23' };
  const flows = readJson(flowsPath);
  const coverage = exists(covPath) ? readJson(covPath) : null;
  let submitSteps = 0, withEvidence = 0, unobserved = 0, resultEvidenceSteps = [];
  for (const f of flows.flows || []) {
    for (const s of f.steps || []) {
      if (s.submit) {
        submitSteps++;
        if (s.resultUnobserved) unobserved++;
        if (s.resultEvidence) { withEvidence++; resultEvidenceSteps.push({ segment: f.segment, step: s.idx, ...s.resultEvidence }); }
      }
    }
  }
  const gapUO = (coverage && coverage.gaps && coverage.gaps.resultUnobserved) ? coverage.gaps.resultUnobserved.length : 0;
  const afterRespSnaps = rows.filter((r) => r.kind === 'snap.mark' && r.why === 'after-response').length;
  // 【R5/F2】coverage 扩展在场性（§14-⑪/§2.11）：discovery[] / reportView 七类 / runs[]（09 stats/gaps 保留）
  const discoveryN = coverage && Array.isArray(coverage.discovery) ? coverage.discovery.length : 0;
  const reportViewKeys = coverage && coverage.reportView ? Object.keys(coverage.reportView) : [];
  const runsN = coverage && Array.isArray(coverage.runs) ? coverage.runs.length : 0;
  const cov09FieldsKept = !!(coverage && coverage.stats && coverage.gaps && coverage.knownBlindSpots);
  const numbers = {
    submitSteps, resultUnobserved: unobserved, resultEvidenceSteps: withEvidence, coverageGapResultUnobserved: gapUO,
    afterRespSnaps, evidence: resultEvidenceSteps,
    coverageExtension: { discovery: discoveryN, reportViewKeys, runs: runsN, cov09FieldsKept },
  };
  // 通过 = 查询类 submit 步未见独立结果态快照的情形为 0（19/23 生效）
  const pass = submitSteps > 0 && unobserved === 0 && gapUO === 0 && afterRespSnaps > 0;
  return { pass, numbers, ref: '工单19（capture 结果态保护）+ 工单23（M3 反证联动）' };
}

// ---------------------------------------------------------------- A8
function runSeal(runDir, rows) {
  const seal = rows.find((r) => r.kind === 'meta.seal');
  const last = rows[rows.length - 1];
  const isLast = !!seal && last && last.kind === 'meta.seal' && last.seq === seal.seq;
  const countConsistent = !!seal && seal.count === rows.length - 1;
  const m = readManifest(runDir);
  const organizeOk = !!(m && m.organize && m.organize.status === 'ok');
  const zipExists = !!(m && m.export && m.export.zip && exists(path.join(runDir, m.export.zip)));
  const bundleIndex = exists(path.join(runDir, 'bundle', 'analysis', 'index.json'));
  const numbers = {
    sealSeq: seal && seal.seq, sealReason: seal && seal.reason, sealCount: seal && seal.count,
    totalRows: rows.length, sealIsLastRow: isLast, countConsistent,
    organizeStatus: m && m.organize && m.organize.status,
    exportStatus: m && m.export && m.export.status,
    zipBytes: m && m.export && m.export.zipBytes, zipExists, bundleIndex,
  };
  return { pass: isLast && countConsistent && organizeOk && zipExists && bundleIndex, numbers };
}

// ---------------------------------------------------------------- A9
function runOneShot(runDir) {
  const m = readManifest(runDir);
  const cap = (m && m.capture) || {};
  // 真人路径判据（读 manifest 采集段）：stopMode=manual 且 demoActions=false 且 headless=false
  // → 本次会话由真人手动结束/操作，非 demo 自动驱动；据此把 A9 从"仅机器口径"升级为"含真人路径"。
  const humanPath = cap.stopMode === 'manual' && cap.demoActions === false && cap.headless === false;
  const numbers = {
    scope: humanPath ? 'human-path（真人操作路径已执行）' : 'machine-only（机器一键编排，非真人 HITL）',
    stopMode: cap.stopMode, demoActions: cap.demoActions, headless: cap.headless,
    captureReady: !!cap.ready,
    captureStatus: cap.status,
    sealReason: cap.sealReason,
    organizeStatus: m && m.organize && m.organize.status,
    exportStatus: m && m.export && m.export.status,
    degraded: m && m.organize && m.organize.degraded,
    note: humanPath
      ? '【口径说明】本次为**真人路径**：manifest.capture 记 stopMode=manual + demoActions=false + headless=false，' +
        '会话由真人手动操作并由悬浮「结束采集」收尾（sealReason=' + cap.sealReason + '），随后 run-session 一键编排完成整理与出包。' +
        '整理/出包状态读 manifest 机器自报。'
      : '【口径说明】本次为 run-session.js 一键编排（采集→整理→证据包→zip）单次调用完成，属**机器口径**；' +
        '「真人双击 start.cmd + 人工操作一次」路径本次**未执行、未验证**（S4）。字段值全部读 manifest 机器自报，无独立证据。',
  };
  const pass = numbers.captureReady && numbers.captureStatus === 'sealed' && numbers.organizeStatus === 'ok' && numbers.exportStatus === 'ok';
  return { pass, numbers, scope: humanPath ? 'human-path' : 'machine-only' };
}

// ---------------------------------------------------------------- A11
function runBusinessPresent(runDir) {
  const scan = collectText(path.join(runDir, 'raw'));
  const list = BUSINESS_CHECKS.map((b) => ({ name: b.name, value: b.value, hits: countOccurrences(scan.text, b.value) }));
  // 业务备注由操作者当场输入、内容不固定，**不能硬编码 demo 文案**（否则真人 run 必然误 FAIL）。
  // 改为从时间线 action.note 行动态取实际文本，再回 raw 断言其原文仍在（反证未被过度拦截/改写）。
  // 未添加备注不算失败——A11 的命题是"没有过度拦截"，而非"必须留备注"。
  let noteRows = [];
  try {
    const tl = path.join(runDir, 'raw', 'timeline.ndjson');
    noteRows = fs.readFileSync(tl, 'utf8').split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter((o) => o && o.kind === 'action.note' && typeof o.note === 'string' && o.note.trim());
  } catch (e) { /* 读不到时间线则由下方 BUSINESS_CHECKS 结论决定 */ }
  const noteChecks = noteRows.map((o, i) => ({
    name: '业务备注 note#' + (i + 1), value: o.note, noteSeq: o.seq,
    hits: countOccurrences(scan.text, o.note),
  }));
  list.push(...(noteChecks.length ? noteChecks
    : [{ name: '业务备注 note', value: '(本次未添加，不判失败)', hits: null, optional: true }]));
  const pass = BUSINESS_CHECKS.every((b) => countOccurrences(scan.text, b.value) >= 1)
    && noteChecks.every((x) => x.hits >= 1);
  return { pass, numbers: { filesScanned: scan.files, business: list, notesFound: noteChecks.length } };
}

// ---------------------------------------------------------------- A12
function runVolumeTiming(runDir, rows) {
  const m = readManifest(runDir);
  const raw = path.join(runDir, 'raw');
  const sizes = {
    timeline: dirSize(path.join(raw, 'timeline.ndjson')),
    blobsShot: dirSize(path.join(raw, 'blobs', 'shot')),
    blobsStruct: dirSize(path.join(raw, 'blobs', 'struct')),
    blobsVideo: dirSize(path.join(raw, 'blobs', 'video')),
    blobsBody: dirSize(path.join(raw, 'blobs', 'body')),
    logs: dirSize(path.join(raw, 'logs')),
    rawTotal: dirSize(raw),
    analysis: dirSize(path.join(runDir, 'analysis')),
    bundle: dirSize(path.join(runDir, 'bundle')),
  };
  const numbers = {
    bytes: sizes,
    organizeDurationMs: m && m.organize && m.organize.durationMs,
    exportDurationMs: m && m.export && m.export.durationMs,
    zipBytes: m && m.export && m.export.zipBytes,
    bundleBytes: m && m.export && m.export.bundleBytes,
    captureEvents: m && m.capture && m.capture.events,
    totalRows: rows.length,
    contentFingerprint: m && m.organize && m.organize.determinism && m.organize.determinism.contentFingerprint,
  };
  return { pass: true, numbers }; // A12 只记录数值
}

// ---------------------------------------------------------------- A10（独立强杀 run）
function runKill9() {
  const { startTarget } = require(path.join(HERE, 'target', 'server.js'));
  return startTarget().then((target) => new Promise((resolve) => {
    const preExisting = new Set(fs.existsSync(ROOT_OUT) ? fs.readdirSync(ROOT_OUT) : []);
    const child = spawn(process.execPath, [path.join(HERE, 'src', 'capture-child.js'), '--url', target.mainBase + 'login', '--stop', 'manual', '--demo-actions'], { stdio: ['pipe', 'inherit', 'inherit'] });
    const start = Date.now();
    const KILL_TIMEOUT_MS = 30000;   // 中后段才动手，给足采集时间
    let runDir = null, killReason = null, preKillRows = 0, preKillSnaps = 0;
    const iv = setInterval(() => {
      // 【22 修复·R4/S8】定位新 run 目录，等到「含快照/结构的中后段」再强杀：
      // 原实现只等 8 行（崩溃发生在 14/84 行早期），产出的 analysis 为空档，判据偏弱。
      // 现改为：出现 ≥3 张 snap.mark（快照/结构已落）或 ≥8 条业务事件，或 30s 超时兜底。
      try {
        const dirs = fs.readdirSync(ROOT_OUT).filter((d) => d.startsWith('run-') && !preExisting.has(d)).sort();
        if (dirs.length) runDir = path.join(ROOT_OUT, dirs[dirs.length - 1]);
        if (runDir) {
          const tf = path.join(runDir, 'raw', 'timeline.ndjson');
          let rows = [];
          if (exists(tf)) {
            rows = fs.readFileSync(tf, 'utf8').split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
          }
          const snaps = rows.filter((r) => r.kind === 'snap.mark').length;
          const biz = rows.filter((r) => ['click', 'input', 'change', 'submit', 'nav', 'paste', 'key'].includes(r.kind)).length;
          const timeout = Date.now() - start > KILL_TIMEOUT_MS;
          if (snaps >= 3 || biz >= 8 || timeout) {
            clearInterval(iv);
            preKillRows = rows.length; preKillSnaps = snaps;
            killReason = snaps >= 3 ? `snap.mark>=3（实际 ${snaps}）` : biz >= 8 ? `业务事件>=8（实际 ${biz}）` : `超时兜底 ${KILL_TIMEOUT_MS}ms`;
            const pid = child.pid;
            try { spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore' }); } catch (e) {}
            setTimeout(() => {
              try { target.mainServer.close(); target.iframeServer.close(); } catch (e) {}
              // 整理
              const org = spawnSync(process.execPath, [path.join(HERE, 'src', 'organize-cli.js'), runDir], { encoding: 'utf8' });
              const rowsAfter = exists(path.join(runDir, 'raw', 'timeline.ndjson'))
                ? fs.readFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), 'utf8').split('\n').filter((l) => l.trim()).length : 0;
              const m = readManifest(runDir);
              const seal = m && m.organize && m.organize.seal;
              const indexExists = exists(path.join(runDir, 'analysis', 'index.json'));
              // 【22 修复·R4/S8】analysis 非空档：identities/steps/snaps 至少各有一项成立，证明「含结构的中后段崩溃仍可恢复」
              let ids = 0, steps = 0, snaps = 0;
              if (indexExists) {
                try {
                  const ai = readJson(path.join(runDir, 'analysis', 'index.json'));
                  ids = (ai.summary && ai.summary.pages && ai.summary.pages.identities) || 0;
                  steps = (ai.summary && ai.summary.flows && ai.summary.flows.steps) || 0;
                  snaps = (ai.summary && ai.summary.snapshots && ai.summary.snapshots.snaps) || 0;
                } catch (e) { /* 空档 */ }
              }
              const analysisNonEmpty = ids > 0 && steps > 0 && snaps > 0;
              const pass = org.status === 0 && indexExists && analysisNonEmpty;
              resolve({
                pass, numbers: {
                  isolatedRunId: path.basename(runDir), killReason, rowsAtKill: preKillRows, snapsAtKill: preKillSnaps,
                  rowsAfterOrganize: rowsAfter,
                  organizeExit: org.status, analysisIndex: indexExists,
                  analysisNonEmpty, analysisCounts: { identities: ids, steps, snaps },
                  degraded: m && m.organize && m.organize.degraded,
                  sealRepaired: seal && seal.repaired, sealReason: seal && seal.reason,
                  captureStatus: m && m.capture && m.capture.status,
                  rawErrors: !!(m && m.organize && m.organize.error),
                },
                note: '独立于主 run（不污染）；taskkill /F /T 强杀于中后段（' + killReason + '）后走 21 seal-repair + organize；判据=崩溃后仍可恢复且 analysis 非空档（identities/steps/snaps 均 >0）。',
              });
            }, 800);
          }
        }
      } catch (e) { /* ignore */ }
    }, 300);
  })).catch((e) => ({ pass: false, numbers: { error: String(e && e.message || e) } }));
}

// ---------------------------------------------------------------- main
async function main() {
  const args = process.argv.slice(2);
  const skipA10 = args.includes('--skip-a10');
  const jsonIdx = args.indexOf('--json');
  const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null;
  const runArg = args.find((a) => !a.startsWith('--') && a !== jsonOut);
  const runDir = resolveRunDir(runArg);
  if (!runDir) { console.error('用法: node scripts/assert-a1-a12.js <runId|runDir> [--skip-a10] [--json <file>]'); process.exit(2); }
  const runId = path.basename(runDir);

  console.log('================================================================');
  console.log(' 工单22 Vertical Slice · A1–A12 机器断言');
  console.log(' run: ' + runId);
  console.log(' dir: ' + runDir);
  console.log(' 时间: ' + new Date().toISOString());
  console.log('================================================================');

  const t = readTimeline(runDir);
  rowsBadCount = t.bad;
  const rows = t.rows;
  const first = rows[0], last = rows[rows.length - 1];
  const sessionStartTs = first && first.ts;
  const sealTs = last && last.kind === 'meta.seal' ? last.ts : (rows.find((r) => r.kind === 'meta.seal') || {}).ts;

  // A1 raw 零明文
  {
    const x = runZeroPlaintext(path.join(runDir, 'raw'), 'raw', BUSINESS_CHECKS);
    record('A1', 'raw/ 全量字节扫高危秘密原值（密码/Authorization/Cookie/Token/JWT/Bearer）命中=0', x.pass, x.numbers, x.pass ? '零明文 + 指纹落盘 + 业务字段保留' : '见 perSecret/independentLeaks', '工单13 / ADR-0002');
  }
  // A2 analysis 零明文（同时扫 analysis/ 与 bundle/analysis/）
  // 判据（plan §4 / 验收清单 §2.10 判据②）只要求「原值命中=0」；指纹落盘形态是 A 类判据（A1 已覆盖）。
  {
    const scanAnalysis = collectText(path.join(runDir, 'analysis'));
    const scanBundle = exists(path.join(runDir, 'bundle', 'analysis')) ? collectText(path.join(runDir, 'bundle', 'analysis')) : null;
    const leaksOf = (scan) => ALL_SECRET_VALUES.map((s) => ({ name: s.name, hits: countOccurrences(scan.text, s.value) }));
    const la = leaksOf(scanAnalysis), lb = scanBundle ? leaksOf(scanBundle) : null;
    const totA = la.reduce((a, x) => a + x.hits, 0);
    const totB = lb ? lb.reduce((a, x) => a + x.hits, 0) : 0;
    const pass = totA === 0 && totB === 0;
    record('A2', 'analysis/（及外发 bundle/analysis/）全量字节扫同类原值命中=0', pass, {
      analysisFilesScanned: scanAnalysis.files, analysisLeakTotal: totA, analysisPerSecret: la,
      bundleFilesScanned: scanBundle ? scanBundle.files : 0, bundleLeakTotal: totB, bundlePerSecret: lb,
    }, '', '工单10/13 · 验收清单 §2.10 判据②');
  }
  // A3 证据可达
  {
    const x = runEvidence(runDir, path.join(runDir, 'bundle', 'analysis'));
    record('A3', '无 raw 环境逐条验证 pages/flows/endpoints/correlation evidence 可达（悬空=0）+ raw→包 kind 覆盖', x.pass, x.numbers, '', '工单14 / ADR-0003 / 15（H 项）');
  }
  // A4 时间线完整性
  {
    const x = runTimelineIntegrity(runDir, rows);
    record('A4', '首行 meta.session、seq 单调、信封齐备、ref 可达（shot/struct/body/video）', x.pass, x.numbers, x.dangling.length ? JSON.stringify(x.dangling.slice(0, 5)) : '', '工单04 / schema-v0.1 F2/F3/F7');
  }
  // A5 视频
  {
    const x = runVideo(runDir, rows, sessionStartTs, sealTs);
    record('A5', '视频分段相邻间隔≤1s、覆盖会话≥90%', x.pass, x.numbers, x.note || '', '工单03/12 T4 + 18 degrade[]', x.degraded);
  }
  // A6 下载
  {
    const x = runDownload(runDir, rows);
    record('A6', '存在 download.* 行，可回指触发它的 action 与 net.request', x.pass, x.numbers, x.note || '', '工单15');
  }
  // A7 结果态
  {
    const x = runResultObserved(runDir, rows);
    record('A7', '查询后的表格刷新存在独立快照（resultUnobserved 不出现）', x.pass, x.numbers, x.note || '', '工单19/23 + 验收清单 §2.8⑥');
  }
  // A8 seal 自洽
  {
    const x = runSeal(runDir, rows);
    record('A8', 'meta.seal 存在且统计自洽；organize 成功；外发包生成', x.pass, x.numbers, '', '工单21/04 F2');
  }
  // A9 一键
  {
    const x = runOneShot(runDir);
    record('A9', '结束→出包全程无手工干预（一键编排）', x.pass, x.numbers,
      x.numbers.note, '工单21（口径=机器自报，真人/双击路径未验证）');
  }
  // A11 业务字段仍在
  {
    const x = runBusinessPresent(runDir);
    record('A11', '普通业务字段（订单号/人名/金额/备注）在 raw 中仍然存在（反证无过度拦截）', x.pass, x.numbers, '', '工单13');
  }
  // A12 体积/耗时
  {
    const x = runVolumeTiming(runDir, rows);
    record('A12', '体积与耗时记录（各通道体积占比、整理耗时、出包体积）', x.pass, x.numbers, '仅供记录，判定=N/A', '工单18');
  }
  // A10 强杀（独立 run）
  if (!skipA10) {
    console.log('\n[A10] 正在跑独立 kill -9 强杀实验（不污染主 run）…');
    const x = await runKill9();
    record('A10', 'kill -9 强杀后 Session 仍可读（独立 run）', x.pass, x.numbers, x.note || '', '工单21');
  } else {
    record('A10', 'kill -9 强杀后 Session 仍可读（独立 run）', null, { skipped: true }, '--skip-a10：本次未验证');
  }

  // ---- 汇总 ----
  const hard = RESULTS.filter((r) => r.pass !== null && r.id !== 'A12');
  const fails = hard.filter((r) => r.pass === false);
  const degraded = RESULTS.filter((r) => r.degraded);
  console.log('\n================================================================');
  console.log(' 汇总：' + RESULTS.map((r) => r.id + '=' + (r.pass === true ? 'PASS' : r.pass === false ? 'FAIL' : (r.degraded ? 'DEGRADED' : 'N/A'))).join(' '));
  console.log(' 硬断言 FAIL 数: ' + fails.length + (fails.length ? '（' + fails.map((f) => f.id).join(',') + '）' : ''));
  if (degraded.length) console.log(' 降级通过（DEGRADED，须在报告写清缺口与去向）: ' + degraded.map((d) => d.id).join(','));
  console.log(' 放行（A1–A11 全 PASS）: ' + (fails.length === 0 ? '是' : '否'));
  console.log('================================================================');

  if (jsonOut) {
    fs.writeFileSync(jsonOut, JSON.stringify({
      runId, runDir, generatedAt: Date.now(), results: RESULTS,
      failCount: fails.length,
    }, null, 1), 'utf8');
    console.log('结构化报告已落盘: ' + jsonOut);
  }
  process.exit(fails.length === 0 ? 0 : 1);
}

if (require.main === module) main().catch((e) => { console.error('断言脚本异常: ' + (e && e.stack || e)); process.exit(3); });
module.exports = { RESULTS, runVideo, runOneShot, checkDownloadInBundle };
