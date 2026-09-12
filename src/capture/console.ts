/**
 * capture/console.ts — Console 记录通道（票 09；spec §2.8 / docs/schema-v0.1.md 工单16 追记）
 *
 * 定案（16 定案，用户 HITL 拍板；本文件是其 V1 落地）：
 *  - **单通道**：只挂 `page.on('console')` + `page.on('pageerror')`。**不开** CDP `Runtime.consoleAPICalled`
 *    与 `Log.entryAdded`（16 原型实测：双开≈体积翻倍、且与 page.on 高度重叠）；
 *  - **分级档位**：`error` / `warn` **全留**；`log` / `info` / `debug` 等走**采样通道**——受
 *    **会话总量配额**约束（超限丢弃并记降级码 `console.quota`，18 定案 14 码之一，不复用外码表）；
 *  - **单条 ≤ 4KB 截断**；**参数序列化深度 ≤3**（数组截 20、对象键截 30、单值 ≤2KB——16 追记）；
 *  - 字段：`level` / `text` / `argsPreview` / `url` / `location{line,col}`（schema 工单16 追记）。
 *
 * 冻结值纪律（spec §7「Console | 会话配额 / 单条 / 深度 | 1–2MB / 4KB / 3」）：
 *  - 会话配额取冻结带宽的**上界 2MB**（带宽内取值，不越界）；
 *  - 默认值写死为常量，**测试需要小阈值触发 `console.quota` 时**只经内部构造注入点
 *    （env `AC_CONSOLE_LIMITS_JSON`，同票 02 `maxFileBytes` / 票 04 `AC_NET_LIMITS_JSON` 范式），
 *    冻结默认值不变。
 *
 * 时钟纪律（schema §3 / spec §2.13）：page.on 通道**不提供事件自带时钟**（要 CDP 才有，而本票禁双开），
 * 故 `console.entry.ts` 取 Node 侧到达时刻 `Date.now()`（best-effort，如实标注于本注释），信封 `recv` 同步。
 *
 * 采集器自身噪声（checklist ⑨）：页内注入脚本的悬浮控件日志带稳定前缀 `[ac-float]`（与
 * `inject-script.ts` 的 `FLOAT_ID` 同源），另可用运行期已知的 collector 端点判定来源 →
 * 行内 `origin:'collector'|'page'` + `originReason`，读档方据此不把工具噪声当业务信号。
 *
 * 通用框架纪律（硬约束③）：本文件不含任何靶场选择器 / URL 特判 / DOM 假设 / 端口主机名硬编码。
 */
import type { ConsoleMessage, Page } from 'playwright';
import type { TimelineRowInput } from '../timeline/writer';
// 复用票 10 导出的同一 `fingerprint8`（同值同指纹）；**不另造第二套规则引擎**（本票只补 console 通道，归票 11 统一）。
import { fingerprint8 } from './download';

// ------------------------------------------------------------------ 冻结值 / 默认值（spec §7）
/** 单条 console 记录上限 4KB（16 定案冻结值）。 */
export const CONSOLE_ENTRY_MAX_BYTES_DEFAULT = 4 * 1024;
/** 会话 console 总量配额：冻结带宽 1–2MB，取上界 2MB（16 定案）。 */
export const CONSOLE_SESSION_QUOTA_BYTES_DEFAULT = 2 * 1024 * 1024;
/** 参数序列化深度上限（16 定案冻结值）。 */
export const CONSOLE_ARGS_DEPTH_DEFAULT = 3;
/** 单个参数值上限 2KB（16 追记：字符串截 2KB）。 */
export const CONSOLE_ARG_MAX_BYTES_DEFAULT = 2 * 1024;
/** 数组截 20 项（16 追记）。 */
export const CONSOLE_ARRAY_MAX_ITEMS_DEFAULT = 20;
/** 对象键截 30 个（16 追记）。 */
export const CONSOLE_OBJECT_MAX_KEYS_DEFAULT = 30;
/** 采集器自身悬浮控件日志前缀（与 inject-script.ts 的 FLOAT_ID 同源；checklist ⑨ 通用辨识规则）。 */
export const COLLECTOR_CONSOLE_MARK = '[ac-float]';
/** 全留级别（error/warn 不采样、不受配额丢弃）。 */
export const CONSOLE_ALWAYS_LEVELS = ['error', 'warn'] as const;

