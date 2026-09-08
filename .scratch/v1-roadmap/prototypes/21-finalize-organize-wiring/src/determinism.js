/**
 * determinism.js — 工单21 接线层：让「同一份原始记录整理两次，得到同样的结论」可被机器核验
 *
 * ── 为什么需要这个模块 ────────────────────────────────────────────────
 * 实测（experiments/e2b-idem-diff.log）：同一个 run 连跑两次 organize，B 类七份产物里
 * 有六份字节完全一致，只有 analysis/index.json 不同，且逐字段 diff 出的差异只有一处：
 *   /generatedAt   1788866747417  →  1788866750235
 * 根因 = 09 build-archive.js:28 的 `generatedAt: Date.now()`（整理执行时刻，墙上时钟）。
 *
 * ── 处置口径（方案甲：把 volatile 字段变成由 raw 推导的确定值）────────
 * 本模块把「产物内容」与「过程记录」分成两处存放：
 *   · B 类产物（analysis/*.json）只承载**结论**，其中的时间戳一律由 raw 推导 → 字节可重现；
 *   · 真正的整理执行时刻（墙上时钟）写进 run 根 manifest.json 的 organize 段 → 过程可审计。
 * 推导口径：generatedAt := raw/timeline.ndjson 中出现过的最大时间戳（ts / recv 取大者），
 * 含义是「本次采集的原始记录截止到这一刻」。同一份 raw 反复整理，这个值恒定。
 *
 * ── 纪律 ────────────────────────────────────────────────────────────
 * 不修改 09 / 14 的任何文件（两者均已定案归档）。归一化发生在 21 接线层：
 *   · 09 的产物在写盘**之前**于内存里归一化（normalizeArchiveIndex）；
 *   · 14 的证据包索引在写盘**之后**由 21 归一化同一字段（normalizeGeneratedAtInFile）。
 * 给 V1 的改法建议见 演示报告.md §6。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/** B 类七份产物的固定文件名与固定顺序（指纹计算必须顺序稳定） */
const ARCHIVE_FILES = [
  'index.json', 'pages.json', 'flows.json', 'endpoints.json',
  'correlation.json', 'snapshots.json', 'coverage.json',
];

const BASIS_NOTE =
  'deterministic-from-raw：本字段取 raw/timeline.ndjson 中的最大时间戳（本次采集原始记录的截止时刻），' +
  '不是「整理程序运行的时刻」。这样做是为了让同一份原始记录整理两次得到字节完全一致的产物，' +
  '从而可以直接用哈希核验「结论没变」。整理程序的真实运行时刻记录在 run 根目录 manifest.json 的 organize 段。';

/**
 * 从 raw 推导确定时钟。
 *
 * 取值 = 时间线里最大的时间戳，但**不算接线层事后补写的行**（补写行都带 repairedAt 标记：
 * 补封口的 meta.seal、坏尾行的 meta.integrity）。理由：那些行的时刻是"修复动作发生的时刻"，
 * 不是"用户操作被记录下来的时刻"；把它们算进来会让 generatedAt 的含义漂移。
 * 补写行本身写在 raw 里、内容固定，所以排除它们不影响可重现性。
 *
 * @returns {{rawCompletedAt:number, sealTs:(number|null), rows:number, badRows:number, repairedRows:number}}
 */
function deriveRawClock(runDir) {
  const tl = path.join(runDir, 'raw', 'timeline.ndjson');
  const text = fs.readFileSync(tl, 'utf8');
  let rawCompletedAt = 0, sealTs = null, rows = 0, badRows = 0, repairedRows = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    rows++;
    let j;
    try { j = JSON.parse(line); } catch (e) { badRows++; continue; }
    if (j.repairedAt !== undefined) { repairedRows++; continue; }   // 接线层补写行不参与推导
    for (const t of [j.ts, j.recv]) {
      if (typeof t === 'number' && Number.isFinite(t) && t > rawCompletedAt) rawCompletedAt = t;
    }
    if (j.kind === 'meta.seal' && sealTs === null && typeof j.ts === 'number') sealTs = j.ts;
  }
  return { rawCompletedAt, sealTs, rows, badRows, repairedRows };
}

/** 内存态归一化 09 的 index 文档（写盘前调用）。返回 {before, after} 供日志留痕。 */
function normalizeArchiveIndex(indexDoc, clock) {
  const before = indexDoc.generatedAt;
  indexDoc.generatedAt = clock.rawCompletedAt;      // 赋值到已存在的键 → 键顺序不变
  indexDoc.generatedAtBasis = BASIS_NOTE;           // 新增键追加在末尾 → 顺序仍确定
  return { field: 'generatedAt', before, after: indexDoc.generatedAt };
}

/** 落盘后归一化某个 JSON 文件的 generatedAt（用于 14 证据包索引 / 21 verify 报告）。 */
function normalizeGeneratedAtInFile(file, clock) {
  if (!fs.existsSync(file)) return { file, skipped: 'not-found' };
  const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (typeof obj.generatedAt !== 'number') return { file, skipped: 'no-numeric-generatedAt' };
  const before = obj.generatedAt;
  obj.generatedAt = clock.rawCompletedAt;
  obj.generatedAtBasis = BASIS_NOTE;
  fs.writeFileSync(file, JSON.stringify(obj, null, 1), 'utf8');   // 与 09/14 的写法一致（null,1）
  return { file, before, after: obj.generatedAt };
}

function shortHash(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
}

/**
 * 对一批文件算逐文件哈希 + 一个汇总指纹（「本次结论的指纹」）。
 * @returns {{perFile:Object, fingerprint:string, missing:string[]}}
 */
function hashArchive(dir, names) {
  const list = names || ARCHIVE_FILES;
  const perFile = {}, missing = [];
  const parts = [];
  for (const name of list) {
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) { missing.push(name); continue; }
    const h = shortHash(fs.readFileSync(p));
    perFile[name] = h;
    parts.push(name + ':' + h);
  }
  return { perFile, fingerprint: shortHash(Buffer.from(parts.join('\n'), 'utf8')), missing };
}

/** 递归列出目录下所有文件的相对路径 + 大小 + 哈希（外发包清单用） */
function listFiles(dir, base) {
  const root = base || dir;
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) out.push(...listFiles(p, root));
    else out.push({ rel: path.relative(root, p).split(path.sep).join('/'), bytes: st.size });
  }
  return out;
}

module.exports = {
  ARCHIVE_FILES, BASIS_NOTE,
  deriveRawClock, normalizeArchiveIndex, normalizeGeneratedAtInFile,
  hashArchive, shortHash, listFiles,
};
