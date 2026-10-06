/**
 * verify-v1.ts — V1 验收 harness 总入口（票 19 票面 bullet ①）
 *
 * `npm run verify:v1 -- <runId>` 依次跑：
 *   verify:archive  → 档案完整性（bullet ②）
 *   verify:sensitive → 双轨零明文（bullet ③）
 *   verify:evidence  → 外发包自包含，无 raw 环境（bullet ④）
 *   verify:sample    → 抽样清单导出（bullet ⑤）
 *   verify:report    → 汇总机器事实 + 人工勾选区（bullet ⑥）
 *
 * 退出码 = 机器 FAIL 计数（archive / sensitive / evidence 三项之和）。
 * 0 表示机器事实全过；非零只说明「机器侧有问题」，不代替人做四项判断——
 * 人工四项判断的结果由人在 `verification/report.md` 第四节填写（spec §9）。
 *
 * 用法：node dist/src/verify/verify-v1.js <runId|runDir>
 */
import fs from 'fs';
import path from 'path';
import { repoRoot } from '../paths';
import { verifyArchive } from './verify-archive';
import { verifySensitive } from './verify-sensitive';
import { verifyEvidence, type EvidenceVerifyResult } from './verify-evidence';
import { buildSampleManifest } from './verify-sample';
import { writeVerifyReport } from './verify-report';

function resolveRunDir(arg: string | undefined): string | null {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(repoRoot(), 'out', arg);
  return fs.existsSync(p) ? p : null;
}

export interface VerifyV1Result {
  runId: string;
  runDir: string;
  archivePass: boolean;
  sensitivePass: boolean;
  evidencePass: boolean;
  evidenceSkipped: boolean;
  sampleDir: string;
  reportPath: string;
  machineFail: number;
}

export function runVerifyV1(runIdOrDir: string): VerifyV1Result {
  const runDir = resolveRunDir(runIdOrDir);
  if (!runDir) {
    throw new Error('找不到 run：' + runIdOrDir + '（可传 runId 或绝对/相对目录）');
  }
  const runId = path.basename(runDir);

  const archive = verifyArchive(runDir);
  const sensitive = verifySensitive(path.join(runDir, 'analysis'), path.join(runDir, 'raw'));

  let evidencePass = false;
  let evidenceSkipped = true;
  // 工单 25 调用方 #1：`ev` 只被读一个 pass 字段，读完即可回收临时副本。
  // 声明在 try 外，使 finally 在 catch 之前/之后都拿得到它——dispose 不会被 catch 吞掉。
  let ev: EvidenceVerifyResult | null = null;
  try {
    ev = verifyEvidence(runDir);
    evidencePass = ev.pass;
    evidenceSkipped = false;
  } catch (e) {
    evidencePass = false;
    evidenceSkipped = false;
    console.error('  [verify:evidence] 未执行：' + (e as Error).message);
  } finally {
    // 短作用域 ⇒ 最先读到的字段就是唯一需要的字段 ⇒ 立刻 dispose。
    // dispose 幂等且不抛（契约 R1/R2），放在 finally 里最稳：verifyEvidence 抛错时
    // 它自己已按R5 回收过，此处 ev 为 null，不会重复动作。
    ev?.dispose();
  }

  const sample = buildSampleManifest(runDir);
  const reportPath = writeVerifyReport(runDir);

  const machineFail = (archive.pass ? 0 : 1) + (sensitive.pass ? 0 : 1) + (evidencePass ? 0 : 1);
  return {
    runId,
    runDir,
    archivePass: archive.pass,
    sensitivePass: sensitive.pass,
    evidencePass,
    evidenceSkipped,
    sampleDir: sample.sampleDir,
    reportPath,
    machineFail,
  };
}

// ------------------------------------------------------------------ CLI

function main(): void {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!arg) {
    console.error('用法: node dist/src/verify/verify-v1.js <runId|runDir>');
    process.exit(2);
  }
  let r: VerifyV1Result;
  try {
    r = runVerifyV1(arg);
  } catch (e) {
    console.error('[verify:v1] ' + (e as Error).message);
    process.exit(2);
  }
  console.log('===== V1 验收 harness（verify:v1）=====');
  console.log('run=' + r.runId);
  console.log('  verify:archive    : ' + (r.archivePass ? 'PASS' : 'FAIL'));
  console.log('  verify:sensitive  : ' + (r.sensitivePass ? 'PASS' : 'FAIL'));
  console.log('  verify:evidence   : ' + (r.evidenceSkipped ? 'SKIP（analysis 缺失）' : r.evidencePass ? 'PASS' : 'FAIL'));
  console.log('  verify:sample     : 清单已落 ' + r.sampleDir);
  console.log('  verify:report     : ' + r.reportPath);
  console.log('  机器 FAIL 计数 = ' + r.machineFail + '（archive/sensitive/evidence）');
  console.log('  → 人工判断由人填写；已有人工回填由 verify:report 保留，未填写部分仍待人工完成。');
  console.log('===== ' + (r.machineFail === 0 ? '机器事实全过；待人工核验' : '机器侧存在 FAIL，见上文与 report.md') + ' =====');
  process.exit(r.machineFail);
}

if (require.main === module) {
  main();
}