/** 行内信封（v/seq/recv 与 page 归一）预留字节数：`fitEntry` 据此保证**整行** ≤ 单条上限。 */
const ENVELOPE_ALLOWANCE_BYTES = 128;

export interface ConsoleLimits {
  sessionQuotaBytes: number;
  entryMaxBytes: number;
  depth: number;
  argMaxBytes: number;
  arrayMaxItems: number;
  objectMaxKeys: number;
}

export const DEFAULT_CONSOLE_LIMITS: ConsoleLimits = {
  sessionQuotaBytes: CONSOLE_SESSION_QUOTA_BYTES_DEFAULT,
  entryMaxBytes: CONSOLE_ENTRY_MAX_BYTES_DEFAULT,
  depth: CONSOLE_ARGS_DEPTH_DEFAULT,
  argMaxBytes: CONSOLE_ARG_MAX_BYTES_DEFAULT,
  arrayMaxItems: CONSOLE_ARRAY_MAX_ITEMS_DEFAULT,
  objectMaxKeys: CONSOLE_OBJECT_MAX_KEYS_DEFAULT,
};

// ------------------------------------------------------------------ 纯函数（判据可单测 / 复用）
/** 按 UTF-8 字节数截断字符串（截断时补省略号；不产生越界的字节数）。 */
export function truncateUtf8(s: string, maxBytes: number): string {
  if (typeof s !== 'string' || !s) return '';
  if (maxBytes <= 0) return '';
  if (Buffer.byteLength(s, 'utf8') <= maxBytes) return s;
  const budget = Math.max(0, maxBytes - 3); // 预留省略号（3 字节）
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (Buffer.byteLength(s.slice(0, mid), 'utf8') <= budget) lo = mid;
    else hi = mid - 1;
  }
  return s.slice(0, lo) + '…';
}

// ================================================================== capture-time 秘密值形态抑制（票 09 修复；ADR-0002；最小实现，归票 11 统一）
/**
 * Console 通道的 capture-time 高危秘密阻断（ADR-0002 拦截点②「console 的 text/argsPreview」）。
 *
 * **复用既有窄规则范式**（票 10 的 `fingerprint8`，与 storage 通道同款形态），**不另造第二套规则引擎**——
 * 本票只补 console 通道这一处；完整规则集（三层 OR：高置信值形态 + 高危头名 + URL/JSON/storage 键名）由票 11 吸收/统一。
 *
 * 命中即「原值永不写盘」：一般秘密落 `sha256:前8` 指纹；密码类（password/passwd/pwd）落 `<password>` 占位符
 * （与 storage 通道一致，通道间对齐）。
 *
 * 值形态识别（本票落地的最小集合，覆盖 ADR-0002 列举的高置信形态）：
 *  ① 私钥块 `-----BEGIN … PRIVATE KEY----- … -----END … PRIVATE KEY-----`；
 *  ② `Bearer <token>`（Authorization 头形态）；
 *  ③ AWS Access Key `AKIA` + 16 位；
 *  ④ JWT（三段 base64url 点分）；
 *  ⑤ `key=value`（键名命中秘密键词表）。
 * 局限（如实登记，归票 11）：无法识别「无键名的裸随机串」；URL/JSON/storage 键名这一层（如 `?token=` query）
 * 由票 11 统一覆盖（本票已对 argsPreview 的「对象秘密键」做最小兜底，见 `suppressPreviewLeaves`）。
 */
const CONSOLE_SECRET_KEY_RE =
  /(password|passwd|pwd|secret|token|api_?key|access_?key|client_?secret|authorization|auth|private_?key)/i;
const CONSOLE_PASSWORD_KEY_RE = /(password|passwd|pwd)/i;

const RE_PRIVATE_KEY = /-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9]+ )?PRIVATE KEY-----/g;
const RE_JWT = /\b([A-Za-z0-9_-]{12,})\.([A-Za-z0-9_-]{12,})\.([A-Za-z0-9_-]{12,})\b/g;
const RE_BEARER = /\bBearer\s+([A-Za-z0-9._~+/=-]+)/gi;
const RE_AKIA = /\b(AKIA[0-9A-Z]{16})\b/g;
// 认 `=` 与 `:` 两种分隔；但排除 `authorization:`（该头由 ② Bearer 形态处理，避免把 Bearer 后的 token 误判成 `authorization` 值二次改写）。
// 覆盖 `console.log({password:'…'})` 经 Chromium 对象格式化后产生的 `password: …` 文本形态。
const RE_KEYVAL = /\b(?!authorization\b)(password|passwd|pwd|secret|token|api_?key|access_?key|client_?secret|auth|private_?key)\b\s*[:=]\s*(\S+)/gi;

