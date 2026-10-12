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
 * 高危头名（三层 OR 之①；票 13 Answer：authorization / cookie / set-cookie / x-api-key …）。
 * 全串精确匹配、大小写不敏感（HTTP 头名语义），不给「含子串」留误伤面。
 */
export const HIGH_RISK_HEADER_RE_SOURCE =
  '(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|apikey|x-auth-token|x-access-token|x-csrf-token|csrf-token|x-session-token|private-key)';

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
 */
export function suppressTextSecrets(text: string): string {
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
    if (FINGERPRINT_FORM_RE.test(val) || val === PASSWORD_PLACEHOLDER) return m;
    const k = String(key);
    if (PASSWORD_KEY_RE.test(k)) return k + m.slice(k.length).replace(val, PASSWORD_PLACEHOLDER);
    return k + m.slice(k.length).replace(val, FP_PREFIX + fingerprint8(val));
  });
  // ⑤ JWT（三段 base64url 点分）
  s = s.replace(RE_JWT, (whole) => (FINGERPRINT_FORM_RE.test(whole) ? whole : FP_PREFIX + fingerprint8(whole)));
  return s;
}

/** 密码类键 → `<password>` 占位符；其余秘密键 → `sha256:前8` 指纹（票 09 `redactSecretValue` 的引擎实现）。 */
export function redactKeyValue(keyName: string, value: string): string {
  return PASSWORD_KEY_RE.test(String(keyName ?? '')) ? PASSWORD_PLACEHOLDER : FP_PREFIX + fingerprint8(value);
}

/**
 * 键名靶向判定 + 落盘形态（三层 OR 之③；storage 通道 / JSON 键 / 对象键共用）。
 * `secret=false` 表示键名未命中且值形态也未命中——**原值原样保留**（非秘密键不落值由调用方决定）。
 */
export function suppressKeyValue(key: string, value: string): { secret: boolean; form: string; hit: 'key' | 'form' | 'none' } {
  const k = String(key ?? '');
  const v = typeof value === 'string' ? value : String(value ?? '');
  if (!k) return { secret: false, form: v, hit: 'none' };
  if (SECRET_KEY_RE.test(k)) {
    return { secret: true, form: redactKeyValue(k, v), hit: 'key' };
  }
  // 键名未命中：值形态兜底（JWT / Bearer / AKIA / 私钥块——裸随机串刻意不拦，13 定案口径）
  const t = suppressTextSecrets(v);
  if (t !== v) return { secret: true, form: t, hit: 'form' };
  return { secret: false, form: v, hit: 'none' };
}

/**
 * 递归对 preview 树的**字符串叶子**应用值形态抑制；对象形态下额外识别「秘密键」
 * （票 09 `suppressPreviewLeaves` 的引擎实现；键名清单升级为统一词表——additive 覆盖）。
 */
