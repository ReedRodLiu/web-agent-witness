/**
 * capture/download.ts — 下载行为记录通道（票 10；spec §Implementation Decisions 2.9 / docs/schema-v0.1.md 工单15 追记）
 *
 * 定位：把「用户点击 → 浏览器产生下载 → 产出文件」这条链路记录成 `download.record` 行
 * （单 kind + `state` 字段承载生命周期：`started` / `finished` / `canceled` / `failed` / `interrupted`）。
 *
 * 可观测性（票 10 checklist④）：`page.on('download')` 与 `context.on('download')` **两处都挂**
 * （同一 Download 对象按身份去重，绝不重复计数）；「另存为」系统对话框为浏览器/工具固有限制，
 * 采集器无法捕获——该限制以 `manifest.capture.download.limitations` 如实声明（不假装能抓）。
 *
 * 与网络通道的关联（checklist③⑧⑨，实测口径见 test/报告）：
 *  - 下载请求（CD 附件型导航）在浏览器里表现为 **`request` + `response`（200 带 `Content-Disposition`）
 *    → `requestfailed(net::ERR_ABORTED)` → `download`**，**始终没有 `requestfinished`**（body 被导为文件）。
 *  - 故：① `net.response` 由网络通道在失败路径上如实补落（`noRequestFinished:true`）；
 *        ② 该 `net.failed` 行带 `expectedDownload:true` 语义标注，**不计入普通失败**（`network.failed`
 *           计数仍等于 `net.failed` 行数，另给 `network.expectedDownload` 单独计数——不破坏票 04 不变量）；
 *        ③ `download.record.requestSeq` 用 **URL 相等**与对应 `net.request` 配对（blob 下载**无网络请求**
 *           → `requestSeq = null`）。
 *  - `triggerSeq` = 到达序「最近操作」标注（`byActionSeq` 语义，**非因果**），在 download 事件时刻取样。
 *
 * 文件保存策略（checklist⑤，spec §7 冻结值：≤5MB 白名单 / 会话 ≤50MB / ≥50MB 存 ≤1MB）：
 *  - **默认 A**：`sha256` + 前 16 字节魔数 + 文本类头部 ≤256B 采样，**不存完整文件**（`savedPath:null`）；
 *  - **B 白名单完整落盘**：扩展名 ∈ `csv/json/xml` 且 ≤5MB 且会话聚合不超 50MB → 完整落盘 `blobs/`；
 *  - **C 采样兜底**：≥50MB → 只落前 ≤1MB（`truncated:true`）。
 *  落盘一律经 `TimelineWriter.writeBlob`（**同一写盘出口**，ADR-0002 的 blob 写盘前接缝对下载内容同样生效）；
 *  `savedPath` 为**相对 `raw/`** 的路径（绝不写宿主绝对路径）。
 *
 * 脱敏（checklist⑥，机制归属票 11）：本票**不建规则引擎**。下载 URL 的鉴权 query 参数
 * （`token` / `auth` / `signature` / `secret` 等）由 capture-child 注册的**一条窄范围**行改写规则
 * （`suppressAuthParamsInUrl`，本文件导出）在 **writer 写盘前**统一阻断为 `sha256:前8` 指纹
 * （ADR-0002 拦截点①「request 的 url」；**最小实现，将由票 11 的规则集吸收/统一**）。
 * `suggestedFilenameRedacted` 为 organize 期 export-time 掩码的**预览**（`previewRedactedFilename`），
 * 同样待票 15/16 的规则集统一——本文件只做最小形状（手机号 / IPv4）。
 *
 * 外发（checklist⑦，机制归属票 16/18）：本票**只保证前提成立**——下载文件内容只写 `raw/blobs/`，
 * 不进 `analysis/`；是否进证据包由票 16/18 决定（默认「内容不进包，只留元数据」）。
 *
 * 通用框架纪律（硬约束④）：本文件不含任何靶场选择器 / URL 特判 / DOM 假设 / 端口主机名硬编码；
 * `sourceType` 判定只用浏览器给出的通用事实（URL scheme / query 键名 / 请求方法 / 响应头）。
 *
 * 未验证边界（如实标注）：本模块的样本来自**本地靶场**（真实 Chromium + 真实 Playwright 下载通道），
 * 不是真实公网业务站点；真实站点的登录态下载、Chrome 下载设置变化、超大文件磁盘写入失败等形态未取证。
 */
import crypto from 'crypto';
import fs from 'fs';
import type { BrowserContext, Download, Page } from 'playwright';
import type { BlobRef, TimelineRowInput } from '../timeline/writer';

