/**
 * verify-evidence.ts — 证据包自包含断言（工单 14 / 票 16 / 票 19 票面 bullet ④）
 *
 * 职责（spec §3 / 验收清单 §2.10）：把 `analysis/` 拷到**无 raw 环境**，逐条验证七清单
 * evidence 在包内可达，悬空 = 0。
 *
 * 关键纪律（ADR-0003 三判据「必须可访问」的可执行形态；验收清单 §14）：
 *  - 把 `analysis/` 复制到临时目录（该目录**没有** raw/ 父级），在「无 raw 环境」下跑
 *    assertEvidenceReachable——只要不依赖 raw/ 就能通过，就证明证据包**自包含**（ADR-0003）。
 *  - 因此本入口**不传** rawTimeline：H 项（raw→包 kind 覆盖）在此合法 SKIP，悬空 = 0 由
 *    B / B2 / C 三项承载（均已配防真空守卫，整体删除会 FAIL）。
 *  - 脚本只出事实与计数，不下结论。悬空计数由 assertEvidenceReachable 返回，本模块透传。
 *
 * 用法：
 *   node dist/src/verify/verify-evidence.js <runId|runDir> [--keep-temp]
 *   const r = verifyEvidence(runDir);   // 供 verify:v1 复用
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { repoRoot } from '../paths';
import { assertEvidenceReachable, EvidenceReachabilityResult } from './evidence-reachability';

export interface VerifyEvidenceResult {
  runId: string;
  /** 复制到的无 raw 临时目录（--keep-temp 时保留，供人工复核）。 */
  noRawTempDir: string | null;
  /** 临时目录是否在结束后已清理。 */
  tempCleaned: boolean;
  /** 底层 assertEvidenceReachable 结果（悬空计数等透传）。 */
  result: EvidenceReachabilityResult | null;
  /** 未跑即失败（analysis/ 缺失）时的事实。 */
  fatal: string | null;
}

function resolveRunDir(arg: string | undefined): string | null {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(repoRoot(), 'out', arg);
  return fs.existsSync(p) ? p : null;
}

function copyDir(src: string, dst: string): void {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

export function verifyEvidence(runDir: string, opts?: { keepTemp?: boolean }): VerifyEvidenceResult {
  const analysisDir = path.join(runDir, 'analysis');
  if (!fs.existsSync(analysisDir)) {
    return { runId: path.basename(runDir), noRawTempDir: null, tempCleaned: true, result: null, fatal: 'analysis/ 不存在（整理未成功？）' };
  }

  // 复制到无 raw 临时环境
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-evidence-noraw-'));
  let cleaned = false;
  try {
    copyDir(analysisDir, tmp);
    const result = assertEvidenceReachable(tmp, {}); // 不传 rawTimeline：证明自包含、无 raw 依赖
    if (!opts?.keepTemp) {
      fs.rmSync(tmp, { recursive: true, force: true });
      cleaned = true;
    }
    return { runId: path.basename(runDir), noRawTempDir: cleaned ? null : tmp, tempCleaned: cleaned, result, fatal: null };
  } catch (e) {
    if (!opts?.keepTemp) {
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
        cleaned = true;
      } catch {
        /* ignore */
      }
    }
    return {
      runId: path.basename(runDir),
      noRawTempDir: cleaned ? null : tmp,
      tempCleaned: cleaned,
      result: null,
      fatal: 'assertEvidenceReachable 抛错：' + String((e as Error)?.message ?? e),
    };
  }
}

function main(): void {
  const args = process.argv.slice(2);
  const arg = args.find((a) => !a.startsWith('--'));
  const keepTemp = args.includes('--keep-temp');
  const runDir = resolveRunDir(arg);
  if (!runDir) {
    console.error('[verify:evidence] 找不到 run：' + (arg ?? '(未提供)'));
    process.exit(2);
  }
  const r = verifyEvidence(runDir, { keepTemp });
  if (r.fatal) {
    console.log('[verify:evidence] run=' + r.runId + ' 未通过（' + r.fatal + '）');
    process.exit(1);
  }
  const res = r.result!;
  const dangling = (res.danglingRefs?.length ?? 0) + (res.seqRefDangling?.length ?? 0);
  console.log('[verify:evidence] run=' + r.runId + '（无 raw 环境）');
  console.log('  悬空引用总数 = ' + dangling + (dangling === 0 ? '（PASS 事实）' : '（FAIL 事实）'));
  for (const c of res.checks) console.log('  [' + (c.pass === true ? 'PASS' : c.pass === null ? 'SKIP' : 'FAIL') + '] ' + c.name + '  ' + c.detail);
  if (r.noRawTempDir) console.log('  [临时无 raw 目录保留] ' + r.noRawTempDir);
  console.log('[verify:evidence] 结论：' + (res.pass ? 'PASS（七清单 evidence 在包内可达，悬空=0）' : 'FAIL'));
  process.exit(res.pass ? 0 : 1);
}

if (require.main === module) {
  main();
}
