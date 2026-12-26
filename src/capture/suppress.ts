/**
 * suppress.ts — capture-time 高危秘密阻断**统一规则引擎**（票 11；ADR-0002；工单 13 Answer 定案）
 *
 * 定位（spec §2.10 / ADR-0002 / 票 13 Answer 的 V1 落地）：
 *  - **拦截点** = capture writer **写盘前**改写自己落盘的数据形态，原值永不落盘：
 *      ① `net.request` 的 headers / url /（请求体经 blob 写盘前接缝）postData；
 *      ② `net.response` 的响应头（含 Set-Cookie）；
 *      ③ `requestfinished` 后 body 落盘前（`TimelineWriter.setBlobSanitizer`）。
 *    **不改浏览器实际请求、不需 CDP 拦截**（「观察不改」02 纪律——改的是自己档案的落盘形态）。
 *  - **命中判据三层 OR**（票 13 Answer 权威口径）：
 *      ① 高危头名（authorization / cookie / set-cookie / x-api-key …）；
 *      ② 高置信值形态（私钥块 / Bearer / AKIA / JWT 三段式 / 文本内嵌 key=value 凭证）；
 *      ③ URL query 与 JSON / storage 键名规则（token / secret / signature / session / api_key / password …）。
 *    **不含「无键名裸随机串」**——13 定案口径下它不是高置信形态（强拦必然误伤 32 位订单号 /
 *    UUID / 时间戳等形似值，票面 checkbox 12 的误伤率约束优先）；console 裸随机串（H4）据此
 *    **口径性收口**：引擎刻意不拦，登记为既有边界而非缺口。
 *  - **落盘形态** = `sha256:前8` 指纹 + 形态标签（`bearer:sha256:xxxxxxxx`；cookie 的标签语义由
 *    头名/键名承载、值形态与票 09 `storage.cookies` 冻结形态一致 = `sha256:前8`，同值同形不引入
 *    同值异形）；密码类（password / passwd / pwd）→ `<password>` 占位符；**同值同指纹**。
 *  - **body 扫描上限 128KB**（13 定案用户拍板，spec §7 冻结值总表「阻断」行）：超限跳过全量扫描，
 *    已知高危 MIME（json / urlencoded / xml / graphql）仍扫（受 body 逐请求 10MB 上限约束，有界）。
 *  - **规则来源复用脱敏规则三件套**（10 定案：内置默认库 + 用户覆盖文件 + run 规则快照），只是
 *    调用时机提前到采集期——本引擎就是那**唯一**规则库（吸收票 09 console 值形态抑制与票 10
 *    `suppressAuthParamsInUrl` 窄规则，不另造第二套）。用户覆盖文件与 `analysis/redaction/rules.json`
 *    run 规则快照的权威产出点属票 15（organize 期）；本引擎提供 overrides 注入口，并在
 *    `manifest.capture.suppression` 如实登记本次实际生效规则指纹与覆盖状态（additive，只出事实）。
 *  - **性能约束**：规则一次编译（模块级常量 / 构造期编译）、线性扫描、body 有 128KB cap——
 *    不对每行做无上限工作。
 *  - **截图 / 视频不适用 capture-time**（像素栅格无可拦值，ADR-0002 决策③）：blob 接缝对
 *    `shot` / `video` / `dom` 前缀一律跳过；capture 侧职责 = 产出含指纹的时间线行作为精准指针。
 *  - **票 #66（2026-10-21）扩展**（additive，不改既有语义）：
 *      ① **URL 清洗统一出口** `engine.captureUrl`：`hwUserToken` 等 ADR-0008 明确键 → `<redacted>`，
 *         其余秘密键 → 指纹；覆盖时间线行的 URL 字段、**URL 型 HTTP 头**（referer / origin /
 *         location / content-location）与 `raw/meta/clock.json` 的 `pageId`（壳层 = `asset-url.ts`
 *         的 `sanitizeCaptureUrl`，**不另造第二套规则引擎**）。
 *      ② **camelCase 复合键**（`hwUserToken` / `accessToken` / `refreshToken` / …）：键名按驼峰边界
 *         归一化为 snake_case 后，**尾段 / 尾两段**整串是秘密词才命中——词表与既有**同源**
 *         （`SECRET_KEY_RE_SOURCE`），只加**位置**约束：裸 `key` 不在词表内 ⇒ `pageKey` 不命中；
 *         `sessionStorage` / `ticketCount` 之类业务键也不命中（不误伤）。
 *      ③ 自由文本 `key=value` 通道补一条**互补**扫描（`RE_KEYVAL_COMPOUND`）：只处理既有词表
 *         **未**覆盖的驼峰键（不重复计数、不重复改写），使采集期与 `verify:sensitive` 门禁同源。
 *
 * 吸收关系（既有窄规则 → 本引擎，语义等效或更强；既有测试全绿）：
 *  - 票 10 `download.ts suppressAuthParamsInUrl`（URL 鉴权参数 → sha256:前8）→ `suppressUrl`
 *    （键名三层③ + 高置信值形态三层②，键名清单为其超集，指纹算法同一 `fingerprint8`）；
 *  - 票 09 `console.ts suppressConsoleSecrets / redactSecretValue / suppressPreviewLeaves`
 *    （值形态五式 + 对象秘密键兜底）→ `suppressTextSecrets` / `suppressKeyValue` /
 *    `suppressPreviewLeaves`（值形态五式逐字保留、正则与次序不变；键名清单为并集）；
 *  - 票 09 `storage.ts STORAGE_SECRET_KEY_RE`（含 KR10 的 password 键）→ `SECRET_KEY_RE`
 *    （并集，password 键仍优先落 `<password>`——KR10 修复语义不变）。
 *
 * 通用框架纪律（硬约束③）：不含任何靶场选择器 / URL 特判 / 真实秘密样值——合成秘密只存在于
 * fixture 与测试里。
 */
import crypto from 'crypto';
import { sanitizeCaptureUrl, restoreRelativePath } from './asset-url';
import type { TimelineRow } from '../timeline/writer';

