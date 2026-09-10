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
  '从原始时间轴（A 类，内网留存）确定性推导：本字段取「原始记录中出现的全部时间戳的最大值」作为本次采集的截止时刻，' +
  '不是「整理程序运行的时刻」。这样做是为了让同一份原始记录整理两次得到字节完全一致的产物，' +
  '从而可以直接用哈希核验「结论没变」。整理程序的真实运行时刻记录在 run 根目录 manifest.json 的 organize 段。';

// ── 【21 修复·B-1】外发包禁用字面量：指向 A 类原始档案的实指路径 ──────────────
// 判据与 14 assert-evidence-reachable.js:142 的 E 项断言完全一致，避免两套口径。
// 上一轮只改了 BASIS_NOTE 一处就收工，organize-cli.js 里还有一处同类自伤（撕裂尾行说明），
// 所以这里既改源头文案，也留一道「出包前统一清洗」的兜底。
const RAW_POINTER_RE = /raw\/(?:blobs|timeline|meta|logs)[^\s"']*/g;
const RAW_POINTER_LABEL = 'A 类原始档案（内网留存，不在本包内）';

// ── 【22 修复·R3/S7】外发包禁用字面量：宿主绝对路径（盘符 + 仓库/用户名路径）──────────
// 21 定案「凡进包文字一律不含路径字面量」；此前 E 项正则只匹配 raw/(blobs|timeline|meta|logs)，
// 抓不到 `D:/development/网页采集/out`（manifest.outRoot）与 verify-report.json check detail 里的
// `D:\development\...\index.json`。这里把清洗扩到宿主绝对路径，替换为中性中文标签（不含盘符/用户名/仓库路径）。
// 前置否定断言 `(?<![A-Za-z0-9])` 保证只匹配真正的盘符路径，不会误伤 `http://127.0.0.1:3449/`（前导为字母 `t`）。
const HOST_PATH_RE = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|?*]*/g;
const HOST_PATH_LABEL = '〈宿主路径已脱敏〉';

/**
 * 递归清掉对象里所有指向 A 类原始档案的实指路径 + 宿主绝对路径（原地修改，字符串整体替换）。
 * 用于「旧版整理产物」：归一化上线前生成的 index.json 可能残留带路径的旧说明文字；
 * 外发包（manifest 副本 / verify-report）也不得出现宿主盘符路径。
 * @returns {number} 被替换的处数（raw 指针 + 宿主路径）
 */
function sanitizeRawPointers(node) {
  let hits = 0;
  const replaceIn = (s) => {
    let out = s;
    const m1 = out.match(RAW_POINTER_RE);
    if (m1) { hits += m1.length; out = out.replace(RAW_POINTER_RE, RAW_POINTER_LABEL); }
    const m2 = out.match(HOST_PATH_RE);
    if (m2) { hits += m2.length; out = out.replace(HOST_PATH_RE, HOST_PATH_LABEL); }
    return out === s ? null : out;
  };
  const walk = (n) => {
    if (Array.isArray(n)) {
      for (let i = 0; i < n.length; i++) {
        if (typeof n[i] === 'string') { const r = replaceIn(n[i]); if (r !== null) n[i] = r; }
        else walk(n[i]);
      }
      return;
    }
    if (n && typeof n === 'object') {
      for (const k of Object.keys(n)) {
        const v = n[k];
        if (typeof v === 'string') { const r = replaceIn(v); if (r !== null) n[k] = r; }
        else walk(v);
      }
    }
  };
  walk(node);
  return hits;
}

/** 【22 修复·R3】只数宿主绝对路径的命中处数（与 raw 指针分开统计，便于日志区分）。 */
function countHostPathHits(node) {
  let hits = 0;
  const walk = (n) => {
    if (typeof n === 'string') { const m = n.match(HOST_PATH_RE); if (m) hits += m.length; return; }
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n && typeof n === 'object') { Object.values(n).forEach(walk); }
  };
  walk(node);
  return hits;
}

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

/**
 * 推导「原始记录截止时刻」并做缺失兜底（顺带修）。
 *
 * 根因：raw 为空或不含任何时间戳时，deriveRawClock 会得到 rawCompletedAt = 0（即 1970 年），
 * 原实现既不告警也不标注，会静默产出一份「1970 年」的产物，极其误导。
 *
 * 处置（兜底 + 显式告警，绝不静默）：
 *   1. raw 能推导出最大时间戳 → 直接用（确定性值）；
 *   2. 推导为 0 但 manifest.startedAt 存在 → 回退到 startedAt，并打印中文告警（值非由原始记录推导）；
 *   3. 两者都没有 → 仍记为 0，但在产物与日志里显式标注「时间基准缺失」，不静默当有效时间用。
 *
 * @returns {rawCompletedAt, sealTs, rows, badRows, repairedRows, fallbackUsed:'manifest.startedAt'|'missing'|null}
 */
