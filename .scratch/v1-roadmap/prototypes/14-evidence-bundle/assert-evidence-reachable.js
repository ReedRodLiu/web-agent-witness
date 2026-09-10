'use strict';
/**
 * assert-evidence-reachable.js — 工单 14 证据包自包含断言（形态参考工单 13 assertNoPlaintextSecrets）
 *
 * 判据（ADR-0003）：可访问、自洽、两跳以内可读到。
 * 断言内容：
 *   A. 入口声明：analysis/index.json 有 selfContained:true、entries.evidence、evidence.index 指向存在的 evidence/index.json；
 *   B. 双写可达：六清单（pages/flows/endpoints/correlation）每条 evidencePack / actionPack / reqPack 引用
 *      `evidence/<file>#<seq>` → 文件存在且该 seq 行确实在该文件中（悬空=0）；
 *   C. 视觉锚点：page-states.ndjson 每行 shot/struct ref 在包内真实存在；
 *   D. 复核定位：screenshots/ 内每个文件都能在 redaction/review-checklist.md 中被定位（10 定案衔接）；
 *   E. 无 A 类依赖：全部文本文件中不得出现 raw/blobs、raw/timeline、raw/meta、raw/logs 实指路径；
 *   F. seq 索引自洽：evidence/index.json.seqIndex 声明的文件与 seq 区间与实际文件内容一致。
 *   G. 脱敏完整性抽查（六清单 + evidence 文本层）：全文本扫描三类凭证/会话原值形态零命中——
 *      ① JWT 三段式（VR05 形态）；② Bearer 凭证（VR06 形态）；③ sugsid 类会话参数明文原值
 *      （sugsid=<纯数字/逗号数字串>；sha256 指纹形态 sha256%3A… 放行，规则串本身不含 '=' 不误伤）。
 *   H. 【14 修复·F2/D3】raw→包 kind 覆盖：枚举 raw 全部 kind，对契约必发集（action.* / net.request|
 *      response|failed / snap.mark / download.record）断言「raw 存在 ⇒ 包内存在且 seq 可解析」；
 *      需 opts.rawTimeline（或 CLI --raw）提供 A 类时间线，未提供则该项 SKIP（不判 FAIL）。
 *
 * 用法：
 *   node assert-evidence-reachable.js <analysisDir> [--raw <timelinePath>]   # 自跑并打印报告，exit 0/1
 *   const { assertEvidenceReachable } = require('./assert-evidence-reachable');
 *   const r = assertEvidenceReachable(bundleDir, { rawTimeline });   // 供工单 22（Vertical Slice）复用
 */
const fs = require('fs');
const path = require('path');
// 【14 修复·F2/D3】契约要求的「raw 有 ⇒ 包内必须有」kind→落点映射（单一来源：build-evidence.js）。
const { REQUIRED_KIND_FILE } = require('./build-evidence');

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function exists(p) { try { fs.statSync(p); return true; } catch (e) { return false; } }

// G 项凭证/会话原值形态抽查（脱敏完整性）：指纹/掩码形态（如 sha256%3A…）不在命中范围
const SECRET_SHAPES = [
  { id: 'jwt', re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/ },
  { id: 'bearer', re: /Bearer\s+[A-Za-z0-9._-]{16,}/ },
  { id: 'sugsid-raw', re: /[?&]sugsid=[0-9][0-9,]{15,}/ },
];

// E 项宿主绝对路径形态（盘符路径）：21 定案「凡进包文字一律不含路径字面量」。
// 前置否定断言避免误伤 http://127.0.0.1:3449/（前导为字母）。
const HOST_PATH_RE = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|?*]*/g;

function collectNdjsonSeqs(file) {
  const seqs = new Set();
  const text = fs.readFileSync(file, 'utf8');
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const j = JSON.parse(line); if (typeof j.seq === 'number') seqs.add(j.seq); } catch (e) { /* 坏行计为不可解析 */ }
  }
  return seqs;
}

/** 收集证据包内全部行的 seq→kind（用于 B2/B3 校验；seq 全局唯一）。 */
function collectNdjsonSeqKinds(file, seqKinds) {
  const text = fs.readFileSync(file, 'utf8');
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const j = JSON.parse(line); if (typeof j.seq === 'number') seqKinds.set(j.seq, j.kind); } catch (e) { /* 坏行 */ }
  }
  return seqKinds;
}