/** 密码类键 → `<password>` 占位符；其余秘密键 → `sha256:前8` 指纹（同值同指纹，复用于 storage）。 */
export function redactSecretValue(keyName: string, value: string): string {
  return CONSOLE_PASSWORD_KEY_RE.test(keyName) ? '<password>' : 'sha256:' + fingerprint8(value);
}

/** 单个字符串的值形态抑制（纯函数；幂等：已是指纹/占位符不二次改写）。 */
export function suppressConsoleSecrets(text: string): string {
  if (typeof text !== 'string' || !text) return text;
  let s = text;
  // ① 私钥块（整块指纹）
  s = s.replace(RE_PRIVATE_KEY, (whole) => 'sha256:' + fingerprint8(whole));
  // ② Bearer（先于 JWT：避免 JWT 段被当作 Bearer 的 token 捕获后再被 JWT 正则二次改写）
  s = s.replace(RE_BEARER, (_m, tok: string) => 'Bearer ' + ('sha256:' + fingerprint8(tok)));
  // ③ AKIA
  s = s.replace(RE_AKIA, (whole) => 'sha256:' + fingerprint8(whole));
  // ④ key=value（密码类 → <password>，其余 → 指纹）
  s = s.replace(RE_KEYVAL, (m, key: string, val: string) => {
    const k = String(key);
    if (CONSOLE_PASSWORD_KEY_RE.test(k)) return k + (m.slice(k.length).replace(val, '<password>'));
    return k + (m.slice(k.length).replace(val, 'sha256:' + fingerprint8(val)));
  });
  // ⑤ JWT（三段 base64url 点分）
  s = s.replace(RE_JWT, (whole) => 'sha256:' + fingerprint8(whole));
  return s;
}

/** 递归对 argsPreview 的**字符串叶子**应用值形态抑制；对象形态下额外识别「秘密键名」直接落占位符/指纹（最小兜底）。 */
export function suppressPreviewLeaves(value: unknown): unknown {
  if (typeof value === 'string') return suppressConsoleSecrets(value);
  if (Array.isArray(value)) return value.map(suppressPreviewLeaves);
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && CONSOLE_SECRET_KEY_RE.test(k)) out[k] = redactSecretValue(k, v);
      else out[k] = suppressPreviewLeaves(v);
    }
    return out;
  }
  return value;
}

/** Playwright `msg.type()` → schema 冻结 level 词表（error/warn/log/info/debug/verbose/undefined）。 */
export function mapConsoleLevel(type: string): string {
  switch (type) {
    case 'error':
      return 'error';
    case 'warning':
    case 'warn':
      return 'warn';
    case 'log':
      return 'log';
    case 'info':
      return 'info';
    case 'debug':
      return 'debug';
    case 'verbose':
      return 'verbose';
    default:
      return 'undefined';
  }
}

/** 该 level 是否「全留」（error/warn 不采样、不受配额丢弃）。 */
export function isAlwaysKeptLevel(level: string): boolean {
  return (CONSOLE_ALWAYS_LEVELS as readonly string[]).includes(level);
}

/**
 * 参数序列化（深度 ≤3、数组截 20、对象键截 30、单值 ≤2KB）。
 * 「深度」= 渲染出的**容器嵌套层数**（顶层容器为第 1 层；第 `depth+1` 层的容器以「…」替代，
 * 由 `maxContainerDepth` 可复核为 ≤ limits.depth）。
 * 不可 JSON 化的形态显式落标签（不静默变成 `null`），便于读档方分辨。
 */
export function serializePreview(value: unknown, limits: Pick<ConsoleLimits, 'depth' | 'argMaxBytes' | 'arrayMaxItems' | 'objectMaxKeys'>, level = 1): unknown {
  if (value === null) return null;
  const t = typeof value;
  if (t === 'string') return truncateUtf8(value as string, limits.argMaxBytes);
  if (t === 'number') return Number.isFinite(value as number) ? value : String(value);
  if (t === 'boolean') return value;
  if (t === 'undefined') return '[undefined]';
  if (t === 'bigint') return String(value) + 'n';
  if (t === 'symbol') return String(value);
  if (t === 'function') return '[Function]';
  if (level > limits.depth) return '…';
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value.slice(0, limits.arrayMaxItems)) out.push(serializePreview(item, limits, level + 1));
    if (value.length > limits.arrayMaxItems) out.push('…(' + value.length + ')');
    return out;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj);
  const out: Record<string, unknown> = {};
  for (const k of keys.slice(0, limits.objectMaxKeys)) out[truncateUtf8(k, 120)] = serializePreview(obj[k], limits, level + 1);
  if (keys.length > limits.objectMaxKeys) out['…'] = '(' + keys.length + ')';
  return out;
}