// ------------------------------------------------------------------ 冻结值（spec §7，不得擅改）
/** 白名单完整落盘的单文件上限：5MB（spec §7「下载」行）。 */
export const DOWNLOAD_WHITELIST_MAX_BYTES_DEFAULT = 5 * 1024 * 1024;
/** 白名单完整落盘的会话聚合上限：50MB（与 18 体积预算共用）。 */
export const DOWNLOAD_SESSION_QUOTA_BYTES_DEFAULT = 50 * 1024 * 1024;
/** 采样截断阈值：≥50MB 走策略 C。 */
export const DOWNLOAD_LARGE_THRESHOLD_BYTES_DEFAULT = 50 * 1024 * 1024;
/** 采样截断保留字节数：≤1MB。 */
export const DOWNLOAD_SAMPLE_BYTES_DEFAULT = 1024 * 1024;
/** 魔数嗅探字节数（工单15 追记：前 16 字节 hex）。 */
export const MAGIC_BYTES_LEN = 16;
/** 文本类头部采样上限（工单15 追记：≤256B）。 */
export const TEXT_HEAD_SAMPLE_BYTES = 256;
/** 文本白名单扩展名（策略 B 适用类型）。 */
export const DOWNLOAD_TEXT_WHITELIST = ['csv', 'json', 'xml'] as const;
/** 浏览器拦截 / 未配对的「预期下载」宽限：响应带 CD 后在此窗口内无 download 事件即如实记为可疑下载。 */
export const DOWNLOAD_CANDIDATE_GRACE_MS = 1500;

/**
 * 下载 URL 鉴权 query 键名（**窄范围** capture-time 阻断对象；最小实现，将由票 11 统一）。
 * 仅按键名匹配，不做值形态推断（值形态规则归票 11）。
 */
export const AUTH_QUERY_KEY_RE = /^(token|auth|authorization|signature|sign|secret|access_token|refresh_token|api_key|apikey|session|sessionid|sid)$/i;

export interface DownloadLimits {
  whitelistMaxBytes: number;
  sessionQuotaBytes: number;
  largeThresholdBytes: number;
  sampleBytes: number;
}

export const DEFAULT_DOWNLOAD_LIMITS: DownloadLimits = {
  whitelistMaxBytes: DOWNLOAD_WHITELIST_MAX_BYTES_DEFAULT,
  sessionQuotaBytes: DOWNLOAD_SESSION_QUOTA_BYTES_DEFAULT,
  largeThresholdBytes: DOWNLOAD_LARGE_THRESHOLD_BYTES_DEFAULT,
  sampleBytes: DOWNLOAD_SAMPLE_BYTES_DEFAULT,
};

/** 下载生命周期状态（spec §2.9 / schema 工单15 追记，5 值冻结）。 */
export type DownloadState = 'started' | 'finished' | 'canceled' | 'failed' | 'interrupted';
/** 下载来源类型（4 值冻结）。 */
export type DownloadSourceType = 'content-disposition' | 'a-download-blob' | 'form-submit' | 'token-url';

// ------------------------------------------------------------------ capture-time 窄范围 URL 阻断（票 11 接手）
/**
 * 把 URL 中**鉴权类 query 参数的值**替换为 `sha256:前8` 指纹（同值同指纹）。
 * - 仅按键名命中（见 `AUTH_QUERY_KEY_RE`），不做任何值形态推断、不做 header/body 处理；
 * - **幂等**：已是 `sha256:<8hex>` 的值原样保留（避免二次改写产生新指纹）；
 * - 非 URL 字符串（如 `blob:`）原样返回，不抛错。
 * 这是 ADR-0002 拦截点①「request 的 url」的**最小实现**，将由票 11 的规则集吸收/统一。
 */
export function suppressAuthParamsInUrl(rawUrl: string): string {
  if (typeof rawUrl !== 'string' || !rawUrl) return rawUrl;
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return rawUrl; // blob:/data:/相对路径等：不适用（也无可泄漏的 query 拼接）
  }
  let changed = false;
  for (const key of Array.from(u.searchParams.keys())) {
    if (!AUTH_QUERY_KEY_RE.test(key)) continue;
    const value = u.searchParams.get(key) ?? '';
    if (!value || /^sha256:[0-9a-f]{8}$/.test(value)) continue; // 空值 / 已是指纹：不动（幂等）
    u.searchParams.set(key, 'sha256:' + fingerprint8(value));
    changed = true;
  }
  return changed ? u.toString() : rawUrl;
}

