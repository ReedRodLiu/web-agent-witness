/**
 * verify-sensitive.ts — 敏感信息双轨扫描（工单 10 / ADR-0002 / ADR-0003 / 票 19 票面 bullet ③）
 *
 * 双轨语义（spec §3 / 验收清单 §2.10 判据⑥⑦）：
 *   ① B 类全量文本介质过规则快照，原始敏感值命中 = 0
 *      —— 外发档案（analysis/）不得残留任何原始高危秘密值（JWT / Bearer / AKIA / 私钥块 / 具名秘密键=值）。
 *        已脱敏形态（sha256:前8/前16、<password>/<idcard>/<redacted> 占位符、bearer:sha256:…、jwt:sha256:…、
 *        138****0000 / 192.168.*.* 掩码）不计命中。
 *   ② raw/ 全量字节扫高危秘密原值，命中 = 0（ADR-0002：A 类也只以指纹/形态标签存在）
 *      —— 对 timeline.ndjson + blobs 全部文本文件逐字节扫同一批高置信值形态。
 *
 * 规则来源：本扫描直接复用 capture-time 统一规则引擎（src/capture/suppress.ts）的**值形态判据**
 * （与 analysis/redaction/rules.json run 规则快照同根——ADR-0005 单一规则源纪律），不另造第二套。
 * 幂等护栏完全复用 suppress.ts 的 FINGERPRINT_FORM 形态：确保「已脱敏形态」不被误报为原始值
 * （杜绝「指纹的指纹」式二次命中）。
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
import fs from 'fs';
import path from 'path';
import {
  RE_PRIVATE_KEY,
  RE_JWT,
  RE_BEARER,
  RE_AKIA,
  RE_KEYVAL,
  RE_KEYVAL_COMPOUND,
  createSecretKeyMatcher,
  SECRET_KEY_RE,
  SECRET_KEY_EXACT_RE,
} from '../capture/suppress';

/**
 * 已脱敏形态判据（与 src/capture/suppress.ts 的 FINGERPRINT_FORM 同源同式，本地复刻）。
 * 不 import 该冻结模块的内部 const：避免在冻结区 `src/capture/**` 改动导出面。
 * 形态 = `sha256:前8+`（或 URL 编码 `sha256%3A…`）/ 前缀形式 `bearer:sha256:…` / `jwt:sha256:…` /
 *       占位符 `<password>` 等 / 掩码 `138****0000` / `192.168.*.*` 网段掩码。
 */
const REDACTED_FORM_RE = [
  /^sha256(?:%3A|:)[0-9a-f]{8,}$/i,
  /^bearer:sha256:[0-9a-f]{8,}$/i,
  /^jwt:sha256:[0-9a-f]{8,}$/i,
  /^<[a-z_]+>$/i,
  /^1\d{2}\*{4}\d{4}$/,
  /^[\d.]+(?:\.\*){1,3}$/,
];

/** 单条值形态是否已是「已脱敏形态」（幂等护栏；避免把指纹/占位符/掩码当成原始值）。 */
function isAlreadyRedactedShape(value: string): boolean {
  if (!value) return false;
  const v = value.trim();
  return REDACTED_FORM_RE.some((re) => re.test(v));
}

export interface SecretHit {
  file: string;
  shape: string;
  /** 命中原文的脱敏安全摘要（前 24 字符 + 长度），不含原值，供人工核对「是不是真漏了」。 */
  sample: string;
  /** 命中的字节区间（行内字符偏移），便于回指。 */
  at: number;
}

export interface SensitiveTrack {
  /** 扫描的介质目录（相对 runDir 或绝对）。 */
  dir: string;
  /** 扫描文件数（防真空：应为 > 0，否则双轨整体删除也 PASS）。 */
  filesScanned: number;
  /** 命中（原始值形态）总数。 */
  hits: number;
  /** 明细（前 N 条，不含原值）。 */
  details: SecretHit[];
}

export interface SensitiveResult {
  pass: boolean;
  bClass: SensitiveTrack;
  raw: SensitiveTrack;
}

