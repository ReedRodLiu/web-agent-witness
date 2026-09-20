/**
 * verify-report.ts — 核验报告汇总（票 19 票面 bullet ⑥；验收清单 §3 verify:report）
 *
 * 职责：汇总机器结果 + 人工勾选区 → `verification-report.md` 落在 `<runId>/` 下。
 *
 * 硬纪律（spec §3 / §9；验收清单 §14）：
 *  - 脚本只出**机器事实 + 计数**，不替人做四项判断（截图目视 / struct 盲读 / 链路抽验 / 覆盖抽验）。
 *  - 报告里**不伪造**总 PASS / 评分 / 结论：机器 FAIL 计数与 manifest.degrade[] 计数如实列出，
 *    T6「0 FAIL 且 DEGRADED≤3」作为**判据规则**留给验收人套用。
 *  - 明确处理 `bundle/verify-report.json`（票 18 诚实占位）的「占位 → 真实」过渡：若导出包存在，
 *    用真实机器结果覆盖占位（status:produced，并指向权威 .md）；包不存在则只在报告中说明二者关系与权威性。
 *
 * 两文件关系与权威性：
 *   - `<runId>/verification-report.md`：本 run 的**权威**核验记录（机器事实 + 人工 HITL 勾选），随 run 归档。
 *   - `bundle/verify-report.json`：导出包内的**机器可读伴随物**，由票 18 先写诚实占位；本票验证后
 *     过渡为真实指针（不重复承载人工勾选，避免两处结论漂移）。仓库级事实以 .md 为准。
 *
 * 用法：
 *   node dist/src/verify/verify-report.js <runId|runDir>
 *   const facts = buildVerificationReport(runDir);   // 供 verify:v1 复用
 */
import fs from 'fs';
import path from 'path';
import { repoRoot } from '../paths';
import { verifyArchive, VerifyResult } from './verify-archive';
import { verifySensitive, SensitiveResult } from './verify-sensitive';
import { verifyEvidence, VerifyEvidenceResult } from './verify-evidence';
import { verifySample, SampleManifest } from './verify-sample';

export interface MachineFacts {
  runId: string;
  generatedAt: string;
  archive: VerifyResult | null;
  sensitive: SensitiveResult | null;
  evidence: VerifyEvidenceResult | null;
  sample: SampleManifest | null;
  /** 机器 FAIL 计数（archive 检查项 + sensitive 双轨 + evidence）。 */
  machineFailCount: number;
  /** manifest.degrade[] 登记条数（事实，不判）。 */
  degradeCount: number;
  /** 是否扫到任何 run 目录（false = run 不存在，报告仍如实记）。 */
  runExists: boolean;
}

function resolveRunDir(arg: string | undefined): string | null {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(repoRoot(), 'out', arg);
  return fs.existsSync(p) ? p : null;
}

export function buildVerificationReport(runDir: string): MachineFacts {
  const runId = path.basename(runDir);
  const archive = fs.existsSync(path.join(runDir, 'manifest.json')) ? verifyArchive(runDir) : null;
  const analysisDir = path.join(runDir, 'analysis');
  const rawDir = path.join(runDir, 'raw');
  const sensitive = fs.existsSync(analysisDir) && fs.existsSync(rawDir) ? verifySensitive(analysisDir, rawDir) : null;
  const evidence = fs.existsSync(analysisDir) ? verifyEvidence(runDir) : null;
  const sample = fs.existsSync(analysisDir) ? verifySample(runDir) : null;

  let machineFailCount = 0;
  if (archive) machineFailCount += archive.checks.filter((c) => !c.ok).length;
  if (sensitive) machineFailCount += (sensitive.bClass.hits > 0 || sensitive.bClass.filesScanned === 0 ? 1 : 0) + (sensitive.raw.hits > 0 || sensitive.raw.filesScanned === 0 ? 1 : 0);
  if (evidence?.result) machineFailCount += evidence.result.pass ? 0 : 1;

  let degradeCount = 0;
  const mPath = path.join(runDir, 'manifest.json');
  if (fs.existsSync(mPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(mPath, 'utf8')) as { degrade?: unknown };
      if (Array.isArray(m.degrade)) degradeCount = m.degrade.length;
    } catch {
      /* ignore */
    }
  }

  return { runId, generatedAt: new Date().toISOString(), archive, sensitive, evidence, sample, machineFailCount, degradeCount, runExists: fs.existsSync(runDir) };
}

function esc(s: string): string {
  return s.replace(/\|/g, '\\|');
}