/** URL 是否携带鉴权类 query 参数（用于 `token-url` 来源判定；只看键名，不看值）。 */
export function hasAuthParam(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  try {
    const u = new URL(rawUrl);
    for (const key of u.searchParams.keys()) if (AUTH_QUERY_KEY_RE.test(key)) return true;
  } catch {
    return false;
  }
  return false;
}

/**
 * `sha256` 前 8 位指纹（ADR-0002「同值同指纹」）。
 * 导出以便 storage 通道（票 09）复用**同一**指纹实现——不在别处另造一套值形态规则
 * （本函数属票 10 的窄范围最小实现，将由票 11 的规则集统一吸收）。
 */
export function fingerprint8(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 8);
}

/**
 * 文件名身份类掩码**预览**（organize 期 export-time 掩码的预览值，外发用）。
 * **最小实现**：只处理手机号（11 位 1[3-9]…）与 IPv4 两类形状；规则集由票 15/16 统一后取代本函数。
 */
export function previewRedactedFilename(name: string): string | null {
  if (typeof name !== 'string' || !name) return null;
  let s = name;
  s = s.replace(/(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, (_m, a: string, b: string) => a + '****' + b);
  s = s.replace(/\b(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}\b/g, (_m, a: string, b: string) => a + '.' + b + '.*.*');
  return s;
}

// ------------------------------------------------------------------ 保存策略（纯函数，便于边界用例）
export type DownloadSavePolicy = 'full' | 'sample' | 'none';

export interface DownloadPolicyDecision {
  policy: DownloadSavePolicy;
  reason: string;
}

/** 由文件名派生扩展名（小写；无扩展名返回空串；含路径分隔符者一律判为空以防非法文件名）。 */
export function extOf(filename: string): string {
  const base = String(filename ?? '');
  if (!base || /[\\/]/.test(base)) return '';
  const i = base.lastIndexOf('.');
  if (i <= 0 || i === base.length - 1) return '';
  const ext = base.slice(i + 1).toLowerCase();
  return /^[a-z0-9]{1,12}$/.test(ext) ? ext : '';
}

/**
 * 文件保存策略（spec §7 冻结阈值）：
 *  - `size ≥ largeThresholdBytes`（50MB）           → `sample`（存前 ≤sampleBytes，1MB）；
 *  - 扩展名 ∈ 文本白名单 且 `size ≤ whitelistMax`    → `full`（若会话聚合将超 50MB 则回落 `none` 并写明原因）；
 *  - 其余                                           → `none`（只记 sha256 + 魔数 + 文本头采样）。
 */
export function decideDownloadSavePolicy(
  size: number | null,
  ext: string,
  sessionSavedBytes: number,
  limits: DownloadLimits,
  textWhitelist: readonly string[] = DOWNLOAD_TEXT_WHITELIST,
): DownloadPolicyDecision {
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
    return { policy: 'none', reason: '体积未知或为 0：按校验和+嗅探处理，不落完整文件' };
  }
  if (size >= limits.largeThresholdBytes) {
    return {
      policy: 'sample',
      reason:
        '体积 ' + size + ' ≥ 采样阈值 ' + limits.largeThresholdBytes +
        '（默认冻结值 50MB）→ 只落前 ≤' + limits.sampleBytes + ' 字节（默认冻结值 1MB）',
    };
  }
  const isTextWhitelisted = textWhitelist.includes(ext);
  if (!isTextWhitelisted) {
    return { policy: 'none', reason: '扩展名 "' + ext + '" 不在文本白名单 [' + textWhitelist.join('/') + ']：不落完整文件' };
  }
  if (size > limits.whitelistMaxBytes) {
    return {
      policy: 'none',
      reason: '体积 ' + size + ' 超白名单单文件上限 ' + limits.whitelistMaxBytes + '（默认冻结值 5MB）：不落完整文件',
    };
  }
  if (sessionSavedBytes + size > limits.sessionQuotaBytes) {
    return {
      policy: 'none',
      reason:
        '会话已落盘 ' + sessionSavedBytes + ' + 本次 ' + size + ' 超会话聚合上限 ' + limits.sessionQuotaBytes +
        '（默认冻结值 50MB）：本次不落完整文件（如实记原因，不静默）',
    };
  }
  return { policy: 'full', reason: '扩展名 "' + ext + '" 属文本白名单且体积 ' + size + ' ≤ 5MB：完整落盘' };
}

