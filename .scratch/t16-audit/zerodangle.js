#!/usr/bin/env node
/**
 * 独立零悬空自查（不复用生产 assertEvidenceReachable）：
 * 在只有 analysis/ 的副本里，逐条解析：
 *   (1) 所有 evidencePack / actionPack / reqPack / respPack / snapPack 字符串引用；
 *   (2) 所有 evidence/*.ndjson 内数字 seq 引用（清单里直接写数字的字段 + page-states/struct 引用）；
 * 确认全部 resolve、无一条指向 raw/ 或包外路径。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
if (!dir) { console.error('用法: node zerodangle.js <analysisDir>'); process.exit(1); }

const LIST_FILES = ['pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'snapshots.json', 'coverage.json'];
const REF_FIELDS = ['evidencePack', 'actionPack', 'reqPack', 'respPack', 'snapPack'];
const NUM_SEQ_KEY = /^(seq|[A-Za-z]+Seq|timelineNode)$/;
const SEQ_ARRAY_KEY = /^(evidence|evidencePack|snaps|seenInSnaps|candidates|seqs|interactionSeqs|members|memberSeqs)$/;

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function exists(p) { try { fs.statSync(p); return true; } catch { return false; } }

// 收集包内全部 ndjson 的 seq → 文件名
const evDir = path.join(dir, 'evidence');
const ndFiles = fs.readdirSync(evDir).filter((f) => f.endsWith('.ndjson')).sort();
const seqFile = new Map();
for (const f of ndFiles) {
  for (const line of fs.readFileSync(path.join(evDir, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const j = JSON.parse(line);
    if (typeof j.seq === 'number') {
      if (seqFile.has(j.seq) && seqFile.get(j.seq) !== f) console.log('!! seq 重复跨文件:', j.seq, seqFile.get(j.seq), f);
      seqFile.set(j.seq, f);
    }
  }
}

const problems = [];
let stringRefs = 0, numRefs = 0;

// (1) 字符串引用
for (const file of LIST_FILES) {
  const p = path.join(dir, file);
  if (!exists(p)) continue;
  const walk = (node, where) => {
    if (node == null || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((x, i) => walk(x, `${where}[${i}]`)); return; }
    for (const [k, v] of Object.entries(node)) {
      if (REF_FIELDS.includes(k)) {
        const vals = typeof v === 'string' ? [v] : Array.isArray(v) ? v : [];
        for (let i = 0; i < vals.length; i++) {
          if (typeof vals[i] !== 'string') continue;
          stringRefs++;
          const ref = vals[i];
          const m = /^evidence\/([^#]+)#(\d+)$/.exec(ref);
          if (!m) { problems.push(`${file}${where}.${k}[${i}] 格式非法: ${ref}`); continue; }
          const target = path.join(evDir, m[1]);
          if (!exists(target)) { problems.push(`${file}${where}.${k}[${i}] 目标文件不存在: ${ref}`); continue; }
          const seq = Number(m[2]);
          const targetSeqs = new Set();
          for (const line of fs.readFileSync(target, 'utf8').split('\n')) {
            if (!line.trim()) continue;
            const j = JSON.parse(line);
            if (typeof j.seq === 'number') targetSeqs.add(j.seq);
          }
          if (!targetSeqs.has(seq)) problems.push(`${file}${where}.${k}[${i}] seq 不在目标文件: ${ref}`);
        }
      } else if (v != null && typeof v === 'object') walk(v, `${where}.${k}`);
    }
  };
  walk(readJson(p), '');
}

// (2) 数字 seq 引用
const SEQ_FILES = [...LIST_FILES, 'index.json', 'evidence/index.json'];
for (const file of SEQ_FILES) {
  const p = path.join(dir, file);
  if (!exists(p)) continue;
  const walk = (node, where) => {
    if (node == null || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((x, i) => walk(x, `${where}[${i}]`)); return; }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'integrity' || k === 'seqRange') continue; // seqRange = 区间声明；integrity 指向 meta.*
      if (NUM_SEQ_KEY.test(k) && typeof v === 'number' && Number.isInteger(v) && v >= 1) {
        numRefs++;
        if (!seqFile.has(v)) problems.push(`${file}${where}.${k} = ${v} 包内无该 seq`);
      } else if (SEQ_ARRAY_KEY.test(k) && Array.isArray(v)) {
        v.forEach((x, i) => { if (typeof x === 'number' && Number.isInteger(x) && x >= 1) { numRefs++; if (!seqFile.has(x)) problems.push(`${file}${where}.${k}[${i}] = ${x} 包内无该 seq`); } });
      } else if (v != null && typeof v === 'object') walk(v, `${where}.${k}`);
    }
  };
  walk(readJson(p), '');
}

// (3) 包内不得出现 raw/ 或包外路径字面量（含 page-states 的 ref 必须能被包内打开）
const psPath = path.join(evDir, 'page-states.ndjson');
let psRefs = 0;
for (const line of fs.readFileSync(psPath, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  const row = JSON.parse(line);
  for (const key of ['shot', 'struct']) {
    const r = row[key] && row[key].ref;
    if (typeof r === 'string') {
      psRefs++;
      if (r.startsWith('raw/') || r.includes('..')) problems.push(`page-states seq${row.seq}.${key}.ref 越界: ${r}`);
      if (!exists(path.join(dir, r))) problems.push(`page-states seq${row.seq}.${key}.ref 打不开: ${r}`);
    }
  }
  for (const c of (row.longShot && row.longShot.chunks) || []) {
    if (typeof c.ref === 'string') { psRefs++; if (!exists(path.join(dir, c.ref))) problems.push(`page-states seq${row.seq}.longShot 打不开: ${c.ref}`); }
  }
}

// (4) 全文本不得含 raw/ 实指
let rawHits = 0;
const scanText = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== 'screenshots') scanText(p); continue; }
    if (!/\.(json|ndjson|md|txt)$/.test(e.name)) continue;
    const t = fs.readFileSync(p, 'utf8');
    const m = t.match(/raw\/(?:blobs|timeline|meta|logs)[^\s"']*/g);
    if (m) { rawHits += m.length; problems.push(`${path.relative(dir, p)} 含 raw 实指: ${m.slice(0, 3).join(',')}`); }
  }
};
scanText(dir);

console.log('包内 seq 总数:', seqFile.size);
console.log('字符串引用总数:', stringRefs, '| 数字 seq 引用总数:', numRefs, '| page-states 视觉引用:', psRefs);
console.log('raw 实指命中:', rawHits);
console.log('悬空/越界问题数:', problems.length);
if (problems.length) { for (const p of problems.slice(0, 20)) console.log('  -', p); process.exit(1); }
console.log('结论: PASS —— 零悬空、零 raw 实指、零包外路径（无 raw 环境下全部 resolve）');
