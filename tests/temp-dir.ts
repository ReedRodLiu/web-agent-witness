/**
 * tests/temp-dir.ts — 测试临时目录的统一创建与**强制清理**接缝（工单 24 · H1 治本）
 *
 * 存在理由（实测）：`node scripts/run-tests.mjs` 单轮在隔离 TEMP 下遗留 113 个 `ac-*` 目录
 * （宿主 TEMP 已积压 21,164 个 / 68.4 MiB，仅遍历目录项即耗时 53.7s —— 这解释了
 * `policy-completeness` 门禁在污染环境下从 ~80s 涨到 17 分钟）。
 *
 * 根因：各测试用 `fs.mkdtempSync(path.join(os.tmpdir(), 'ac-xxx-'))` 造夹具后**多数未清理**。
 * 正确样板见 `tests/bundle-clean.test.ts`（try/finally + `rmSync(recursive, force)`）；
 * 但逐个 try/finally 覆盖全部文件容易漏，且新增文件时无强制约束，故收敛到本接缝。
 *
 * 为什么不是 `tests/harness.ts`：它是浏览器（playwright）脚手架，全部泄漏文件都不 import 它，
 * 把 Node 侧临时目录 helper 塞进去会引入无谓的 playwright 依赖。
 *
 * 契约：
 *  - `createTempDir`：登记到本模块的注册表（进程内唯一真值）；
 *  - `cleanupAllTempDirs()`：**幂等**、recursive+force、吞异常（清理失败不得让测试变红，
 *    那是测试基础设施问题不是被测代码问题，但必须可被 `verifyTempDirClean` 观测到）；
 *  - `verifyTempDirClean()`：返回泄漏明细（注册表未清项 + TEMP 中残留的 `ac-*` 目录），供回归断言。
 *
 * 硬性要求（工单 §2.1）：
 *  1. 清理必须 recursive+force，且连调两次不报错（幂等）；
 *  2. 不得吞掉「注册表未清」这一事实 —— `verifyTempDirClean()` 要能报出来；
 *  3. **不得**在 helper 内对 TEMP 做「全目录清扫」式的破坏性操作（不得遍历删除别人的目录）；
 *  4. 清理失败时**记录但不抛出**（由 `{removed, failed}` 计数承载）；
 *  5. 导入风格与仓库既有 `tests/*.ts` 一致。
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

/** 注册表：进程内唯一真值。只登记本进程经 `createTempDir` 创建的目录。 */
const registry = new Set<string>();

/** TEMP 中属于测试夹具的目录名前缀（用于 `verifyTempDirClean` 的 onDisk 观测）。 */
const FIXTURE_PREFIX = /^ac-/;

/**
 * 创建一个已登记的临时目录。
 *
 * @param prefix 目录名前缀（约定以 `ac-` 开头，便于 `verifyTempDirClean` 观测）。
 * @returns 目录绝对路径。
 */
export function createTempDir(prefix = 'ac-fixture-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  registry.add(dir);
  return dir;
}

/**
 * 清理所有**已登记**的临时目录。幂等：可重复调用。
 *
 * 只遍历注册表，绝不扫描/删除 TEMP 下未登记的目录（工单 §2.1 硬性要求 3）。
 *
 * @returns `{removed, failed}` —— 清理失败只计数、不抛出（硬性要求 4）。
 */
export function cleanupAllTempDirs(): { removed: number; failed: number } {
  let removed = 0;
  let failed = 0;
  // 复制一份再遍历：清理过程中若有新登记项，不在本轮范围内。
  for (const dir of Array.from(registry)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      // 仅在确实删除成功后才出注册表；失败项必须留下（硬性要求 2）。
      registry.delete(dir);
      removed += 1;
    } catch {
      // 清理失败不得让测试变红（那是基础设施问题，不是被测代码问题）。
      failed += 1;
    }
  }
  return { removed, failed };
}

/**
 * 观测泄漏明细，供回归测试断言。
 *
 * @returns `registry` = 已登记但尚未清理的目录；`onDisk` = TEMP 中现存的 `ac-*` 目录。
 *   两者分开报，避免「注册表清空但目录还在磁盘上」这类半清理状态被掩盖。
 */
export function verifyTempDirClean(): { registry: string[]; onDisk: string[] } {
  const onDisk: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(os.tmpdir(), { withFileTypes: true });
  } catch {
    // TEMP 不可读时如实报空，不抛 —— 观测失败不该让测试变红。
    return { registry: Array.from(registry), onDisk };
  }
  for (const entry of entries) {
    if (entry.isDirectory() && FIXTURE_PREFIX.test(entry.name)) {
      onDisk.push(path.join(os.tmpdir(), entry.name));
    }
  }
  return { registry: Array.from(registry), onDisk };
}