/**
 * verify-evidence.ts — 外发包自包含断言（票 19 票面 bullet ④ / ADR-0003 / 验收清单 §3 verify:evidence）
 *
 * 职责（spec §3 / 验收清单 §2.10 判据⑦）：把 `analysis/` **单独拷到没有任何 raw** 的临时环境，
 * 逐条验证七清单 evidence 在 B 类证据包内可达，统计悬空指针（dangling = 0 才 PASS）。
 * 不为「无 raw」补任何引用——若包内某 evidence 指向 raw/，则 E 项（无 A 类依赖）必然 FAIL，如实暴露。
 *
 * 与既有引擎接缝：`assertEvidenceReachable(analysisDir)`（src/verify/evidence-reachability.ts，工单 14 实证）
 * 已落地 A–H 八项检查。本脚本只做「复制 + 不传 rawTimeline 调用」两件事：
 *   - 不传 rawTimeline ⇒ 该引擎 H 项（raw→包 kind 覆盖）按设计 SKIP（null，不参与判定）；
 *   - 这正是「无 raw 环境」语义：H 项需 A 类时间线，验收人不持有 raw 时不强行判，留作人工/后续核对。
 *
 * 硬纪律（spec §9 / §10）：脚本只出事实、不下结论；防真空守卫由底层引擎承担（B/B2 要求「确实扫到引用」）。
 *
 * 用法：node dist/src/verify/verify-evidence.js <runId|runDir>
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { assertEvidenceReachable, type EvidenceReachabilityResult } from './evidence-reachability';
import { repoRoot } from '../paths';

export interface EvidenceVerifyResult {
  runId: string;
  pass: boolean;
  analysisSource: string;
  /** 无 raw 临时副本路径。⚠ 仅在 dispose() 之前有效；dispose 后该目录已删除。 */
  copiedTo: string;
  /** 恒 false：verify:evidence 故意不提供 rawTimeline（无 raw 环境语义），H 项据此 SKIP。 */
  rawProvided: false;
  danglingRefs: number;
  checks: EvidenceReachabilityResult['checks'];
  result: EvidenceReachabilityResult;
  /**
   * 显式所有权：释放 copiedTo 目录（工单 25 · 方案 A）。
   *
   * 契约（与 `tests/temp-dir.ts` 的 `cleanupAllTempDirs()` 同构）：
   *  - **幂等**（R1）：连调两次不抛；已释放后直接返回；
   *  - **清理失败不抛**（R2）：临时目录是基础设施问题，不该让 verify 的 pass/fail 变红；
   *  - **只删自己创建的那一个目录**（R3）：绝不扫描或删除 TEMP 下任何其他目录。
   */
  dispose(): void;
  /**
   * dispose 是否已执行（供报告/断言如实标注"路径已失效"，避免"路径还在但已删"的误报，R4）。
   */
  disposed(): boolean;
}

/**
 * 创建一个只认领单个目录的清理器（工单 25 · R1/R2/R3）。
 *
 * 与 `tests/temp-dir.ts` 的差异：那边遍历注册表并返回 `{removed, failed}` 计数；
 * 这边只有一个目录、且 API 是 `dispose()/disposed()`，故用闭包变量承载"是否已释放"。
 *
 * @param dir 本函数自己创建的那个目录（唯一清理目标，绝不扩散）。
 * @returns `[dispose, disposed]` —— 前者幂等且不抛，后者如实报告是否已释放。
 */