/** 容器嵌套层数（标量 = 0；对象/数组 = 1 + 子层最大值）。用于「序列化深度 ≤3」判据。 */
export function maxContainerDepth(value: unknown): number {
  if (value == null || typeof value !== 'object') return 0;
  if (Array.isArray(value)) {
    let m = 0;
    for (const v of value) m = Math.max(m, maxContainerDepth(v));
    return 1 + m;
  }
  let m = 0;
  for (const v of Object.values(value as Record<string, unknown>)) m = Math.max(m, maxContainerDepth(v));
  return 1 + m;
}

/** JSON 值的最大嵌套层数（标量 = 1；对象/数组 = 1 + 子层最大值）。判据用。 */
export function jsonDepth(value: unknown): number {
  if (value == null || typeof value !== 'object') return 1;
  if (Array.isArray(value)) {
    let m = 0;
    for (const v of value) m = Math.max(m, jsonDepth(v));
    return 1 + m;
  }
  let m = 0;
  for (const v of Object.values(value as Record<string, unknown>)) m = Math.max(m, jsonDepth(v));
  return 1 + m;
}

/**
 * 把一条 console 记录的**内容**压进单条上限：保证「内容 + 信封预留」≤ `maxBytes`。
 * 逐级收缩：text → argsPreview 逐项丢弃 → text 再压 → 空。返回是否发生截断。
 */
export function fitEntry(
  row: Record<string, unknown>,
  maxBytes: number,
): { row: Record<string, unknown>; truncated: boolean } {
  const budget = Math.max(256, maxBytes - ENVELOPE_ALLOWANCE_BYTES);
  const size = (r: Record<string, unknown>): number => Buffer.byteLength(JSON.stringify(r), 'utf8');
  if (size(row) <= budget) return { row, truncated: false };
  const out: Record<string, unknown> = { ...row };
  const text = typeof out.text === 'string' ? out.text : '';
  out.text = truncateUtf8(text, Math.floor(budget / 2));
  if (size(out) <= budget) return { row: out, truncated: true };
  const args = Array.isArray(out.argsPreview) ? [...(out.argsPreview as unknown[])] : [];
  while (args.length && size({ ...out, argsPreview: args }) > budget) args.pop();
  out.argsPreview = args;
  if (size(out) <= budget) return { row: out, truncated: true };
  out.text = truncateUtf8(text, 256);
  out.argsPreview = [];
  if (size(out) > budget) out.text = '';
  return { row: out, truncated: true };
}

/** 采集器自身 console 噪声的通用辨识（checklist ⑨）：文本前缀 / 来源端点指向采集器自身。 */
export function classifyConsoleOrigin(
  text: string,
  url: string,
  collectorOrigins: readonly string[] = [],
): { origin: 'collector' | 'page'; reason: string } {
  if (typeof text === 'string' && text.startsWith(COLLECTOR_CONSOLE_MARK)) {
    return { origin: 'collector', reason: 'text-prefix:' + COLLECTOR_CONSOLE_MARK };
  }
  for (const o of collectorOrigins) {
    if (o && typeof url === 'string' && url.startsWith(o)) return { origin: 'collector', reason: 'collector-endpoint' };
  }
  return { origin: 'page', reason: 'page' };
}

/** 从 pageerror 的 stack 里尽力解析位置（取第一处 `url:line:col`）。 */
export function parseStackLocation(stack: unknown): { url: string; line: number | null; col: number | null } {
  const s = typeof stack === 'string' ? stack : '';
  const m = /(https?:\/\/[^\s()]+?):(\d+):(\d+)/.exec(s);
  if (m) return { url: m[1], line: Number(m[2]), col: Number(m[3]) };
  return { url: '', line: null, col: null };
}

// ------------------------------------------------------------------ 采集器
/**
 * 行落盘出口（capture-child 提供：经首行门 + TimelineWriter，绝不绕开写盘出口）。
 * 返回值 = 该行是否**被接受**（启动窗口内入缓冲也算接受；seal 之后被丢弃返回 false）。
 */
