#!/usr/bin/env node
/**
 * 独立零悬空解析器（reviewer 自建，不复用 src/verify/evidence-reachability.ts、
 * 也不复用实现方的 .scratch/t16-audit/zerodangle.js）。
 *
 * 在**只有 analysis/** 的副本里逐条解析：
 *   (1) 所有 `evidence/<file>#<seq>` 形态字符串引用（全文件、全深度、任意键名——不限 REF_FIELDS 白名单）；
 *   (2) 所有按语义判定的数字 seq 引用（*Seq / seq / 已知数组键）→ 包内 ndjson 可解析；
 *   (3) 视觉引用：page-states 的 shot/struct/longShot.chunks[].ref + 复核清单里的包内路径；
 *   (4) evidence/structs 目录里是否有多余/缺失；
 *   (5) 任何指向 raw/ 或包外（含盘符绝对路径、..）的字面量。
 * 退出码 0 = 零悬空。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
if (!dir) { console.error('用法: node independent-dangle.js <analysisDir>'); process.exit(2); }

const problems = [];
const notes = [];
const stats = { stringRefs: 0, numRefs: 0, visualRefs: 0, filesWalked: 0, rawLiterals: 0, rawMentions: 0, rawRelLiterals: 0, absLiterals: 0 };

function exists(p) { try { fs.statSync(p); return true; } catch { return false; } }
function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

// ---------- 收集包内所有 ndjson 行（seq 全局唯一性 + seq -> 集合） ----------
const evDir = path.join(dir, 'evidence');
const ndFiles = fs.readdirSync(evDir).filter((f) => f.endsWith('.ndjson')).sort();
const seqWhere = new Map();        // seq -> Set(file)
const seqsByFile = new Map();      // file -> Set(seq)
const kindsByFile = new Map();
for (const f of ndFiles) {
  const seqs = new Set();
  const kinds = new Set();
  for (const line of fs.readFileSync(path.join(evDir, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let j;
    try { j = JSON.parse(line); } catch { problems.push(`ndjson 坏行: evidence/${f}`); continue; }
    if (typeof j.seq === 'number') {
      seqs.add(j.seq);
      if (!seqWhere.has(j.seq)) seqWhere.set(j.seq, new Set());
      seqWhere.get(j.seq).add(f);
      if (typeof j.kind === 'string') kinds.add(j.kind);
    }
  }
  seqsByFile.set(f, seqs);
  kindsByFile.set(f, kinds);
}
for (const [seq, files] of seqWhere) {
  if (files.size > 1) problems.push(`seq ${seq} 跨文件重复: ${[...files].join(',')}`);
}

// ---------- 遍历 analysis 全部文本文件 ----------
const TEXT_RE = /\.(json|ndjson|md|txt)$/;
function walkFiles(d) {
  const out = [];
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}
const allFiles = walkFiles(dir).filter((p) => TEXT_RE.test(p));

// 数字 seq 引用语义判定（比生产 assert 更宽：任何以 Seq 结尾或名为 seq 的整数，且 ≥1）
const NUM_KEY = /(^seq$|Seq$)/;
// 已知数组键（含生产 assert 未含的若干，尽量宽）
const ARR_KEY = /^(evidence|evidencePack|snaps|seenInSnaps|candidates|seqs|interactionSeqs|members|memberSeqs|longShot)$/;

function resolveStringRef(ref, where) {
  const m = /^evidence\/([^#]+)#(\d+)$/.exec(ref);
  if (!m) { problems.push(`${where} 字符串引用格式非法: ${ref}`); return; }
  const target = path.join(evDir, m[1]);
  if (!exists(target)) { problems.push(`${where} 目标文件不存在: ${ref}`); return; }
  const seq = Number(m[2]);
  const seqs = seqsByFile.get(m[1]);
  if (!seqs || !seqs.has(seq)) problems.push(`${where} seq 不在目标文件: ${ref}`);
}

function inspectString(s, where) {
  // 实指 raw 子路径（冻结 E 项语义：raw/blobs|timeline|meta|logs）→ BLOCK 级
  if (/raw\/(?:blobs|timeline|meta|logs)/.test(s)) { stats.rawLiterals++; problems.push(`${where} 含 raw 实指路径: ${s.slice(0, 100)}`); }
  // 裸 raw/ 提及（散文/表头）→ 仅登记
  else if (/raw\//.test(s)) { stats.rawMentions++; notes.push(`${where} 提及 raw/（非实指路径）: ${s.slice(0, 80)}`); }
  // 未加 raw/ 前缀的 raw 相对路径字面量（如 blobs/shot/x.png、struct/…）→ 仅登记
  if (/(?:^|[\s"'(,])(?:blobs|struct|structs)\/[^\s"'`)\]|]+/.test(s)) { stats.rawRelLiterals++; notes.push(`${where} 含 raw 相对路径字面量: ${s.slice(0, 90)}`); }
  if (/(?<![A-Za-z0-9])[A-Za-z]:[\\/]/.test(s)) { stats.absLiterals++; problems.push(`${where} 含盘符绝对路径: ${s.slice(0, 100)}`); }
  if (/(^|\/)\.\.(\/|$)/.test(s)) { problems.push(`${where} 含上跳路径: ${s.slice(0, 100)}`); }
  if (/^evidence\/[^#]+#\d+$/.test(s)) { stats.stringRefs++; resolveStringRef(s, where); }
}

function walkNode(node, file, where, allowNum) {
  if (node == null) return;
  if (typeof node === 'string') { inspectString(node, `${file}${where}`); return; }
  if (typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((x, i) => walkNode(x, file, `${where}[${i}]`, allowNum)); return; }
  for (const [k, v] of Object.entries(node)) {
    const at = `${file}${where}.${k}`;
    if (k === 'integrity' || k === 'seqRange') continue; // integrity 指向 meta.*；seqRange = 区间声明
    if (typeof v === 'string') inspectString(v, at);
    else if (Array.isArray(v)) {
      if (allowNum && ARR_KEY.test(k)) {
        v.forEach((x, i) => {
          if (typeof x === 'number' && Number.isInteger(x) && x >= 1) {
            stats.numRefs++;
            if (!seqWhere.has(x)) problems.push(`${at}[${i}] = ${x} 包内无该 seq`);
          }
        });
      }
      walkNode(v, file, `${where}.${k}`, allowNum);
    } else if (typeof v === 'number' && allowNum) {
      if (NUM_KEY.test(k) && Number.isInteger(v) && v >= 1) {
        stats.numRefs++;
        if (!seqWhere.has(v)) problems.push(`${at} = ${v} 包内无该 seq`);
      }
    } else if (v != null && typeof v === 'object') {
      walkNode(v, file, `${where}.${k}`, allowNum);
    }
  }
}

const SEQ_SCAN = new Set(['pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'snapshots.json', 'coverage.json', 'index.json', 'evidence/index.json']);
for (const p of allFiles) {
  const rel = path.relative(dir, p).split(path.sep).join('/');
  stats.filesWalked++;
  if (!rel.endsWith('.json') && !rel.endsWith('.ndjson')) {
    // .md / .txt：整文本 token 扫描（无 JSON 结构）
    const text = fs.readFileSync(p, 'utf8');
    for (const s of text.match(/[^\s"'`|]+/g) || []) inspectString(s, rel);
    continue;
  }
  const allowNum = SEQ_SCAN.has(rel);
  if (rel.endsWith('.ndjson')) {
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { walkNode(JSON.parse(line), rel, '', false); } catch { /* 坏行已记 */ }
    }
  } else {
    walkNode(readJson(p), rel, '', allowNum);
  }
}