// ------------------------------------------------------------------ 行落盘出口 / 网络关联口
export interface DownloadSink {
  /** 提交一行（经首行门 + TimelineWriter；**绝不绕开写盘出口**），返回已分配的 seq。 */
  emit(input: TimelineRowInput): number | null;
  /** 大负载外置（`raw/blobs/`）；返回相对 `raw/` 的 ref。 */
  writeBlob(content: Buffer | string, opts?: { prefix?: string; ext?: string }): BlobRef;
}

export interface DownloadNetLink {
  /** 按 **原始 URL 相等**查对应 `net.request` 行（下载请求的 url 与 `download.url()` 一致）。 */
  findRequestByUrl(url: string): { seq: number | null; method: string | null; resourceType: string | null } | null;
  /** 告诉网络通道：该 URL 的失败是「已配对下载」的预期行为（`net.failed` 标注 `expectedDownload`）。 */
  noteExpectedDownload(url: string): void;
}

export interface DownloadCandidateInfo {
  url: string;
  seq: number | null;
  method: string | null;
  resourceType: string | null;
  contentDisposition: string;
  /** 归属页面 URL（下载事件尚未到达时也能给可疑行正确的信封 page）。 */
  pageUrl?: string;
}

export interface DownloadFaults {
  /** 测试注入：模拟浏览器侧返回非 canceled 的失败文案（生产默认关闭）。 */
  browserFailure?: string;
  /** 测试注入：模拟归档步（嗅探 / 落盘）失败（生产默认关闭）。 */
  archivalFailure?: boolean;
}

export interface DownloadCaptureOptions {
  /** 内部构造注入点（测试用；冻结默认值不变）。 */
  limits?: Partial<DownloadLimits>;
  textWhitelist?: readonly string[];
  net?: DownloadNetLink;
  onWarn?: (message: string) => void;
  /** 测试注入（生产默认关闭；见 DownloadFaults）。 */
  faults?: DownloadFaults;
}

export interface DownloadSummary {
  records: number;
  started: number;
  finished: number;
  canceled: number;
  failed: number;
  interrupted: number;
  bySourceType: Record<string, number>;
  saved: { full: number; sample: number; none: number };
  savedBytes: number;
  fullSaveSkippedByQuota: number;
  suspectedWithoutEvent: number;
  /** 监听挂载实证（page 级 / context 级各自的到达数与去重掉的重复数）。 */
  listeners: { page: number; context: number; duplicates: number };
  limitations: string[];
  policy: DownloadLimits & { textWhitelist: string[]; magicBytesLen: number; textHeadSampleBytes: number };
}

/** 单次下载的内部记录。 */
interface DownloadRec {
  id: string;
  url: string;
  suggestedFilename: string | null;
  ext: string;
  sourceType: DownloadSourceType;
  requestSeq: number | null;
  requestResourceType: string | null;
  contentDisposition: string | null;
  triggerSeq: number | null;
  pageUrl: string;
  startedSeq: number | null;
  settled: boolean;
}

interface Candidate {
  info: DownloadCandidateInfo;
  timer: NodeJS.Timeout | null;
  /** 候选登记时刻——用于判定「此后是否真的派发过 download 事件」（同一 URL 可被多次下载）。 */
  registeredAt: number;
  /** 登记时刻的「最近操作」seq（byActionSeq 到达序，非因果）。 */
  triggerSeq: number | null;
}

export class DownloadCapture {
  private readonly sink: DownloadSink;
  private readonly limits: DownloadLimits;
  private readonly textWhitelist: readonly string[];
  private readonly net: DownloadNetLink | null;
  private readonly warn: (message: string) => void;
  private readonly faults: DownloadFaults;
  private readonly seen = new Set<Download>();
  private readonly inflight = new Map<string, { dl: Download; rec: DownloadRec }>();
  private readonly candidates = new Map<string, Candidate>();
  /** 最近一次 download 事件时刻（按 URL）——同一 URL 可被多次下载，故用时刻而非布尔判定。 */
  private readonly lastDownloadAt = new Map<string, number>();
  private lastActionSeq: number | null = null;
  private counter = 0;
  private stopped = false;
  private sessionSavedBytes = 0;
  private fullSaveSkippedByQuota = 0;
  private suspectedWithoutEvent = 0;
  /** 监听挂载实证（票 10 checklist④：page 级 + context 级都挂，同一 Download 对象去重）。 */
  private readonly arrivals = { page: 0, context: 0 };
  private duplicates = 0;
  private readonly counts: Record<DownloadState, number> = {
    started: 0,
    finished: 0,
    canceled: 0,
    failed: 0,
    interrupted: 0,
  };
  private readonly bySourceType: Record<string, number> = {};
  private readonly saved = { full: 0, sample: 0, none: 0 };