export function suppressPreviewLeaves(value: unknown, keyRe: RegExp = SECRET_KEY_RE): unknown {
  if (typeof value === 'string') return suppressTextSecrets(value);
  if (Array.isArray(value)) return value.map((v) => suppressPreviewLeaves(v, keyRe));
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && keyRe.test(k)) out[k] = redactKeyValue(k, v);
      else out[k] = suppressPreviewLeaves(v, keyRe);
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
  /** 单个头值：authorization（bearer/jwt 标签）/ cookie 与 set-cookie（逐对保名）/ 其他高危头。 */
  suppressHeaderValue(name: string, value: string): string;
  /** 请求头整表（克隆后改写，不改调用方对象）。 */
  suppressRequestHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined;
  /** 响应头整表（含 Set-Cookie；克隆后改写）。 */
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
  const rulesDescriptor = {
    version: 'v1-unified(13-answer)',
    keyNames: SECRET_KEY_RE_SOURCE + (extraKeys ? '|' + extraKeys : ''),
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
      let changed = false;
      for (const key of Array.from(u.searchParams.keys())) {
        const value = u.searchParams.get(key) ?? '';
        if (!value || FINGERPRINT_FORM_RE.test(value)) continue; // 空值 / 已是指纹：不动（幂等）
        let decoded = value;
        try {
          decoded = decodeURIComponent(value);
        } catch {
          decoded = value;
        }
        if (FINGERPRINT_FORM_RE.test(decoded)) continue;
        const keyHit = keyRe.test(key);
        // 值形态兜底（三层②在 URL 通道的落点）：键名未命中但值为高置信形态（JWT）→ 同样拦
        const formHit = !keyHit && (JWT_WHOLE_RE.test(decoded.trim()) || /^Bearer\s+\S+$/i.test(decoded));
        if (!keyHit && !formHit) continue;
        u.searchParams.set(key, FP_PREFIX + fingerprint8(value));
        changed = true;
        stats.urlHits++;
      }
      return changed ? u.toString() : rawUrl;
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
        if (tv === PASSWORD_PLACEHOLDER || FINGERPRINT_FORM_RE.test(tv)) return v;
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
            if (!val0 || FINGERPRINT_FORM_RE.test(val0) || val0 === PASSWORD_PLACEHOLDER) return line;
            stats.cookiePairHits++;
            return name0 + '=' + (FP_PREFIX + fingerprint8(val0)) + (segs.length ? ';' + segs.join(';') : '');
          })
          .join('\n');
      }
      if (isHighRiskHeader(n)) {
        stats.headerHits++;
        const tv = v.trim();
        if (tv === PASSWORD_PLACEHOLDER || FINGERPRINT_FORM_RE.test(tv)) return v;
        return FP_PREFIX + fingerprint8(tv);
      }
      return v;
    },

    suppressRequestHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
      if (!headers || typeof headers !== 'object') return headers;
      const out: Record<string, string> = {};
      let changed = false;
      for (const [k, v] of Object.entries(headers)) {
        const nv = isHighRiskHeader(k) ? engine.suppressHeaderValue(k, String(v ?? '')) : String(v ?? '');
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
      const out = suppressTextSecrets(text);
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
            if (decoded != null && !(FINGERPRINT_FORM_RE.test(decoded) || decoded === PASSWORD_PLACEHOLDER)) {
              let newDecoded: string | null = null;
              if (!inArray && pendingKey != null && keyRe.test(pendingKey)) {
                newDecoded = redactKeyValue(pendingKey, decoded);
                stats.keyValueHits++;
              } else if (/^(?:https?|wss?):\/\//i.test(decoded)) {
                // URL 形态的字符串值走 **URL 层**（键名靶向 + 幂等，逐参数改写）——绝不用自由文本
                // key=value 正则处理 URL：`k=v&k=v` 链会被 `\S+` 整体吞成一个值（丢参数、跨参数塌缩）。
                const t = engine.suppressUrl(decoded);
                if (t !== decoded) {
                  newDecoded = t;
                  stats.textFormHits++;
                }
              } else {
                const t = suppressTextSecrets(decoded);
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
      if (!keyRe.test(k)) return { secret: false };
      stats.keyValueHits++;
      if (PASSWORD_KEY_RE.test(k)) return { secret: true, valueForm: PASSWORD_PLACEHOLDER };
      return { secret: true, valueForm: FP_PREFIX + fingerprint8(v) };
    },

    suppressPreview(value: unknown): unknown {
      return suppressPreviewLeaves(value, keyRe);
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
 * 覆盖：URL 型字段（row.url / page.url / target.href / row.wsUrl——票 10 冻结语义的统一化）、
 * net.request（headers + requestCookies 原始对 → 指纹）、net.response（headers 含 Set-Cookie）、
 * net.ws.frame / net.sse.msg（文本载荷）、action.*（input/change 值、submit 字段、note/ctxText/name）、
 * download.record（textHeadSample）、snap.mark（routeInfo 的 URL）。
 * console.entry / storage.* 行由各自通道在构造行时经**同一引擎**处理（此处不重复）。
 * 输入行可被原位改写（writer 在 append 前调用一次；headers 容器先克隆再改写，不污染内部状态）。
 */
export function suppressRow(row: TimelineRow, engine: SuppressEngine): TimelineRow {
  if (!row || typeof row !== 'object') return row;
  if (typeof row.url === 'string') row.url = engine.suppressUrl(row.url);
  const page = row.page as { url?: unknown } | undefined;
  if (page && typeof page.url === 'string') page.url = engine.suppressUrl(page.url);
  const target = row.target as { href?: unknown; value?: unknown; name?: unknown } | undefined;
  if (target && typeof target.href === 'string') target.href = engine.suppressUrl(target.href);
  // WS 握手 URL 是顶层字段（net.ws.open / net.ws.frame / net.ws.close），与 row.url 同属 URL 通道。
  // 漏接会让 query 里的会话参数（如 socket.io sid=）原样落盘（真实 run 实测 raw 明文，见 #49）。
  if (typeof row.wsUrl === 'string') row.wsUrl = engine.suppressUrl(row.wsUrl);

  switch (row.kind) {
    case 'net.request': {
      if (row.headers && typeof row.headers === 'object') {
        row.headers = engine.suppressRequestHeaders(row.headers as Record<string, string>);
      }
      if (Array.isArray(row.requestCookies)) {
        row.requestCookies = (row.requestCookies as Array<{ name: unknown; value: unknown }>).map((c) => ({
          name: String(c?.name ?? ''),
          value: FINGERPRINT_FORM_RE.test(String(c?.value ?? '')) || String(c?.value ?? '') === PASSWORD_PLACEHOLDER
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
      const ri = row.routeInfo as { from?: unknown; to?: unknown } | undefined;
      if (ri) {
        if (typeof ri.from === 'string') ri.from = engine.suppressUrl(ri.from);
        if (typeof ri.to === 'string') ri.to = engine.suppressUrl(ri.to);
      }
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
