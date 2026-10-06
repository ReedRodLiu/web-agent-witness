/**
 * crash-drill-paths.js — crash-drill 的**一次性 run/profile 命名接缝**（脚手架，非框架代码）
 *
 * 存在理由（实测，2026-10-06 RC closure）：
 *   `scripts/crash-drill.js` 的 Part C 曾硬编码 `runDir = ROOT/boot-race`。由于
 *   `src/capture/capture-child.ts` 派生 profile 目录的方式是
 *   `path.basename(runDir)`（见 capture-child.ts 的 `profile/<basename(runDir)>`），
 *   固定 run 名 ⇒ 每轮都复用同一个 `profile/boot-race`，而 capture-child 启动第一步就是
 *   `fs.rmSync(profileDir, { recursive: true, force: true })`。
 *   ⇒ **每轮都要递归删除一整个 Chromium profile（成百上千个文件）**。
 *   在 WorkBuddy 注入的 `node-brokered-fs-shim` 下，该批量删除触发
 *   `SAFE_DELETE_BULK_CONFIRM_REQUIRED`（累计删除数达阈值）⇒ 子进程在采集代码一行未跑之前
 *   就退出（`rows:0, exitCode:1`）⇒ 被读成「产品启动期挂起」。
 *   **这是 harness 缺陷，不是产品缺陷。**
 *
 * 修法（本文件即该修法的落点）：**每次 Part C 用唯一 run 名** ⇒ profile 目录名随之唯一
 *   ⇒ `rmSync` 作用在**不存在的路径**上（`force:true` ⇒ 零文件删除）⇒ 既不复用历史状态，
 *   也不触发任何批量删除闸门。
 *
 * 契约：
 *  - `uniqueRunName()`：`<kind>-<UTC紧凑>-<4hex>`，同毫秒内多次调用也互不相同（随机后缀）。
 *  - `partCRunDir()` / `partA/B` 同族命名共用它，**不存在任何固定 run 名常量**。
 *  - `profileDirFor()`：与 `capture-child.ts` 的派生规则保持**字面一致**（单一真值不许分叉）；
 *    drill 用它来**断言 profile 目录在启动前不存在**，即「被测条件未被上一轮污染」。
 *  - `readDirEntryCount()`：如实报告目录项数（含失败），供 evidence 记录，不用于判定。
 *
 * 回归锁：`tests/crash-drill-harness.test.ts`
 *   ① 连续多次调用互不相同；② 不再出现固定名 `boot-race`；
 *   ③ profileDirFor 与 capture-child 的派生式逐字一致（防分叉）；
 *   ④ crash-drill.js 源码中不再硬编码固定 run 名（静态锁）。
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** drill 的证据根目录（历史上一直沿用；非 `mkdtemp` 产物，每轮开头重建）。 */
const ROOT = path.join(os.tmpdir(), 'ac-crash-drill');

/** UTC 紧凑时间戳，形如 `20261006T000407`（与生产 runId 的时间部分同形，不含时区后缀）。 */
function utcCompact(now) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '');
}

/**
 * 生成一次性 run 名。
 *
 * @param {string} kind 用途前缀（如 `boot-race` / `real-kill`）。
 * @param {{now?: Date, rand?: () => string}} [opts] 注入点，仅供测试做确定性断言。
 * @returns {string}
 */
function uniqueRunName(kind, opts = {}) {
  const now = opts.now || new Date();
  const rand = opts.rand || (() => crypto.randomBytes(2).toString('hex'));
  const suffix = String(rand()).replace(/[^0-9a-zA-Z]/g, '').slice(0, 8).padEnd(4, '0');
  return kind + '-' + utcCompact(now) + '-' + suffix;
}

/**
 * Part C（启动窗口竞态）的一次性 run 目录。**每次调用都是全新目录**。
 *
 * @param {{now?: Date, rand?: () => string}} [opts] 同 `uniqueRunName`。
 * @returns {string} 绝对路径，目录**尚未创建**（由调用方决定何时建）。
 */
