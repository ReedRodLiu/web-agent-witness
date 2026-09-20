"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyEvidence = verifyEvidence;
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
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const paths_1 = require("../paths");
const evidence_reachability_1 = require("./evidence-reachability");
function resolveRunDir(arg) {
    if (!arg)
        return null;
    if (fs_1.default.existsSync(arg) && fs_1.default.statSync(arg).isDirectory())
        return arg;
    const p = path_1.default.join((0, paths_1.repoRoot)(), 'out', arg);
    return fs_1.default.existsSync(p) ? p : null;
}
function copyDir(src, dst) {
    fs_1.default.mkdirSync(dst, { recursive: true });
    for (const name of fs_1.default.readdirSync(src)) {
        const s = path_1.default.join(src, name);
        const d = path_1.default.join(dst, name);
        if (fs_1.default.statSync(s).isDirectory())
            copyDir(s, d);
        else
            fs_1.default.copyFileSync(s, d);
    }
}
function verifyEvidence(runDir, opts) {
    const analysisDir = path_1.default.join(runDir, 'analysis');
    if (!fs_1.default.existsSync(analysisDir)) {
        return { runId: path_1.default.basename(runDir), noRawTempDir: null, tempCleaned: true, result: null, fatal: 'analysis/ 不存在（整理未成功？）' };
    }
    // 复制到无 raw 临时环境
    const tmp = fs_1.default.mkdtempSync(path_1.default.join(os_1.default.tmpdir(), 'ac-evidence-noraw-'));
    let cleaned = false;
    try {
        copyDir(analysisDir, tmp);
        const result = (0, evidence_reachability_1.assertEvidenceReachable)(tmp, {}); // 不传 rawTimeline：证明自包含、无 raw 依赖
        if (!opts?.keepTemp) {
            fs_1.default.rmSync(tmp, { recursive: true, force: true });
            cleaned = true;
        }
        return { runId: path_1.default.basename(runDir), noRawTempDir: cleaned ? null : tmp, tempCleaned: cleaned, result, fatal: null };
    }
    catch (e) {
        if (!opts?.keepTemp) {
            try {
                fs_1.default.rmSync(tmp, { recursive: true, force: true });
                cleaned = true;
            }
            catch {
                /* ignore */
            }
        }
        return {
            runId: path_1.default.basename(runDir),
            noRawTempDir: cleaned ? null : tmp,
            tempCleaned: cleaned,
            result: null,
            fatal: 'assertEvidenceReachable 抛错：' + String(e?.message ?? e),
        };
    }
}
function main() {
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
    const res = r.result;
    const dangling = (res.danglingRefs?.length ?? 0) + (res.seqRefDangling?.length ?? 0);
    console.log('[verify:evidence] run=' + r.runId + '（无 raw 环境）');
    console.log('  悬空引用总数 = ' + dangling + (dangling === 0 ? '（PASS 事实）' : '（FAIL 事实）'));
    for (const c of res.checks)
        console.log('  [' + (c.pass === true ? 'PASS' : c.pass === null ? 'SKIP' : 'FAIL') + '] ' + c.name + '  ' + c.detail);
    if (r.noRawTempDir)
        console.log('  [临时无 raw 目录保留] ' + r.noRawTempDir);
    console.log('[verify:evidence] 结论：' + (res.pass ? 'PASS（七清单 evidence 在包内可达，悬空=0）' : 'FAIL'));
    process.exit(res.pass ? 0 : 1);
}
if (require.main === module) {
    main();
}