// ------------------------------------------------------------------ 冻结值 / 形态常量
/** 指纹前缀（ADR-0002：`sha256:前8`，同值同指纹）。 */
export const FP_PREFIX = 'sha256:';
/** 密码类占位符（10 定案 / 13 定案）。 */
export const PASSWORD_PLACEHOLDER = '<password>';
/** body 扫描上限 128KB（工单 13 用户拍板；spec §7 冻结值总表「阻断」行）。 */
export const BODY_SCAN_CAP_BYTES = 128 * 1024;
/** 已知高危 MIME（body 超 128KB 仍扫；受网络通道逐请求 10MB 上限约束，有界）。 */
export const HIGH_RISK_MIME_RE = /(json|urlencoded|xml|graphql)/i;
const TEXTUAL_MIME_RE = /(json|text|xml|javascript|html|csv|urlencoded|graphql)/i;
const TEXTUAL_EXT = new Set(['txt', 'json', 'xml', 'csv', 'html', 'js', 'md', 'text', 'log', 'webvtt']);
/** 已是落盘形态（幂等保护：指纹 / 占位符不二次改写、不产生「指纹的指纹」；含 URL 编码形态 `sha256%3A…`）。 */
const FINGERPRINT_FORM_RE = /^(?:bearer:|jwt:)?sha256(?:%3A|:)[0-9a-f]{8}$/;
/**
 * 已是落盘**占位符**形态（幂等保护；ADR-0005 占位符集合：`<password>` / `<redacted>` / `<idcard>` …）。
 * 票 #66：`hwUserToken` 走 ADR-0008 的 `<redacted>` 形态——引擎必须认得它，
 * 否则会把占位符再算成一次命中（写成「占位符的指纹」）。
 */
export const REDACTED_PLACEHOLDER_RE = /^<(?:redacted|password|idcard)>$/i;

/** 已是落盘/脱敏形态（指纹或占位符）——幂等护栏的单一判据。 */
function isRedactedValue(v: string): boolean {
  return FINGERPRINT_FORM_RE.test(v) || REDACTED_PLACEHOLDER_RE.test(v);
}

/**
 * 秘密键名词表（三层 OR 之③；票 10/09/三张窄词表的**并集** + 票 13 Answer 键名清单，
 * 边界约束 `(^|[^a-z0-9])…($|[^a-z0-9])` 防止 `design` 里的 `sign`、`author` 里的 `auth` 误命中；
 * **不含裸 `key`**——13 Answer 键名清单无此项，且会误伤既有「key=AKIA…」形态的 AKIA 优先级）。
 */
export const SECRET_KEY_RE_SOURCE =
  '(password|passwd|pwd|token|refresh_?token|sessionid|session|sid|auth|authorization|jwt|ticket|credential|secret|api_?key|access_?key|client_?secret|signature|sign|sig|private_?key)';
export const SECRET_KEY_RE = new RegExp('(^|[^a-z0-9])' + SECRET_KEY_RE_SOURCE + '($|[^a-z0-9])', 'i');
/** 密码类专表（走 `<password>` 占位符；先于通用秘密键判定——KR10 修复语义，票 09 冻结）。 */
export const PASSWORD_KEY_RE = /(^|[^a-z0-9])(password|passwd|pwd)($|[^a-z0-9])/i;

/**
 * 秘密键词表（**锚定整串版**；票 #66）：与 `SECRET_KEY_RE_SOURCE` **同源**，只把边界约束换成
 * `^…$`——供 camelCase 复合键的**位置**判定（归一化后的尾段 / 尾两段整串是秘密词）。
 * 裸 `key` 仍不在词表内（13 Answer 裁定：防误伤 `pageKey` 之类业务键）。
 */
export const SECRET_KEY_EXACT_RE = new RegExp('^(?:' + SECRET_KEY_RE_SOURCE + ')$', 'i');
/** 密码类词表（锚定整串版；票 #66 同上——`hwPassword` → `<password>`）。 */
export const PASSWORD_KEY_EXACT_RE = /^(?:password|passwd|pwd)$/i;

/**
 * 键名归一化（camelCase / PascalCase → snake_case）：只在两处**驼峰边界**插下划线
 * （小写或数字 → 大写；连续大写 → 大写+小写）。例：
 *   `hwUserToken` → `hw_user_token`；`pageKey` → `page_key`；`APIKey` → `api_key`。
 * 归一化**只用于键名判定**，不改变任何落盘值（词表仍是唯一一份，不另造第二套方言）。
 */