  constructor(sink: DownloadSink, opts?: DownloadCaptureOptions) {
    this.sink = sink;
    this.limits = { ...DEFAULT_DOWNLOAD_LIMITS, ...(opts?.limits ?? {}) };
    this.textWhitelist = opts?.textWhitelist ?? DOWNLOAD_TEXT_WHITELIST;
    this.net = opts?.net ?? null;
    this.warn = opts?.onWarn ?? (() => {});
    this.faults = opts?.faults ?? {};
  }

  /** 到达序「最近操作」标注来源（capture-child 在 action.* 行落盘后更新；**非因果**）。 */
  noteActionSeq(seq: number): void {
    this.lastActionSeq = seq;
  }

  /** context 级接线（`context.on('download')`；与 page 级共用同一去重表，绝不重复计数）。 */
  wireContext(context: BrowserContext): void {
    try {
      context.on('download', (download) => this.onDownload(download, 'context'));
    } catch {
      /* 旧版本 / 事件不可用：如实告警（page 级仍覆盖） */
      this.warn('context 级 download 事件不可用，仅走 page 级监听');
    }
  }

  /** page 级接线（`page.on('download')`）。 */
  wirePage(page: Page): void {
    try {
      page.on('download', (download) => this.onDownload(download, 'page'));
    } catch {
      /* ignore */
    }
  }

  /**
   * 网络通道发现「响应带 Content-Disposition 的导航请求」时回调：登记为**预期下载**
   * （① 让对应 `net.failed` 带 `expectedDownload` 标注；② 若宽限内无 download 事件则如实记为可疑下载）。
   */
  noteCandidate(info: DownloadCandidateInfo): void {
    if (this.stopped) return;
    if (!info || !info.url) return;
    this.net?.noteExpectedDownload(info.url);
    const existing = this.candidates.get(info.url);
    if (existing) {
      if (existing.info.seq == null && info.seq != null) existing.info.seq = info.seq;
      return;
    }
    const cand: Candidate = { info, timer: null, registeredAt: Date.now(), triggerSeq: this.lastActionSeq };
    cand.timer = setTimeout(() => this.onCandidateTimeout(info.url), DOWNLOAD_CANDIDATE_GRACE_MS);
    if (typeof cand.timer.unref === 'function') cand.timer.unref();
    this.candidates.set(info.url, cand);
  }

  /** 收尾：为未结算的下载如实落 `interrupted`；为「无 download 事件」的候选如实落可疑失败。 */
  flush(): void {
    this.stopped = true;
    // ① 预期下载但浏览器未派发 download 事件（浏览器拦截 / 另存为对话框）：如实记录，不吞
    for (const url of Array.from(this.candidates.keys())) this.settleSuspected(url);
    // ② 会话结束仍未完成的下载 → interrupted（不确定终态不得伪装成 finished）
    for (const [id, entry] of Array.from(this.inflight.entries())) {
      if (entry.rec.settled) continue;
      this.emitTerminal(entry.rec, 'interrupted', {
        error: 'capture-ended-before-download-completed',
        stage: 'browser',
        detail: '采集收尾时该下载仍在进行（浏览器下载未完成）——如实记为 interrupted，不伪装成 finished',
      });
      this.inflight.delete(id);
    }
  }

  /** manifest 统计（只出事实，不下结论）。 */
  summary(): DownloadSummary {
    return {
      records: Object.values(this.counts).reduce((a, b) => a + b, 0),
      started: this.counts.started,
      finished: this.counts.finished,
      canceled: this.counts.canceled,
      failed: this.counts.failed,
      interrupted: this.counts.interrupted,
      bySourceType: { ...this.bySourceType },
      saved: { ...this.saved },
      savedBytes: this.sessionSavedBytes,
      fullSaveSkippedByQuota: this.fullSaveSkippedByQuota,
      suspectedWithoutEvent: this.suspectedWithoutEvent,
      listeners: { page: this.arrivals.page, context: this.arrivals.context, duplicates: this.duplicates },
      limitations: [
        '「另存为」系统对话框无法捕获：Playwright 自动接管下载（不弹系统对话框）；若用户浏览器设置为「每次都询问保存位置」，' +
          '该下载不会派发 download 事件 —— 采集器以「响应带 Content-Disposition 但无 download 事件」的可疑下载记录如实暴露，绝不假装已捕获。',
        '下载样本来自本地靶场（真实 Chromium + 真实 Playwright 下载通道），非真实公网业务站点；真实站点登录态下载 / 超大文件写盘失败未取证。',
      ],
      policy: {
        ...this.limits,
        textWhitelist: [...this.textWhitelist],
        magicBytesLen: MAGIC_BYTES_LEN,
        textHeadSampleBytes: TEXT_HEAD_SAMPLE_BYTES,
      },
    };
  }