/**
 * 【14 修复·F1/S1】B2/B3 可达性扩展：不止 evidencePack/actionPack/reqPack。
 * 原 B 项只 gather 三类「包引用字符串」，漏掉了 flows/correlation/endpoints 里**直接写着数字 seq** 的字段
 * （submit.seq / resultEvidence.submitSeq / bySubmitSeq、*.actionSeq、forward[].reqSeq、triggeredBy[].actionSeq…），
 * 而这正是 22 主 run 的漏检点：包内 seq21 被 8 处数字引用却无正文，原断言仍判 PASS。
 * 本函数把这些数字引用逐条与「包内实际行 seq 集合」比对，解析不到即记入 danglingSeqRefs。
 * @returns {refs:string[], dangling:{from,seq}[]}
 */
function checkTimelineSeqRefs(analysisDir, listFiles, seqKinds) {
  const refs = [];
  const NUM_SEQ_KEY = /^(seq|[A-Za-z]+Seq|timelineNode)$/;
  // 【14 修复·F2/S-1】`seqs` 数组也是数字 seq 引用载体（coverage.downloads[].seqs[]，D2 新增交叉引用）。
  const SEQ_ARRAY_KEY = /^(evidence|snaps|candidates|seqs)$/;
  const walk = (node, file, where) => {
    if (node == null || typeof node !== 'object') return;
    // 形态示例行（如 evidence/index.json.shapes…demoRow，带 demo:true）不是真实引用，跳过不判悬空。
    if (node.demo === true) return;
    if (Array.isArray(node)) { node.forEach((x, i) => walk(x, file, `${where}[${i}]`)); return; }
    for (const [k, v] of Object.entries(node)) {
      const at = `${file}${where}.${k}`;
      if (NUM_SEQ_KEY.test(k) && typeof v === 'number' && Number.isInteger(v)) {
        refs.push({ from: at, seq: v });
      } else if (SEQ_ARRAY_KEY.test(k) && Array.isArray(v)) {
        v.forEach((x, i) => { if (typeof x === 'number' && Number.isInteger(x)) refs.push({ from: `${at}[${i}]`, seq: x }); });
      } else if (v && typeof v === 'object') {
        walk(v, file, `${where}.${k}`);
      }
    }
  };
  for (const f of listFiles) {
    const p = path.join(analysisDir, f);
    if (!exists(p)) continue;
    walk(readJson(p), f, '');
  }
  const dangling = refs.filter((r) => !seqKinds.has(r.seq));
  return { refs, dangling };
}