function makeOwnerDisposer(dir: string): [() => void, () => boolean] {
  let released = false;
  const dispose = (): void => {
    if (released) return; // R1 幂等：已成功释放则什么都不做
    try {
      // R3：只删 dir 这一个，绝不扫 TEMP。
      fs.rmSync(dir, { recursive: true, force: true });
      // 成功后才置位（N4 修复，2026-10-06）。
      //
      // 原实现把 `released = true` 放在 rmSync **之前**，后果经独立审核注入 `rmSync` 抛错实测确认：
      //   ① `disposed()` 在清理失败时**谎报 true** —— 与该字段「如实报告是否已释放」的设计目的自相矛盾；
      //   ② 叠加上面的幂等 early-return ⇒ **失败后永不重试**，目录永久残留。
      // 与 `tests/temp-dir.ts` 的 `cleanupAllTempDirs()`（成功后才出注册表）对齐。
      //
      // 失败时**不置位** ⇒ `disposed()` 如实报 false，且**再次调用 dispose 会重试清理**
      // （这正是「失败可恢复」的含义：临时目录删除失败常因占用/时序，允许重试比一次放弃更可靠）。
      released = true;
    } catch {
      // R2：清理失败只记录不抛出——基础设施问题不该让 verify 变红。
      // 刻意不置位 ⇒ disposed() 报 false，且 dispose() 可重试。
    }
  };
  return [dispose, () => released];
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dest, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function resolveRunDir(arg: string | undefined): string | null {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(repoRoot(), 'out', arg);
  return fs.existsSync(p) ? p : null;
}

/**
 * 把 analysis/ 拷到无 raw 临时环境并跑自包含断言。
 *
 * 所有权（工单 25 · 方案 A）：本函数创建 `copiedTo`，因此**由消费方显式决定何时 dispose**。
 * 不能在返回前就删——`copiedTo` 是交给验收人眼看的无 raw 环境证据，`tests/verify-evidence.test.ts`
 * 与 CLI `main()` 都要在返回后读它。因此清理责任随结果对象一起交给调用方（`dispose()`/`disposed()`）。
 *
 * @throws 若 analysis/ 不存在（调用方据此判FAIL 并回指整理阶段），或拷贝/断言阶段失败。
 *   **抛错时绝不留下副本**（R5）：建目录之后的任何失败都先回收再抛。
 */
export function verifyEvidence(runDir: string): EvidenceVerifyResult {
  const analysisDir = path.join(runDir, 'analysis');
  if (!fs.existsSync(analysisDir)) {
    throw new Error('analysis/ 不存在，无法做外发包自包含断言：' + analysisDir + '（先执行 npm run organize）');
  }
  // 复制 analysis/ 到临时目录，刻意不带任何 raw —— 模拟验收人只拿到 B 类包的环境
  const copiedTo = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-evidence-no-raw-'));
  // R5：mkdtemp 之后的一切（copyDir / assertEvidenceReachable）都可能抛错，
  // 抛错路径必须回收已建目录，否则「抛错 ⇒ 泄漏」成立（实测该路径曾泄漏 1 个）。
  const [dispose, disposed] = makeOwnerDisposer(copiedTo);
  let result: EvidenceReachabilityResult;
  try {
    copyDir(analysisDir, copiedTo);
    // 不传 rawTimeline ⇒ H 项（raw→包 kind 覆盖）SKIP（null），符合「无 raw 环境」语义
    result = assertEvidenceReachable(copiedTo);
  } catch (e) {
    dispose(); // 幂等 + 不抛 ⇒ 不会掩盖原始异常
    throw e;
  }
  return {
    runId: path.basename(runDir),
    pass: result.pass,
    analysisSource: analysisDir,
    copiedTo, // R4：dispose 后仍保留该字段（只由 disposed() 标注失效）
    rawProvided: false,
    danglingRefs: result.danglingRefs.length,
    checks: result.checks,
    result,
    dispose,
    disposed,
  };
}

// ------------------------------------------------------------------ CLI

function main(): void {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const runDir = resolveRunDir(arg);
  if (!runDir) {
    console.error('[verify:evidence] 找不到 run：' + (arg ?? '(未提供)'));
    process.exit(2);
  }
  let r: EvidenceVerifyResult;
  try {
    r = verifyEvidence(runDir);
  } catch (e) {
    console.error('[verify:evidence] ' + (e as Error).message);
    process.exit(2);
  }
  console.log('[verify:evidence] run=' + r.runId);
  console.log('  源 analysis/ = ' + r.analysisSource);
  console.log('  无 raw 临时副本 = ' + r.copiedTo + '（H 项因无 rawTimeline 而 SKIP）');
  for (const c of r.checks) {
    const tag = c.pass === true ? 'PASS' : c.pass === null ? 'SKIP' : 'FAIL';
    console.log('  [' + tag + '] ' + c.name + '  ' + c.detail);
  }
  console.log('  悬空引用数 = ' + r.danglingRefs + (r.danglingRefs === 0 ? '（PASS）' : '（FAIL）'));
  console.log('[verify:evidence] 结论：' + (r.pass ? 'PASS（七清单证据在包内可达，悬空=0）' : 'FAIL'));
  // R6：人已看到路径 ⇒ 打印完成即可回收副本（CLI 是短进程，无后续消费者）。
  // dispose 幂等且不抛（契约 R1/R2），故这里无需 try。
  r.dispose();
  process.exit(r.pass ? 0 : 1);
}

if (require.main === module) {
  main();
}