  // ============================================================ 内部
  private onDownload(download: Download, source: 'page' | 'context'): void {
    if (this.stopped) return;
    this.arrivals[source]++;
    if (!download) return;
    if (this.seen.has(download)) {
      this.duplicates++; // page 级与 context 级双挂的**同一对象**：去重，绝不重复落行
      return;
    }
    this.seen.add(download);

    let url = '';
    let filename: string | null = null;
    let pageUrl = '';
    try { url = download.url() || ''; } catch { url = ''; }
    if (!url) {
      this.warn('download 事件缺少 url：如实跳过记录（不伪造）');
      return;
    }
    try { filename = download.suggestedFilename(); } catch { filename = null; }
    try { pageUrl = download.page().url() || ''; } catch { pageUrl = ''; }
    this.lastDownloadAt.set(url, Date.now());
    // 已见 download 事件：撤销该 URL 的「无事件」可疑判定
    const cand = this.candidates.get(url);
    if (cand) {
      if (cand.timer) clearTimeout(cand.timer);
      this.candidates.delete(url);
    }

    const ext = extOf(filename ?? '');
    const req = this.net?.findRequestByUrl(url) ?? null;
    const sourceType = this.detectSourceType(url, req ? req.method : null);
    const requestSeq = sourceType === 'a-download-blob' ? null : req ? req.seq : null;

    const id = 'dl-' + String(++this.counter).padStart(5, '0');
    const rec: DownloadRec = {
      id,
      url,
      suggestedFilename: filename,
      ext,
      sourceType,
      requestSeq,
      requestResourceType: req ? req.resourceType : null,
      contentDisposition: cand ? cand.info.contentDisposition : null,
      triggerSeq: this.lastActionSeq,
      pageUrl,
      startedSeq: null,
      settled: false,
    };
    if (sourceType === 'a-download-blob') this.net?.noteExpectedDownload(url);
    this.bySourceType[sourceType] = (this.bySourceType[sourceType] ?? 0) + 1;
    const started = this.emitRow(rec, 'started', {});
    rec.startedSeq = started;
    this.inflight.set(id, { dl: download, rec });
    void this.settle(download, rec);
  }

  /**
   * 来源类型判定（只用通用事实，不特判站点）：
   *  ① `blob:` scheme（页内 Blob + `<a download>`，**无网络请求**） → `a-download-blob`；
   *  ② URL 带鉴权 query 键名 → `token-url`；
   *  ③ 对应请求方法为 POST（表单提交触发的导出） → `form-submit`；
   *  ④ 其余 → `content-disposition`（服务端附件头触发的导航下载）。
   */
  private detectSourceType(url: string, method: string | null): DownloadSourceType {
    if (/^blob:/i.test(url)) return 'a-download-blob';
    if (hasAuthParam(url)) return 'token-url';
    if (method && method.toUpperCase() === 'POST') return 'form-submit';
    return 'content-disposition';
  }

  /** 等待浏览器给出终态并归档（finished / canceled / failed / interrupted）。 */
  private async settle(download: Download, rec: DownloadRec): Promise<void> {
    if (rec.settled) return;
    let failureText: string | null = null;
    let closedError: string | null = null;
    try {
      failureText = await download.failure();
    } catch (e) {
      closedError = msgOf(e);
    }
    if (rec.settled) return; // flush 已结算（竞态）：不重复落行

    // 测试注入（生产默认关闭）：模拟浏览器侧非 canceled 失败文案
    if (!closedError && !failureText && this.faults.browserFailure) {
      failureText = this.faults.browserFailure;
    }

    if (closedError || /closed|Target page|browser has been closed/i.test(failureText ?? '')) {
      this.emitTerminal(rec, 'interrupted', {
        error: closedError ?? failureText,
        stage: 'browser',
        detail: '浏览器 / 页面 / 上下文已关闭，下载未完成',
      });
      return;
    }
    if (failureText) {
      const canceled = /cancel/i.test(failureText);
      this.emitTerminal(rec, canceled ? 'canceled' : 'failed', {
        error: failureText,
        stage: 'browser',
        detail: canceled ? '浏览器报告下载被取消（用户取消 / 服务端中断被 Chromium 归为 canceled）' : '浏览器报告下载失败',
      });
      return;
    }

    // 浏览器侧成功：读取临时文件并归档
    let absPath: string | null = null;
    try {
      absPath = await download.path();
    } catch (e) {
      const m = msgOf(e);
      const canceled = /cancel/i.test(m);
      this.emitTerminal(rec, canceled ? 'canceled' : 'failed', {
        error: m,
        stage: 'browser',
        detail: canceled ? '下载被取消（path 不可得）' : '下载文件路径不可得',
      });
      return;
    }
    if (rec.settled) return;
    if (!absPath) {
      this.emitTerminal(rec, 'failed', { error: 'download.path() 未返回路径', stage: 'browser' });
      return;
    }
    this.archive(rec, absPath);
  }