// ---------- (3) 视觉引用 ----------
const psPath = path.join(evDir, 'page-states.ndjson');
const psRows = [];
if (exists(psPath)) {
  for (const line of fs.readFileSync(psPath, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { psRows.push(JSON.parse(line)); } catch { /* */ }
  }
}
const shotsInPack = new Set(exists(path.join(evDir, 'screenshots')) ? fs.readdirSync(path.join(evDir, 'screenshots')) : []);
const structsInPack = new Set(exists(path.join(evDir, 'structs')) ? fs.readdirSync(path.join(evDir, 'structs')) : []);
for (const row of psRows) {
  for (const key of ['shot', 'struct']) {
    const r = row[key] && row[key].ref;
    if (typeof r === 'string') {
      stats.visualRefs++;
      if (r.startsWith('raw/') || r.includes('..')) problems.push(`page-states seq${row.seq}.${key}.ref 越界: ${r}`);
      if (!exists(path.join(dir, r))) problems.push(`page-states seq${row.seq}.${key}.ref 打不开: ${r}`);
      const base = path.basename(r);
      if (key === 'shot' && !shotsInPack.has(base)) problems.push(`page-states seq${row.seq}.shot 引用的图不在 screenshots/: ${base}`);
      if (key === 'struct' && !structsInPack.has(base)) problems.push(`page-states seq${row.seq}.struct 引用的树不在 structs/: ${base}`);
    }
  }
  for (const c of (row.longShot && row.longShot.chunks) || []) {
    if (typeof c.ref === 'string') {
      stats.visualRefs++;
      if (c.ref.startsWith('raw/')) problems.push(`page-states seq${row.seq}.longShot 越界: ${c.ref}`);
      if (!exists(path.join(dir, c.ref))) problems.push(`page-states seq${row.seq}.longShot 打不开: ${c.ref}`);
      if (!shotsInPack.has(path.basename(c.ref))) problems.push(`page-states seq${row.seq}.longShot 引用的图不在 screenshots/: ${c.ref}`);
    }
  }
}

// ---------- (4) 只被引用却没产出 / 产出了却没被引用 ----------
const referencedShot = new Set();
const referencedStruct = new Set();
for (const row of psRows) {
  for (const key of ['shot', 'struct']) {
    const r = row[key] && row[key].ref;
    if (typeof r === 'string') (key === 'shot' ? referencedShot : referencedStruct).add(path.basename(r));
  }
  for (const c of (row.longShot && row.longShot.chunks) || []) if (typeof c.ref === 'string') referencedShot.add(path.basename(c.ref));
}
for (const f of shotsInPack) if (!referencedShot.has(f)) problems.push(`screenshots/ 内 ${f} 未被任何 page-states 行引用（孤儿视觉介质）`);
for (const f of structsInPack) if (!referencedStruct.has(f)) problems.push(`structs/ 内 ${f} 未被任何 page-states 行引用（孤儿结构树）`);

// ---------- (5) 复核清单互认 ----------
const clPath = path.join(dir, 'redaction/review-checklist.md');
if (exists(clPath)) {
  const cl = fs.readFileSync(clPath, 'utf8');
  for (const f of shotsInPack) if (!cl.includes('evidence/screenshots/' + f)) problems.push(`review-checklist 未覆盖包内截图: ${f}`);
  // 视频时间窗
  const evIdx = readJson(path.join(evDir, 'index.json'));
  for (const v of (evIdx.video && evIdx.video.segments) || []) {
    if (typeof v.startMs === 'number' && typeof v.endMs === 'number' && !cl.includes(v.startMs + '–' + v.endMs)) {
      problems.push(`review-checklist 未覆盖视频时间窗 seg${v.seg}: ${v.startMs}–${v.endMs}`);
    }
  }
} else problems.push('redaction/review-checklist.md 缺失');

// ---------- (6) notIncluded / produced 诚实性：包内 ndjson 中出现的 kind 是否都声明 ----------
const evIdx = readJson(path.join(evDir, 'index.json'));
const declaredFiles = new Set(Object.keys(evIdx.seqIndex || {}));
for (const [f, seqs] of seqsByFile) {
  if (seqs.size > 0 && !declaredFiles.has(f)) problems.push(`seqIndex 未声明非空介质文件: ${f}（rows=${seqs.size}）`);
}

console.log('== 独立零悬空解析器（reviewer 自建） ==');
console.log('包目录:', dir);
console.log('扫描文件数:', stats.filesWalked, '| 包内 ndjson:', ndFiles.join(', '));
console.log('包内 seq 总数:', seqWhere.size, '| 字符串引用:', stats.stringRefs, '| 数字 seq 引用:', stats.numRefs, '| 视觉引用:', stats.visualRefs);
console.log('page-states 行数:', psRows.length, '| screenshots/ 文件:', shotsInPack.size, '| structs/ 文件:', structsInPack.size);
console.log('raw/ 实指命中:', stats.rawLiterals, '| raw/ 散文提及:', stats.rawMentions, '| raw 相对路径字面量:', stats.rawRelLiterals, '| 盘符绝对路径命中:', stats.absLiterals);
console.log('问题数（BLOCK 级）:', problems.length);
for (const p of problems.slice(0, 40)) console.log('  -', p);
console.log('备注（非阻塞，仅登记）:', notes.length);
for (const n of [...new Set(notes)].slice(0, 20)) console.log('  ~', n);
if (!problems.length) console.log('结论: PASS —— 所有引用在 analysis-only 环境 resolve，零悬空、零 raw 实指、零包外路径');
process.exit(problems.length ? 1 : 0);