export interface ConsoleSink {
  emit(input: TimelineRowInput): boolean;
}

export interface ConsoleCaptureOptions {
  /** 本次 run 实际生效的 console 档位（默认 = 冻结值；测试可注入小阈值）。 */
  limits?: Partial<ConsoleLimits>;
  /** 降级登记出口（写 `manifest.degrade[]`；码表由 `capture/degrade.ts` 冻结）。 */
  onDegrade?: (code: string, reason: string, action: string) => void;
  onWarn?: (message: string) => void;
  /** 采集器自身端点（fetch 回退 collector URL）：其来源的 console 归 `origin:'collector'`。 */
  collectorOrigin?: string;
}

export class ConsoleCapture {
  private readonly sink: ConsoleSink;
  private readonly limits: ConsoleLimits;
  private readonly onDegrade: (code: string, reason: string, action: string) => void;
  private readonly onWarn: (message: string) => void;
  private readonly collectorOrigins: string[];
  private stopped = false;
  /**
   * 串行队列：console 事件的参数序列化是**异步**的（`jsonValue()` 走 CDP）。
   * 若并发进入处理器，多条日志会在首条完成前同时通过配额检查 → 配额形同虚设（实测可超配额数十倍）。
   * 故逐条串行处理，保证 `writtenBytes` 与配额判定是**准的**、行内顺序是到达序。
   */
  private queue: Promise<void> = Promise.resolve();
  private writtenBytes = 0;
  private entries = 0;
  private sampled = 0;
  private always = 0;
  private droppedSampled = 0;
  private droppedBySeal = 0;
  private collectorNoise = 0;
  private pageErrors = 0;
  private quotaHit = false;
  private byLevel: Record<string, number> = {};

  constructor(sink: ConsoleSink, opts?: ConsoleCaptureOptions) {
    this.sink = sink;
    this.limits = { ...DEFAULT_CONSOLE_LIMITS, ...(opts?.limits ?? {}) };
    this.onDegrade = opts?.onDegrade ?? (() => {});
    this.onWarn = opts?.onWarn ?? (() => {});
    this.collectorOrigins = opts?.collectorOrigin ? [opts.collectorOrigin] : [];
  }

  /** 逐 page 接线：**只开** `page.on('console')` + `page.on('pageerror')`（单通道纪律）。 */
  wire(page: Page): void {
    page.on('console', (msg: ConsoleMessage) => {
      if (this.stopped) return;
      this.queue = this.queue.then(() => this.handleConsole(page, msg)).catch(() => undefined);
    });
    page.on('pageerror', (err: Error) => {
      if (this.stopped) return;
      this.queue = this.queue.then(() => this.handlePageError(page, err)).catch(() => undefined);
    });
  }

  /** 收尾：停止接收新事件，并**等待已入队条目处理完**（不丢尾部日志），之后 seal。 */
  async flush(): Promise<void> {
    this.stopped = true;
    try {
      await this.queue;
    } catch {
      /* 单条失败不影响收尾 */
    }
  }

  /** manifest 统计（只出事实，不下结论）。 */
  summary(): Record<string, unknown> {
    return {
      entries: this.entries,
      byLevel: { ...this.byLevel },
      always: this.always,
      sampled: this.sampled,
      droppedSampled: this.droppedSampled,
      droppedBySeal: this.droppedBySeal,
      writtenBytes: this.writtenBytes,
      quotaBytes: this.limits.sessionQuotaBytes,
      quotaHit: this.quotaHit,
      collectorNoise: this.collectorNoise,
      pageErrors: this.pageErrors,
      entryMaxBytes: this.limits.entryMaxBytes,
      depth: this.limits.depth,
      channel: 'page.on(console)+pageerror',
    };
  }

  // ------------------------------------------------------------------ 内部
  private safePageUrl(page: Page): string {
    try {
      return page.url() || '';
    } catch {
      return '';
    }
  }