/** 处理 bundle/verify-report.json 占位 → 真实过渡（若导出包存在）。 */
function transitionBundlePlaceholder(runDir: string, facts: MachineFacts): { handled: boolean; path?: string; note: string } {
  const bundleStub = path.join(runDir, 'bundle', 'verify-report.json');
  if (!fs.existsSync(bundleStub)) {
    return { handled: false, note: '导出包（bundle/）不存在于本 run：占位文件未生成，权威记录即 <runId>/verification-report.md；待 npm run export 后该占位会被本票覆盖。' };
  }
  let stub: Record<string, unknown> = {};
  try {
    stub = JSON.parse(fs.readFileSync(bundleStub, 'utf8')) as Record<string, unknown>;
  } catch {
    stub = {};
  }
  const isPlaceholder = stub.producedBy === 'ticket-18-export-bundle' && stub.status === 'not-produced';
  const real = {
    producedBy: 'ticket-19-verify-v1',
    status: 'produced',
    authority: 'secondary',
    source: '<runId>/verification-report.md',
    generatedAt: facts.generatedAt,
    machinePass: (facts.archive?.pass ?? false) && (facts.sensitive?.pass ?? false) && (facts.evidence?.result?.pass ?? false),
    machineFailCount: facts.machineFailCount,
    degradeCount: facts.degradeCount,
    note: '票 18 诚实占位已过渡为真实机器核验结果（仅机器事实；人工 HITL 勾选见权威 .md，不在此重复承载，避免两处结论漂移）。',
  };
  fs.writeFileSync(bundleStub, JSON.stringify(real, null, 1) + '\n', 'utf8');
  return {
    handled: true,
    path: bundleStub,
    note: isPlaceholder
      ? 'bundle/verify-report.json 由票 18 占位（status=not-produced）过渡为真实机器结果（status=produced），指向权威 .md。'
      : 'bundle/verify-report.json 非票 18 占位形态（producedBy=' + String(stub.producedBy ?? '?') + '），已按真实结果覆盖更新（status=produced）。',
  };
}

