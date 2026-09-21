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
  copiedTo: string;
  /** 恒 false：verify:evidence 故意不提供 rawTimeline（无 raw 环境语义），H 项据此 SKIP。 */
  rawProvided: false;
  danglingRefs: number;
  checks: EvidenceReachabilityResult['checks'];
  result: EvidenceReachabilityResult;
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
 * @throws 若 analysis/ 不存在（调用方据此判 FAIL 并回指整理阶段）。
 */
export function verifyEvidence(runDir: string): EvidenceVerifyResult {
  const analysisDir = path.join(runDir, 'analysis');
  if (!fs.existsSync(analysisDir)) {
    throw new Error('analysis/ 不存在，无法做外发包自包含断言：' + analysisDir + '（先执行 npm run organize）');
  }
  // 复制 analysis/ 到临时目录，刻意不带任何 raw —— 模拟验收人只拿到 B 类包的环境
  const copiedTo = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-evidence-no-raw-'));
  copyDir(analysisDir, copiedTo);
  // 不传 rawTimeline ⇒ H 项（raw→包 kind 覆盖）SKIP（null），符合「无 raw 环境」语义
  const result = assertEvidenceReachable(copiedTo);
  return {
    runId: path.basename(runDir),
    pass: result.pass,
    analysisSource: analysisDir,
    copiedTo,
    rawProvided: false,
    danglingRefs: result.danglingRefs.length,
    checks: result.checks,
    result,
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
  process.exit(r.pass ? 0 : 1);
}

if (require.main === module) {
  main();
}