/** 【14 修复·F1/S1】B3：flows.step.actions{} 声明的动作 kind 计数，必须有对应的包内 action 行。 */
function checkFlowActionCounts(analysisDir, seqKinds) {
  const p = path.join(analysisDir, 'flows.json');
  if (!exists(p)) return [];
  const bundlesByKind = new Map();
  for (const kind of seqKinds.values()) bundlesByKind.set(kind, (bundlesByKind.get(kind) || 0) + 1);
  const AP = path.join(analysisDir, 'evidence/actions.ndjson');
  const actByKind = new Map();
  if (exists(AP)) {
    for (const line of fs.readFileSync(AP, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { const j = JSON.parse(line); if (j.kind) actByKind.set(j.kind, (actByKind.get(j.kind) || 0) + 1); } catch (e) { /* 坏行 */ }
    }
  }
  const mismatches = [];
  const doc = readJson(p);
  for (const fl of doc.flows || []) {
    for (const stp of fl.steps || []) {
      const acts = stp.actions || {};
      for (const [kind, n] of Object.entries(acts)) {
        if (!n) continue;
        const have = actByKind.get(kind) || 0;
        if (have === 0) mismatches.push({ from: `flows.segment${fl.segment}.step${stp.idx}.actions.${kind}`, declared: n, bundleRows: 0, reason: '包内无该 kind 的 action 行' });
        else if (n > have) mismatches.push({ from: `flows.segment${fl.segment}.step${stp.idx}.actions.${kind}`, declared: n, bundleRows: have, reason: '声明计数超过包内该 kind 行数' });
      }
    }
  }
  return mismatches;
}

/**
 * 【14 修复·F2/D3】raw→包 kind 覆盖：堵「raw 有、包内缺」的系统性盲区（首轮 F1 丢 action.submit 的同类）。
 * 枚举 raw timeline 的全部 kind；对契约要求必须外发的 kind 集合（REQUIRED_KIND_FILE）逐一断言：
 *   raw 中该 kind 存在 ⇒ 包内必须存在（≥1 行）且 raw 的每个 seq 都可在包内解析。
 * 缺失即 FAIL，输出 kind、应落文件、raw 行数 / raw seq 样例。
 * @param {string} rawTimelinePath A 类时间线路径；未提供则跳过（22 三条路径始终提供）
 * @param {Map<number,string>} bundleSeqKinds 包内全部行的 seq→kind
 */
function checkRawKindCoverage(rawTimelinePath, bundleSeqKinds) {
  if (!rawTimelinePath || !exists(rawTimelinePath)) {
    return { provided: false, rawKinds: new Map(), missingKinds: [], missingSeqs: [], rawTimelinePath: null };
  }
  const rawKinds = new Map(); // kind -> seq[]
  for (const line of fs.readFileSync(rawTimelinePath, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let j; try { j = JSON.parse(line); } catch (e) { continue; }
    if (typeof j.kind !== 'string') continue;
    if (!rawKinds.has(j.kind)) rawKinds.set(j.kind, []);
    if (typeof j.seq === 'number') rawKinds.get(j.kind).push(j.seq);
  }
  const bundleCount = new Map();
  for (const k of bundleSeqKinds.values()) bundleCount.set(k, (bundleCount.get(k) || 0) + 1);
  const missingKinds = [], missingSeqs = [];
  for (const [kind, seqs] of rawKinds) {
    if (!REQUIRED_KIND_FILE.has(kind)) continue;   // 只断言契约要求必发的 kind
    const file = REQUIRED_KIND_FILE.get(kind);
    if ((bundleCount.get(kind) || 0) === 0) {
      missingKinds.push({ kind, file, rawCount: seqs.length, rawSeqs: seqs.slice(0, 10) });
      continue;
    }
    const miss = seqs.filter((s) => !bundleSeqKinds.has(s));
    if (miss.length) missingSeqs.push({ kind, file, missingCount: miss.length, rawSeqs: miss.slice(0, 10) });
  }
  return { provided: true, rawKinds, missingKinds, missingSeqs, rawTimelinePath };
}

function assertEvidenceReachable(analysisDir, opts) {
  opts = opts || {};
  const r = {
    pass: false, analysisDir,
    checks: [], danglingRefs: [], unanchoredShots: [], unlistedScreenshots: [],
    rawPointerHits: [], seqIndexMismatches: [], secretShapedHits: [], filesScanned: 0,
    seqRefDangling: [], actionKindMismatches: [], hostPathHits: [],
    rawKindsEnumerated: 0, rawKindMissing: [], rawKindMissingSeqs: [],
  };
  const chk = (name, pass, detail) => r.checks.push({ name, pass, detail });

  // A. 入口声明
  const idxPath = path.join(analysisDir, 'index.json');
  if (!exists(idxPath)) { chk('A.index-exists', false, 'index.json 缺失'); return finalize(r); }
  const idx = readJson(idxPath);
  chk('A.selfContained-true', idx.selfContained === true, `selfContained=${JSON.stringify(idx.selfContained)}`);
  chk('A.entries-evidence', !!(idx.entries && idx.entries.evidence), `entries.evidence=${JSON.stringify(idx.entries && idx.entries.evidence)}`);
  chk('A.evidence-decl', !!(idx.evidence && idx.evidence.index), `evidence.index=${JSON.stringify(idx.evidence && idx.evidence.index)}`);
  const evIdxPath = path.join(analysisDir, idx.evidence && idx.evidence.index || 'evidence/index.json');
  // 【22 修复·R3】detail 用相对路径：本断言的结果会被 22 内联进外发 verify-report.json，
  // 若这里写绝对路径就会把宿主盘符/用户名/仓库路径带进包（S7）。相对 analysisDir 表述即可定位。
  chk('A.evidence-index-exists', exists(evIdxPath), path.join(idx.evidence && idx.evidence.index || 'evidence/index.json'));
  const evIdx = exists(evIdxPath) ? readJson(evIdxPath) : null;

  // 收集 ndjson seq 集（懒加载缓存）
  const seqCache = new Map();
  const seqsOf = (relFile) => {
    const abs = path.join(analysisDir, relFile);
    if (!exists(abs)) return null;
    if (!seqCache.has(relFile)) seqCache.set(relFile, collectNdjsonSeqs(abs));
    return seqCache.get(relFile);
  };

  // B. 双写引用逐条可达
  const refs = []; // {from, ref}
  const gather = (file, obj, fields) => {
    const p = path.join(analysisDir, file);
    if (!exists(p)) return;
    r.filesScanned++;
    const doc = readJson(p);
    const walk = (node, where) => {
      if (node == null || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach((x, i) => walk(x, `${where}[${i}]`)); return; }
      for (const [k, v] of Object.entries(node)) {
        if (fields.includes(k)) {
          if (typeof v === 'string') refs.push({ from: `${file}${where}.${k}`, ref: v });
          else if (Array.isArray(v)) v.forEach((x, i) => { if (typeof x === 'string') refs.push({ from: `${file}${where}.${k}[${i}]`, ref: x }); });
        } else if (typeof v === 'object') walk(v, `${where}.${k}`);
      }
    };
    walk(doc, '');
  };
  gather('pages.json', null, ['evidencePack']);
  gather('flows.json', null, ['evidencePack']);
  gather('endpoints.json', null, ['evidencePack']);
  gather('correlation.json', null, ['actionPack', 'reqPack']);
  // 【D2】coverage.json.downloads[].evidencePack（additive 下载汇总）同样逐条可达校验
  gather('coverage.json', null, ['evidencePack']);
  for (const { from, ref } of refs) {
    const m = ref.match(/^evidence\/([^#]+)#(\d+)$/);
    if (!m) { r.danglingRefs.push({ from, ref, reason: '引用格式不符合 evidence/<file>#<seq>' }); continue; }
    const rel = `evidence/${m[1]}`, seq = Number(m[2]);
    if (!exists(path.join(analysisDir, rel))) { r.danglingRefs.push({ from, ref, reason: '目标文件不存在' }); continue; }
    const seqs = seqsOf(rel);
    if (seqs && !seqs.has(seq)) r.danglingRefs.push({ from, ref, reason: 'seq 不在目标文件中' });
  }
  chk('B.double-write-reachable', r.danglingRefs.length === 0, `引用总数=${refs.length}，悬空=${r.danglingRefs.length}`);

  // B2/B3. 【14 修复·F1/S1】时间线数字 seq 引用可达 + flows 动作计数一致（原 B 项盲区）
  const evNd = exists(path.join(analysisDir, 'evidence'))
    ? fs.readdirSync(path.join(analysisDir, 'evidence')).filter((f) => f.endsWith('.ndjson')).sort()
    : [];
  const seqKinds = new Map();
  for (const f of evNd) collectNdjsonSeqKinds(path.join(analysisDir, 'evidence', f), seqKinds);
  // 【14 修复·F2/S-1】扫描清单扩为「全部六清单 + 顶层入口 + 证据包入口（含证据索引）」：
  // 此前只扫 flows/correlation/endpoints/pages，coverage.json 的 discovery[].interactions[].seq /
  // unmatchedInteractions[].seq / downloads[].triggerSeq|requestSeq / seqs[] 与 snapshots.json 的
  // groups[].repSeq|members[].seq 是盲区——这些引用一旦悬空断言仍 PASS。
  // 证据索引 evidence/index.json 也纳入（其 seqIndex 是区间声明而非逐条引用，shapes 示例行带 demo:true 已跳过）。
  const seqScanFiles = [
    'flows.json', 'correlation.json', 'endpoints.json', 'pages.json',
    'coverage.json', 'snapshots.json',
    'index.json', 'evidence/index.json',
  ];
  const seqRefRes = checkTimelineSeqRefs(analysisDir, seqScanFiles, seqKinds);
  r.seqRefDangling = seqRefRes.dangling.map((d) => ({ from: d.from, seq: d.seq, reason: 'seq 在证据包任何 ndjson 中都不存在' }));
  r.actionKindMismatches = checkFlowActionCounts(analysisDir, seqKinds);
  chk('B2.timeline-seq-refs-reachable', r.seqRefDangling.length === 0,
    `数字 seq 引用总数=${seqRefRes.refs.length}，包内解析不到=${r.seqRefDangling.length}`);
  chk('B3.flows-action-counts-consistent', r.actionKindMismatches.length === 0,
    `flows.step.actions{} 计数不符=${r.actionKindMismatches.length}`);

  // C. page-states 视觉锚点
  const psPath = path.join(analysisDir, 'evidence/page-states.ndjson');
  if (exists(psPath)) {
    r.filesScanned++;
    for (const line of fs.readFileSync(psPath, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      for (const key of ['shot', 'struct']) {
        if (row[key] && row[key].ref && !exists(path.join(analysisDir, row[key].ref))) r.unanchoredShots.push({ seq: row.seq, ref: row[key].ref });
      }
    }
  } else r.unanchoredShots.push({ seq: null, ref: 'evidence/page-states.ndjson 缺失' });
  chk('C.page-state-anchors', r.unanchoredShots.length === 0, `锚点缺失=${r.unanchoredShots.length}`);

  // D. screenshots 与复核清单互认
  const shotsDir = path.join(analysisDir, 'evidence/screenshots');
  const clPath = path.join(analysisDir, 'redaction/review-checklist.md');
  if (exists(shotsDir) && exists(clPath)) {
    const cl = fs.readFileSync(clPath, 'utf8');
    for (const f of fs.readdirSync(shotsDir)) {
      if (!cl.includes(`evidence/screenshots/${f}`)) r.unlistedScreenshots.push(f);
    }
    chk('D.review-checklist-covers', r.unlistedScreenshots.length === 0, `screenshots/ 共 ${fs.readdirSync(shotsDir).length} 个，清单未覆盖=${r.unlistedScreenshots.length}`);
  } else {
    chk('D.review-checklist-covers', false, `screenshots/ 存在=${exists(shotsDir)}，review-checklist.md 存在=${exists(clPath)}`);
  }

  // E. 无 A 类依赖（实指路径零命中） + G. 脱敏完整性抽查（同一轮文本扫描）
  const walkText = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'screenshots') walkText(p); continue; } // 二进制跳过
      if (!/\.(json|ndjson|md|txt)$/.test(e.name)) continue;
      r.filesScanned++;
      const text = fs.readFileSync(p, 'utf8');
      const hits = text.match(/raw\/(?:blobs|timeline|meta|logs)[^\s"']*/g);
      if (hits) r.rawPointerHits.push({ file: path.relative(analysisDir, p), hits: [...new Set(hits)].slice(0, 5) });
      // 【22 修复·R3】宿主绝对路径（盘符）同样不得出现
      const hostHits = text.match(HOST_PATH_RE);
      if (hostHits) r.hostPathHits.push({ file: path.relative(analysisDir, p), hits: [...new Set(hostHits)].slice(0, 5) });
      for (const shape of SECRET_SHAPES) {
        const m = text.match(new RegExp(shape.re.source, 'g'));
        if (m) r.secretShapedHits.push({ file: path.relative(analysisDir, p), shape: shape.id, samples: [...new Set(m)].slice(0, 3).map((s) => s.slice(0, 60)) });
      }
    }
  };
  walkText(analysisDir);
  chk('E.no-raw-pointers', r.rawPointerHits.length === 0 && r.hostPathHits.length === 0,
    `实指 raw 路径命中=${r.rawPointerHits.length}，宿主绝对路径命中=${r.hostPathHits.length}`);
  chk('G.redaction-completeness', r.secretShapedHits.length === 0, `JWT/Bearer/sugsid 原值形态命中=${r.secretShapedHits.length}`);

  // F. seqIndex 与实际一致
  if (evIdx && evIdx.seqIndex) {
    for (const [file, decl] of Object.entries(evIdx.seqIndex)) {
      const seqs = seqsOf(`evidence/${file}`);
      if (!seqs) { r.seqIndexMismatches.push({ file, reason: '声明的文件不存在' }); continue; }
      const min = Math.min(...seqs), max = Math.max(...seqs);
      if (decl.seqRange[0] !== min || decl.seqRange[1] !== max) r.seqIndexMismatches.push({ file, declared: decl.seqRange, actual: [min, max] });
    }
    chk('F.seq-index-consistent', r.seqIndexMismatches.length === 0, `不一致=${r.seqIndexMismatches.length}`);
  } else chk('F.seq-index-consistent', false, 'evidence/index.json.seqIndex 缺失');

  // H. 【14 修复·F2/D3】raw→包 kind 覆盖（系统性堵「raw 有、包内缺」）
  // 契约必发集：action.*（14 Answer 第 1 条）/ net.request|response|failed（必选=网络行）/
  // snap.mark（必选=页面状态）/ download.record（15 定案元数据外发 + 22 硬断言③）。
  const rawKindRes = checkRawKindCoverage(opts.rawTimeline, seqKinds);
  r.rawKindsEnumerated = rawKindRes.rawKinds.size;
  r.rawKindMissing = rawKindRes.missingKinds;
  r.rawKindMissingSeqs = rawKindRes.missingSeqs;
  if (!rawKindRes.provided) {
    chk('H.raw-kind-coverage', null, '未提供 raw/timeline.ndjson（opts.rawTimeline）——本次未验证 raw→包 kind 覆盖（1 参数即启用）');
  } else {
    const bad = rawKindRes.missingKinds.length + rawKindRes.missingSeqs.length;
    chk('H.raw-kind-coverage', bad === 0,
      `raw kind 数=${rawKindRes.rawKinds.size}，契约必发 kind 缺失/seq 缺失=${bad}` +
      (rawKindRes.missingKinds.length ? `；缺 kind=${rawKindRes.missingKinds.map((m) => m.kind).join(',')}` : '') +
      (rawKindRes.missingSeqs.length ? `；缺 seq kind=${rawKindRes.missingSeqs.map((m) => m.kind).join(',')}` : ''));
  }

  return finalize(r);
}

function finalize(r) {
  // 未提供的可选检查（pass=null，如未给 opts.rawTimeline）不参与判定，视为未验证而非失败。
  r.pass = r.checks.every((c) => c.pass === null || c.pass === true);
  return r;
}

function printReport(r) {
  console.log('\n===== 证据包自包含断言（assertEvidenceReachable）=====');
  console.log('包目录: ' + r.analysisDir);
  for (const c of r.checks) console.log(`  [${c.pass === true ? 'PASS' : c.pass === null ? 'SKIP' : 'FAIL'}] ${c.name}  ${c.detail}`);
  if (r.rawKindMissing && r.rawKindMissing.length) {
    console.log('  【H】raw 有但包内缺失的契约必发 kind:');
    for (const m of r.rawKindMissing) console.log(`    - kind=${m.kind} 应落=${m.file} raw行数=${m.rawCount} rawSeq样例=${JSON.stringify(m.rawSeqs)}`);
  }
  if (r.rawKindMissingSeqs && r.rawKindMissingSeqs.length) {
    console.log('  【H】包内缺失的具体 seq:');
    for (const m of r.rawKindMissingSeqs) console.log(`    - kind=${m.kind} 缺${m.missingCount}条 seq=${JSON.stringify(m.rawSeqs)}`);
  }
  if (r.danglingRefs.length) {
    console.log('  悬空引用明细（前 10）:');
    for (const d of r.danglingRefs.slice(0, 10)) console.log(`    - ${d.from} → ${d.ref}（${d.reason}）`);
  }
  if (r.seqRefDangling && r.seqRefDangling.length) {
    console.log('  时间线数字 seq 悬空明细（前 10）:');
    for (const d of r.seqRefDangling.slice(0, 10)) console.log(`    - ${d.from} → seq=${d.seq}（${d.reason}）`);
  }
  if (r.actionKindMismatches && r.actionKindMismatches.length) {
    console.log('  flows 动作计数不符明细: ' + JSON.stringify(r.actionKindMismatches.slice(0, 5)));
  }
  if (r.unanchoredShots.length) console.log('  视觉锚点缺失: ' + JSON.stringify(r.unanchoredShots.slice(0, 5)));
  if (r.unlistedScreenshots.length) console.log('  复核清单未覆盖: ' + r.unlistedScreenshots.slice(0, 5).join(', '));
  if (r.rawPointerHits.length) console.log('  raw 实指路径命中: ' + JSON.stringify(r.rawPointerHits.slice(0, 5)));
  if (r.hostPathHits && r.hostPathHits.length) console.log('  宿主绝对路径命中: ' + JSON.stringify(r.hostPathHits.slice(0, 5)));
  if (r.seqIndexMismatches.length) console.log('  seqIndex 不一致: ' + JSON.stringify(r.seqIndexMismatches.slice(0, 5)));
  if (r.secretShapedHits.length) console.log('  凭证/会话原值形态命中: ' + JSON.stringify(r.secretShapedHits.slice(0, 5)));
  console.log(`  扫描文件数: ${r.filesScanned}`);
  console.log('  结论: ' + (r.pass ? 'PASS（可访问、自洽、两跳引用零悬空）' : 'FAIL'));
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) { console.error('用法: node assert-evidence-reachable.js <analysisDir> [--raw <runDir>/raw/timeline.ndjson]'); process.exit(1); }
  const rawIdx = args.indexOf('--raw');
  const rawTimeline = rawIdx >= 0 ? args[rawIdx + 1] : null;
  const r = assertEvidenceReachable(dir, { rawTimeline });
  printReport(r);
  process.exit(r.pass ? 0 : 1);
}

module.exports = { assertEvidenceReachable, checkRawKindCoverage };