export function writeVerificationReport(runDir: string, facts: MachineFacts): string {
  const md: string[] = [];
  md.push('# V1 核验报告 — run ' + facts.runId);
  md.push('');
  md.push('> 生成：`' + facts.generatedAt + '` · 生成器：`verify:v1`（票 19）');
  md.push('> **本文件只承载机器事实 + 人工勾选区；不替人下总结论**（spec §3 / 验收清单 §14）。脚本不伪造 PASS / 评分 / 可用性结论。`');
  md.push('');

  // 机器事实汇总
  md.push('## 一、机器核验事实（脚本产出，非结论）');
  md.push('');
  md.push('| 轨道 | 事实 | 结果 |');
  md.push('| --- | --- | --- |');
  if (facts.archive) {
    for (const c of facts.archive.checks) md.push('| verify:archive · ' + esc(c.name) + ' | ' + esc(c.detail) + ' | ' + (c.ok ? 'PASS' : 'FAIL') + ' |');
  } else {
    md.push('| verify:archive | manifest.json 缺失，未跑 | N/A |');
  }
  if (facts.sensitive) {
    md.push('| verify:sensitive ① B类 | 扫 ' + facts.sensitive.bClass.filesScanned + ' 文件，原始值命中=' + facts.sensitive.bClass.hits + ' | ' + (facts.sensitive.bClass.hits === 0 && facts.sensitive.bClass.filesScanned > 0 ? 'PASS' : 'FAIL') + ' |');
    md.push('| verify:sensitive ② raw | 扫 ' + facts.sensitive.raw.filesScanned + ' 文件，原始值命中=' + facts.sensitive.raw.hits + ' | ' + (facts.sensitive.raw.hits === 0 && facts.sensitive.raw.filesScanned > 0 ? 'PASS' : 'FAIL') + ' |');
  } else {
    md.push('| verify:sensitive | analysis/ 或 raw/ 缺失，未跑 | N/A |');
  }
  if (facts.evidence?.result) {
    const dangling = (facts.evidence.result.danglingRefs?.length ?? 0) + (facts.evidence.result.seqRefDangling?.length ?? 0);
    md.push('| verify:evidence | 无 raw 环境，悬空引用=' + dangling + ' | ' + (facts.evidence.result.pass ? 'PASS' : 'FAIL') + ' |');
  } else if (facts.evidence?.fatal) {
    md.push('| verify:evidence | ' + esc(facts.evidence.fatal) + ' | FAIL |');
  } else {
    md.push('| verify:evidence | analysis/ 缺失，未跑 | N/A |');
  }
  md.push('| **机器 FAIL 计数** | archive 检查项 FAIL + sensitive 双轨 + evidence | **' + facts.machineFailCount + '** |');
  md.push('| **manifest.degrade[] 登记** | 降级码条数（事实，不判） | **' + facts.degradeCount + '** |');
  md.push('');

  // 抽样清单指针
  md.push('## 二、人工抽验清单（脚本只导出，不判断）');
  md.push('');
  md.push('抽样清单：`' + facts.runId + '/verification/samples/sample-manifest.json`（由 verify:sample 产出）。');
  md.push('');
  if (facts.sample) {
    for (const l of facts.sample.lists) {
      md.push('- ' + l.item + '：可抽 ' + l.available + ' 条（阈值 ' + l.threshold + '），已导出 ' + l.entries.length + ' 条代表。');
    }
    md.push('- T4 视频连续性事实：' + facts.sample.videoFact.note + '（机器可读，不判）。');
  }
  md.push('');

  // 人工判断勾选区
  md.push('## 三、人工判断区（必须由人勾选，脚本不代答）');
  md.push('');
  md.push('| 条目 | 判据（验收清单 §2） | 人工结论 | 缺口与去向 |');
  md.push('| --- | --- | --- | --- |');
  md.push('| ⑷ 截图目视 | §2-⑷ T1≥3 张，覆盖起始/重要态/末屏，非黑屏错位 | ☐ PASS ☐ FAIL ☐ DEGRADED | |');
  md.push('| ⑸ struct 盲读 | §2-⑸ T2=3 张，零实质偏差；budgetHit 须可见 | ☐ PASS ☐ FAIL ☐ DEGRADED | |');
  md.push('| ⑻ 关联链路抽验 | §2-⑻ T3≥3 条，措辞止步「候选」；resultUnobserved 如实标注 | ☐ PASS ☐ FAIL ☐ DEGRADED | |');
  md.push('| ⑪ 覆盖抽验 | §2-⑪ T5≥3 项「发现未交互」，误报=FAIL | ☐ PASS ☐ FAIL ☐ DEGRADED | |');
  md.push('');
  md.push('### 总通过线（T6，回指验收清单 §5，规则留给验收人套用）');
  md.push('');
  md.push('- 规则：机器 + 人工 **0 条 FAIL**；**DEGRADED ≤ 3 条**且每条写明缺口与去向。');
  md.push('- 机器 FAIL 计数 = **' + facts.machineFailCount + '**；manifest.degrade[] 登记 = **' + facts.degradeCount + '**（人工 DEGRADED 条数由上方勾选区统计，不在此代填）。');
  md.push('- 脚本不据此给出「V1 是否可用」结论——交由验收人。');
  md.push('');

  // 两文件关系与权威性
  md.push('## 四、两文件关系与权威性');
  md.push('');
  md.push('- **权威记录**：`' + facts.runId + '/verification-report.md`（本文件）——机器事实 + 人工 HITL 勾选，随 run 归档，是本 run 的唯一事实来源。');
  const tr = transitionBundlePlaceholder(runDir, facts);
  md.push('- **导出包伴随物**：`bundle/verify-report.json`——');
  md.push('  - ' + esc(tr.note));
  md.push('  - 权威结论以本 .md 为准；`bundle/verify-report.json` 仅承载机器事实指针，避免与人工勾选两处漂移。');
  md.push('');

  const outPath = path.join(runDir, 'verification-report.md');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, md.join('\n') + '\n', 'utf8');
  return outPath;
}

function main(): void {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const runDir = resolveRunDir(arg);
  if (!runDir) {
    console.error('[verify:report] 找不到 run：' + (arg ?? '(未提供)'));
    process.exit(2);
  }
  const facts = buildVerificationReport(runDir);
  const outPath = writeVerificationReport(runDir, facts);
  console.log('[verify:report] run=' + facts.runId);
  console.log('  机器 FAIL 计数=' + facts.machineFailCount + '；manifest.degrade[]=' + facts.degradeCount);
  console.log('  报告已写：' + outPath + '（权威记录；bundle/verify-report.json 占位已过渡/说明）');
  // 报告本身不决定 exit 码（含人工项）；机器全绿给 0，否则 1，便于流水线门禁
  process.exit(facts.machineFailCount === 0 ? 0 : 1);
}

if (require.main === module) {
  main();
}