function resolveRawClock(runDir) {
  const clock = deriveRawClock(runDir);
  let fallbackUsed = null;
  if (clock.rawCompletedAt === 0) {
    let startedAt = null;
    try {
      const m = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8'));
      startedAt = m && m.startedAt;
    } catch (e) { /* 无 manifest 也算缺失 */ }
    if (typeof startedAt === 'number' && startedAt > 0) {
      clock.rawCompletedAt = startedAt;
      fallbackUsed = 'manifest.startedAt';
    } else {
      fallbackUsed = 'missing';
    }
  }
  clock.fallbackUsed = fallbackUsed;
  return clock;
}

/** 把时间基准兜底情况渲染成中文告警（调用方在日志里打印；missing 为最严重）。 */
function timeBasisWarning(clock, where) {
  if (clock.fallbackUsed === 'manifest.startedAt') {
    return '[21 时间基准] ⚠️ 原始时间轴为空或不含任何时间戳，无法从原始记录推导「截止时刻」；' +
      '已回退使用 manifest.startedAt=' + clock.rawCompletedAt + '（非原始记录推导值，结论指纹仍可用，但时间戳含义已偏移）。';
  }
  if (clock.fallbackUsed === 'missing') {
    return '[21 时间基准] ❌ 时间基准缺失：原始时间轴为空，且无 manifest.startedAt 可回退，「原始记录截止时刻」无法确定' +
      '（generatedAt=0，即 1970 年）。已显式标注「时间基准缺失」，请勿静默当作有效时间使用。';
  }
  return null;
}

/** 内存态归一化 09 的 index 文档（写盘前调用）。返回 {before, after} 供日志留痕。 */
function normalizeArchiveIndex(indexDoc, clock) {
  const before = indexDoc.generatedAt;
  indexDoc.generatedAt = clock.rawCompletedAt;      // 赋值到已存在的键 → 键顺序不变
  indexDoc.generatedAtBasis = BASIS_NOTE;           // 新增键追加在末尾 → 顺序仍确定
  // 决策4（additive，不动冻结的 generatedAt 语义）：并列新增 rawCompletedAt（同值），避免键名误读
  indexDoc.rawCompletedAt = clock.rawCompletedAt;
  if (clock.fallbackUsed === 'missing') indexDoc.timeBasisMissing = true;  // 顺带修：显式标注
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
  obj.rawCompletedAt = clock.rawCompletedAt;       // 决策4 additive
  if (clock.fallbackUsed === 'missing') obj.timeBasisMissing = true;
  fs.writeFileSync(file, JSON.stringify(obj, null, 1), 'utf8');   // 与 09/14 的写法一致（null,1）
  return { file, before, after: obj.generatedAt };
}

/**
 * 【21 修复·B-1 保险】落盘后的 index.json 归一化（出包前调用，见 export-bundle.js）。
 * 复用 normalizeArchiveIndex，一次性做完两件事：
 *   1) generatedAt → 由 raw 推导的确定值，并补 generatedAtBasis / rawCompletedAt / timeBasisMissing；
 *   2) 清掉残留的 A 类实指路径（旧版产物、或任何人手改过的说明文字）。
 * 幂等：已经归一化的产物再跑一遍，字节不变。
 * @returns {{file:string, before:*, after:*, sanitized:number, skipped?:string}}
 */
function normalizeArchiveIndexFile(file, clock) {
  if (!fs.existsSync(file)) return { file, skipped: 'not-found', sanitized: 0 };
  const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
  const before = obj.generatedAt;
  normalizeArchiveIndex(obj, clock);
  const sanitized = sanitizeRawPointers(obj);
  fs.writeFileSync(file, JSON.stringify(obj, null, 1), 'utf8');   // 与 09 写盘格式一致（null,1）
  return { file, before, after: obj.generatedAt, sanitized };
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
  ARCHIVE_FILES, BASIS_NOTE, RAW_POINTER_RE, RAW_POINTER_LABEL, HOST_PATH_RE, HOST_PATH_LABEL,
  deriveRawClock, resolveRawClock, timeBasisWarning, normalizeArchiveIndex, normalizeArchiveIndexFile,
  normalizeGeneratedAtInFile, sanitizeRawPointers, countHostPathHits,
  hashArchive, shortHash, listFiles,
};
