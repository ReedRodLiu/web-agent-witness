"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * verify-v1.ts — 验收 harness 总入口（票 19 票面 bullet ①；验收清单 §3）
 *
 * 总入口 `npm run verify:v1 -- <runId>` 依次跑下列各项并汇总：
 *   verify:archive   → 档案完整性（目录结构 / meta.session / seq / ref 可达 / manifest 字段与降级声明）
 *   verify:sensitive → 双轨零明文（B 类全量文本 + raw 全量字节）
 *   verify:evidence  → 无 raw 环境自包含断言（七清单 evidence 悬空 = 0）
 *   verify:sample    → 按 T1–T5 导出人工抽验清单
 *   verify:report    → 汇总机器事实 + 人工勾选 → <runId>/verification-report.md
 *
 * 纪律（spec §3 / §9）：脚本只出事实与计数，不替人做四项判断；不伪造总结论。
 * 退出码 = 机器 FAIL 计数（0 → 0，>0 → 1），便于流水线门禁；人工结论见 verification-report.md。
 *
 * 用法：node dist/src/verify/verify-v1.js <runId|runDir>
 */
const paths_1 = require("../paths");
const verify_archive_1 = require("./verify-archive");
const verify_sensitive_1 = require("./verify-sensitive");
const verify_evidence_1 = require("./verify-evidence");
const verify_sample_1 = require("./verify-sample");
const verify_report_1 = require("./verify-report");
function resolveRunDir(arg) {
    if (!arg)
        return null;
    if (require('fs').existsSync(arg) && require('fs').statSync(arg).isDirectory())
        return arg;
    const p = require('path').join((0, paths_1.repoRoot)(), 'out', arg);
    return require('fs').existsSync(p) ? p : null;
}
function main() {
    const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
    const runDir = resolveRunDir(arg);
    if (!runDir) {
        console.error('[verify:v1] 找不到 run：' + (arg ?? '(未提供)'));
        process.exit(2);
    }
    const runId = require('path').basename(runDir);
    console.log('===== verify:v1 — run ' + runId + ' =====');
    // ① archive
    console.log('\n--- verify:archive ---');
    const archive = require('fs').existsSync(require('path').join(runDir, 'manifest.json')) ? (0, verify_archive_1.verifyArchive)(runDir) : null;
    if (archive) {
        for (const c of archive.checks)
            console.log('  [' + (c.ok ? 'PASS' : 'FAIL') + '] ' + c.name);
    }
    else {
        console.log('  manifest.json 缺失，未跑');
    }
    // ② sensitive
    console.log('\n--- verify:sensitive（双轨）---');
    const analysisDir = require('path').join(runDir, 'analysis');
    const rawDir = require('path').join(runDir, 'raw');
    const sensitive = require('fs').existsSync(analysisDir) && require('fs').existsSync(rawDir) ? (0, verify_sensitive_1.verifySensitive)(analysisDir, rawDir) : null;
    if (sensitive) {
        console.log('  [① B类] 扫 ' + sensitive.bClass.filesScanned + ' 文件，原值命中=' + sensitive.bClass.hits + (sensitive.bClass.hits === 0 && sensitive.bClass.filesScanned > 0 ? '（PASS）' : '（FAIL）'));
        console.log('  [② raw] 扫 ' + sensitive.raw.filesScanned + ' 文件，原值命中=' + sensitive.raw.hits + (sensitive.raw.hits === 0 && sensitive.raw.filesScanned > 0 ? '（PASS）' : '（FAIL）'));
    }
    else {
        console.log('  analysis/ 或 raw/ 缺失，未跑');
    }
    // ③ evidence（无 raw 环境）
    console.log('\n--- verify:evidence（无 raw 环境）---');
    const evidence = require('fs').existsSync(analysisDir) ? (0, verify_evidence_1.verifyEvidence)(runDir) : null;
    if (evidence?.result) {
        const dangling = (evidence.result.danglingRefs?.length ?? 0) + (evidence.result.seqRefDangling?.length ?? 0);
        console.log('  悬空引用=' + dangling + (evidence.result.pass ? '（PASS）' : '（FAIL）'));
    }
    else if (evidence?.fatal) {
        console.log('  ' + evidence.fatal + '（FAIL）');
    }
    else {
        console.log('  analysis/ 缺失，未跑');
    }
    // ④ sample
    console.log('\n--- verify:sample ---');
    const sample = require('fs').existsSync(analysisDir) ? (0, verify_sample_1.verifySample)(runDir) : null;
    if (sample) {
        for (const l of sample.lists)
            console.log('  ' + l.item + '：可抽=' + l.available + '，导出 ' + l.entries.length + ' 条');
        console.log('  T4 视频：' + sample.videoFact.note);
    }
    else {
        console.log('  analysis/ 缺失，未跑');
    }
    // ⑤ report
    console.log('\n--- verify:report ---');
    const facts = (0, verify_report_1.buildVerificationReport)(runDir);
    const outPath = (0, verify_report_1.writeVerificationReport)(runDir, facts);
    console.log('  机器 FAIL 计数=' + facts.machineFailCount + '；manifest.degrade[]=' + facts.degradeCount);
    console.log('  报告：' + outPath);
    console.log('\n===== verify:v1 汇总 =====');
    console.log('机器 FAIL 计数=' + facts.machineFailCount + '（exit=' + (facts.machineFailCount === 0 ? 0 : 1) + '）');
    console.log('人工四项判断见 ' + runId + '/verification-report.md 第三节（脚本不代答）。');
    process.exit(facts.machineFailCount === 0 ? 0 : 1);
}
if (require.main === module) {
    main();
}