export function normalizeKeyName(key: string): string {
  return String(key ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

/**
 * 秘密键判定器（既有整词边界语义 + 票 #66 的 camelCase 复合键语义）。
 *
 * 复合键规则刻意**按位置收窄**（不是「归一化后整串再判一次」）：
 * 归一化后只看**尾段**（`hwUserToken` / `accessToken` / `sessionToken` …）与**尾两段**
 * （`apiKey` / `accessKey` / `privateKey` / `clientSecret` …）整串是否是秘密词。
 * 由此：`pageKey`（尾段 `key` 不在词表）、`sessionStorage` / `ticketCount`（尾段不是秘密词、
 * 尾两段也不是秘密复合词）**都不命中**——业务字段名不被误伤。
 */
export interface SecretKeyMatcher {
  /** 既有语义：整词边界命中（`(^|[^a-z0-9])…($|[^a-z0-9])`）。 */
  base: (key: string) => boolean;
  /** 既有语义 ∪ camelCase 复合键（票 #66）。 */
  compound: (key: string) => boolean;
  /** **仅**复合新增命中（既有词表未覆盖）——自由文本通道用它与 `RE_KEYVAL` 互补（不重复计数）。 */
  onlyCompound: (key: string) => boolean;
}

/** 构造秘密键判定器（`keyRe` = 整词边界版；`keyExactRe` = 锚定整串版，用于位置判定）。 */
export function createSecretKeyMatcher(keyRe: RegExp, keyExactRe: RegExp): SecretKeyMatcher {
  const base = (key: string): boolean => keyRe.test(String(key ?? ''));
  const compound = (key: string): boolean => {
    const k = String(key ?? '');
    if (!k) return false;
    if (base(k)) return true; // 既有整词边界语义（逐字不变）
    const n = normalizeKeyName(k);
    if (n === k) return false; // 无驼峰边界：既有语义已终局
    const parts = n.split('_').filter(Boolean);
    if (parts.length === 0) return false;
    if (keyExactRe.test(parts[parts.length - 1])) return true; // 尾段：hwUserToken / accessToken / …
    if (parts.length >= 2 && keyExactRe.test(parts.slice(-2).join('_'))) return true; // 尾两段：apiKey / accessKey / …
    return false;
  };
  return {
    base,
    compound,
    onlyCompound: (key: string) => !base(key) && compound(key),
  };
}

/** 默认词表下的判定器（模块级；引擎内另建「用户覆盖感知」实例）。 */
export const SECRET_KEY_MATCHER: SecretKeyMatcher = createSecretKeyMatcher(SECRET_KEY_RE, SECRET_KEY_EXACT_RE);

/** 秘密键名判定（既有整词边界 ∪ camelCase 复合键；票 #66）。 */
export function isSecretKeyName(key: string): boolean {
  return SECRET_KEY_MATCHER.compound(key);
}

/** 仅「camelCase 复合键新增命中」（既有词表未覆盖）——自由文本通道的互补判定。 */
export function isCompoundSecretKeyName(key: string): boolean {
  return SECRET_KEY_MATCHER.onlyCompound(key);
}

/** 密码类键名判定（整词边界 ∪ camelCase 尾段：`hwPassword` → `<password>`；票 #66）。 */
export function isPasswordKeyName(key: string): boolean {
  const k = String(key ?? '');
  if (!k) return false;
  if (PASSWORD_KEY_RE.test(k)) return true;
  const n = normalizeKeyName(k);
  if (n === k) return false;
  const parts = n.split('_').filter(Boolean);
  return parts.length > 0 && PASSWORD_KEY_EXACT_RE.test(parts[parts.length - 1]);
}

/**
 * 高危头名（三层 OR 之①；票 13 Answer：authorization / cookie / set-cookie / x-api-key …）。
 * 全串精确匹配、大小写不敏感（HTTP 头名语义），不给「含子串」留误伤面。
 */
export const HIGH_RISK_HEADER_RE_SOURCE =
  '(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|apikey|x-auth-token|x-access-token|x-csrf-token|csrf-token|x-session-token|private-key)';

/**
 * URL 型 HTTP 头（值是 URL → 必须走 URL 通道清洗；其余头走高危头名单通道）。
 * `referer` 是最常见的一处：页面 URL 的 query 参数会随 referer 原样复制一份
 * （票 #66 实测：raw 明文里 `headers.referer` 占相当比例）。
 */
export const URL_VALUED_HEADER_NAMES: readonly string[] = ['referer', 'origin', 'location', 'content-location'];

// ------------------------------------------------------------------ 高置信值形态（三层 OR 之②；票 09 落地五式逐字吸收）
/** 私钥块（drop 语义 → 整块指纹）。 */
export const RE_PRIVATE_KEY = /-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9]+ )?PRIVATE KEY-----/g;
/** JWT 三段式 base64url。 */
export const RE_JWT = /\b([A-Za-z0-9_-]{12,})\.([A-Za-z0-9_-]{12,})\.([A-Za-z0-9_-]{12,})\b/g;
/** Bearer 头形态。 */
export const RE_BEARER = /\bBearer\s+([A-Za-z0-9._~+/=-]+)/gi;
/** AWS Access Key。 */
export const RE_AKIA = /\b(AKIA[0-9A-Z]{16})\b/g;
/**
 * 文本内嵌 `key=value` 凭证（VR08；键名清单 = 统一秘密键词表；认 `=` 与 `:` 两种分隔；
 * 排除 `authorization:`——该头由 Bearer 形态处理，避免把 Bearer 后的 token 二次改写）。
 */
export const RE_KEYVAL = new RegExp(
  '\\b(?!authorization\\b)' + SECRET_KEY_RE_SOURCE + '\\b\\s*[:=]\\s*(\\S+)',
  'gi',
);
/**
 * 复合键名 `key=value`（自由文本通道；票 #66）：键名**必须含驼峰边界**（小写/数字 → 大写），
 * 否则交回既有 `RE_KEYVAL`（整词边界词表）。键名整体捕获后交 `isCompoundSecretKeyName` 判定——
 * 判定与既有词表**同源**（不另造第二套方言），且只处理既有词表**未**覆盖的驼峰键
 * （⇒ 与 `RE_KEYVAL` 互补：不重复计数、不重复改写）。
 */
export const RE_KEYVAL_COMPOUND = /(?<![A-Za-z0-9_])([A-Za-z_][A-Za-z0-9_]*[a-z][A-Z][A-Za-z0-9_]*)\s*[:=]\s*(\S+)/g;

/** JWT 整值判定（URL query 值 / authorization 裸值的形态命中用；三段式 + 段长 ≥12）。 */
const JWT_WHOLE_RE = /^[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}$/;

/** `sha256` 前 8 位指纹（ADR-0002「同值同指纹」的唯一实现；自票 10 迁入，全仓库同一函数）。 */
export function fingerprint8(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 8);
}

// ------------------------------------------------------------------ 值形态抑制（自由文本；票 09 语义逐字保留 + 幂等护栏）
/**
 * 单个字符串的值形态抑制（纯函数；票 09 `suppressConsoleSecrets` 的引擎实现）。
 * 次序与票 09 一致：私钥块 → Bearer → AKIA → key=value → JWT；
 * 幂等护栏：已是指纹/占位符形态的值不再二次改写（防「指纹的指纹」）。
 *
 * 票 #66：在 ④ 之后补一段**复合键**扫描（`RE_KEYVAL_COMPOUND`）——只处理既有整词边界词表
 * **未**覆盖的驼峰键（`hwUserToken=` 等）；与 ④ 互补，不重复计数、不重复改写。
 */
