/**
 * capture/dom-redact.ts — `--also-dom` 原始 HTML 的 **URL 型凭据** capture-time 阻断（票 #65 / ADR-0008 §3.2）
 *
 * 背景：既有 `--also-dom` 落 `raw/blobs/dom/snap-*.html`（A 类原始 HTML）。iframe `src` 等属性可能带
 * `hwUserToken` / token / signature 等 query 参数；ADR-0002 要求高危秘密**原值永不写盘**（A 类也一样）。
 *
 * 本模块只做一件事：在写盘前对
 *   - `src / href / action / formaction` 属性值；
 *   - 内联 `style="... url(...)"` 与任意 `url(...)` 形态；
 * 按组合根注入的 capture-time 统一引擎 `sanitizeUrl` 处理，并返回命中计数。
 * **不解析 DOM、不改其它字节**；不新造第二套规则引擎，命中形态由 `sanitizeUrl` 决定。
 *
 * 计数落 `raw/meta/dom-redactions.json`（只写计数，不写原值）。
 */
import type { Page } from 'playwright';

export interface DomRedactionResult {
  html: string;
  urlAttributes: number;
  styleUrls: number;
}

const URL_ATTR_RE = /(\s)(src|href|action|formaction)(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const STYLE_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;

function decodeAmp(v: string): string {
  return v.replace(/&amp;/gi, '&');
}

function encodeAmp(v: string): string {
  // 只对属性值中的 & 回编码，避免生成非法 HTML；URL 自身的 & 是 query 分隔符。
  return v.replace(/&/g, '&amp;');
}

function isSkippableUrl(raw: string): boolean {
  const v = raw.trim();
  if (!v || v.startsWith('#')) return true;
  return /^(?:javascript|mailto|tel|data|blob|about):/i.test(v);
}

/**
 * 解析 URL 并交给统一引擎脱敏。返回空串 = 不应改写（相对/不可解析/无需改写）。
 * 相对 URL 用页面 base 解析为绝对形态；这是原始 DOM 的 A 类副本，不参与页面行为回放。
 */
export function sanitizeUrlValue(
  raw: string,
  baseUrl: string,
  sanitizeUrl: (u: string) => string,
): string | null {
  if (isSkippableUrl(raw)) return null;
  const decoded = decodeAmp(raw.trim());
  let abs: URL;
  try {
    abs = new URL(decoded, baseUrl || undefined);
  } catch {
    try {
      abs = new URL(decoded);
    } catch {
      // fail closed：不可解析且带 query/hash 的 URL 不能保证无秘密 → 整体占位。
      return /[?#]/.test(decoded) ? '<redacted>' : null;
    }
  }
  let sanitized: string;
  try {
    sanitized = sanitizeUrl(abs.toString());
  } catch {
    return '<redacted>'; // fail closed：绝不以「未改写」形态把原值写盘
  }
  if (!sanitized || sanitized === abs.toString()) return null;
  // 原始为根相对路径时保留相对形态（A 类 raw 其余语义不变）。
  if (decoded.startsWith('/') && !decoded.startsWith('//')) {
    try {
      const out = new URL(sanitized);
      return (out.pathname + out.search + out.hash).replace(/%3Credacted%3E/gi, '<redacted>');
    } catch {
      /* 回退绝对形态 */
    }
  }
  return sanitized;
}

/** 对一段原始 HTML 做 URL 属性 + `url(...)` 脱敏。 */
export function sanitizeDomHtml(
  html: string,
  baseUrl: string,
  sanitizeUrl: (u: string) => string,
): DomRedactionResult {
  let urlAttributes = 0;
  let styleUrls = 0;
  let out = String(html ?? '');

  out = out.replace(URL_ATTR_RE, (whole, sp: string, name: string, eq: string, dq?: string, sq?: string, bare?: string) => {
    const quote = dq != null ? '"' : sq != null ? "'" : '';
    const value = dq != null ? dq : sq != null ? sq : bare ?? '';
    const next = sanitizeUrlValue(value, baseUrl, sanitizeUrl);
    if (next == null) return whole;
    urlAttributes++;
    return sp + name + eq + quote + encodeAmp(next) + quote;
  });

  out = out.replace(STYLE_URL_RE, (whole, quote: string, value: string) => {
    const next = sanitizeUrlValue(value, baseUrl, sanitizeUrl);
    if (next == null) return whole;
    styleUrls++;
    return 'url(' + (quote || '"') + encodeAmp(next) + (quote || '"') + ')';
  });

  return { html: out, urlAttributes, styleUrls };
}

/** 读取页面当前 URL（失败回退空串）。 */
export function pageBaseUrl(page: Page): string {
  try {
    return page.url() || '';
  } catch {
    return '';
  }
}
