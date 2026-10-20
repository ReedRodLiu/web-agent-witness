/**
 * verify-sensitive.ts — 敏感信息双轨扫描（工单 10 / ADR-0002 / ADR-0003 / 票 19 票面 bullet ③ / 票 #67）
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
 * 票 #67（2026-10-21）修复「空值误报」：
 *   - 现象：`token=&funname=…&returntype=json&otherParam=&token=`（参数存在但**值为空**）被当成
 *     原始秘密命中，使 `verify:v1` 机器 FAIL 计数 = 1，掩盖真正的信号（票 #66 的 `hwUserToken` 明文）。
 *   - 修复：**空值不是秘密**（空 token 不可重放）——只改**取值判定**（本文件），不改采集期阻断规则。
 *     非空判定**不削弱**：短值（`token=a`）、引号包裹的非空值仍命中；指纹 / 占位符仍不命中。
 *   - 附带修复（同一根因、不放宽口径）：两条 RE 的值组是贪心的 `\S+`，在无空白的 URL query /
 *     JSON 上下文里会**吞掉后续整串**——后面的真秘密不再被单独判定（漏检），且若首个值已是脱敏
 *     形态则整串被跳过（连同后面的真秘密一起漏掉）。取值边界收窄到「核心值末尾」后，命中判定口径
 *     不变（同一批键名 + 同一批值形态），只是不再被贪心吞掉。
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

// ------------------------------------------------------------------ 核心值提取（票 #67）

/**
 * 核心段的终止字符（既有口径，与 #66 沿用的 `/^[^"',;}&\s]+/` 一致）：
 * `"` `'` `,` `;` `}` `&` 与空白。
 */
function isCoreStopChar(ch: string): boolean {
  return ch === '"' || ch === "'" || ch === ',' || ch === ';' || ch === '}' || ch === '&' || /\s/.test(ch);
}

/**
 * 值终止符（**结构收尾**字符）：`&` `,` `;` `}` `]` `)` 与空白、文本末尾。
 * 用于识别「外层上下文的收尾引号」——引号后紧跟结构收尾字符时，该引号是外层上下文
 * （如 JSON 字符串）的收尾引号，而不是一个值的开始引号。
 */
function isValueTerminator(ch: string | undefined): boolean {
  if (ch === undefined) return true; // 文本结束
  return ch === '&' || ch === ',' || ch === ';' || ch === '}' || ch === ']' || ch === ')' || /\s/.test(ch);
}

/** 空引号对（空值形态）：`""` / `''`，及其 URL 编码形态 `%22%22` / `%27%27`。 */
const EMPTY_QUOTE_PAIRS: readonly string[] = ['""', "''", '%22%22', '%27%27'];

interface CoreValue {
  /** 核心值（引号值取引号内内容；空值时为空串）。 */
  core: string;
  /** 是否空值（票 #67：空值不是秘密 → 不计命中）。 */
  empty: boolean;
  /** 核心值末尾（扫描继续点）。 */
  end: number;
}

/**
 * 核心值提取（票 #67）——`key=` / `key:` 之后的**核心值**。
 *
 * 既有口径（#66 沿用）：值取「首个结构分隔符之前的核心段」——`\S+` 在 JSON 无空格上下文里会
 * 越过 `" , } ]` 吞掉后续结构，故须按核心段截断后再判「已脱敏形态」。
 *
 * 票 #67 新增：**空值不是秘密**（空 token 不可重放，属误报）。两种空值形态：
 *   ① URL query 空参数：值紧跟 `&` / `&amp;`（如 `token=&funname=securityHandler/logoutUser`）；
 *   ② 空引号对：`""` / `''`（如 `token:""`），及其 URL 编码形态 `%22%22` / `%27%27`。
 *
 * 非空口径**一律不变**：短值（`token=a`）、引号包裹的非空值（`token="abc"`）仍判命中；
 * `sha256:` / `sha256%3A…` 指纹与 `<password>` / `<redacted>` 占位符仍由幂等护栏跳过。
 */