export function suppressTextSecrets(text: string, matcher: SecretKeyMatcher = SECRET_KEY_MATCHER): string {
  if (typeof text !== 'string' || !text) return text;
  let s = text;
  // ① 私钥块（整块指纹）
  s = s.replace(RE_PRIVATE_KEY, (whole) => FP_PREFIX + fingerprint8(whole));
  // ② Bearer（先于 JWT：避免 JWT 段被当作 Bearer 的 token 捕获后再被 JWT 正则二次改写）
  s = s.replace(RE_BEARER, (m, tok: string) =>
    FINGERPRINT_FORM_RE.test(tok) ? m : 'Bearer ' + (FP_PREFIX + fingerprint8(tok)),
  );
  // ③ AKIA
  s = s.replace(RE_AKIA, (whole) => FP_PREFIX + fingerprint8(whole));
  // ④ key=value（密码类 → <password>，其余 → 指纹；已落盘形态跳过）
  s = s.replace(RE_KEYVAL, (m, key: string, val: string) => {
    if (FINGERPRINT_FORM_RE.test(val) || REDACTED_PLACEHOLDER_RE.test(val)) return m;
    const k = String(key);
    if (isPasswordKeyName(k)) return k + m.slice(k.length).replace(val, PASSWORD_PLACEHOLDER);
    return k + m.slice(k.length).replace(val, FP_PREFIX + fingerprint8(val));
  });
  // ④b 复合键（camelCase；票 #66）：`hwUserToken=` 等既有词表未覆盖的驼峰键
  s = s.replace(RE_KEYVAL_COMPOUND, (m, key: string, val: string) => {
    const k = String(key);
    if (!matcher.onlyCompound(k)) return m;
    if (FINGERPRINT_FORM_RE.test(val) || REDACTED_PLACEHOLDER_RE.test(val)) return m;
    if (isPasswordKeyName(k)) return k + m.slice(k.length).replace(val, PASSWORD_PLACEHOLDER);
    return k + m.slice(k.length).replace(val, FP_PREFIX + fingerprint8(val));
  });
  // ⑤ JWT（三段 base64url 点分）
  s = s.replace(RE_JWT, (whole) => (FINGERPRINT_FORM_RE.test(whole) ? whole : FP_PREFIX + fingerprint8(whole)));
  return s;
}

/** 密码类键 → `<password>` 占位符；其余秘密键 → `sha256:前8` 指纹（票 09 `redactSecretValue` 的引擎实现）。 */
export function redactKeyValue(keyName: string, value: string): string {
  return isPasswordKeyName(String(keyName ?? '')) ? PASSWORD_PLACEHOLDER : FP_PREFIX + fingerprint8(value);
}

/**
 * 键名靶向判定 + 落盘形态（三层 OR 之③；storage 通道 / JSON 键 / 对象键共用）。
 * `secret=false` 表示键名未命中且值形态也未命中——**原值原样保留**（非秘密键不落值由调用方决定）。
 */
export function suppressKeyValue(
  key: string,
  value: string,
  matcher: SecretKeyMatcher = SECRET_KEY_MATCHER,
): { secret: boolean; form: string; hit: 'key' | 'form' | 'none' } {
  const k = String(key ?? '');
  const v = typeof value === 'string' ? value : String(value ?? '');
  if (!k) return { secret: false, form: v, hit: 'none' };
  if (matcher.compound(k)) {
    return { secret: true, form: redactKeyValue(k, v), hit: 'key' };
  }
  // 键名未命中：值形态兜底（JWT / Bearer / AKIA / 私钥块——裸随机串刻意不拦，13 定案口径）
  const t = suppressTextSecrets(v, matcher);
  if (t !== v) return { secret: true, form: t, hit: 'form' };
  return { secret: false, form: v, hit: 'none' };
}

/**
 * 递归对 preview 树的**字符串叶子**应用值形态抑制；对象形态下额外识别「秘密键」
 * （票 09 `suppressPreviewLeaves` 的引擎实现；键名清单升级为统一词表——additive 覆盖）。
 */
export function suppressPreviewLeaves(value: unknown, matcher: SecretKeyMatcher = SECRET_KEY_MATCHER): unknown {
  if (typeof value === 'string') return suppressTextSecrets(value, matcher);
  if (Array.isArray(value)) return value.map((v) => suppressPreviewLeaves(v, matcher));
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && matcher.compound(k)) out[k] = redactKeyValue(k, v);
      else out[k] = suppressPreviewLeaves(v, matcher);
    }
    return out;
  }
  return value;
}

// ------------------------------------------------------------------ 引擎（构造期编译 + 计数，capture-child 单实例）
export interface SuppressOverrides {
  /** 用户覆盖：追加的**秘密键名**正则片段（与内置词表 OR 合并；边界约束由引擎统一施加）。 */
  extraSecretKeyPattern?: string;
  /** 用户覆盖：追加的**高危头名**（精确名，大小写不敏感）。 */
  extraHighRiskHeaders?: string[];
}

export interface SuppressionSummary extends Record<string, unknown> {
  urlHits: number;
  headerHits: number;
  cookiePairHits: number;
  keyValueHits: number;
  textFormHits: number;
  bodyScanned: number;
  bodyBytes: number;
  bodySkippedOversize: number;
}

export interface SuppressEngine {
  /** URL 型字段：query 键名命中或值形态命中 → `sha256:前8`（幂等；非 URL 原样返回）。 */
  suppressUrl(rawUrl: string): string;
  /**
   * **URL 清洗统一出口**（票 #66）：写盘前的 URL 值一律走这里——
   *  - `hwUserToken` 等 ADR-0008 明确键 → `<redacted>`（壳层 `asset-url.ts`）；
   *  - 其余秘密键（含 camelCase 复合键）→ `sha256:前8` 指纹；
   *  - 根相对路径（`/x?y`）先按占位基址解析再还原形态（A 类 raw 其余语义不变）。
   */
  captureUrl(rawUrl: string): string;
  /** 单个头值：authorization（bearer/jwt 标签）/ cookie 与 set-cookie（逐对保名）/ 其他高危头。 */
  suppressHeaderValue(name: string, value: string): string;
  /** 请求头整表（克隆后改写，不改调用方对象）；URL 型头（referer 等）走 URL 通道。 */
  suppressRequestHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined;
  /** 响应头整表（含 Set-Cookie；克隆后改写）；URL 型头（location 等）走 URL 通道。 */
  suppressResponseHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined;
  /** 自由文本值形态抑制（console / struct / action 值 / WS 帧 / SSE 预览 / 采样）。 */
  suppressText(text: string): string;
  /** JSON 感知抑制：键名命中 → 值指纹 / 占位符；键名未命中 → 值形态兜底；非 JSON → 自由文本抑制。 */
  suppressJsonText(s: string): string;
  /** storage 通道键名靶向（KR10 修复语义：password 键 → <password>）。 */
  suppressStorageValue(key: string, value: string): { secret: boolean; valueForm?: string };
  /** preview 树（console argsPreview）递归抑制。 */
  suppressPreview(value: unknown): unknown;
  /**
   * blob 内容写盘前改写（ADR-0002 拦截点③；128KB cap / 高危 MIME 仍扫 / 二进制与视觉介质跳过）。
   * `meta` 为 writer.writeBlob 的 `{prefix, ext, mime?}`。
   */
  suppressBlob(buf: Buffer, meta: { prefix: string; ext: string; mime?: string }): Buffer;
  /** 本次 run 实际生效规则摘要（manifest 登记用，additive 只出事实）。 */
  summary(): SuppressionSummary & { rules: Record<string, unknown> };
}

