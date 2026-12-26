/**
 * capture/asset-url.ts — **写盘前 URL 脱敏薄壳**（票 #65 建立；票 #66 扩展为统一出口）
 *
 * 为什么需要薄壳：既有 capture-time 统一引擎 `suppressUrl` 按**整词边界**判定秘密键
 * （`(^|[^a-z0-9])token($|[^a-z0-9])`）。`hwUserToken` 是 camelCase，`token` 前是字母 `r`，
 * 因此不会命中——而 #61 / ADR-0008 明确要求 `hwUserToken` 一律 `<redacted>`。
 *
 * 票 #66 起，本薄壳有两个职责：
 *  ① **形态层**：`hwUserToken`（ADR-0008 明确键）→ `<redacted>`（不是指纹）；
 *  ② **统一出口**：所有写盘的 URL 值（时间线行 URL 字段 / URL 型 HTTP 头 / clock 样本 pageId /
 *     assets / 结构树 / raw DOM）都经本薄壳 → 再委托既有引擎处理其余键
 *     （token/signature/auth/… 含 camelCase 复合键）。
 *
 * 纪律：本薄壳**不另造第二套规则引擎**——键名判定只有一份词表（`capture/suppress.ts` 的
 * `SECRET_KEY_RE_SOURCE`）；薄壳只负责「哪些键落 `<redacted>` 形态」这一形态差异。
 * `<redacted>` 也在 ADR-0005 的既知占位符集合内，二次 pass 幂等。
 */
export const HW_USER_TOKEN_KEY_RE = /^hwusertoken$/i;
export const REDACTED_PLACEHOLDER = '<redacted>';

/**
 * 先处理 `hwUserToken`，再委托既有 capture-time URL 引擎。
 *
 * @param raw 原始 URL（绝对或根相对）
 * @param sanitizeUrl 既有 capture-time URL 引擎（`suppressUrl`）
 * @param onRedact 壳层自身改写的 query 参数个数（只出事实，供引擎命中计数登记；缺省不计）
 */
export function sanitizeCaptureUrl(
  raw: string,
  sanitizeUrl: (u: string) => string,
  onRedact?: (count: number) => void,
): string {
  const value = String(raw ?? '');
  if (!value) return value;
  let base = value;
  try {
    const u = new URL(value);
    let changed = 0;
    for (const key of Array.from(u.searchParams.keys())) {
      if (!HW_USER_TOKEN_KEY_RE.test(key)) continue;
      if (u.searchParams.get(key) === REDACTED_PLACEHOLDER) continue;
      u.searchParams.set(key, REDACTED_PLACEHOLDER);
      changed++;
    }
    // 票 #50：hash 片段参数同样处理 hwUserToken -> <redacted>（分段清洗，保留尾随非参数片段）
    if (u.hash) {
      const qIdx = u.hash.indexOf('?');
      if (qIdx >= 0) {
        const prefix = u.hash.slice(0, qIdx + 1);
        const segments = u.hash.slice(qIdx + 1).split('&');
        let hchanged = 0;
        const out = segments.map((seg) => {
          const eq = seg.indexOf('=');
          if (eq <= 0) return seg;
          const key = seg.slice(0, eq);
          if (!HW_USER_TOKEN_KEY_RE.test(key)) return seg;
          const val = seg.slice(eq + 1);
          if (val === REDACTED_PLACEHOLDER) return seg;
          hchanged++;
          return key + '=' + REDACTED_PLACEHOLDER;
        });
        if (hchanged) {
          u.hash = prefix + out.join('&');
          changed += hchanged;
        }
      }
    }
    if (changed) {
      base = u.toString().replace(/%3Credacted%3E/gi, REDACTED_PLACEHOLDER);
      onRedact?.(changed);
    }
  } catch {
    /* 非绝对 URL：交给既有引擎（它也会安全回退原值） */
  }
  try {
    const out = sanitizeUrl(base).replace(/%3Credacted%3E/gi, REDACTED_PLACEHOLDER);
    return restoreRelativePath(value, out);
  } catch {
    // fail closed：引擎抛错时绝不回退可能含秘密的原值。
    return REDACTED_PLACEHOLDER;
  }
}

/** 原始为根相对路径（`/x?y`）时，把脱敏后的绝对 URL 还原成根相对形态（A 类 raw 其余语义不变）。 */
export function restoreRelativePath(original: string, sanitized: string): string {
  if (!original.startsWith('/') || original.startsWith('//')) return sanitized;
  try {
    const u = new URL(sanitized);
    return (u.pathname + u.search + u.hash).replace(/%3Credacted%3E/gi, REDACTED_PLACEHOLDER);
  } catch {
    return sanitized;
  }
}