function extractCoreValue(text: string, pos: number): CoreValue {
  if (pos >= text.length) return { core: '', empty: true, end: pos };
  const ch = text[pos];
  // ① 空引号对（含 URL 编码形态）⇒ 空值
  for (const pair of EMPTY_QUOTE_PAIRS) {
    if (text.startsWith(pair, pos)) return { core: '', empty: true, end: pos + pair.length };
  }
  // ② URL query 空参数：值紧跟 `&`（或 `&amp;`）⇒ 该参数为空值
  if (ch === '&') {
    const skip = text.startsWith('&amp;', pos) ? 5 : 1;
    return { core: '', empty: true, end: pos + skip };
  }
  // ③ 引号位置：可能是「值的开始引号」，也可能是「外层上下文（JSON 字符串）的收尾引号」
  //    JSON 转义形态（`\"`）按引号一并处理（转义反斜杠不计入值内容）。
  const escaped = ch === '\\' && (text[pos + 1] === '"' || text[pos + 1] === "'");
  if (ch === '"' || ch === "'" || escaped) {
    const q = escaped ? text[pos + 1] : ch;
    const open = escaped ? pos + 1 : pos; // 引号字符所在位置
    const afterOpen = open + 1;
    // ③b 引号后紧跟结构收尾字符（`,` `}` `]` `)` `&` / 空白 / 文本末尾）
    //     ⇒ 该引号是**外层上下文**（如 JSON 字符串）的收尾引号，不是值的开始引号 ⇒ 空值。
    //     （真实场景：时间线 JSON 行里的 URL 恰好以 `token=` 结尾——`"url":"…?token="`）
    if (isValueTerminator(text[afterOpen])) return { core: '', empty: true, end: afterOpen };
    // ③c 值的开始引号：取引号内内容（`"abc"` → `abc`；空引号对已在 ① 判空）
    const close = text.indexOf(q, afterOpen);
    if (close !== -1) {
      let inner = text.slice(afterOpen, close);
      if (inner.endsWith('\\')) inner = inner.slice(0, -1); // 去掉收尾引号的转义反斜杠
      return { core: inner, empty: inner.length === 0, end: close + 1 };
    }
    // ③d 未闭合引号：取引号后的内容（到下一个核心段终止符）——保留命中口径（不削弱非空判定）
    let i = afterOpen;
    while (i < text.length && !isCoreStopChar(text[i])) i++;
    if (i === afterOpen) return { core: '', empty: true, end: afterOpen };
    return { core: text.slice(afterOpen, i), empty: false, end: i };
  }
  // ④ 常规核心段：到首个结构分隔符之前
  let i = pos;
  while (i < text.length && !isCoreStopChar(text[i])) i++;
  if (i === pos) {
    // 分隔符本身即值（如 `token=}`）：按单字符计（非空 ⇒ 仍判命中）
    return { core: ch, empty: false, end: pos + 1 };
  }
  return { core: text.slice(pos, i), empty: false, end: i };
}

/** 具名秘密键=值候选（键名 + 核心值 + 命中位置）。 */
interface KeyValCandidate {
  key: string;
  core: string;
  /** 是否空值（票 #67：空值不计命中）。 */
  empty: boolean;
  at: number;
}

/**
 * 逐个扫描 `key=value` 匹配（票 #67：**收窄取值边界** + 空值判定）。
 *
 * 为什么不用 `matchAll` 直接取整段：两条 RE 的值组是贪心的 `\S+`，在无空白的 URL query /
 * JSON 上下文里会**吞掉后续整串**（如 `token=&funname=…&password=…`）——后面的真秘密不再被
 * 单独判定（漏检）；若首个值已是脱敏形态（`sha256:…`），整串被跳过，连同后面的真秘密一起漏掉。
 * 这里用 `exec` 逐个匹配，并把**扫描继续点**收到「核心值末尾」——命中判定口径不变
 * （同一批键名 + 同一批值形态），只是不再被贪心吞掉（⇒ 不削弱非空判定）。
 */
