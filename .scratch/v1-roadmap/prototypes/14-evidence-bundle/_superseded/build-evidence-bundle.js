'use strict';
/**
 * 证据包生成原型（工单 14 / ADR-0003）。
 *
 * 输入：
 *   --run <rawRunRoot>     原始采集目录（内含 raw/timeline.ndjson + raw/blobs/...）
 *   --analysis <dir>       可选的既有六清单（09 整理产物，只读复制后增强；不修改源文件）
 *   --out <dir>            输出的 analysis/ 根目录
 *   --runId <id>          覆盖 runId（当 raw 无 meta.session 时）
 *   --crop / --no-crop     截图裁剪（默认开：保留 important + 每身份代表，去冗余成员）
 *
 * 产出（落 --out）：
 *   index.json             （增强：selfContained:true + evidence 入口）
 *   pages.json / endpoints.json （evidence 双写：{raw:[seq], bundle:[路径]}）
 *   evidence/
 *     index.json           （全局证据索引，两跳可达：index.json → 此文件 → 具体证据文件）
 *     actions.json         （操作事件文本证据，含 click/input/key/paste/route/nav/storage/console）
 *     nets-<pgId>.json     （网络元数据证据，按页面身份分片；外部资源落 nets-external.json）
 *     structs/snap-<seq>.json （结构树证据，逐快照）
 *     shots/snap-<seq>.png     （页面截图证据，字节复制，不自动脱敏）
 *     bodies/body-<sha>.json  （网络 body 摘要：键结构 + 采样值，按需）
 *   redaction/
 *     rules.json           （规则快照，三件套之一，B 类自包含可复现）
 *     log.json             （脱敏日志：medium/where/rule/action/valueFp，不含原值）
 *     review-checklist.md  （截图人工复核清单：ref + 命中上下文）
 *
 * 纪律：只读复用 09/10/13 原型；不写 V1 框架；DEMO_* 假值，无真实凭证。
 * 用法：node build-evidence-bundle.js --run <raw> --out <analysisOut> [--analysis <six清单>] [--crop]
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./redact-export');

const argv = process.argv.slice(2);
function flag(name, def) {
  const i = argv.indexOf(name);
  if (i < 0) return def;
  if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) return true;
  return argv[i + 1];
}
const RUN = flag('--run');
const ANALYSIS_SRC = flag('--analysis', null);
const OUT = flag('--out');
const RUNID = flag('--runId', null);
const CROP = flag('--no-crop', false) ? false : true;

if (!RUN || !OUT) {
  console.error('用法: node build-evidence-bundle.js --run <rawRoot> --out <analysisOut> [--analysis <six清单>] [--crop|--no-crop]');
  process.exit(1);
}

const evDir = path.join(OUT, 'evidence');
const redDir = path.join(OUT, 'redaction');
fs.mkdirSync(path.join(evDir, 'structs'), { recursive: true });
fs.mkdirSync(path.join(evDir, 'shots'), { recursive: true });
fs.mkdirSync(path.join(evDir, 'bodies'), { recursive: true });
fs.mkdirSync(path.join(evDir, 'nets'), { recursive: true });
fs.mkdirSync(redDir, { recursive: true });

// ---- 1. 复制既有六清单（只读复用，不改动源）----
let analysisSrc = null;
if (ANALYSIS_SRC) {
  for (const f of fs.readdirSync(ANALYSIS_SRC)) {
    if (f.endsWith('.json')) fs.copyFileSync(path.join(ANALYSIS_SRC, f), path.join(OUT, f));
  }
  analysisSrc = ANALYSIS_SRC;
}

// ---- 2. 载入 raw ----
const tlPath = path.join(RUN, 'raw', 'timeline.ndjson');
const rawLines = fs.readFileSync(tlPath, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const first = rawLines.find((r) => r.kind === 'meta.session');
const runId = RUNID || (first && first.runId) || path.basename(RUN);

// 身份映射（用于网络分片 + 截图裁剪）：来自既有六清单 snapshots.json / pages.json
let keepShotSeqs = null; // Set，若裁剪
let pathToPg = {}; // path -> pgId
if (analysisSrc) {
  const snapPath = path.join(OUT, 'snapshots.json');
  if (fs.existsSync(snapPath)) {
    const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
    if (CROP && snap.groups) {
      keepShotSeqs = new Set();
      for (const g of snap.groups) {
        keepShotSeqs.add(g.repSeq);
        for (const m of g.members) if (m.important) keepShotSeqs.add(m.seq);
      }
    }
  }
  const pagesPath = path.join(OUT, 'pages.json');
  if (fs.existsSync(pagesPath)) {
    const pages = JSON.parse(fs.readFileSync(pagesPath, 'utf8'));
    for (const p of pages.pages || []) if (p.path) pathToPg[p.path] = p.id;
  }
}

// seq -> 结论映射（supports），来自 pages/endpoints evidence 数组
const seqToConclusions = {};
function mapEvidence(arr, ref) {
  if (!Array.isArray(arr)) return;
  for (const s of arr) {
    if (typeof s === 'number') (seqToConclusions[s] = seqToConclusions[s] || []).push(ref);
  }
}
if (fs.existsSync(path.join(OUT, 'pages.json'))) {
  const pages = JSON.parse(fs.readFileSync(path.join(OUT, 'pages.json'), 'utf8'));
  (pages.pages || []).forEach((p, i) => mapEvidence(p.evidence, `pages:${p.id || 'pg-' + (i + 1)}`));
}
if (fs.existsSync(path.join(OUT, 'endpoints.json'))) {
  const eps = JSON.parse(fs.readFileSync(path.join(OUT, 'endpoints.json'), 'utf8'));
  (eps.endpoints || []).forEach((e, i) => mapEvidence(e.evidence, `endpoints:#${i}`));
}

function pgIdForUrl(url) {
  try {
    const u = new URL(url);
    const p = u.pathname || '/';
    // 最长路径前缀匹配
    let best = null;
    for (const k of Object.keys(pathToPg)) {
      if (p === k || p.startsWith(k + '/') || k.startsWith(p + '/')) {
        if (!best || k.length > best.length) best = k;
      }
    }
    return best ? pathToPg[best] : 'external';
  } catch {
    return 'external';
  }
}

// ---- 3. 建立证据项 ----
const items = []; // {id, seqs, medium, file, supports, redacted, note}
const seqToFile = {}; // seq -> evidence 文件相对路径（用于六清单双写）

function addItem(id, seqs, medium, file, opts) {
  opts = opts || {};
  const supports = [];
  for (const s of seqs) for (const c of seqToConclusions[s] || []) if (!supports.includes(c)) supports.push(c);
  const item = { id, seqs, medium, file: file.replace(/\\/g, '/'), supports, redacted: !!opts.redacted, note: opts.note || '' };
  items.push(item);
  for (const s of seqs) seqToFile[s] = file.replace(/\\/g, '/');
  return item;
}

// ---- 3a. 操作事件 ----
const ACTION_KINDS = ['click', 'input', 'key', 'paste', 'route', 'nav', 'focus', 'action.submit', 'storage.set', 'console.log', 'action.note'];
const actionRows = rawLines.filter((r) => ACTION_KINDS.includes(r.kind));
if (actionRows.length) {
  const redacted = actionRows.map((r) => {
    const o = JSON.parse(JSON.stringify(r));
    if (o.fields) o.fields = R.redactJson(o.fields, 'action', 'action.fields');
    if (o.map) o.map = R.redactJson(o.map, 'storage', 'storage.map');
    if (o.text) o.text = R.redactText(o.text, 'console');
    return o;
  });
  const file = 'evidence/actions.json';
  fs.writeFileSync(path.join(OUT, file), JSON.stringify(redacted, null, 1));
  addItem('ev-actions', actionRows.map((r) => r.seq), 'actions', file, { redacted: true });
}

// ---- 3b. 网络元数据（按目标 host 分片；SPA 安全：身份按结构非 URL，host 分片不依赖身份解析）----
const netRows = rawLines.filter((r) => r.kind === 'net.request' || r.kind === 'net.response' || r.kind === 'net.failed' || r.kind === 'net.ws.open' || r.kind === 'net.ws.frame' || r.kind === 'net.ws.close');
const netByPg = {};
for (const r of netRows) {
  let host = 'unknown';
  try { host = new URL(r.url || (r.page && r.page.url) || '').host || 'unknown'; } catch {}
  host = host.replace(/[^a-zA-Z0-9_-]/g, '_');
  (netByPg[host] = netByPg[host] || []).push(r);
}
for (const pg of Object.keys(netByPg)) {
  const redacted = netByPg[pg].map((r) => {
    const o = JSON.parse(JSON.stringify(r));
    if (o.headers) o.headers = R.redactHeaders(o.headers, 'netHeader');
    if (o.url) o.url = R.redactUrl(o.url, 'netUrl');
    if (o.cookie) o.cookie = R.redactText(o.cookie, 'netHeader');
    // 精简体积：仅保留复核所需元数据字段
    const slim = {
      seq: o.seq, kind: o.kind, method: o.method, url: o.url, resourceType: o.resourceType,
      status: o.status, mimeType: o.mimeType, timing: o.timing, sizes: o.sizes,
      headers: o.headers, byActionSeq: o.byActionSeq, ts: o.ts,
    };
    return slim;
  });
  const file = `evidence/nets/nets-${pg}.json`;
  fs.writeFileSync(path.join(OUT, file), JSON.stringify(redacted, null, 1));
  addItem(`ev-nets-${pg}`, netByPg[pg].map((r) => r.seq), 'nets', file, { redacted: true });
}

// ---- 3c. 结构树（逐快照）+ 截图（字节复制，裁剪）----
const snapRows = rawLines.filter((r) => r.kind === 'snap.mark');
let shotOmitted = [];
for (const s of snapRows) {
  const seq = s.seq;
  // 结构树
  if (s.struct && s.struct.file) {
    const sp = path.join(RUN, s.struct.file);
    if (fs.existsSync(sp)) {
      const struct = JSON.parse(fs.readFileSync(sp, 'utf8'));
      const red = R.redactStruct(struct, 'struct');
      const file = `evidence/structs/snap-${seq}.json`;
      fs.writeFileSync(path.join(OUT, file), JSON.stringify(red, null, 1));
      addItem(`ev-struct-${seq}`, [seq], 'struct', file, { redacted: true });
    }
  }
  // 截图
  if (s.shot && s.shot.file) {
    const sp = path.join(RUN, s.shot.file);
    if (fs.existsSync(sp)) {
      if (keepShotSeqs && !keepShotSeqs.has(seq)) {
        shotOmitted.push({ seq, why: '冗余身份成员（截图裁剪），A 类留存；代表证据见同身份 repSeq' });
      } else {
        const file = `evidence/shots/snap-${seq}.png`;
        fs.copyFileSync(sp, path.join(OUT, file));
        const note = s.important ? 'important 快照（必留）' : (s.why || '');
        addItem(`ev-shot-${seq}`, [seq], 'shot', file, { redacted: false, note });
      }
    }
  }
}

// ---- 3d. 网络 body 摘要（按需：仅当有 net.body blob）----
const bodyRows = rawLines.filter((r) => r.kind === 'net.body');
for (const b of bodyRows) {
  if (!b.ref || !b.ref.file) continue;
  const bp = path.join(RUN, 'raw', 'blobs', 'body', b.ref.file);
  if (!fs.existsSync(bp)) continue;
  let content;
  try { content = JSON.parse(fs.readFileSync(bp, 'utf8')); } catch { continue; }
  const red = R.redactJson(content, 'netBody', 'body');
  // 摘要：键结构 + 采样值（前 2KB + 键路径）
  const summary = {
    for: b.for, url: R.redactUrl(b.url || '', 'netUrl'), contentType: b.contentType,
    keyStructure: keyPaths(red).slice(0, 200),
    sampledValues: JSON.stringify(red).slice(0, 2048),
    redacted: true,
  };
  const file = `evidence/bodies/body-${b.ref.sha256}.json`;
  fs.writeFileSync(path.join(OUT, file), JSON.stringify(summary, null, 1));
  addItem(`ev-body-${b.ref.sha256}`, [b.seq], 'body', file, { redacted: true });
}

function keyPaths(obj, prefix, out) {
  out = out || [];
  prefix = prefix || '';
  if (Array.isArray(obj)) { obj.slice(0, 5).forEach((v, i) => keyPaths(v, `${prefix}[${i}]`, out)); return out; }
  if (obj && typeof obj === 'object') {
    for (const k of Object.keys(obj)) keyPaths(obj[k], prefix ? `${prefix}.${k}` : k, out);
    return out;
  }
  out.push(prefix);
  return out;
}

// ---- 4. 全局证据索引 ----
const mediaBreakdown = {};
for (const it of items) mediaBreakdown[it.medium] = (mediaBreakdown[it.medium] || 0) + 1;
const evIndex = {
  v: 1, kind: 'b-archive.evidence-index', runId, generatedAt: Date.now(),
  note: '证据包全局索引。从 analysis/index.json 经 evidence.entry 一跳到达本文件，再一跳到达具体证据文件（两跳以内可读到）。每条 evidence 条目均双写：A 类 seq（internal 溯源，外发不可达）+ 本包可访问文件（external 必达）。',
  cropApplied: CROP, shotOmitted: shotOmitted,
  mediaBreakdown,
  items,
};
fs.writeFileSync(path.join(evDir, 'index.json'), JSON.stringify(evIndex, null, 1));

// ---- 5. 增强 index.json（selfContained + evidence 入口）----
let indexObj;
const idxPath = path.join(OUT, 'index.json');
if (fs.existsSync(idxPath)) {
  indexObj = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
} else {
  indexObj = { v: 1, kind: 'b-archive.index', runId, generatedAt: Date.now() };
}
indexObj.selfContained = true;
indexObj.noAClassDependency = true;
indexObj.evidence = { entry: 'evidence/index.json', count: items.length, mediaBreakdown };
indexObj.redaction = (indexObj.redaction && typeof indexObj.redaction === 'object') ? indexObj.redaction : { note: typeof indexObj.redaction === 'string' ? indexObj.redaction : '' };
indexObj.redaction.selfContained = true;
indexObj.redaction.rulesFile = 'redaction/rules.json';
indexObj.redaction.log = 'redaction/log.json';
indexObj.redaction.reviewChecklist = 'redaction/review-checklist.md';
indexObj.entries = indexObj.entries || {};
indexObj.entries.evidence = 'evidence/index.json';
fs.writeFileSync(idxPath, JSON.stringify(indexObj, null, 1));

// ---- 6. 六清单 evidence 双写 ----
function dualWriteEvidence(filePath) {
  if (!fs.existsSync(filePath)) return;
  const d = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  let changed = 0;
  const walk = (o) => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (o && typeof o === 'object') {
      if (Array.isArray(o.evidence) && o.evidence.every((x) => typeof x === 'number')) {
        const bundle = [];
        for (const s of o.evidence) { const f = seqToFile[s]; if (f && !bundle.includes(f)) bundle.push(f); }
        o.evidence = { raw: o.evidence, bundle };
        changed++;
      }
      for (const k of Object.keys(o)) walk(o[k]);
    }
  };
  walk(d);
  if (changed) fs.writeFileSync(filePath, JSON.stringify(d, null, 1));
  return changed;
}
let dualWrites = 0;
for (const f of ['pages.json', 'endpoints.json']) {
  dualWrites += dualWriteEvidence(path.join(OUT, f));
}

// ---- 7. redaction 三件 ----
// rules.json 规则快照（复制 10 rules-draft.json）
fs.copyFileSync(path.join(__dirname, '..', '10-redaction-scope', 'rules-draft.json'), path.join(redDir, 'rules.json'));
// log.json 脱敏日志（仅指纹，不含原值）
const log = R.takeLog();
fs.writeFileSync(path.join(redDir, 'log.json'), JSON.stringify({ v: 1, runId, count: log.length, entries: log }, null, 1));
// review-checklist.md 人工复核清单
const shotItems = items.filter((it) => it.medium === 'shot');
let md = `# 截图人工复核清单（redaction review checklist）\n\n`;
md += `> 本包截图**未经自动模糊**（10 定案：截图/视频走外传前人工复核）。下列每张截图在外传前需由人过目确认无敏感视觉信息。\n`;
md += `> 证据包自包含：每张截图 ref 均可在 \`evidence/shots/\` 直接打开复核。\n\n`;
md += `| 截图 ref | snap seq | 页面/why | 复核状态 |\n|---|---|---|---|\n`;
for (const it of shotItems) {
  const s = snapRows.find((x) => x.seq === it.seqs[0]) || {};
  md += `| ${it.file} | ${it.seqs[0]} | ${s.why || ''}${s.important ? ' (important)' : ''} | ☐ 待人工 |\n`;
}
if (shotOmitted.length) {
  md += `\n## 裁剪未纳入的截图（A 类留存，代表证据见同身份 repSeq）\n`;
  for (const o of shotOmitted) md += `- snap seq ${o.seq}：${o.why}\n`;
}
fs.writeFileSync(path.join(redDir, 'review-checklist.md'), md);

// ---- 8. 体积报告 ----
function dirSize(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += dirSize(p);
    else total += fs.statSync(p).size;
  }
  return total;
}
const evSize = dirSize(evDir);
const redSize = dirSize(redDir);
const shotFiles = shotItems.length;
let shotBytes = 0;
for (const it of shotItems) { const p = path.join(OUT, it.file); if (fs.existsSync(p)) shotBytes += fs.statSync(p).size; }
const volume = {
  runId, cropApplied: CROP,
  evidenceDirBytes: evSize, evidenceDirKB: +(evSize / 1024).toFixed(1),
  redactionDirBytes: redSize, redactionDirKB: +(redSize / 1024).toFixed(1),
  totalBundleKB: +((evSize + redSize) / 1024).toFixed(1),
  shots: { kept: shotFiles, omitted: shotOmitted.length, keptBytes: shotBytes, keptKB: +(shotBytes / 1024).toFixed(1) },
  mediaItemCount: mediaBreakdown,
  redactionLogEntries: log.length,
  dualWrites,
};
fs.writeFileSync(path.join(__dirname, 'volume-report.partial.json'), JSON.stringify(volume, null, 1));

console.log('证据包生成完成：');
console.log('  runId          :', runId);
console.log('  证据条目数     :', items.length, JSON.stringify(mediaBreakdown));
console.log('  双写六清单字段 :', dualWrites, '(pages/endpoints 的 evidence → {raw,bundle})');
console.log('  截图保留/裁剪  :', shotFiles, '/', shotOmitted.length);
console.log('  脱敏日志条数   :', log.length);
console.log('  证据包体积     :', volume.totalBundleKB, 'KB (evidence', volume.evidenceDirKB, '+ redaction', volume.redactionDirKB, ')');
console.log('  输出目录       :', OUT);
module.exports = { volume, items, evIndex };
