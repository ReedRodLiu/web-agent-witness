"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifySensitive = verifySensitive;
/**
 * verify-sensitive.ts — 敏感信息双轨扫描（工单 10 / ADR-0002 / ADR-0003 / 票 19 票面 bullet ③）
 *
 * 双轨语义（spec §3 / 验收清单 §2.10 判据⑥⑦）：
 *   ① B 类全量文本介质过规则快照，原始敏感值命中 = 0
 *      —— 外发档案（analysis/）不得残留任何原始高危秘密值（JWT / Bearer / AKIA / 私钥块 / 具名秘密键=值）。
 *        已脱敏形态（sha256:前8/前16、<password>/<idcard>/<redacted> 占位符、bearer:sha256:…、jwt:sha256:…）不计命中。
 *   ② raw/ 全量字节扫高危秘密原值，命中 = 0（ADR-0002：A 类也只以指纹/形态标签存在）
 *      —— 对 timeline.ndjson + blobs 全部文本文件逐字节扫同一批高置信值形态。
 *
 * 规则来源：本扫描直接复用 capture-time 统一规则引擎（src/capture/suppress.ts）的**值形态判据**
 * （与 analysis/redaction/rules.json run 规则快照同根——ADR-0005 单一规则源纪律），不另造第二套。
 * 幂等护栏完全复用 suppress.ts 的 FINGERPRINT_FORM_RE / PASSWORD_PLACEHOLDER，确保「已脱敏形态」不被
 * 误报为原始值（杜绝「指纹的指纹」式二次命中）。
 *
 * 硬纪律（ADR-0005 §5 / spec §5）：
 *  - 只扫**值形态**（高置信原始秘密）；**不**为「新发现的 token 外观 / 字符串长度 / 分隔符 / 语言字符」启动 heuristic patch。
 *  - 命中即 FAIL；脚本只出事实与计数，不下结论。
 *  - 测试 fixture 必须以假值 `DEMO_*` 注入，**严禁引入真实凭证**（spec §10）。
 *
 * 用法：
 *   node dist/src/verify/verify-sensitive.js <runDir>
 *   const r = verifySensitive(analysisDir, rawDir);   // 供 verify:v1 复用
 */
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const suppress_1 = require("../capture/suppress");
/**
 * 已脱敏形态判据（与 src/capture/suppress.ts 的 FINGERPRINT_FORM_RE 同源同式，本地复刻）。
 * 不 import 该冻结模块的内部 const：避免在冻结区 `src/capture/**` 改动导出面。
 * 形态 = `sha256:前8`（或 URL 编码 `sha256%3A…`）/ 前缀形式 `bearer:sha256:…` / `jwt:sha256:…`。
 */
const FINGERPRINT_FORM_RE = /^(?:bearer:|jwt:)?sha256(?:%3A|:)[0-9a-f]{8}$/;
/** 已脱敏占位符（与 suppress.ts 同源；命中这些 = 已处理，不计原始值命中）。 */
const ALREADY_REDACTED_VALUES = new Set(['<password>', '<idcard>', '<redacted>']);
/** 单条值形态是否已是「已脱敏形态」（幂等护栏；避免把指纹/占位符当成原始值）。 */
function isAlreadyRedactedShape(value) {
    if (FINGERPRINT_FORM_RE.test(value))
        return true;
    if (ALREADY_REDACTED_VALUES.has(value))
        return true;
    // `bearer:sha256:…` / `jwt:sha256:…` 整值形态（前缀形式）也属已脱敏
    if (/^(?:bearer|jwt):sha256:[0-9a-f]{8}([0-9a-f]{8})?$/.test(value))
        return true;
    return false;
}
/** 对一段文本跑全部值形态判据，返回命中的原始值片段（已脱敏形态跳过）。 */
function scanTextForOriginalSecrets(text, fileLabel) {
    const out = [];
    const push = (m, shape, rawValue, at) => {
        if (isAlreadyRedactedShape(rawValue))
            return; // 幂等：已脱敏，不计
        out.push({
            file: fileLabel,
            shape,
            sample: rawValue.length > 24 ? rawValue.slice(0, 24) + '…(len=' + rawValue.length + ')' : rawValue,
            at,
        });
    };
    // ① 私钥块
    for (const m of text.matchAll(suppress_1.RE_PRIVATE_KEY))
        push(m, 'private-key-block', m[0], m.index ?? 0);
    // ② JWT 三段式
    for (const m of text.matchAll(suppress_1.RE_JWT))
        push(m, 'jwt', m[0], m.index ?? 0);
    // ③ Bearer
    for (const m of text.matchAll(suppress_1.RE_BEARER)) {
        const tok = m[1];
        push(m, 'bearer', 'Bearer ' + tok, m.index ?? 0);
    }
    // ④ AKIA
    for (const m of text.matchAll(suppress_1.RE_AKIA))
        push(m, 'aws-access-key', m[0], m.index ?? 0);
    // ⑤ 具名秘密键 = 值（key=value / key:value；排除 authorization: 由 Bearer 处理）——值为原始值才计
    for (const m of text.matchAll(suppress_1.RE_KEYVAL)) {
        const key = m[1];
        const val = m[2];
        if (isAlreadyRedactedShape(val))
            continue;
        push(m, 'secret-key-value(' + String(key).toLowerCase() + ')', key + '=' + val, m.index ?? 0);
    }
    return out;
}
/** 文本文件形态判定（与 export-bundle 清洗同口径）。 */
function isTextFile(p) {
    const ext = path_1.default.extname(p).toLowerCase();
    return ['.json', '.ndjson', '.md', '.txt', '.csv', '.xml', '.log', '.webvtt'].includes(ext);
}
/**
 * 扫描一个目录下全部文本文件（递归）。
 * @param dir 目标目录
 * @param exclude 相对 dirRoot 的路径前缀集合，这些文件是「规则定义 / 结构定义」而非数据介质，跳过
 *               （B 类规则快照 rules.json 内含正则源串，不是数据，不扫；避免把模式定义误报为秘密）。
 * @param dirRoot 用于计算相对排除路径的根（默认 dir）
 */