  /**
   * 归档步（策略 A/B/C）：计算 sha256 + 魔数 + 文本头采样，并按策略落盘。
   * 归档步自身失败一律记 `failed(stage='archival')`，绝不吞。
   */
  private archive(rec: DownloadRec, absPath: string): void {
    const textLike =
      this.textWhitelist.includes(rec.ext) || /json|text|xml|csv/i.test(rec.ext ?? '');
    let size = 0;
    let sha256 = '';
    let magicBytes = '';
    let textHeadSample: string | null = null;
    try {
      if (this.faults.archivalFailure) throw new Error('injected archival failure（测试注入：模拟归档步失败）');
      size = fs.statSync(absPath).size;
      magicBytes = readFirstBytesHex(absPath, Math.min(MAGIC_BYTES_LEN, size));
      if (textLike) textHeadSample = readFirstBytesUtf8(absPath, Math.min(TEXT_HEAD_SAMPLE_BYTES, size));
      sha256 = sha256File(absPath);
    } catch (e) {
      this.emitTerminal(rec, 'failed', {
        size: size || null,
        magicBytes: magicBytes || null,
        textHeadSample,
        error: msgOf(e),
        stage: 'archival',
        detail: '归档步（sha256 / 魔数 / 文本头 / 落盘）失败——浏览器下载本身可能已成功，如实标注 stage=archival',
      });
      return;
    }

    const decision = decideDownloadSavePolicy(size, rec.ext, this.sessionSavedBytes, this.limits, this.textWhitelist);
    let savedPath: string | null = null;
    let truncated = false;
    let sampleBytes: number | null = null;
    try {
      if (decision.policy === 'full') {
        const ref = this.sink.writeBlob(fs.readFileSync(absPath), { prefix: 'download', ext: rec.ext || 'bin' });
        savedPath = ref.file;
        this.sessionSavedBytes += size;
        this.saved.full++;
      } else if (decision.policy === 'sample') {
        const buf = readFirstBytes(absPath, Math.min(this.limits.sampleBytes, size));
        const ref = this.sink.writeBlob(buf, { prefix: 'download', ext: rec.ext || 'bin' });
        savedPath = ref.file;
        truncated = true;
        sampleBytes = buf.length;
        this.sessionSavedBytes += buf.length;
        this.saved.sample++;
      } else {
        this.saved.none++;
        if (/会话已落盘/.test(decision.reason)) this.fullSaveSkippedByQuota++;
      }
    } catch (e) {
      this.emitTerminal(rec, 'failed', {
        size,
        sha256,
        magicBytes,
        textHeadSample,
        error: msgOf(e),
        stage: 'archival',
        detail: '归档落盘失败（写入 raw/blobs/ 出错）',
      });
      return;
    }

    this.emitTerminal(rec, 'finished', {
      size,
      sha256,
      magicBytes,
      textHeadSample,
      savedPath,
      savePolicy: decision.policy,
      saveReason: decision.reason,
      truncated,
      sampleBytes,
    });
  }

  /** 宽限内没有 download 事件 → 如实记为可疑下载（浏览器拦截 / 另存为对话框无法捕获）。 */
  private onCandidateTimeout(url: string): void {
    if (this.stopped) return;
    const cand = this.candidates.get(url);
    if (cand && this.downloadHappenedAfter(url, cand.registeredAt)) {
      if (cand.timer) clearTimeout(cand.timer);
      this.candidates.delete(url);
      return;
    }
    this.settleSuspected(url);
  }

  /** 该 URL 在 `since` 之后是否真的派发过 download 事件（同一 URL 可被多次下载，须按时刻判定）。 */
  private downloadHappenedAfter(url: string, since: number): boolean {
    const at = this.lastDownloadAt.get(url);
    return typeof at === 'number' && at >= since;
  }