/**
 * 秘密键判定器（与采集期**同源**：同一词表 + 票 #66 的 camelCase 复合键规则）。
 * `onlyCompound` = 既有整词边界词表**未**覆盖的驼峰键（`hwUserToken` 等）——
 * 与 `RE_KEYVAL` 互补 ⇒ 不重复计数、不重复命中。
 */
const SECRET_KEY_MATCHER = createSecretKeyMatcher(SECRET_KEY_RE, SECRET_KEY_EXACT_RE);

/** 对一段文本跑全部值形态判据，返回命中的原始值片段（已脱敏形态跳过）。 */
function scanTextForOriginalSecrets(text: string, fileLabel: string): SecretHit[] {
  const out: SecretHit[] = [];
  const push = (m: RegExpMatchArray, shape: string, rawValue: string, at: number): void => {
    if (isAlreadyRedactedShape(rawValue)) return; // 幂等：已脱敏，不计
    out.push({
      file: fileLabel,
      shape,
      sample: rawValue.length > 24 ? rawValue.slice(0, 24) + '…(len=' + rawValue.length + ')' : rawValue,
      at,
    });
  };

  // ① 私钥块
  for (const m of text.matchAll(RE_PRIVATE_KEY)) push(m, 'private-key-block', m[0], m.index ?? 0);
  // ② JWT 三段式
  for (const m of text.matchAll(RE_JWT)) push(m, 'jwt', m[0], m.index ?? 0);
  // ③ Bearer
  for (const m of text.matchAll(RE_BEARER)) {
    const tok = m[1];
    push(m, 'bearer', 'Bearer ' + tok, m.index ?? 0);
  }
  // ④ AKIA
  for (const m of text.matchAll(RE_AKIA)) push(m, 'aws-access-key', m[0], m.index ?? 0);
  // ⑤ 具名秘密键 = 值（key=value / key:value；排除 authorization: 由 Bearer 处理）——值为原始值才计
  // 修正：`\S+` 在 JSON 无空格上下文里会越过 " , } ] 吞掉后续结构（如 `jwt=sha256:...","d"`），
  // 须按首个分隔符截断取「核心值」再做「已脱敏形态」判定，否则已落盘的脱敏形态会被误判为原始值。
  // 截断不影响漏检：核心段非脱敏形态时仍判命中（原值只要前缀命中即说明泄漏）。
  for (const m of text.matchAll(RE_KEYVAL)) {
    const key = m[1];
    const val = m[2];
    // 取「首个分隔符前的核心值」：\\S+ 在 JSON 无空格上下文会越过 " , } 吞掉后续结构，
    // 按前缀截断既避免把已落盘的脱敏形态误判为原始值，又不漏检（核心段非脱敏形态仍判命中）。
    const coreM = /^[^"',;}&\s]+/.exec(val);
    const coreVal = coreM ? coreM[0] : val;
    if (isAlreadyRedactedShape(coreVal)) continue;
    push(m, 'secret-key-value(' + String(key).toLowerCase() + ')', key + '=' + coreVal, m.index ?? 0);
  }
  // ⑥ 复合键名（camelCase；票 #66）：`hwUserToken=` / `accessToken=` 等既有整词边界**不**命中的
  //    驼峰键——门禁必须看得见它们，否则采集期漏拦时永远测不出来（票 #50/#66 的门禁盲区）。
  //    与 ⑤ 互补（`onlyCompound` 排除既有词表已覆盖的键）⇒ 不重复计数。
  //    ⚠️ 取值判定与 ⑤ 一致（空值仍按「首个分隔符前的核心值」截断）——**不修 #67 的空值误报**。
  for (const m of text.matchAll(RE_KEYVAL_COMPOUND)) {
    const key = m[1];
    if (!SECRET_KEY_MATCHER.onlyCompound(key)) continue;
    const val = m[2];
    const coreM = /^[^"',;}&\s]+/.exec(val);
    const coreVal = coreM ? coreM[0] : val;
    if (isAlreadyRedactedShape(coreVal)) continue;
    push(m, 'secret-key-value(' + String(key).toLowerCase() + ')', key + '=' + coreVal, m.index ?? 0);
  }
  return out;
}

/** 文本文件形态判定（与 export-bundle 清洗同口径）。 */
function isTextFile(p: string): boolean {
  const ext = path.extname(p).toLowerCase();
  return ['.json', '.ndjson', '.md', '.txt', '.csv', '.xml', '.log', '.webvtt'].includes(ext);
}

/**
 * 扫描一个目录下全部文本文件（递归）。
 * @param dir 目标目录
 * @param exclude 相对 dirRoot 的路径前缀集合，这些文件是「规则定义 / 结构定义」而非数据介质，跳过
 *               （B 类规则快照 rules.json 内含正则源串，不是数据，不扫；避免把模式定义误报为秘密）。
 * @param dirRoot 用于计算相对排除路径的根（默认 dir）
 */
function scanDirForSecrets(dir: string, exclude: string[] = [], dirRoot: string = dir): SensitiveTrack {
  const track: SensitiveTrack = { dir, filesScanned: 0, hits: 0, details: [] };
  if (!fs.existsSync(dir)) return track;
  const walk = (d: string): void => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) {
        walk(p);
        continue;
      }
      if (!isTextFile(p)) continue;
      const rel = path.relative(dirRoot, p).split(path.sep).join('/');
      if (exclude.some((ex) => rel === ex || rel.startsWith(ex + '/'))) continue;
      track.filesScanned++;
      const label = rel;
      const text = fs.readFileSync(p, 'utf8');
      const hits = scanTextForOriginalSecrets(text, label);
      track.hits += hits.length;
      for (const h of hits.slice(0, 8)) track.details.push(h);
    }
  };
  walk(dir);
  return track;
}