function scanDirForSecrets(dir, exclude = [], dirRoot = dir) {
    const track = { dir, filesScanned: 0, hits: 0, details: [] };
    if (!fs_1.default.existsSync(dir))
        return track;
    const walk = (d) => {
        for (const name of fs_1.default.readdirSync(d)) {
            const p = path_1.default.join(d, name);
            const st = fs_1.default.statSync(p);
            if (st.isDirectory()) {
                walk(p);
                continue;
            }
            if (!isTextFile(p))
                continue;
            const rel = path_1.default.relative(dirRoot, p).split(path_1.default.sep).join('/');
            if (exclude.some((ex) => rel === ex || rel.startsWith(ex + '/')))
                continue;
            track.filesScanned++;
            const label = rel;
            const text = fs_1.default.readFileSync(p, 'utf8');
            const hits = scanTextForOriginalSecrets(text, label);
            track.hits += hits.length;
            for (const h of hits.slice(0, 8))
                track.details.push(h);
        }
    };
    walk(dir);
    // 防真空：明细只保留前若干，但 hits 是全量计数；filesScanned 用于「整体删除也 PASS」守卫
    if (track.details.length > 0 && track.filesScanned === 0) {
        // 不会发生（上面每命中必 filesScanned>0），仅防御
    }
    return track;
}
/**
 * 双轨敏感扫描。
 * @param analysisDir analysis/ 目录（B 类，track ①）
 * @param rawDir raw/ 目录（A 类，track ②）
 * @param opts.skipBClass 跳过 B 类（仅 raw 时）—一般不传
 */
function verifySensitive(analysisDir, rawDir, opts) {
    const excludeB = opts?.excludeBClass ?? ['redaction/rules.json'];
    const bClass = opts?.skipBClass
        ? { dir: analysisDir, filesScanned: 0, hits: 0, details: [] }
        : scanDirForSecrets(analysisDir, excludeB, analysisDir);
    const raw = scanDirForSecrets(rawDir, [], rawDir);
    // 防真空守卫：track 必须确实扫到了文件，否则「目录整体缺失/空」也 PASS 属 N/A 逃逸
    const bOk = bClass.hits === 0 && bClass.filesScanned > 0;
    const rawOk = raw.hits === 0 && raw.filesScanned > 0;
    return {
        pass: bOk && rawOk,
        bClass,
        raw,
    };
}
// ------------------------------------------------------------------ CLI
function main() {
    const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
    if (!arg) {
        console.error('用法: node dist/src/verify/verify-sensitive.js <runDir>');
        process.exit(2);
    }
    const runDir = fs_1.default.existsSync(arg) && fs_1.default.statSync(arg).isDirectory() ? arg : path_1.default.join(process.cwd(), 'out', arg);
    const analysisDir = path_1.default.join(runDir, 'analysis');
    const rawDir = path_1.default.join(runDir, 'raw');
    if (!fs_1.default.existsSync(analysisDir)) {
        console.error('[verify:sensitive] 找不到 analysis/：' + analysisDir);
        process.exit(2);
    }
    if (!fs_1.default.existsSync(rawDir)) {
        console.error('[verify:sensitive] 找不到 raw/：' + rawDir);
        process.exit(2);
    }
    const r = verifySensitive(analysisDir, rawDir);
    console.log('[verify:sensitive] run=' + path_1.default.basename(runDir));
    console.log('  ① B 类文本介质：扫 ' + r.bClass.filesScanned + ' 文件，原始值命中=' + r.bClass.hits + (r.bClass.hits === 0 ? '（PASS）' : '（FAIL）'));
    if (r.bClass.details.length) {
        for (const d of r.bClass.details.slice(0, 8))
            console.log('     - ' + d.file + ' :: ' + d.shape + ' @' + d.at + ' 样本=' + d.sample);
    }
    console.log('  ② raw 全量字节：扫 ' + r.raw.filesScanned + ' 文件，原始值命中=' + r.raw.hits + (r.raw.hits === 0 ? '（PASS）' : '（FAIL）'));
    if (r.raw.details.length) {
        for (const d of r.raw.details.slice(0, 8))
            console.log('     - ' + d.file + ' :: ' + d.shape + ' @' + d.at + ' 样本=' + d.sample);
    }
    console.log('[verify:sensitive] 结论：' + (r.pass ? 'PASS（两项命中均为 0）' : 'FAIL（存在原始秘密值逃逸）'));
    process.exit(r.pass ? 0 : 1);
}
if (require.main === module) {
    main();
}