function scanKeyValCandidates(
  text: string,
  re: RegExp,
  accept: (key: string) => boolean,
): KeyValCandidate[] {
  const out: KeyValCandidate[] = [];
  const scan = new RegExp(re.source, re.flags); // 本地副本：只为接管 lastIndex（共享模式不动）
  let m: RegExpExecArray | null;
  while ((m = scan.exec(text)) !== null) {
    if (m[0].length === 0) {
      scan.lastIndex++;
      continue;
    }
    const key = String(m[1] ?? '');
    const val = String(m[2] ?? '');
    // 值组是匹配的尾部 ⇒ 值起点可精确回推（`m[0]` 末尾往前推 `val.length`）
    const valueStart = m.index + m[0].length - val.length;
    // 分隔符与值之间**不得跨行**：跨行说明该值属于下一行（行尾 `key=` 本身是空值）。
    // （否则 `token=` 行尾会「借」下一行的首个词当值——既误报又错配归属。）
    const sepRegion = m[0].slice(key.length, m[0].length - val.length);
    const sepAt = sepRegion.search(/[:=]/);
    const gap = sepAt >= 0 ? sepRegion.slice(sepAt + 1) : sepRegion;
    if (/[\r\n]/.test(gap)) {
      scan.lastIndex = valueStart; // 继续扫描（下一行的 key=value 仍逐个判定）
      continue; // 跨行值不属于本键 ⇒ 本键为空值（不命中）
    }
    const cv = extractCoreValue(text, valueStart);
    // 继续点：核心值末尾（不得让贪心 `\S+` 吞掉后续 key=value）
    scan.lastIndex = cv.end > m.index ? cv.end : m.index + m[0].length;
    if (!accept(key)) continue;
    out.push({ key, core: cv.core, empty: cv.empty, at: m.index });
  }
  return out;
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
  const push = (shape: string, rawValue: string, at: number): void => {
    if (isAlreadyRedactedShape(rawValue)) return; // 幂等：已脱敏形态，不计（键值通道另有「核心值」级判定）
    out.push({
      file: fileLabel,
      shape,
      sample: rawValue.length > 24 ? rawValue.slice(0, 24) + '…(len=' + rawValue.length + ')' : rawValue,
      at,
    });
  };

  // ① 私钥块
  for (const m of text.matchAll(RE_PRIVATE_KEY)) push('private-key-block', m[0], m.index ?? 0);
  // ② JWT 三段式
  for (const m of text.matchAll(RE_JWT)) push('jwt', m[0], m.index ?? 0);
  // ③ Bearer
  for (const m of text.matchAll(RE_BEARER)) {
    const tok = m[1];
    push('bearer', 'Bearer ' + tok, m.index ?? 0);
  }
  // ④ AKIA
  for (const m of text.matchAll(RE_AKIA)) push('aws-access-key', m[0], m.index ?? 0);
  // ⑤ 具名秘密键 = 值（key=value / key:value；排除 authorization: 由 Bearer 处理）——值为原始值才计
  // 修正：`\S+` 在 JSON 无空格上下文里会越过 " , } ] 吞掉后续结构（如 `jwt=sha256:...","d"`），
  // 须按首个分隔符截断取「核心值」再做「已脱敏形态」判定，否则已落盘的脱敏形态会被误判为原始值。
  // 截断不影响漏检：核心段非脱敏形态时仍判命中（原值只要前缀命中即说明泄漏）。
  // 票 #67：核心值由 `extractCoreValue` 统一提取——**空值不计命中**（空 token 不是秘密），
  // 且取值边界收窄到核心值末尾（不再被贪心 `\S+` 吞掉后续 key=value ⇒ 不削弱非空判定）。
  for (const c of scanKeyValCandidates(text, RE_KEYVAL, () => true)) {
    if (c.empty) continue; // 票 #67：空值不是秘密
    if (isAlreadyRedactedShape(c.core)) continue; // 幂等：已脱敏形态不计
    push('secret-key-value(' + c.key.toLowerCase() + ')', c.key + '=' + c.core, c.at);
  }
  // ⑥ 复合键名（camelCase；票 #66）：`hwUserToken=` / `accessToken=` 等既有整词边界**不**命中的
  //    驼峰键——门禁必须看得见它们，否则采集期漏拦时永远测不出来（票 #50/#66 的门禁盲区）。
  //    与 ⑤ 互补（`onlyCompound` 排除既有词表已覆盖的键）⇒ 不重复计数。
  //    取值判定与 ⑤ 共用同一核心值提取（票 #67：空值同样不计命中）。
  for (const c of scanKeyValCandidates(text, RE_KEYVAL_COMPOUND, (k) => SECRET_KEY_MATCHER.onlyCompound(k))) {
    if (c.empty) continue; // 票 #67：空值不是秘密
    if (isAlreadyRedactedShape(c.core)) continue; // 幂等：已脱敏形态不计
    push('secret-key-value(' + c.key.toLowerCase() + ')', c.key + '=' + c.core, c.at);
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