export function createSuppressEngine(opts?: { overrides?: SuppressOverrides }): SuppressEngine {
  const extraKeys = opts?.overrides?.extraSecretKeyPattern?.trim() ?? '';
  const keyRe = extraKeys
    ? new RegExp('(^|[^a-z0-9])(?:' + SECRET_KEY_RE_SOURCE + '|' + extraKeys + ')($|[^a-z0-9])', 'i')
    : SECRET_KEY_RE;
  // 锚定整串版（票 #66）：camelCase 复合键的**位置**判定用（尾段 / 尾两段整串是秘密词）。
  const keyExactRe = extraKeys
    ? new RegExp('^(?:' + SECRET_KEY_RE_SOURCE + '|' + extraKeys + ')$', 'i')
    : SECRET_KEY_EXACT_RE;
  /** 秘密键判定器（既有整词边界 ∪ camelCase 复合键；用户覆盖感知）。 */
  const matcher: SecretKeyMatcher = createSecretKeyMatcher(keyRe, keyExactRe);
  const keyvalRe = extraKeys
    ? new RegExp('\\b(?!authorization\\b)(?:' + SECRET_KEY_RE_SOURCE + '|' + extraKeys + ')\\b\\s*[:=]\\s*(\\S+)', 'gi')
    : RE_KEYVAL;
  const extraHeaders = (opts?.overrides?.extraHighRiskHeaders ?? []).map((h) => String(h ?? '').toLowerCase()).filter(Boolean);
  const isHighRiskHeader = (name: string): boolean => {
    const n = String(name ?? '').toLowerCase();
    if (!n) return false;
    if (extraHeaders.includes(n)) return true;
    return new RegExp('^' + HIGH_RISK_HEADER_RE_SOURCE + '$', 'i').test(n);
  };
  const isUrlValuedHeader = (name: string): boolean => URL_VALUED_HEADER_NAMES.includes(String(name ?? '').toLowerCase());
  const rulesDescriptor = {
    version: 'v1-unified(13-answer)+camel-compound(#66)',
    keyNames: SECRET_KEY_RE_SOURCE + (extraKeys ? '|' + extraKeys : ''),
    // 票 #66：键名判定的**形态**（既有整词边界 + camelCase 复合键；词表同源，只加位置约束）。
    keyNameForms: ['word-boundary', 'camel-snake-tail-word'],
    // 票 #66：URL 清洗统一出口 + URL 型 HTTP 头（走 URL 通道）。
    urlChannel: 'asset-url.sanitizeCaptureUrl + suppressUrl',
    urlValuedHeaders: [...URL_VALUED_HEADER_NAMES],
    highRiskHeaders: HIGH_RISK_HEADER_RE_SOURCE + (extraHeaders.length ? '|' + extraHeaders.join('|') : ''),
    valueForms: ['private-key-block', 'bearer', 'akia', 'jwt', 'key=value'],
    bodyScanCapBytes: BODY_SCAN_CAP_BYTES,
    highRiskMime: HIGH_RISK_MIME_RE.source,
  };
  const stats: SuppressionSummary = {
    urlHits: 0,
    headerHits: 0,
    cookiePairHits: 0,
    keyValueHits: 0,
    textFormHits: 0,
    bodyScanned: 0,
    bodyBytes: 0,
    bodySkippedOversize: 0,
  };

  const engine: SuppressEngine = {
    suppressUrl(rawUrl: string): string {
      if (typeof rawUrl !== 'string' || !rawUrl) return rawUrl;
      let u: URL;
      try {
        u = new URL(rawUrl);
      } catch {
        return rawUrl; // blob:/data:/相对路径等：不适用（也无可泄漏的 query 拼接）
      }
      // 票 #50：统一的 query 参数清洗（search + hash 片段），同一套键名/值形态判定。
      const cleanParams = (params: URLSearchParams): boolean => {
        let changed = false;
        for (const key of Array.from(params.keys())) {
          const value = params.get(key) ?? '';
          // 空值 / 已是指纹 / 已是占位符（`<redacted>` / `<password>`）：不动（幂等）
          if (!value || FINGERPRINT_FORM_RE.test(value) || REDACTED_PLACEHOLDER_RE.test(value)) continue;
          let decoded = value;
          try {
            decoded = decodeURIComponent(value);
          } catch {
            decoded = value;
          }
          if (FINGERPRINT_FORM_RE.test(decoded) || REDACTED_PLACEHOLDER_RE.test(decoded)) continue;
          const keyHit = matcher.compound(key); // 票 #66：整词边界 ∪ camelCase 复合键
          // 值形态兜底（三层②在 URL 通道的落点）：键名未命中但值为高置信形态（JWT）→ 同样拦
          const formHit = !keyHit && (JWT_WHOLE_RE.test(decoded.trim()) || /^Bearer\s+\S+$/i.test(decoded));
          if (!keyHit && !formHit) continue;
          params.set(key, FP_PREFIX + fingerprint8(value));
          changed = true;
          stats.urlHits++;
        }
        return changed;
      };
      let changed = false;
      if (cleanParams(u.searchParams)) changed = true;
      // 票 #50：hash 片段参数（SPA 常把参数放在 `#/route?k=v`）同样清洗，不改变 URL 结构/顺序。
      // 采用分段清洗（按 `&` 切分），保留非 `key=value` 的尾随片段（如路由尾斜杠 `#/`），避免
      // URLSearchParams 把尾随非参数文本并入最后一个值而破坏 URL 结构。
      if (u.hash) {
        const hash = u.hash;
        const qIdx = hash.indexOf('?');
        if (qIdx >= 0) {
          const prefix = hash.slice(0, qIdx + 1);
          const query = hash.slice(qIdx + 1);
          const segments = query.split('&');
          let localChanged = false;
          const outSegments = segments.map((seg) => {
            const eq = seg.indexOf('=');
            if (eq <= 0) return seg; // 非参数片段（尾随 junk）原样保留
            const key = seg.slice(0, eq);
            const value = seg.slice(eq + 1);
            if (!value) return seg; // 空值不是秘密（票 #67）
            if (FINGERPRINT_FORM_RE.test(value) || REDACTED_PLACEHOLDER_RE.test(value)) {
              // 已是指纹/占位符：原样保留（幂等）；但仍需检查解码形态
              let dec = value;
              try { dec = decodeURIComponent(value); } catch { dec = value; }
              if (FINGERPRINT_FORM_RE.test(dec) || REDACTED_PLACEHOLDER_RE.test(dec)) return seg;
            }
            let decoded = value;
            try { decoded = decodeURIComponent(value); } catch { decoded = value; }
            if (FINGERPRINT_FORM_RE.test(decoded) || REDACTED_PLACEHOLDER_RE.test(decoded)) return seg;
            const keyHit = matcher.compound(key);
            const formHit = !keyHit && (JWT_WHOLE_RE.test(decoded.trim()) || /^Bearer\s+\S+$/i.test(decoded));
            if (!keyHit && !formHit) return seg;
            localChanged = true;
            stats.urlHits++;
            return key + '=' + encodeURIComponent(FP_PREFIX + fingerprint8(value));
          });
          if (localChanged) {
            u.hash = prefix + outSegments.join('&');
            changed = true;
          }
        }
      }
      return changed ? u.toString() : rawUrl;
    },

    /**
     * URL 清洗统一出口（票 #66）：`hwUserToken` 等 ADR-0008 明确键 → `<redacted>`（壳层），
     * 其余秘密键 → 指纹（引擎）。根相对路径先按占位基址解析再还原形态。
     */
    captureUrl(rawUrl: string): string {
      const value = typeof rawUrl === 'string' ? rawUrl : String(rawUrl ?? '');
      if (!value) return value;
      const onRedact = (n: number): void => {
        stats.urlHits += n;
      };
      if (isRootRelativeCaptureUrl(value)) {
        const abs = resolveRelativeCaptureUrl(value);
        const out = sanitizeCaptureUrl(abs, (u) => engine.suppressUrl(u), onRedact);
        if (out === abs) return value; // 未命中：原样返回（不引入 URL 归一化差异）
        return restoreRelativePath(value, out);
      }
      return sanitizeCaptureUrl(value, (u) => engine.suppressUrl(u), onRedact);
    },

    suppressHeaderValue(name: string, value: string): string {
      const v = String(value ?? '');
      const n = String(name ?? '').toLowerCase();
      if (!v) return v;
      if (n === 'authorization') {
        stats.headerHits++;
        const bm = /^Bearer\s+(.+)$/i.exec(v.trim());
        if (bm) {
          if (FINGERPRINT_FORM_RE.test(bm[1].trim())) return v;
          return 'bearer:' + FP_PREFIX + fingerprint8(bm[1].trim());
        }
        const tv = v.trim();
        if (JWT_WHOLE_RE.test(tv)) return 'jwt:' + FP_PREFIX + fingerprint8(tv);
        if (isRedactedValue(tv)) return v;
        return FP_PREFIX + fingerprint8(tv);
      }
      if (n === 'cookie' || n === 'set-cookie') {
        // 逐对改写：保留 cookie 名（与票 09 storage.cookies 的 name+指纹形态一致）；
        // set-cookie 的属性段（Path=/、HttpOnly…）不是秘密，原样保留。
        return v
          .split(/\r?\n/)
          .map((line) => {
            const segs = line.split(';');
            const first = segs.shift() ?? '';
            const eq = first.indexOf('=');
            if (eq <= 0) return line;
            const name0 = first.slice(0, eq).trim();
            const val0 = first.slice(eq + 1).trim();
            if (!val0 || isRedactedValue(val0)) return line;
            stats.cookiePairHits++;
            return name0 + '=' + (FP_PREFIX + fingerprint8(val0)) + (segs.length ? ';' + segs.join(';') : '');
          })
          .join('\n');
      }
      if (isHighRiskHeader(n)) {
        stats.headerHits++;
        const tv = v.trim();
        if (isRedactedValue(tv)) return v;
        return FP_PREFIX + fingerprint8(tv);
      }
      return v;
    },

    suppressRequestHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
      if (!headers || typeof headers !== 'object') return headers;
      const out: Record<string, string> = {};
      let changed = false;
      for (const [k, v] of Object.entries(headers)) {
        // 票 #66：URL 型头（referer / origin / location / content-location）走 **URL 通道**
        // （页面 URL 的 query 参数会随 referer 原样复制一份——只拦高危头名会漏掉这一路）。
        const nv = isUrlValuedHeader(k)
          ? engine.captureUrl(String(v ?? ''))
          : isHighRiskHeader(k)
            ? engine.suppressHeaderValue(k, String(v ?? ''))
            : String(v ?? '');
        if (nv !== v) changed = true;
        out[k] = nv;
      }
      return changed ? out : headers;
    },

    suppressResponseHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
      // 与请求头同一实现（Chromium 通常从 Playwright 响应头剥离 Set-Cookie；若在场则照拦，防御性等价）
      return engine.suppressRequestHeaders(headers);
    },

    suppressText(text: string): string {
      const out = suppressTextSecrets(text, matcher);
      if (out !== text) stats.textFormHits++;
      return out;
    },

    suppressJsonText(s: string): string {
      const str = String(s ?? '');
      const trimmed = str.trim();
      if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return engine.suppressText(str);
      try {
        JSON.parse(trimmed);
      } catch {
        return engine.suppressText(str); // 非 JSON → 自由文本抑制
      }
      // JSON 字符串 span 扫描（shape-preserving）：只对**字符串值**做原位替换，绝不触碰结构字符——
      // ① 对象值：键名命中（三层③）→ 指纹 / `<password>`（取解码后真值，同值同指纹）；
      // ② 全部字符串值（含数组项）：值形态兜底（三层②：JWT / Bearer / AKIA / 私钥块 / key=value）；
      // ③ 未命中的字符串逐字保留 → 未发生任何命中时输出与输入字节一致（不重排文档）。
      // 这避免了对整段 JSON 跑自由文本正则时 `key=value` 的 `\S+` 吞掉引号/括号而破坏 JSON 的缺陷。
      const stack: Array<'o' | 'a'> = [];
      let prevToken = '';
      let pendingKey: string | null = null;
      let out = '';
      let i = 0;
      const decodeSpan = (raw: string): string | null => {
        try {
          return JSON.parse(raw) as string;
        } catch {
          return null; // 含无法解码的转义：该串原样保留（不伪造）
        }
      };
      while (i < str.length) {
        const ch = str[i];
        if (ch === '"') {
          let j = i + 1;
          while (j < str.length) {
            if (str[j] === '\\') {
              j += 2;
              continue;
            }
            if (str[j] === '"') {
              j += 1;
              break;
            }
            j++;
          }
          const raw = str.slice(i, j);
          const inArray = stack.length > 0 && stack[stack.length - 1] === 'a';
          const isKey = !inArray && (prevToken === '{' || prevToken === ',');
          const isValue = inArray || prevToken === ':';
          let replaced = false;
          if (isValue) {
            const decoded = decodeSpan(raw);
            if (decoded != null && !isRedactedValue(decoded)) {
              let newDecoded: string | null = null;
              if (!inArray && pendingKey != null && matcher.compound(pendingKey)) {
                newDecoded = redactKeyValue(pendingKey, decoded);
                stats.keyValueHits++;
              } else if (/^(?:https?|wss?):\/\//i.test(decoded)) {
                // URL 形态的字符串值走 **URL 层**（键名靶向 + 幂等，逐参数改写）——绝不用自由文本
                // key=value 正则处理 URL：`k=v&k=v` 链会被 `\S+` 整体吞成一个值（丢参数、跨参数塌缩）。
                const t = engine.captureUrl(decoded);
                if (t !== decoded) {
                  newDecoded = t;
                  stats.textFormHits++;
                }
              } else {
                const t = suppressTextSecrets(decoded, matcher);
                if (t !== decoded) {
                  newDecoded = t;
                  stats.textFormHits++;
                }
              }
              if (newDecoded != null) {
                out += JSON.stringify(newDecoded);
                replaced = true;
              }
            }
            pendingKey = null;
          } else if (isKey) {
            pendingKey = decodeSpan(raw);
          }
          if (!replaced) out += raw;
          prevToken = 's';
          i = j;
          continue;
        }
        if (ch === '{') {
          stack.push('o');
          if (prevToken === ':') pendingKey = null; // 该键的值是对象：标量键靶向不适用
          prevToken = '{';
        } else if (ch === '[') {
          stack.push('a');
          if (prevToken === ':') pendingKey = null;
          prevToken = '[';
        } else if (ch === '}') {
          stack.pop();
          pendingKey = null;
          prevToken = '}';
        } else if (ch === ']') {
          stack.pop();
          pendingKey = null;
          prevToken = ']';
        } else if (ch === ':') {
          prevToken = ':';
        } else if (ch === ',') {
          prevToken = ',';
        } else if (!/\s/.test(ch)) {
          // 数字 / true / false / null 字面量：视作已完成的标量值
          if (prevToken === ':') pendingKey = null;
          prevToken = 'v';
        }
        out += ch;
        i++;
      }
      return out;
    },

    suppressStorageValue(key: string, value: string): { secret: boolean; valueForm?: string } {
      const k = String(key ?? '');
      const v = typeof value === 'string' ? value : String(value ?? '');
      if (!matcher.compound(k)) return { secret: false }; // 票 #66：整词边界 ∪ camelCase 复合键
      stats.keyValueHits++;
      if (isPasswordKeyName(k)) return { secret: true, valueForm: PASSWORD_PLACEHOLDER };
      return { secret: true, valueForm: FP_PREFIX + fingerprint8(v) };
    },

    suppressPreview(value: unknown): unknown {
      return suppressPreviewLeaves(value, matcher);
    },

    suppressBlob(buf: Buffer, meta: { prefix: string; ext: string; mime?: string }): Buffer {
      if (!buf || buf.length === 0) return buf;
      const prefix = String(meta?.prefix ?? '');
      // 视觉介质（截图 / 视频）与 `--also-dom` DOM 对比件**不适用 capture-time**（ADR-0002 决策③ +
      // 票 06 已登记边界）：像素栅格写盘时无可拦值，外传走人工复核清单。
      if (prefix === 'shot' || prefix === 'video' || prefix === 'dom') return buf;
      const ext = String(meta?.ext ?? '').toLowerCase();
      const mime = String(meta?.mime ?? '');
      const textual = TEXTUAL_EXT.has(ext) || (mime ? TEXTUAL_MIME_RE.test(mime) : false);
      if (!textual) return buf;
      if (buf.length > BODY_SCAN_CAP_BYTES && !(mime && HIGH_RISK_MIME_RE.test(mime))) {
        stats.bodySkippedOversize++;
        return buf; // 超限跳过全量扫描（13 定案；不做无上限工作）
      }
      // 二进制伪文本守卫：头部 8KB 含 NUL 字节 → 不扫（防把二进制当文本改写损坏）
      const probe = buf.subarray(0, Math.min(buf.length, 8192));
      if (probe.includes(0)) return buf;
      const before = stats.bodyBytes;
      const rewritten = engine.suppressJsonText(buf.toString('utf8'));
      stats.bodyScanned++;
      stats.bodyBytes = before + buf.length;
      return Buffer.from(rewritten, 'utf8');
    },

    summary(): SuppressionSummary & { rules: Record<string, unknown> } {
      return {
        ...stats,
        rules: {
          ...rulesDescriptor,
          rulesFingerprint: fingerprint8(JSON.stringify(rulesDescriptor)),
          overrideApplied: Boolean(extraKeys || extraHeaders.length),
        },
      };
    },
  };

  return engine;
}

