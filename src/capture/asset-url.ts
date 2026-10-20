/**
 * capture/asset-url.ts — 资源元数据 / DOM 骨架 / raw DOM 的 URL 脱敏薄壳（票 #65）
 *
 * 为什么需要薄壳：既有 capture-time 统一引擎 `suppressUrl` 按**整词边界**判定秘密键
 * （`(^|[^a-z0-9])token($|[^a-z0-9])`）。`hwUserToken` 是 camelCase，`token` 前是字母 `r`，
 * 因此不会命中——而 #61 / ADR-0008 明确要求 `hwUserToken` 一律 `<redacted>`。
 *
 * 本薄壳只补这一个**明确的键名**（不是第二套规则引擎）：先按 URL 语义把 `hwUserToken` 的值替换为
 * `<redacted>`，再交给既有引擎处理 token/signature/auth/... 等其余键。`<redacted>` 也在
 * ADR-0005 的既知占位符集合内，二次 pass 幂等。
 */
export const HW_USER_TOKEN_KEY_RE = /^hwusertoken$/i;
export const REDACTED_PLACEHOLDER = '<redacted>';

/** 先处理 `hwUserToken`，再委托既有 capture-time URL 引擎。 */
export function sanitizeCaptureUrl(raw: string, sanitizeUrl: (u: string) => string): string {
  const value = String(raw ?? '');
  if (!value) return value;
  let base = value;
  try {
    const u = new URL(value);
    let changed = false;
    for (const key of Array.from(u.searchParams.keys())) {
      if (!HW_USER_TOKEN_KEY_RE.test(key)) continue;
      if (u.searchParams.get(key) === REDACTED_PLACEHOLDER) continue;
      u.searchParams.set(key, REDACTED_PLACEHOLDER);
      changed = true;
    }
    if (changed) base = u.toString().replace(/%3Credacted%3E/gi, REDACTED_PLACEHOLDER);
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
function restoreRelativePath(original: string, sanitized: string): string {
  if (!original.startsWith('/') || original.startsWith('//')) return sanitized;
  try {
    const u = new URL(sanitized);
    return (u.pathname + u.search + u.hash).replace(/%3Credacted%3E/gi, REDACTED_PLACEHOLDER);
  } catch {
    return sanitized;
  }
}