  private settleSuspected(url: string): void {
    const cand = this.candidates.get(url);
    if (!cand) return;
    if (cand.timer) clearTimeout(cand.timer);
    this.candidates.delete(url);
    if (this.downloadHappenedAfter(url, cand.registeredAt)) return;
    this.suspectedWithoutEvent++;
    const row = this.baseRow(
      {
        id: 'dl-suspected-' + String(++this.counter).padStart(5, '0'),
        url,
        suggestedFilename: null,
        ext: '',
        sourceType: this.detectSourceType(url, cand.info.method),
        requestSeq: cand.info.seq,
        requestResourceType: cand.info.resourceType,
        contentDisposition: cand.info.contentDisposition,
        triggerSeq: cand.triggerSeq,
        pageUrl: cand.info.pageUrl ?? '',
        startedSeq: null,
        settled: true,
      },
      'failed',
      {
        error: 'no-download-event',
        stage: 'browser',
        suspected: true,
        detail:
          '响应带 Content-Disposition 但未派发 download 事件（浏览器拦截 sandbox 下载 / 「另存为」对话框无法捕获）' +
          '——如实记录可疑下载，不假装已捕获',
      },
    );
    this.bySourceType[String(row.sourceType)] = (this.bySourceType[String(row.sourceType)] ?? 0) + 1;
    this.sink.emit(row);
  }

  /** 终态行（同一 `downloadId`，`state` 承载生命周期；带 `follows` 回指 started 行 seq）。 */
  private emitTerminal(rec: DownloadRec, state: DownloadState, extra: Record<string, unknown>): void {
    if (rec.settled) return;
    rec.settled = true;
    this.inflight.delete(rec.id);
    const row = this.baseRow(rec, state, Object.assign({ follows: rec.startedSeq }, extra));
    this.sink.emit(row);
  }

  /** started 行（立即落线，时间锚点不丢）。 */
  private emitRow(rec: DownloadRec, state: DownloadState, extra: Record<string, unknown>): number | null {
    return this.sink.emit(this.baseRow(rec, state, extra));
  }

  /**
   * 行构造（**每次生命周期行都带齐全部必记字段**：未知值如实写 null，不留空、不省略）。
   * 必记字段（票 10 checklist②）：downloadId / url / suggestedFilename / suggestedFilenameRedacted /
   * sourceType / triggerSeq / requestSeq / size / sha256 / magicBytes / textHeadSample / savedPath /
   * error / stage（+ 生命周期 `state`）。
   */
  private baseRow(rec: DownloadRec, state: DownloadState, extra: Record<string, unknown>): TimelineRowInput {
    this.counts[state]++;
    const row: TimelineRowInput = {
      kind: 'download.record',
      ts: Date.now(),
      page: { url: rec.pageUrl, title: '' },
      state,
      downloadId: rec.id,
      url: rec.url,
      suggestedFilename: rec.suggestedFilename,
      suggestedFilenameRedacted: previewRedactedFilename(rec.suggestedFilename ?? ''),
      sourceType: rec.sourceType,
      ext: rec.ext || null,
      triggerSeq: rec.triggerSeq,
      requestSeq: rec.requestSeq,
      requestResourceType: rec.requestResourceType,
      contentDisposition: rec.contentDisposition,
      size: null,
      sha256: null,
      magicBytes: null,
      textHeadSample: null,
      savedPath: null,
      error: null,
      stage: null,
    };
    Object.assign(row, extra);
    return row;
  }
}

// ------------------------------------------------------------------ 工具
function msgOf(e: unknown): string {
  return (e as Error)?.message ? String((e as Error).message) : String(e);
}

/** 同步读前 n 字节（n = 0 时返回空 Buffer）。 */
function readFirstBytes(absPath: string, n: number): Buffer {
  if (n <= 0) return Buffer.alloc(0);
  const fd = fs.openSync(absPath, 'r');
  try {
    const buf = Buffer.alloc(n);
    const read = fs.readSync(fd, buf, 0, n, 0);
    return buf.subarray(0, read);
  } finally {
    fs.closeSync(fd);
  }
}

function readFirstBytesHex(absPath: string, n: number): string {
  return readFirstBytes(absPath, n).toString('hex');
}

function readFirstBytesUtf8(absPath: string, n: number): string {
  return readFirstBytes(absPath, n).toString('utf8');
}

/** 流式 sha256（避免把大文件整块读进内存）。 */
function sha256File(absPath: string): string {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(absPath, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    let pos = 0;
    for (;;) {
      const read = fs.readSync(fd, buf, 0, buf.length, pos);
      if (read <= 0) break;
      h.update(buf.subarray(0, read));
      pos += read;
    }
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}