// ------------------------------------------------------------------ 写盘接缝胶水（capture-child 注册）
/**
 * 行级写盘前改写（`TimelineWriter.setRowSanitizer` 的引擎实现）。
 * 覆盖：URL 型字段（row.url / page.url / target.href / row.wsUrl / row.targetUrl / routeInfo.from|to
 * ——票 10 冻结语义的统一化；票 #66 起统一走 `captureUrl` 出口）、
 * net.request（headers + requestCookies 原始对 → 指纹）、net.response（headers 含 Set-Cookie）、
 * net.ws.frame / net.sse.msg（文本载荷）、action.*（input/change 值、submit 字段、note/ctxText/name）、
 * download.record（textHeadSample）、snap.mark（routeInfo 的 URL）。
 * console.entry / storage.* 行由各自通道在构造行时经**同一引擎**处理（此处不重复）。
 * 输入行可被原位改写（writer 在 append 前调用一次；headers 容器先克隆再改写，不污染内部状态）。
 */
export function suppressRow(row: TimelineRow, engine: SuppressEngine): TimelineRow {
  if (!row || typeof row !== 'object') return row;
  // URL 型字段一律走 **统一出口** `captureUrl`（票 #66）：`hwUserToken` → `<redacted>`，
  // 其余秘密键（含 camelCase 复合键）→ 指纹；非秘密 query 参数逐字保留。
  if (typeof row.url === 'string') row.url = engine.captureUrl(row.url);
  const page = row.page as { url?: unknown } | undefined;
  if (page && typeof page.url === 'string') page.url = engine.captureUrl(page.url);
  const target = row.target as { href?: unknown; value?: unknown; name?: unknown } | undefined;
  if (target && typeof target.href === 'string') target.href = engine.captureUrl(target.href);
  // WS 握手 URL 是顶层字段（net.ws.open / net.ws.frame / net.ws.close），与 row.url 同属 URL 通道。
  // 漏接会让 query 里的会话参数（如 socket.io sid=）原样落盘（真实 run 实测 raw 明文，见 #49）。
  if (typeof row.wsUrl === 'string') row.wsUrl = engine.captureUrl(row.wsUrl);
  // 起始 URL（meta.session.targetUrl）——CLI 传入，可能自带 query 凭据（票 #66）。
  if (typeof row.targetUrl === 'string') row.targetUrl = engine.captureUrl(row.targetUrl);
  // 路由 URL（routeInfo.from / to）——不限 kind（字段出现即清洗，避免将来新增 kind 时漏接）。
  const routeInfo = row.routeInfo as { from?: unknown; to?: unknown } | undefined;
  if (routeInfo) {
    if (typeof routeInfo.from === 'string') routeInfo.from = engine.captureUrl(routeInfo.from);
    if (typeof routeInfo.to === 'string') routeInfo.to = engine.captureUrl(routeInfo.to);
  }

  switch (row.kind) {
    case 'net.request': {
      if (row.headers && typeof row.headers === 'object') {
        row.headers = engine.suppressRequestHeaders(row.headers as Record<string, string>);
      }
      if (Array.isArray(row.requestCookies)) {
        row.requestCookies = (row.requestCookies as Array<{ name: unknown; value: unknown }>).map((c) => ({
          name: String(c?.name ?? ''),
          value: isRedactedValue(String(c?.value ?? ''))
            ? String(c.value)
            : FP_PREFIX + fingerprint8(String(c?.value ?? '')),
        }));
      }
      break;
    }
    case 'net.response': {
      if (row.headers && typeof row.headers === 'object') {
        row.headers = engine.suppressResponseHeaders(row.headers as Record<string, string>);
      }
      break;
    }
    case 'net.ws.frame': {
      const payload = row.payload as { text?: unknown } | undefined;
      if (payload && typeof payload.text === 'string') payload.text = engine.suppressText(payload.text);
      break;
    }
    case 'net.sse.msg': {
      if (typeof row.dataPreview === 'string') row.dataPreview = engine.suppressText(row.dataPreview);
      break;
    }
    case 'download.record': {
      if (typeof row.textHeadSample === 'string') row.textHeadSample = engine.suppressText(row.textHeadSample);
      break;
    }
    case 'snap.mark': {
      // 路由 URL 已在通用段清洗（routeInfo.from / to）——此处保留分支以维持既有结构。
      break;
    }
    default: {
      if (typeof row.kind === 'string' && row.kind.startsWith('action.')) {
        if (target && typeof target.value === 'string') target.value = engine.suppressText(target.value);
        if (target && typeof target.name === 'string') target.name = engine.suppressText(target.name);
        if (typeof row.note === 'string') row.note = engine.suppressText(row.note);
        if (typeof row.ctxText === 'string') row.ctxText = engine.suppressText(row.ctxText);
        if (Array.isArray(row.fields)) {
          row.fields = (row.fields as Array<{ name: unknown; type?: unknown; value: unknown }>).map((f) => ({
            ...f,
            value: typeof f.value === 'string' ? engine.suppressText(f.value) : f.value,
          }));
        }
      }
      break;
    }
  }
  return row;
}

// ------------------------------------------------------------------ 相对 URL 辅助（票 #66）
/** 占位基址：仅用于把根相对路径（`/x?y`）解析成绝对 URL 以便走 URL 通道清洗；
 * 清洗后由壳层 `restoreRelativePath` 还原为根相对形态（占位基址绝不落盘）。 */
const RELATIVE_CAPTURE_BASE = 'http://capture.invalid/';

/** 根相对路径判定（`/x?y`；`//host` 视为协议相对 URL，不按根相对处理）。 */
function isRootRelativeCaptureUrl(u: string): boolean {
  return u.startsWith('/') && !u.startsWith('//');
}

/** 根相对路径 → 占位基址下的绝对 URL（不可解析时原样返回）。 */
function resolveRelativeCaptureUrl(u: string): string {
  try {
    return new URL(u, RELATIVE_CAPTURE_BASE).toString();
  } catch {
    return u;
  }
}