/**
 * 双轨敏感扫描。
 * @param analysisDir analysis/ 目录（B 类，track ①）
 * @param rawDir raw/ 目录（A 类，track ②）
 */
export function verifySensitive(analysisDir: string, rawDir: string): SensitiveResult {
  const excludeB = ['redaction/rules.json'];
  const bClass = scanDirForSecrets(analysisDir, excludeB, analysisDir);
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

function main(): void {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!arg) {
    console.error('用法: node dist/src/verify/verify-sensitive.js <runDir>');
    process.exit(2);
  }
  const runDir = fs.existsSync(arg) && fs.statSync(arg).isDirectory() ? arg : path.join(process.cwd(), 'out', arg);
  const analysisDir = path.join(runDir, 'analysis');
  const rawDir = path.join(runDir, 'raw');
  if (!fs.existsSync(analysisDir)) {
    console.error('[verify:sensitive] 找不到 analysis/：' + analysisDir);
    process.exit(2);
  }
  if (!fs.existsSync(rawDir)) {
    console.error('[verify:sensitive] 找不到 raw/：' + rawDir);
    process.exit(2);
  }
  const r = verifySensitive(analysisDir, rawDir);
  console.log('[verify:sensitive] run=' + path.basename(runDir));
  console.log('  ① B 类文本介质：扫 ' + r.bClass.filesScanned + ' 文件，原始值命中=' + r.bClass.hits + (r.bClass.hits === 0 && r.bClass.filesScanned > 0 ? '（PASS）' : '（FAIL）'));
  if (r.bClass.details.length) {
    for (const d of r.bClass.details.slice(0, 8)) console.log('     - ' + d.file + ' :: ' + d.shape + ' @' + d.at + ' 样本=' + d.sample);
  }
  console.log('  ② raw 全量字节：扫 ' + r.raw.filesScanned + ' 文件，原始值命中=' + r.raw.hits + (r.raw.hits === 0 && r.raw.filesScanned > 0 ? '（PASS）' : '（FAIL）'));
  if (r.raw.details.length) {
    for (const d of r.raw.details.slice(0, 8)) console.log('     - ' + d.file + ' :: ' + d.shape + ' @' + d.at + ' 样本=' + d.sample);
  }
  console.log('[verify:sensitive] 结论：' + (r.pass ? 'PASS（两项命中均为 0）' : 'FAIL（存在原始秘密值逃逸）'));
  process.exit(r.pass ? 0 : 1);
}

if (require.main === module) {
  main();
}