  private async handleConsole(page: Page, msg: ConsoleMessage): Promise<void> {
    const level = mapConsoleLevel(msg.type());
    const alwaysKept = isAlwaysKeptLevel(level);
    // 采样通道（log/info/debug…）：受会话总量配额约束；超限**丢弃并记码**（不静默）。
    if (!alwaysKept && this.writtenBytes >= this.limits.sessionQuotaBytes) {
      this.droppedSampled++;
      this.noteQuota();
      return;
    }
    let text = '';
    try {
      text = msg.text() || '';
    } catch {
      text = '';
    }
    let url = '';
    let line: number | null = null;
    let col: number | null = null;
    try {
      const loc = msg.location();
      url = String(loc?.url ?? '');
      line = typeof loc?.lineNumber === 'number' ? loc.lineNumber : null;
      col = typeof loc?.columnNumber === 'number' ? loc.columnNumber : null;
    } catch {
      /* 位置不可得：如实留 null */
    }
    if (!url) url = this.safePageUrl(page);
    const argsPreview = await this.previewArgs(msg);
    const origin = classifyConsoleOrigin(text, url, this.collectorOrigins);
    if (origin.origin === 'collector') this.collectorNoise++;
    // ADR-0002 capture-time 抑制（票 09 修复）：写盘前对 text / argsPreview 做值形态兜底脱敏（原值永不落盘）。
    const row: Record<string, unknown> = {
      kind: 'console.entry',
      ts: Date.now(),
      page: { url, title: '' },
      level,
      text: suppressConsoleSecrets(text),
      argsPreview: argsPreview.map((a) => suppressPreviewLeaves(a)),
      url,
      location: { line, col },
      tier: alwaysKept ? 'always' : 'sampled',
      origin: origin.origin,
      originReason: origin.reason,
    };
    this.emitFitted(row, level, alwaysKept);
  }

  private handlePageError(page: Page, err: Error): void {
    const message = (err && err.message) || String(err ?? '');
    const parsed = parseStackLocation(err && err.stack);
    const url = parsed.url || this.safePageUrl(page);
    const row: Record<string, unknown> = {
      kind: 'console.entry',
      ts: Date.now(),
      page: { url, title: '' },
      level: 'error',
      text: suppressConsoleSecrets(message),
      argsPreview: [],
      url,
      location: { line: parsed.line, col: parsed.col },
      tier: 'always',
      origin: 'page',
      originReason: 'pageerror',
      pageError: true,
    };
    this.pageErrors++;
    this.emitFitted(row, 'error', true);
  }

  /** 逐参数序列化（`jsonValue()` 失败不静默：如实落标签）。 */
  private async previewArgs(msg: ConsoleMessage): Promise<unknown[]> {
    const out: unknown[] = [];
    let handles: unknown[] = [];
    try {
      handles = msg.args() as unknown[];
    } catch {
      return out;
    }
    for (const h of handles.slice(0, this.limits.arrayMaxItems)) {
      let value: unknown = undefined;
      try {
        value = await (h as { jsonValue: () => Promise<unknown> }).jsonValue();
      } catch {
        value = '[unserializable]';
      }
      out.push(serializePreview(value, this.limits));
    }
    if (handles.length > this.limits.arrayMaxItems) out.push('…(' + handles.length + ')');
    return out;
  }

  private emitFitted(row: Record<string, unknown>, level: string, alwaysKept: boolean): void {
    const fit = fitEntry(row, this.limits.entryMaxBytes);
    if (fit.truncated) fit.row.truncated = true;
    const accepted = this.sink.emit(fit.row as unknown as TimelineRowInput);
    if (!accepted) {
      this.droppedBySeal++;
      return; // 写入被收尾抢先：如实计数，不当作已落线
    }
    this.entries++;
    this.byLevel[level] = (this.byLevel[level] ?? 0) + 1;
    if (alwaysKept) this.always++;
    else this.sampled++;
    try {
      this.writtenBytes += Buffer.byteLength(JSON.stringify(fit.row), 'utf8');
    } catch {
      /* 计数失败不影响落行 */
    }
  }

  /** 首次越界时**记一次降级码**（不刷屏）；累计丢弃条数落 `manifest.capture.console.droppedSampled`。 */
  private noteQuota(): void {
    if (this.quotaHit) return;
    this.quotaHit = true;
    this.onWarn('console 会话配额触顶：' + this.limits.sessionQuotaBytes + ' 字节，采样类（log/info/debug）转为丢弃');
    this.onDegrade(
      'console.quota',
      'console 会话总量达 ' + this.limits.sessionQuotaBytes + ' 字节配额（冻结带宽 1–2MB 上界）：采样类日志转丢弃；' +
        'error/warn 仍全留（累计丢弃条数见 manifest.capture.console.droppedSampled）',
      'drop-sampled',
    );
  }
}