function partCRunDir(opts = {}) {
  return path.join(ROOT, uniqueRunName('boot-race', opts));
}

/**
 * Part A（真实强杀）的一次性 run 目录。
 *
 * @param {{now?: Date, rand?: () => string}} [opts]
 * @returns {string}
 */
function partARunDir(opts = {}) {
  return path.join(ROOT, uniqueRunName('real-kill', opts));
}

/**
 * Part B（构造用例）的一次性 run 目录。
 *
 * @param {{now?: Date, rand?: () => string}} [opts]
 * @returns {string}
 */
function partBRunDir(opts = {}) {
  return path.join(ROOT, uniqueRunName('synthetic-torn', opts));
}

/**
 * 由 run 目录派生 capture profile 目录。
 *
 * ⚠️ 必须与 `src/capture/capture-child.ts` 的派生规则保持字面一致 ——
 *   产品侧是 `path.join(repoRoot(), 'profile', path.basename(runDir))`
 *   （`--edge-shared-profile` 分支除外，drill 不走该分支）。
 *   两处分叉会导致「drill 以为干净、产品其实在复用旧 profile」，故此处独立实现并由
 *   `tests/crash-drill-harness.test.ts` 对照产品源码做静态一致性断言。
 *
 * @param {string} repoRoot 仓库根目录。
 * @param {string} runDir run 目录绝对路径。
 * @returns {string}
 */
function profileDirFor(repoRoot, runDir) {
  return path.join(repoRoot, 'profile', path.basename(runDir));
}

/**
 * 如实报告目录项数。目录不存在返回 0；读取失败返回 `-1`（不抛、不掩盖）。
 *
 * @param {string} dir
 * @returns {number}
 */
function readDirEntryCount(dir) {
  try {
    return fs.readdirSync(dir).length;
  } catch (err) {
    if (err && err.code === 'ENOENT') return 0;
    return -1;
  }
}

/**
 * **仅供自检比对**：返回历史缺陷实现会用的固定 run 目录（`ROOT/<kind>`）。
 *
 * 用途：drill 的自检断言「本轮 runDir ≠ 这个历史固定名」；测试的静态锁断言
 * `crash-drill.js` 里不再出现这些名字面量。把字面量**集中在本文件**，
 * 使「crash-drill.js 内零硬编码」这条判据可被机械检验，而非靠人眼扫注释。
 *
 * @param {string} kind `'boot-race'` / `'real-kill'` / `'synthetic-torn'`
 * @returns {string}
 */
function legacyFixedRunDir(kind) {
  return path.join(ROOT, kind);
}

/** 历史固定 run 名的全部取值（缺陷原貌，仅供自检与回归锁比对）。 */
const LEGACY_FIXED_RUN_NAMES = ['boot-race', 'real-kill', 'synthetic-torn'];

/**
 * 尽力清理某目录（**只针对调用方给出的那一个路径**，绝不遍历清扫）。
 *
 * 语义与 `tests/temp-dir.ts` 的注册表清理一致：**成功后才算已释放；失败如实计数、不抛**。
 * Chromium profile 体量大，WorkBuddy 的批量删除闸门可能拒绝 —— 那属于环境限制，
 * 如实记录 `failed` 即可，**不得**因此让 drill 判 FAIL（清理不是被测条件）。
 *
 * @param {string} dir
 * @returns {{dir: string, removed: boolean, failed: boolean}}
 */
function bestEffortRemove(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    return { dir, removed: true, failed: false };
  } catch {
    return { dir, removed: false, failed: true };
  }
}

module.exports = {
  ROOT,
  LEGACY_FIXED_RUN_NAMES,
  utcCompact,
  uniqueRunName,
  partARunDir,
  partBRunDir,
  partCRunDir,
  profileDirFor,
  legacyFixedRunDir,
  readDirEntryCount,
  bestEffortRemove,
};