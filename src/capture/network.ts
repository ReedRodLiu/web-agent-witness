/**
 * capture/network.ts — 页面网络采集通道（票 04；spec §2.3 / docs/schema-v0.1.md F5）
 *
 * 定位（与 `capture/transport.ts` 严格区分）：
 *  - 本模块抓的是**被采集页面自身的网络事实**（`net.*`），是票 04 的主战场；
 *  - `capture/transport.ts` 是**采集器自身事件出口**的传输层（binding / fetch 回退），不在此列。
 *
 * 通道分工（spec §2.3，F5 冻结语义）：
 *  - **主通道 = Playwright 高层事件**（`request` / `response` / `requestfinished` / `requestfailed`）：
 *    负责 `net.request` / `net.response` / `net.failed` 的落行与 body 读取；
 *  - **增强通道 = raw CDP `Network` 会话**（每 page 一个 `newCDPSession`）：
 *    ① 请求/响应的 **CDP 原始刻度** `tCDP{mono,wall}`（mono→epoch 折算样本来源）；
 *    ② **WebSocket 帧级** `webSocket*` 事件（Playwright 帧事件无时间戳，02 §3 定案走 CDP）；
 *    ③ **SSE 逐条消息** `eventSourceMessageReceived`（Playwright 层看不到，02 §4.2）。
 *  - **注入 patch 不作主通道**：只观察不改动浏览器网络行为（不 `route` / 不重放 / 不改请求）。
 *
 * 冻结值（spec §7，不得擅改；仅暴露内部构造注入点供测试）：
 *  - 元数据白名单 = `xhr` / `fetch` / `document` / `eventsource`；
 *  - body 白名单 = `xhr` / `fetch` / `eventsource`（**F5 字面**；schema §4 F5 与 02 §4.2 一致，
 *    明示「`document` 只记元数据」——spec §2.3 把 document 也写进 body 白名单属表述冲突，已登记上报）；
 *  - 逐请求 body 上限 `10MB`；body **可靠读取上界 `5MB`**（≤5MB 可靠、≥10MB 可能被 inspector 逐出）；
 *  - 会话 body 软配额 `200MB`（**提醒不强制丢**，18 定案）；
 *  - 会话 **net 元数据**软配额 `50MB`（spec §2.12「net 元数据提醒 50MB」，**提醒不强制丢**）：
 *    累计已落行的 `net.request` / `net.response` 行体积（元数据体积）达阈值即记 `net.quota`
 *    （`action: notify-only`）——这只是提醒 + 记码，**不丢弃、不降采样**已采集的元数据。
 *    与 `body.session-quota`（**body 配额**，落在 `net.body` 行）是**两回事**：
 *    本码度量的是**元数据行**（请求/响应行）的体积，`body.session-quota` 度量的是**响应/请求体**字节。
 *  - 内联上限 `256KB`（schema §2 负载规则）——body 一律外置 `raw/blobs/body/`，行内只留
 *    `ref{file,sha256,size}`（F7）；WS 超大帧按同一内联上限截断。
 *
 * 落行时机（F5 + 工单 08 additive 澄清）：
 *  - `net.request` 在 `request` 事件落行；
 *  - `net.response` **在 `requestfinished` 落行**并含完整 `timing{start,requestStart,responseStart,responseEnd}`
 *    （epoch ms）——`request` 事件时刻 `timing()` 不可得（startTime=−1 实证）；
 *  - `requestfailed` → `net.failed`；
 *  - **只拿到 response、始终没有 `requestfinished` 的请求**（下载请求 / SSE 这类永不结束的流）：
 *    由 `flush()` 在收尾时补一行 `net.response`，带 `noRequestFinished:true` 如实标注——
 *    这既是「每次白名单交互都有 net.request + net.response」的兜底，也是「下载请求无 requestfinished」
 *    现象的如实记录（`download.record` 本体归票 10，**本票不实现**）。
 *
 * 降级（不静默失败）：
 *  - 越界 / 读取失败一律经 `onDegrade` 登记（码表见 `capture/degrade.ts`，18 定案冻结 14 码）：
 *    `body.cap-10mb`（> 逐请求上限）/ `body.evicted`（> 可靠读取上界，或读取真的失败）/
 *    `body.session-quota`（会话累计超软配额，提醒不强制丢）；同时在 `net.body` 行上落
 *    `truncated:true` + `reason`，读档方不靠日志也能看到「这里丢了什么、为什么」。
 *
 * 时钟纪律（schema §3 / spec §2.13）：
 *  - 信封 `ts` 恒为 **epoch 毫秒主轴**；`tCDP{mono,wall}` 平铺保留 **CDP 原始刻度**；
 *  - CDP 只有 monotonic 时（WS 帧 / SSE 消息 / `responseReceived`），`wall` 由「本 target 的
 *    mono→epoch offset 中位数（`requestWillBeSent` 的 wallTime×1000 − timestamp×1000 逐请求采样）」
 *    折算，绝不用 `recv` 顶替（F6）。
 *
 * 通用框架纪律（硬约束③）：本文件不含任何靶场选择器 / URL 特判 / DOM 假设 / 端口主机名硬编码；
 * 白名单按 **resourceType**（与站点无关）判定，CDP 事件按协议字段判定。
 *
 * ── 未验证边界（如实标注，票 04 checklist⑩：不得声称已验证）────────────────────────────────
 * WS / SSE 通道本票只在**本地靶场**（`fixture/server.js` 的 `/ws` 与 `/sse`：Node 原生 http 手写
 * RFC6455 握手与帧编解码、真实 `text/event-stream`）上取得过样本，走的是**真实 Chromium 网络栈与
 * 真实 CDP 事件**——协议机制成立，但**不是真实公网 WS/SSE 站点**的样本。因此：
 *  - 不得据本票声称「已在真实 WS/SSE 站点验证」；该命题归 spec §8 未验证项，需真实站点样本另跑；
 *  - 公网站点常见的额外形态（子协议协商、扩展、压缩扩展 permessage-deflate、大帧分片、wss/TLS、
 *    SSE 断线重连 `Last-Event-ID`、跨域 WS）本票**未取证**，实现按协议字段通用处理但不作保证；
 *  - 无 CDP 增强会话（`cdpAttachFailures>0`）时 WS/SSE 通道整体缺失——manifest 统计如实计数，
 *    消费方不得把「0 帧」读成「页面没有帧」。
 * 同理，`body.cap-10mb` / `body.evicted` 两条降级码在本票由**注入的小阈值**触发（冻结默认值不变，
 * 见 `resolveNetLimits`）；真实 >5MB / >10MB body 的 inspector 逐出行为**未在本票实测**，
 * 归 spec §8 未验证项（「>3s 慢接口」「大 body 逐出」）。
 */
import type { BrowserContext, CDPSession, Page, Request, Response } from 'playwright';
import type { BlobRef, TimelineRowInput } from '../timeline/writer';
import { createSuppressEngine } from './suppress';

// ------------------------------------------------------------------ 冻结值（spec §7）
/** 元数据白名单（spec §2.3 / 票 04 checklist①）。 */
export const NET_CHANNEL_WHITELIST = ['xhr', 'fetch', 'document', 'eventsource'] as const;
/** body 白名单（F5 字面：xhr/fetch/eventsource；document 只记元数据）。 */
export const NET_BODY_WHITELIST = ['xhr', 'fetch', 'eventsource'] as const;
/**
 * 结果态触发白名单（票 08；19 定案 B 路径 + Ticket 22 carry-over「document 提交白名单」）：
 * 这些 resourceType 的响应结束点（`requestfinished`）挂 `why:'after-response'` 的「待观察」候选。
 * `document` 必须纳入——覆盖「表单提交整页刷新」路径；`eventsource` 是永不结束的流（无
 * `requestfinished` 语义），不在触发面内。
 */
export const RESULT_TRIGGER_RESOURCE_TYPES = ['xhr', 'fetch', 'document'] as const;
/** 逐请求 body 上限 10MB（spec §7）。 */
export const BODY_MAX_BYTES_DEFAULT = 10 * 1024 * 1024;
/** body 可靠读取上界 5MB（18 实测：≤5MB 可靠、≥10MB 可能被 inspector 逐出）。 */
export const BODY_RELIABLE_BYTES_DEFAULT = 5 * 1024 * 1024;
/** 会话 body 软配额 200MB（18 定案：提醒不强制丢）。 */
export const BODY_SESSION_QUOTA_BYTES_DEFAULT = 200 * 1024 * 1024;
/**
 * 会话 **net 元数据**软配额 50MB（spec §2.12：net 元数据提醒阈值 50MB，**不自动丢**）。
 * 度量对象 = 累计已落行的 `net.request` / `net.response` 行的元数据体积（非 body 字节）。
 * 冻结默认值不变；测试可经 `AC_NET_LIMITS_JSON` 注入小阈值走同一代码路径。
 */
export const NET_META_QUOTA_BYTES_DEFAULT = 50 * 1024 * 1024;
/** body 读取超时（02 §4.4：读取一律带超时，绝不无限挂起）。 */
export const BODY_READ_TIMEOUT_MS_DEFAULT = 30 * 1000;
/** 行内内联上限（schema §2 负载规则：256KB；超限外置 `blobs/`）。 */
export const INLINE_MAX_BYTES = 256 * 1024;
/** SSE 单条消息内联上限（复用 A 类 4000 截断冻结值，spec §7）。 */
export const SSE_DATA_INLINE_MAX = 4000;
/**
 * 请求侧 Cookie 补捕获的**有界等待**（票 11；13 定案「走 context.cookies() 补捕获，有微小时间差，接受」）：
 * Playwright `request.headers()` 不暴露浏览器自动附加的 Cookie，须异步 `context.cookies(url)` 补采。
 * `net.request` 行落盘前至多等这么久（本地 CDP 往返 1–5ms 量级；超时则该行如实缺该字段，不伪造）。
 * 代码内常量（非冻结值）；响应事件先到时仍按既有保序逻辑同步补落 request 行（Cookie 字段如实缺省）。
 */
export const REQUEST_COOKIE_WAIT_MS = 250;
/** 请求侧 Cookie 的行内形态（票 11 additive：`[{name, value}]`，value 在写盘前由统一引擎落指纹）。 */
export interface RequestCookiePair {
  name: string;
  value: string;
}
/**
 * CDP 配对宽限（实现细节，非冻结值）：Playwright 高层事件与 raw CDP 事件走**两条独立 CDP 会话**，
 * Chromium 实测把 `Network.requestWillBeSent` 晚于 Playwright `request` 事件投递（差一两轮任务队列）。
 * 故「Playwright 先到」时先挂起该请求，等 CDP 事件到达即补全 `tCDP{mono,wall}`/`frameId` 后落行；
 * 超过本宽限仍无 CDP 事件（会话不可用 / 事件缺失）则如实落行并计入 `tCdpUnmatched`（不静默、不伪造刻度）。
 */
export const CDP_PAIR_GRACE_MS = 100;

export interface NetLimits {
  maxBodyBytes: number;
  reliableBodyBytes: number;
  sessionBodyQuotaBytes: number;
  bodyReadTimeoutMs: number;
  /** 会话 net 元数据软配额（冻结默认 50MB；提醒不强制丢）。 */
  sessionMetaQuotaBytes: number;
}

export const DEFAULT_NET_LIMITS: NetLimits = {
  maxBodyBytes: BODY_MAX_BYTES_DEFAULT,
  reliableBodyBytes: BODY_RELIABLE_BYTES_DEFAULT,
  sessionBodyQuotaBytes: BODY_SESSION_QUOTA_BYTES_DEFAULT,
  bodyReadTimeoutMs: BODY_READ_TIMEOUT_MS_DEFAULT,
  sessionMetaQuotaBytes: NET_META_QUOTA_BYTES_DEFAULT,
};

/** body 采集策略决策（纯函数；真实采集路径与本函数共用同一实现，便于边界单测）。 */
export interface BodyPolicyDecision {
  action: 'capture' | 'cap-10mb' | 'evicted';
  reason: string;
}

/**
 * 逐请求 body 策略（spec §2.3 判据⑧「越界走降级码而非静默失败」）：
 *  - `size > maxBodyBytes`            → `cap-10mb`（不读，避免挂起）；
 *  - `reliableBodyBytes < size ≤ max` → `evicted`（inspector 可能已逐出，不读、也不谎报为「读到了」）；
 *  - `size ≤ reliableBodyBytes`       → `capture`（可靠区，正常读取）；
 *  - 体积未知（无 Content-Length）     → `capture`（尝试读取，失败再按 `evicted` 登记）。
 */
export function decideBodyPolicy(knownSize: number | null, limits: NetLimits): BodyPolicyDecision {
  if (typeof knownSize === 'number' && Number.isFinite(knownSize)) {
    if (knownSize > limits.maxBodyBytes) {
      return {
        action: 'cap-10mb',
        reason: '体积 ' + knownSize + ' > 逐请求上限 ' + limits.maxBodyBytes + '（冻结值 10MB）',
      };
    }
    if (knownSize > limits.reliableBodyBytes) {
      return {
        action: 'evicted',
        reason:
          '体积 ' + knownSize + ' > 可靠读取上界 ' + limits.reliableBodyBytes +
          '（冻结值 5MB；≥10MB 可能被 inspector 逐出）——不读取，如实记降级码',
      };
    }
  }
  return { action: 'capture', reason: '体积 ' + (knownSize ?? 'unknown') + ' 在可靠读取区间内' };
}

// ------------------------------------------------------------------ Cookie 观测（票 09 storage 通道联动）
/**
 * 网络层观测到的 Cookie（来源 = 响应头 `Set-Cookie`）。
 * 这是「双来源合并去重」里的**网络侧来源**：与 CDP `Network.getCookies` 按 `name|domain|path` 同身份合并，
 * 同一 Cookie 不产生重复行（票 09；本观测只取身份与值，值形态由 storage 通道按 ADR-0002 落指纹）。
 */
export interface CookieObservation {
  name: string;
  value: string;
  domain: string;
  path: string;
}

/** Cookie 观测身份键（与 storage 通道合并口径一致：name + domain(去前导点/小写) + path）。 */
export function cookieObservationKey(name: unknown, domain: unknown, path: unknown): string {
  const d = String(domain ?? '')
    .replace(/^\./, '')
    .toLowerCase();
  const p = String(path ?? '');
  return String(name ?? '') + '|' + d + '|' + (p.startsWith('/') ? p : '/');
}

/**
 * 解析响应头 `Set-Cookie`（可含多条，以换行分隔）为 Cookie 观测。
 * 缺 `domain` 时回落请求 URL 的 hostname；缺 `path` 时按 RFC 默认 `/`（`domain`/`path` 只用于身份合并，
 * 不是权威 Cookie 属性——权威清单归 CDP `Network.getCookies`）。
 */
export function parseSetCookie(header: string, requestUrl: string): CookieObservation[] {
  const out: CookieObservation[] = [];
  if (!header) return out;
  for (const part of String(header).split(/\r?\n/)) {
    const segs = part.split(';');
    const nv = segs.shift() ?? '';
    const eq = nv.indexOf('=');
    if (eq <= 0) continue;
    const name = nv.slice(0, eq).trim();
    const value = nv.slice(eq + 1).trim();
    if (!name) continue;
    let domain = '';
    let path = '';
    for (const s of segs) {
      const i = s.indexOf('=');
      const k = (i >= 0 ? s.slice(0, i) : s).trim().toLowerCase();
      const v = i >= 0 ? s.slice(i + 1).trim() : '';
      if (k === 'domain' && v) domain = v;
      else if (k === 'path' && v) path = v;
    }
    if (!domain) {
      try {
        domain = new URL(requestUrl).hostname;
      } catch {
        domain = '';
      }
    }
    out.push({
      name,
      value,
      domain: domain.replace(/^\./, '').toLowerCase(),
      path: path || '/',
    });
  }
  return out;
}

/** 行落盘出口（capture-child 提供；行一律经首行门 + TimelineWriter，绝不绕开写盘出口）。 */
export interface NetworkSink {
  /** 提交一行，返回已分配的 seq（未落盘 / 尚在启动窗口缓冲时返回 null）。 */
  emit(input: TimelineRowInput): number | null;
  /** 大负载外置（`raw/blobs/`），行内只留 ref。`mime` 供 capture-time 引擎判定高危 MIME（票 11）。 */
  writeBlob(content: Buffer | string, opts?: { prefix?: string; ext?: string; mime?: string }): BlobRef;
}

export interface NetworkCaptureOptions {
  /** 内部构造注入点（测试用；冻结默认值不变）。 */
  limits?: Partial<NetLimits>;
  /** 网络摘要里的 page URL 使用与其他采集产物相同的 capture-time 出口。 */
  sanitizeUrl?: (rawUrl: string) => string;
  /** body 白名单（默认 F5 冻结三型；可覆盖，默认值不变）。 */
  bodyWhitelist?: readonly string[];
  /** 降级登记出口（写入 `manifest.degrade[]`）。 */
  onDegrade?: (code: string, reason: string, action: string) => void;
  /** 告警出口（可选，便于排查）。 */
  onWarn?: (message: string) => void;
  /**
   * 「预期下载」通知（票 10）：响应带 `Content-Disposition: attachment` 的**导航请求**到达时回调。
   * 收方（`DownloadCapture`）据此把该 URL 标为预期下载——后续 `requestfailed(net::ERR_ABORTED)` 即带
   * `expectedDownload` 语义标注、且若始终无 download 事件可如实记为可疑下载。不改变任何抓取行为。
   */
  onDownloadCandidate?: (info: {
    url: string;
    seq: number | null;
    method: string | null;
    resourceType: string | null;
    contentDisposition: string;
    pageUrl?: string;
  }) => void;
  /**
   * 「白名单响应结束」通知（票 08；19 定案 B 路径的挂接点）：`requestfinished` 落行点处、
   * 且 `resourceType ∈ RESULT_TRIGGER_RESOURCE_TYPES`（xhr / fetch / document）时回调。
   * 收方（capture-child → `SnapshotCapture.afterResponse`）据此挂 `why:'after-response'` 的
   * 「待观察」快照候选。纯通知，不改变任何抓取行为。
   */
  onResponseFinished?: (info: {
    page: Page;
    /** 响应 URL（net.response 行同源）。 */
    url: string;
    resourceType: string;
    /** 对应 `net.request` 行的 seq（未定序时 null）。 */
    requestSeq: number | null;
  }) => void;
}

/** 内部：一个 Playwright 请求的采集上下文。 */
interface ReqState {
  requestId: string; // 本 run 内唯一的请求短 id（net.body.for 指向它）
  seq: number | null; // net.request 行已落盘时的 seq
  rowEmitted: boolean;
  url: string;
  method: string;
  resourceType: string;
  pageId: string;
  frameId: string | null;
  cdpRequestId: string | null;
  tCDPReq: { mono: number; wall: number } | null;
  tCDPResp: { mono: number; wall: number } | null;
  fromDiskCache: boolean | null;
  response: Response | null;
  finished: boolean;
  /** net.response 行是否已落（收尾兜底据此判断：先 finished 后被收尾抢先的请求不得丢行）。 */
  responseEmitted: boolean;
  /** `request.isNavigationRequest()`（在请求事件时刻取样）。 */
  isNav: boolean;
  /** 到达序「最近操作」标注必须在**事件时刻**取样（落行可能因 CDP 配对延后，不得污染语义）。 */
  byActionSeq: number | null;
  /** 响应事件时刻的「最近操作」标注（net.response / 响应体行使用）。 */
  respActionSeq: number | null;
  postData: string | null;
  postDataBuf: Buffer | null;
  requestHeaders: Record<string, string>;
  /** 请求侧 Cookie 补捕获（票 11）：`context.cookies(url)` 结果（原始值仅在内存；写盘前由统一引擎落指纹）。 */
  requestCookies: RequestCookiePair[] | null;
  cookiesPromise: Promise<void> | null;
  rowScheduled: boolean;
  /** 调度落行完成信号（票 11）：响应/失败行落盘前据此保序等待（net.response 恒后于其 net.request）。 */
  rowEmittedPromise: Promise<void> | null;
}

/** 内部：一个 page 的 CDP 会话状态。 */
interface PageState {
  page: Page;
  pageId: string;
  cdp: CDPSession | null;
  /** CDP 原始刻度样本（offsetMs = wall×1000 − mono×1000），mono→epoch 折算取中位数。 */
  offsets: number[];
  /** key(url|method|resourceType) → FIFO 的 CDP 请求记录（CDP 事件先到时暂存，等 Playwright 请求认领）。 */
  pending: Map<string, Array<{ cdpRequestId: string; mono: number; wall: number; frameId: string | null }>>;
  /** key → FIFO 的待落行请求（Playwright 事件先到时挂起，等 CDP 事件补全原始刻度）。 */
  waiting: Map<string, ReqState[]>;
  /** cdpRequestId → 最近一次 CDP 事件（响应刻度 / 缓存来源）。 */
  byCdpId: Map<string, { respMono?: number; respWall?: number; fromDiskCache?: boolean; frameId?: string | null; url?: string }>;
  /** WS：cdp requestId → { url, offsetMs }（帧时间戳靠握手样本折算）。 */
  ws: Map<string, { url: string; offsetMs: number | null; opened: boolean }>;
  reqCounter: number;
  inflight: Map<Request, ReqState>;
  /** 已拿到 response 但尚无 requestfinished/requestfailed（收尾兜底补 net.response）。 */
  awaitingFinish: Set<Request>;
}

/** CDP resourceType → Playwright resourceType（配对判定用；未知类型原样小写）。 */
function cdpTypeToResourceType(type: string | undefined): string {
  if (!type) return '';
  const t = type.toLowerCase();
  if (t === 'xhr') return 'xhr';
  if (t === 'fetch') return 'fetch';
  if (t === 'document') return 'document';
  if (t === 'eventsource') return 'eventsource';
  return t;
}

/** 类型化 CDP 事件订阅（避免 `any` 逃逸：负载类型在此收敛）。 */
function onCdp<T>(session: CDPSession, event: string, handler: (payload: T) => void): void {
  (session as unknown as { on(ev: string, cb: (payload: unknown) => void): void }).on(event, (payload) => {
    try {
      handler(payload as T);
    } catch {
      /* 单条 CDP 事件处理异常不影响整体采集 */
    }
  });
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function headerSize(headers: Record<string, string>): number | null {
  const cl = headers['content-length'];
  if (!cl) return null;
  const n = Number(cl);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function mimeOf(headers: Record<string, string>): string {
  return String(headers['content-type'] ?? '');
}

function isTextualMime(mime: string): boolean {
  return /json|text|xml|javascript|html|csv|urlencoded|graphql/i.test(mime);
}

// ---- CDP 事件负载（只取本模块用到的字段；按协议原文对齐）----
interface WsCreated { requestId: string; url: string }
interface WsHandshakeRequest { requestId: string; timestamp: number; wallTime: number }
interface WsHandshakeResponse { requestId: string; timestamp: number; response?: { status: number } }
interface WsFrame { requestId: string; timestamp: number; response?: { opcode: number; mask?: boolean; payloadData: string } }
interface WsFrameError { requestId: string; timestamp: number; errorMessage: string }
interface WsClosed { requestId: string; timestamp: number }
interface CdpRequestWillBeSent {
  requestId: string;
  timestamp: number;
  wallTime: number;
  type?: string;
  frameId?: string;
  request: { url: string; method: string };
}
interface CdpResponseReceived {
  requestId: string;
  timestamp: number;
  frameId?: string;
  response: { status: number; fromDiskCache?: boolean };
}
/**
 * `Network.responseReceivedExtraInfo`：Chromium **只在** 该事件里给出含 `set-cookie` 的完整响应头
 * （Playwright `response.headers()` 与 `responseReceived.response.headers` 均被剥离 Set-Cookie——
 * 票 09 实测确认）。故「网络层 Cookie 观测」的取数点在这里。
 */
interface CdpResponseReceivedExtraInfo {
  requestId: string;
  headers?: Record<string, string>;
}
interface CdpEventSourceMessage {
  requestId: string;
  timestamp: number;
  eventName: string;
  eventId: string;
  data: string;
}

export class NetworkCapture {
  private readonly sink: NetworkSink;
  private readonly limits: NetLimits;
  private readonly bodyWhitelist: readonly string[];
  private readonly sanitizeUrl: (rawUrl: string) => string;
  private readonly onDegrade: (code: string, reason: string, action: string) => void;
  private readonly onWarn: (message: string) => void;
  private readonly onDownloadCandidate: (info: {
    url: string;
    seq: number | null;
    method: string | null;
    resourceType: string | null;
    contentDisposition: string;
    pageUrl?: string;
  }) => void;
  private readonly onResponseFinished: (info: {
    page: Page;
    url: string;
    resourceType: string;
    requestSeq: number | null;
  }) => void;
  private readonly pages: PageState[] = [];
  private readonly attachPromises = new Map<Page, Promise<void>>();
  private stopped = false;
  /** 到达序「最近操作」标注（capture-child 在 action.* 行落盘后更新；**非因果断言**）。 */
  private lastActionSeq: number | null = null;
  private readonly reqSeqByRequestId = new Map<string, number>();
  /** 原始 URL → 最近一次 `net.request` 行事实（票 10：下载 URL 相等配对；失败请求被移出 inflight 后仍可查）。 */
  private readonly reqByUrl = new Map<string, { seq: number | null; method: string; resourceType: string }>();
  /** 已配对下载的 URL（票 10）：其 `ERR_ABORTED` 是预期行为，带 `expectedDownload` 标注、不计入普通失败。 */
  private readonly expectedDownloadUrls = new Set<string>();
  /** 网络层 Set-Cookie 观测（票 09 storage 通道的「网络侧来源」；按身份去重）。 */
  private readonly setCookieObservations = new Map<string, CookieObservation>();
  private sessionBodyBytes = 0;
  private sessionQuotaHit = false;
  /** 累计已落行的 net.request / net.response 元数据体积（字节）。 */
  private sessionMetaBytes = 0;
  private metaQuotaHit = false;
  private pageCounter = 0;
  private cdpAttachFailures = 0;
  private tCdpUnmatched = 0;
  private noRequestFinished = 0;
  private bodyReadFailures = 0;
  private expectedDownloadAborted = 0;
  /** 请求侧 Cookie 补捕获生效的行数（票 11；additive 只出事实）。 */
  private requestCookieRows = 0;
  /**
   * 在途请求数（白名单通道内、已 `request` 未 `finished`/`failed` 的请求）。
   * 用途：**稳定判据的「网络在途」输入**（票 05 `snapshot.ts` 的 settle 轮询）——页面还在发请求时不拍照。
   */
  private inflightCount = 0;
  private readonly stats = {
    request: 0,
    response: 0,
    failed: 0,
    bodies: 0,
    wsOpen: 0,
    wsFrame: 0,
    wsClose: 0,
    sseMsg: 0,
  };

  constructor(sink: NetworkSink, opts?: NetworkCaptureOptions) {
    this.sink = sink;
    this.limits = { ...DEFAULT_NET_LIMITS, ...(opts?.limits ?? {}) };
    this.bodyWhitelist = opts?.bodyWhitelist ?? NET_BODY_WHITELIST;
    this.sanitizeUrl = opts?.sanitizeUrl ?? createSuppressEngine().captureUrl;
    this.onDegrade = opts?.onDegrade ?? (() => {});
    this.onWarn = opts?.onWarn ?? (() => {});
    this.onDownloadCandidate = opts?.onDownloadCandidate ?? (() => {});
    this.onResponseFinished = opts?.onResponseFinished ?? (() => {});
  }

  get effectiveLimits(): NetLimits {
    return { ...this.limits };
  }

  /** 在途请求数（稳定判据「网络在途」输入；票 05 的快照 settle 轮询消费）。 */
  get inflightRequests(): number {
    return this.inflightCount;
  }

  /** 到达序「最近操作」标注来源（非因果；spec §B 不变量 7）。 */
  noteActionSeq(seq: number): void {
    this.lastActionSeq = seq;
  }

  /** `net.request` 行落盘后回填 seq（供 `net.body.forSeq` 指向）。 */
  noteRequestSeq(requestId: string, seq: number): void {
    this.reqSeqByRequestId.set(requestId, seq);
  }

  /**
   * 按 **原始 URL 相等** 查最近一次 `net.request` 行事实（票 10 下载配对用）。
   * 用独立索引而非 `inflight`：下载请求会在 `requestfailed` 后移出 `inflight`，而 `download` 事件在其之后到达。
   */
  findRequestByUrl(url: string): { seq: number | null; method: string | null; resourceType: string | null } | null {
    const hit = this.reqByUrl.get(url);
    return hit ? { seq: hit.seq, method: hit.method, resourceType: hit.resourceType } : null;
  }

  /** 标记「该 URL 的失败是已配对下载的预期行为」（票 10）。 */
  noteExpectedDownload(url: string): void {
    if (url) this.expectedDownloadUrls.add(url);
  }

  /** 网络层 Cookie 观测（票 09）：按身份（name|domain|path）去重后的 Set-Cookie 事实。 */
  cookieObservations(): CookieObservation[] {
    return [...this.setCookieObservations.values()];
  }

  private observeSetCookies(url: string, headers: Record<string, string | undefined>): void {
    const raw = headers['set-cookie'];
    if (!raw) return;
    for (const obs of parseSetCookie(String(raw), url)) {
      const key = cookieObservationKey(obs.name, obs.domain, obs.path);
      if (!this.setCookieObservations.has(key)) this.setCookieObservations.set(key, obs);
    }
  }

  /** 逐 page 接线（幂等：同一 page 重复调用返回同一 Promise）。
   *  主通道 = Playwright 高层事件；增强通道 = 每页 CDP 会话（tCDP/WS/SSE）。
   *  调用方应在首个导航**之前** await 它，否则首个文档请求可能赶在 `Network.enable` 之前（tCDP 缺失，如实计数）。 */
  attach(page: Page): Promise<void> {
    const existing = this.attachPromises.get(page);
    if (existing) return existing;
    const p = this.doAttach(page);
    this.attachPromises.set(page, p);
    return p;
  }

  private async doAttach(page: Page): Promise<void> {
    if (this.stopped) return;
    const state: PageState = {
      page,
      pageId: 'p' + this.pageCounter++,
      cdp: null,
      offsets: [],
      pending: new Map(),
      waiting: new Map(),
      byCdpId: new Map(),
      ws: new Map(),
      reqCounter: 0,
      inflight: new Map(),
      awaitingFinish: new Set(),
    };
    this.pages.push(state);

    page.on('request', (req) => this.onRequest(state, req));
    page.on('response', (res) => this.onResponse(state, res));
    page.on('requestfinished', (req) => this.onFinished(state, req));
    page.on('requestfailed', (req) => this.onFailed(state, req));

    try {
      const cdp = await page.context().newCDPSession(page);
      state.cdp = cdp;
      this.attachCdp(state, cdp);
      await cdp.send('Network.enable', {});
    } catch (e) {
      // 增强通道不可用：元数据主通道不受影响；tCDP/WS/SSE 缺失如实计数（不静默）
      this.cdpAttachFailures++;
      this.onWarn('CDP 增强通道接线失败（tCDP/WS/SSE 将缺失）：' + ((e as Error)?.message ?? e));
    }
  }

  /** 收尾：停止接收新事件，并为「只到 response、未到 requestfinished」的请求补 net.response。 */
  flush(): void {
    this.stopped = true;
    // 收尾后不再有「在途」概念（稳定判据随即停止等待）：清零，避免残留计数误导 settle 判定。
    this.inflightCount = 0;
    for (const state of this.pages) {
      // 仍未落行的 net.request（配对宽限内被收尾抢先）：如实补落，不丢行（tCDP 缺失已计数）
      for (const arr of Array.from(state.waiting.values())) {
        for (const st of arr) {
          if (st.rowEmitted) continue;
          this.tCdpUnmatched++;
          this.emitRequestRow(state, st);
        }
      }
      state.waiting.clear();
      // 已 finished（requestfinished 已到）但 net.response 行尚未落盘（sizes 异步间隙被收尾抢先）
      // → 必须补落，不静默丢行。注意：仍**未** finished 的流式请求（SSE / 下载）走下面的兜底分支，
      // 带 `noRequestFinished:true` 如实标注，不得混为一谈。
      for (const st of Array.from(state.inflight.values())) {
        if (st.finished && st.response && !st.responseEmitted) {
          if (!st.rowEmitted) {
            this.tCdpUnmatched++;
            this.emitRequestRow(state, st);
          }
          this.emitResponse(state, st, {});
          state.awaitingFinish.delete(st.response.request());
        }
      }
      for (const req of Array.from(state.awaitingFinish)) {
        const st = state.inflight.get(req);
        if (!st || !st.response || st.responseEmitted) continue;
        this.noRequestFinished++;
        this.emitResponse(state, st, { noRequestFinished: true });
        state.awaitingFinish.delete(req);
      }
    }
  }

  /** manifest 用真实统计（只出事实，不下结论）。 */
  summary(): Record<string, unknown> {
    const offsets: number[] = [];
    for (const p of this.pages) offsets.push(...p.offsets);
    return {
      ...this.stats,
      bodiesBytes: this.sessionBodyBytes,
      sessionQuotaHit: this.sessionQuotaHit,
      metaBytes: this.sessionMetaBytes,
      metaQuotaHit: this.metaQuotaHit,
      noRequestFinished: this.noRequestFinished,
      expectedDownload: this.expectedDownloadAborted,
      requestCookieRows: this.requestCookieRows,
      bodyReadFailures: this.bodyReadFailures,
      tCdpUnmatched: this.tCdpUnmatched,
      cdpAttachFailures: this.cdpAttachFailures,
      cdpOffsetMedianMs: median(offsets),
      cdpOffsetSamples: offsets.length,
      // 页面归属（F3：manifest 记 pageId→url；多标签归属细化归票 17）
      pages: this.pages.map((p) => ({ pageId: p.pageId, url: this.summaryUrl(p.page) })),
      limits: { ...this.limits },
      whitelist: [...NET_CHANNEL_WHITELIST],
      bodyWhitelist: [...this.bodyWhitelist],
    };
  }

  // ============================================================ 主通道：Playwright 高层事件
  private safeUrl(page: Page): string {
    try {
      return page.url() || '';
    } catch {
      return '';
    }
  }

  /** A sanitizer failure must omit the URL instead of returning its raw value. */
  private summaryUrl(page: Page): string {
    try {
      return this.sanitizeUrl(this.safeUrl(page));
    } catch {
      return '';
    }
  }

  private pageRef(state: PageState): { url: string; title: string } {
    return { url: this.safeUrl(state.page), title: '' };
  }

  private pairKey(url: string, method: string, type: string): string {
    return url + '|' + method + '|' + type;
  }

  private onRequest(state: PageState, req: Request): void {
    if (this.stopped) return;
    let resourceType = '';
    let url = '';
    let method = '';
    try {
      resourceType = req.resourceType();
      url = req.url();
      method = req.method();
    } catch {
      return;
    }
    if (!(NET_CHANNEL_WHITELIST as readonly string[]).includes(resourceType)) return;

    let headers: Record<string, string> = {};
    let postData: string | null = null;
    let postDataBuf: Buffer | null = null;
    let isNav = false;
    try { headers = req.headers(); } catch { /* 头不可得：留空对象，不伪造 */ }
    try { postData = req.postData(); } catch { postData = null; }
    try { postDataBuf = req.postDataBuffer(); } catch { postDataBuf = null; }
    try { isNav = req.isNavigationRequest(); } catch { isNav = false; }

    const st: ReqState = {
      requestId: 'r' + ++state.reqCounter,
      seq: null,
      rowEmitted: false,
      url,
      method,
      resourceType,
      pageId: state.pageId,
      frameId: null,
      cdpRequestId: null,
      tCDPReq: null,
      tCDPResp: null,
      fromDiskCache: null,
      response: null,
      finished: false,
      responseEmitted: false,
      isNav,
      byActionSeq: this.lastActionSeq,
      respActionSeq: null,
      postData,
      postDataBuf,
      requestHeaders: headers,
      requestCookies: null,
      cookiesPromise: null,
      rowScheduled: false,
      rowEmittedPromise: null,
    };
    state.inflight.set(req, st);
    this.inflightCount++;
    // 票 11：请求侧 Cookie 补捕获（13 定案④）——`request.headers()` 不暴露自动附加 Cookie，
    // 异步 `context.cookies(url)` 补采；`net.request` 行落盘前经 scheduleRequestRow 有界等待。
    this.captureRequestCookies(state, st);

    const key = this.pairKey(url, method, resourceType);
    if (!state.cdp) {
      // 无 CDP 增强会话：走同一调度落行（tCDP 缺失如实计数；不挂起等待永不到来的事件）
      this.tCdpUnmatched++;
      this.scheduleRequestRow(state, st);
      return;
    }
    const queue = state.pending.get(key);
    if (queue && queue.length) {
      const hit = queue.shift()!;
      if (!queue.length) state.pending.delete(key);
      this.applyCdpHit(state, st, hit);
      this.scheduleRequestRow(state, st);
      return;
    }
    // Playwright 事件先到（实测常见）：挂起等 CDP 事件补全原始刻度；超宽限则如实落行。
    const waiters = state.waiting.get(key) ?? [];
    waiters.push(st);
    state.waiting.set(key, waiters);
    const timer = setTimeout(() => {
      // 等待簿记先行清理（请求行可能已被下载候选等路径同步补落——不重复计数/落行）
      const arr = state.waiting.get(key);
      if (arr) {
        const i = arr.indexOf(st);
        if (i >= 0) arr.splice(i, 1);
        if (!arr.length) state.waiting.delete(key);
      }
      if (st.rowEmitted) return;
      this.tCdpUnmatched++;
      this.scheduleRequestRow(state, st);
    }, CDP_PAIR_GRACE_MS);
    if (typeof timer.unref === 'function') timer.unref();
  }

  /**
   * 请求侧 Cookie 补捕获（票 11）：异步取 `context.cookies(url)`，存原始对（**仅内存**；
   * 写盘前由统一引擎把 value 落为 `sha256:前8` 指纹，原值永不落盘）。失败如实留 null（不伪造）。
   */
  private captureRequestCookies(state: PageState, st: ReqState): void {
    let context: BrowserContext | null = null;
    try {
      context = state.page.context();
    } catch {
      context = null;
    }
    if (!context || typeof context.cookies !== 'function' || !st.url) return;
    st.cookiesPromise = context
      .cookies(st.url)
      .then((list) => {
        st.requestCookies = (list ?? [])
          .map((c) => ({ name: String(c?.name ?? ''), value: String(c?.value ?? '') }))
          .filter((c) => c.name);
      })
      .catch(() => {
        st.requestCookies = null; // 补捕获失败：该行如实缺该字段，不伪造
      });
  }

  /**
   * `net.request` 行落盘调度（票 11）：等请求侧 Cookie 补捕获（有界 `REQUEST_COOKIE_WAIT_MS`）后落行。
   * 保序不变量不受影响——`onResponse` / `onFailed` / `flush` 仍按既有逻辑**同步**补落 request 行
   * （彼时 Cookie 若尚未取到则该行如实缺字段）。重复调度 / 已落盘一律幂等。
   */
  private scheduleRequestRow(state: PageState, st: ReqState): void {
    if (st.rowScheduled || st.rowEmitted) return;
    st.rowScheduled = true;
    let resolveEmitted: () => void = () => {};
    st.rowEmittedPromise = new Promise<void>((r) => {
      resolveEmitted = r;
    });
    const gate: Promise<void> = st.cookiesPromise ?? Promise.resolve();
    const bounded = new Promise<void>((resolve) => {
      const t = setTimeout(resolve, REQUEST_COOKIE_WAIT_MS);
      if (typeof t.unref === 'function') t.unref();
    });
    void Promise.race([gate, bounded])
      .catch(() => undefined)
      .then(() => {
        this.emitRequestRow(state, st);
        resolveEmitted();
      });
  }

  /**
   * 保序等待（票 11）：net.response / net.failed 落盘前确保其 net.request 行已落盘。
   * 调度中 → 等调度完成（内部有 REQUEST_COOKIE_WAIT_MS 上界）；未调度（flush 等路径）→ 同步补落。
   */
  private async ensureRequestRowEmitted(state: PageState, st: ReqState): Promise<void> {
    if (st.rowEmitted) return;
    if (st.rowScheduled && st.rowEmittedPromise) {
      await st.rowEmittedPromise;
      return;
    }
    this.emitRequestRow(state, st);
  }

  private applyCdpHit(
    state: PageState,
    st: ReqState,
    hit: { cdpRequestId: string; mono: number; wall: number; frameId: string | null },
  ): void {
    st.cdpRequestId = hit.cdpRequestId;
    st.tCDPReq = { mono: hit.mono, wall: hit.wall };
    if (hit.frameId) st.frameId = hit.frameId;
    state.offsets.push(hit.wall * 1000 - hit.mono * 1000);
  }

  /** 落 `net.request` 行（由 request 事件 / CDP 配对 / 宽限超时三条路径触发，只落一次）。 */
  private emitRequestRow(state: PageState, st: ReqState): void {
    if (st.rowEmitted) return;
    st.rowEmitted = true;
    const tCDP = st.tCDPReq;
    const ts = tCDP ? Math.round(tCDP.wall * 1000) : Date.now();
    const row: TimelineRowInput = {
      kind: 'net.request',
      ts,
      page: this.pageRef(state),
      pageId: state.pageId,
      requestId: st.requestId,
      url: st.url,
      method: st.method,
      resourceType: st.resourceType,
      headers: st.requestHeaders,
      isNavigationRequest: st.isNav,
      // 到达序「最近操作」标注（非因果断言；在**事件时刻**取样）
      byActionSeq: st.byActionSeq,
    };
    // 票 11：请求侧 Cookie 补捕获（13 定案④）。原始值仅内存流转——写盘前由统一引擎落指纹（suppressRow）。
    if (st.requestCookies && st.requestCookies.length) {
      row.requestCookies = st.requestCookies;
      this.requestCookieRows++;
    }
    if (st.cdpRequestId) row.cdpRequestId = st.cdpRequestId;
    if (st.frameId) row.frameId = st.frameId;
    if (tCDP) row.tCDP = tCDP;
    const seq = this.sink.emit(row);
    if (typeof seq === 'number') {
      st.seq = seq;
      this.noteRequestSeq(st.requestId, seq);
    }
    this.noteMetaRow(row);
    // 票 10：URL → 请求事实索引（下载 `download.url()` 与 net.request.url 相等配对；失败后仍可查）
    this.reqByUrl.set(st.url, { seq: typeof seq === 'number' ? seq : null, method: st.method, resourceType: st.resourceType });
    this.stats.request++;
    // 请求体（spec §2.3「请求体按白名单采集并受配额约束」；与响应体共用同一策略与配额）
    this.captureRequestBody(state, st, st.postData, st.postDataBuf);
  }

  private captureRequestBody(state: PageState, st: ReqState, postData: string | null, buf: Buffer | null): void {
    if (!this.bodyWhitelist.includes(st.resourceType)) return;
    const size = buf ? buf.length : postData != null ? Buffer.byteLength(postData, 'utf8') : 0;
    if (!size) return; // 无请求体：不落空行（01 F3「空值不落」同口径）
    const policy = decideBodyPolicy(size, this.limits);
    if (policy.action !== 'capture') {
      this.emitBodyRow(state, st, 'request', {
        truncated: true,
        reason: policy.action === 'cap-10mb' ? 'cap-10mb' : 'evicted',
        size: { declared: size, decoded: null },
        detail: policy.reason,
      });
      this.onDegrade(
        policy.action === 'cap-10mb' ? 'body.cap-10mb' : 'body.evicted',
        '请求体：' + policy.reason,
        'skip-body-read',
      );
      return;
    }
    const mime = String(st.requestHeaders['content-type'] ?? '');
    this.storeBody(state, st, 'request', buf ?? Buffer.from(postData ?? '', 'utf8'), mime);
  }

  private onResponse(state: PageState, res: Response): void {
    if (this.stopped) return;
    const req = res.request();
    const st = state.inflight.get(req);
    if (!st) return; // 白名单外 / 未接线的请求：不落行（元数据只覆盖白名单）
    // 保序：net.request 行必须先于其 net.response 行落盘。票 11 起请求行走统一调度（等 Cookie
    // 补捕获有界窗口）；此处只做 CDP 配对回填与调度登记，落盘次序由 emitResponse 前的
    // ensureRequestRowEmitted 保序等待承载（scheduleRequestRow 幂等，重复登记无副作用）。
    if (!st.rowEmitted) {
      const key = this.pairKey(st.url, st.method, st.resourceType);
      const queue = state.pending.get(key);
      if (queue && queue.length) {
        const hit = queue.shift()!;
        if (!queue.length) state.pending.delete(key);
        this.applyCdpHit(state, st, hit);
      } else {
        this.tCdpUnmatched++;
        const arr = state.waiting.get(key);
        if (arr) {
          const i = arr.indexOf(st);
          if (i >= 0) arr.splice(i, 1);
          if (!arr.length) state.waiting.delete(key);
        }
      }
      this.scheduleRequestRow(state, st);
    }
    st.response = res;
    st.respActionSeq = this.lastActionSeq;
    state.awaitingFinish.add(req);
    // 票 10：响应带 `Content-Disposition: attachment` 的导航请求 = 预期下载。
    // 实测顺序 response → requestfailed(ERR_ABORTED) → download，故必须在此**提前**通知，
    // 才能让随后的 requestfailed 带上 `expectedDownload` 语义标注（不误报为网络异常）。
    try {
      const cd = String(res.headers()['content-disposition'] ?? '');
      if (cd && /attachment/i.test(cd) && st.isNav) {
        // 票 10 冻结语义：候选下载必须带 requestSeq（响应已到达）→ 该 request 行**同步补落**，
        // 不走 Cookie 补捕获调度（该行 Cookie 字段如实缺省；下载导航请求为少数路径）。
        if (!st.rowEmitted) this.emitRequestRow(state, st);
        this.onDownloadCandidate({
          url: st.url,
          seq: typeof st.seq === 'number' ? st.seq : null,
          method: st.method,
          resourceType: st.resourceType,
          contentDisposition: cd,
          pageUrl: this.safeUrl(state.page),
        });
      }
    } catch {
      /* 头不可得：不通知（下载事件仍会独立落 download.record） */
    }
    // 票 09 注：Set-Cookie 观测**不在此处**——Chromium 剥掉了 Playwright 响应头里的 Set-Cookie，
    // 取数点在 CDP `Network.responseReceivedExtraInfo`（见 attachCdp）。
    if (st.cdpRequestId) {
      const rec = state.byCdpId.get(st.cdpRequestId);
      if (rec) {
        if (typeof rec.respMono === 'number' && typeof rec.respWall === 'number') {
          st.tCDPResp = { mono: rec.respMono, wall: rec.respWall };
          state.offsets.push(rec.respWall * 1000 - rec.respMono * 1000);
        }
        if (typeof rec.fromDiskCache === 'boolean') st.fromDiskCache = rec.fromDiskCache;
      }
    }
  }

  private onFinished(state: PageState, req: Request): void {
    if (this.stopped) return;
    const st = state.inflight.get(req);
    if (!st) return;
    st.finished = true;
    state.awaitingFinish.delete(req);
    this.inflightCount = Math.max(0, this.inflightCount - 1);
    // 票 08（19 定案 B 路径）：白名单响应结束点 → 通知快照通道挂 `after-response`「待观察」候选。
    // 挂接点 = `requestfinished` 事件（net.response 的落行点所在事件）；document 型覆盖「表单提交
    // 整页刷新」路径（Ticket 22 carry-over「document 提交白名单」）。
    if ((RESULT_TRIGGER_RESOURCE_TYPES as readonly string[]).includes(st.resourceType)) {
      try {
        this.onResponseFinished({ page: state.page, url: st.url, resourceType: st.resourceType, requestSeq: st.seq });
      } catch {
        /* 通知异常不影响网络采集本身 */
      }
    }
    // sizes 与 net.response 同行（02 §6 草案：net.response 含 sizes / encodedDataLength）
    req
      .sizes()
      .then(async (sz) => {
        if (this.stopped) return;
        await this.ensureRequestRowEmitted(state, st); // 保序：request 行先于 response 行
        this.emitResponse(state, st, { sizes: sz });
        void this.captureResponseBody(state, st);
      })
      .catch(async () => {
        if (this.stopped) return;
        await this.ensureRequestRowEmitted(state, st); // 保序：request 行先于 response 行
        this.emitResponse(state, st, {});
        void this.captureResponseBody(state, st);
      });
  }

  private onFailed(state: PageState, req: Request): void {
    if (this.stopped) return;
    const st = state.inflight.get(req);
    if (!st) return;
    this.inflightCount = Math.max(0, this.inflightCount - 1);
    let errorText = '';
    try {
      errorText = req.failure()?.errorText ?? '';
    } catch { errorText = ''; }
    state.awaitingFinish.delete(req);
    if (!st.rowEmitted) {
      // 保序：request 行先落（失败请求同样先有 net.request，再有 net.failed）
      this.tCdpUnmatched++;
      this.emitRequestRow(state, st);
    }
    // 票 10：下载请求的失败是**预期行为**（导航被转成下载 → Chromium 报 net::ERR_ABORTED）。
    // ① 已拿到响应 → 先如实补落 net.response（`noRequestFinished:true`，兑现「有 request+response、无 requestfinished」形态）；
    // ② net.failed 带 `expectedDownload:true` 语义标注，另计入 `expectedDownload` 计数（不当作普通网络异常）。
    const expectedDownload = this.expectedDownloadUrls.has(st.url);
    if (expectedDownload && st.response && !st.responseEmitted) {
      // 兑现「白名单内每次交互都有 request + response」：下载请求确实拿到了响应（status 200 + Content-Disposition），
      // 只是 body 被浏览器导为文件、永不 requestfinished —— 故补落 response 并计 noRequestFinished（与行内标注一致）。
      this.noRequestFinished++;
      this.emitResponse(state, st, { noRequestFinished: true, expectedDownload: true });
    }
    const ts = st.tCDPResp ? Math.round(st.tCDPResp.wall * 1000) : Date.now();
    const row: TimelineRowInput = {
      kind: 'net.failed',
      ts,
      page: this.pageRef(state),
      pageId: state.pageId,
      requestId: st.requestId,
      url: st.url,
      resourceType: st.resourceType,
      errorText,
      byActionSeq: st.respActionSeq ?? st.byActionSeq,
    };
    if (st.cdpRequestId) row.cdpRequestId = st.cdpRequestId;
    if (st.response) row.hadResponse = true;
    if (expectedDownload) row.expectedDownload = true;
    // 票 11 保序：net.failed 落盘前确保其 net.request 行已落盘（调度中则等调度完成，有界）
    void this.ensureRequestRowEmitted(state, st).then(() => {
      this.sink.emit(row);
      this.stats.failed++;
      if (expectedDownload) this.expectedDownloadAborted++;
      state.inflight.delete(req);
    });
  }

  /** 落 `net.response` 行（requestfinished 时 / 收尾兜底 flush 时共用同一实现）。 */
  private emitResponse(
    state: PageState,
    st: ReqState,
    opts: {
      noRequestFinished?: boolean;
      expectedDownload?: boolean;
      sizes?: { requestBodySize: number; requestHeadersSize: number; responseBodySize: number; responseHeadersSize: number };
    },
  ): void {
    const res = st.response;
    if (!res) return;
    let status = 0;
    let statusText = '';
    let headers: Record<string, string> = {};
    try {
      status = res.status();
      statusText = res.statusText();
      headers = res.headers();
    } catch { /* 关闭瞬间取不到：如实留 0/空，不伪造 */ }
    let fromServiceWorker = false;
    try { fromServiceWorker = res.fromServiceWorker(); } catch { fromServiceWorker = false; }

    const tCDP = st.tCDPResp ?? st.tCDPReq;
    const ts = tCDP ? Math.round(tCDP.wall * 1000) : Date.now();
    const row: TimelineRowInput = {
      kind: 'net.response',
      ts,
      page: this.pageRef(state),
      pageId: state.pageId,
      requestId: st.requestId,
      url: st.url,
      resourceType: st.resourceType,
      status,
      statusText,
      headers,
      mimeType: mimeOf(headers),
      fromServiceWorker,
      // 完整 timing 四字段（epoch ms；F5 + 08 additive 澄清）
      timing: this.timingOf(st),
      // 到达序「最近操作」标注（**非因果断言**）：取**响应事件时刻**的最近操作
      byActionSeq: st.respActionSeq ?? st.byActionSeq,
    };
    if (st.cdpRequestId) row.cdpRequestId = st.cdpRequestId;
    if (st.frameId) row.frameId = st.frameId;
    if (tCDP) row.tCDP = tCDP;
    if (typeof st.fromDiskCache === 'boolean') row.fromDiskCache = st.fromDiskCache;
    if (opts.sizes) {
      row.sizes = {
        requestBody: opts.sizes.requestBodySize,
        requestHeaders: opts.sizes.requestHeadersSize,
        responseBody: opts.sizes.responseBodySize,
        responseHeaders: opts.sizes.responseHeadersSize,
      };
    }
    if (opts.noRequestFinished) row.noRequestFinished = true;
    if (opts.expectedDownload) row.expectedDownload = true;
    st.responseEmitted = true;
    const seq = this.sink.emit(row);
    if (typeof seq === 'number') st.seq = seq;
    this.stats.response++;
    this.noteMetaRow(row);
  }

  /**
   * 累计 net 元数据体积；越软配额（冻结默认 50MB，spec §2.12）即登记 `net.quota`
   * （`action:"notify-only"`，**提醒不强制丢**——已采集的元数据继续如实落盘，不丢弃、不降采样）。
   *
   * 度量对象 = 该 `net.request` / `net.response` 行的 JSON 序列化字节数（**元数据体积**）；
   * 与 `body.session-quota`（body 字节，落 `net.body` 行）是两回事。
   */
  private noteMetaRow(row: TimelineRowInput): void {
    let bytes = 0;
    try {
      bytes = Buffer.byteLength(JSON.stringify(row), 'utf8');
    } catch {
      return; // 序列化异常：不臆造体积（此度量非降级登记路径，异常不额外记码）
    }
    this.sessionMetaBytes += bytes;
    if (this.sessionMetaBytes >= this.limits.sessionMetaQuotaBytes && !this.metaQuotaHit) {
      this.metaQuotaHit = true;
      this.onDegrade(
        'net.quota',
        'net 元数据累计 ' + this.sessionMetaBytes + ' 字节 ≥ 软配额 ' + this.limits.sessionMetaQuotaBytes +
          '（spec §2.12：net 元数据提醒阈值；**提醒不强制丢**——元数据继续如实采集，不丢弃）',
        'notify-only',
      );
    }
  }

  /** Resource Timing → epoch ms 四字段（冻结要求：start / requestStart / responseStart / responseEnd）。 */
  private timingOf(st: ReqState): Record<string, number | null> {
    const fallback = { start: null, requestStart: null, responseStart: null, responseEnd: null };
    if (!st.response) return fallback;
    try {
      const t = st.response.request().timing();
      const start = num(t.startTime);
      if (start == null) return fallback;
      const rel = (v: unknown): number | null => {
        const n = num(v);
        return n == null || n < 0 ? null : Math.round(start + n);
      };
      return {
        start: Math.round(start),
        requestStart: rel(t.requestStart),
        responseStart: rel(t.responseStart),
        responseEnd: rel(t.responseEnd),
      };
    } catch {
      return fallback;
    }
  }

  // ============================================================ body 采集与降级
  private async captureResponseBody(state: PageState, st: ReqState): Promise<void> {
    if (!this.bodyWhitelist.includes(st.resourceType)) return; // document 只记元数据（F5）
    const res = st.response;
    if (!res) return;
    let headers: Record<string, string> = {};
    try { headers = res.headers(); } catch { headers = {}; }
    const knownSize = headerSize(headers);
    const policy = decideBodyPolicy(knownSize, this.limits);
    if (policy.action !== 'capture') {
      this.emitBodyRow(state, st, 'response', {
        truncated: true,
        reason: policy.action === 'cap-10mb' ? 'cap-10mb' : 'evicted',
        size: { declared: knownSize, decoded: null },
        mimeType: mimeOf(headers),
        detail: policy.reason,
      });
      this.onDegrade(
        policy.action === 'cap-10mb' ? 'body.cap-10mb' : 'body.evicted',
        '响应体：' + policy.reason,
        'skip-body-read',
      );
      return;
    }
    try {
      const buf = await this.readBodyWithTimeout(res);
      this.storeBody(state, st, 'response', buf, mimeOf(headers));
    } catch (e) {
      // 读取失败（inspector 逐出 / 超时 / 关闭瞬间）→ 降级码，绝不静默
      this.bodyReadFailures++;
      const msg = (e as Error)?.message ?? String(e);
      this.emitBodyRow(state, st, 'response', {
        truncated: true,
        reason: 'evicted',
        size: { declared: knownSize, decoded: null },
        mimeType: mimeOf(headers),
        detail: '读取失败：' + msg,
      });
      this.onDegrade('body.evicted', '响应体读取失败（inspector 逐出 / 超时）：' + msg, 'record-and-continue');
    }
  }

  private readBodyWithTimeout(res: Response): Promise<Buffer> {
    const ms = this.limits.bodyReadTimeoutMs;
    if (!(ms > 0)) {
      return Promise.reject(new Error('body 读取超时阈值 <= 0（注入值）：按不可靠读取处理'));
    }
    return new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('body 读取超时（' + ms + 'ms）')), ms);
      res
        .body()
        .then((b) => {
          clearTimeout(timer);
          resolve(b);
        })
        .catch((e) => {
          clearTimeout(timer);
          reject(e);
        });
    });
  }

  /** 外置 body 到 `raw/blobs/body/` 并落 `net.body` 行（行内只留 ref，F7 冻结）。 */
  private storeBody(state: PageState, st: ReqState, dir: 'request' | 'response', buf: Buffer, mimeType: string): void {
    const isText = isTextualMime(mimeType);
    // 票 11：mime 随 blob 交给写盘前接缝——「超 128KB 跳过全量扫描、已知高危 MIME 仍扫」（13 定案）
    const ref = this.sink.writeBlob(isText ? buf.toString('utf8') : buf, { prefix: 'body', ext: isText ? 'txt' : 'bin', mime: mimeType || undefined });
    this.sessionBodyBytes += buf.length;
    this.stats.bodies++;
    this.emitBodyRow(state, st, dir, {
      truncated: false,
      encoding: isText ? 'utf8' : 'binary',
      size: { decoded: buf.length, declared: null },
      ref,
      sha256: ref.sha256,
      mimeType: mimeType || undefined,
    });
    if (this.sessionBodyBytes > this.limits.sessionBodyQuotaBytes && !this.sessionQuotaHit) {
      // 18 定案：会话 body 是**软配额**——提醒不强制丢；已捕获内容不回收。
      this.sessionQuotaHit = true;
      this.onDegrade(
        'body.session-quota',
        '会话 body 累计 ' + this.sessionBodyBytes + ' > 软配额 ' + this.limits.sessionBodyQuotaBytes + '（提醒不强制丢）',
        'notify-only',
      );
    }
  }

  private emitBodyRow(
    state: PageState,
    st: ReqState,
    dir: 'request' | 'response',
    extra: Record<string, unknown>,
  ): void {
    const known = this.reqSeqByRequestId.get(st.requestId);
    const row: TimelineRowInput = {
      kind: 'net.body',
      ts: Date.now(),
      page: this.pageRef(state),
      pageId: state.pageId,
      // F5：`net.body.for` 指向其 net.request 行（本 run 内唯一请求短 id；forSeq 为已定序的 seq）
      for: st.requestId,
      forSeq: typeof known === 'number' ? known : st.seq,
      dir,
      requestId: st.requestId,
      url: st.url,
      resourceType: st.resourceType,
      // 到达序「最近操作」标注（非因果）：请求体取请求事件时刻，响应体取响应事件时刻
      byActionSeq: dir === 'request' ? st.byActionSeq : st.respActionSeq ?? st.byActionSeq,
      ...extra,
    };
    this.sink.emit(row);
  }

  // ============================================================ 增强通道：CDP（tCDP / WS / SSE）
  private attachCdp(state: PageState, cdp: CDPSession): void {
    onCdp<CdpRequestWillBeSent>(cdp, 'Network.requestWillBeSent', (e) => {
      const type = cdpTypeToResourceType(e.type);
      const key = this.pairKey(e.request.url, e.request.method, type);
      const hit = { cdpRequestId: e.requestId, mono: e.timestamp, wall: e.wallTime, frameId: e.frameId ?? null };
      state.byCdpId.set(e.requestId, { frameId: e.frameId ?? null, url: e.request.url });
      // Playwright 事件先到（实测常见）→ 立刻认领并补全 tCDP 后落行；否则暂存等 Playwright 请求认领
      const waiters = state.waiting.get(key);
      if (waiters && waiters.length) {
        const st = waiters.shift()!;
        if (!waiters.length) state.waiting.delete(key);
        this.applyCdpHit(state, st, hit);
        if (!st.rowEmitted) {
          // 票 11：走统一调度（等请求侧 Cookie 补捕获有界窗口），落盘次序与幂等不变
          this.scheduleRequestRow(state, st);
        } else {
          // 极端情形：响应事件先到、request 行已被保序补落 → 只回填刻度（供后续 net.response 行使用）
          st.tCDPReq = { mono: hit.mono, wall: hit.wall };
        }
        return;
      }
      const q = state.pending.get(key) ?? [];
      q.push(hit);
      state.pending.set(key, q);
      state.offsets.push(e.wallTime * 1000 - e.timestamp * 1000);
    });
    onCdp<CdpResponseReceived>(cdp, 'Network.responseReceived', (e) => {
      const rec = state.byCdpId.get(e.requestId) ?? {};
      rec.respMono = e.timestamp;
      // responseReceived 无 wallTime：wall 由本 target 的 offset 中位数折算（mono→epoch）
      const off = median(state.offsets);
      rec.respWall = off == null ? undefined : (e.timestamp * 1000 + off) / 1000;
      rec.fromDiskCache = e.response.fromDiskCache === true;
      if (e.frameId) rec.frameId = e.frameId;
      state.byCdpId.set(e.requestId, rec);
    });
    // 票 09：Set-Cookie 观测（双来源合并去重的「网络层 Cookie 拦截」来源）。
    // Chromium 把 Set-Cookie 从 Playwright/CDP 的普通响应头里剥离，只有本事件给完整头 → 取数点在此。
    onCdp<CdpResponseReceivedExtraInfo>(cdp, 'Network.responseReceivedExtraInfo', (e) => {
      const h = e.headers ?? {};
      const setCookie = h['set-cookie'] ?? h['Set-Cookie'];
      if (!setCookie) return;
      const url = state.byCdpId.get(e.requestId)?.url ?? this.safeUrl(state.page);
      this.observeSetCookies(url, { 'set-cookie': String(setCookie) });
    });

    // ---- WebSocket：帧级（Playwright 帧事件无时间戳，02 §3 定案走 CDP）----
    onCdp<WsCreated>(cdp, 'Network.webSocketCreated', (e) => {
      state.ws.set(e.requestId, { url: e.url, offsetMs: null, opened: false });
    });
    onCdp<WsHandshakeRequest>(cdp, 'Network.webSocketWillSendHandshakeRequest', (e) => {
      const w = state.ws.get(e.requestId) ?? { url: '', offsetMs: null, opened: false };
      w.offsetMs = e.wallTime * 1000 - e.timestamp * 1000;
      state.ws.set(e.requestId, w);
      state.offsets.push(w.offsetMs);
    });
    onCdp<WsHandshakeResponse>(cdp, 'Network.webSocketHandshakeResponseReceived', (e) => {
      const w = state.ws.get(e.requestId) ?? { url: '', offsetMs: null, opened: false };
      w.opened = true;
      state.ws.set(e.requestId, w);
      this.stats.wsOpen++;
      this.emitWs(state, 'net.ws.open', e.requestId, e.timestamp, {
        wsUrl: w.url,
        handshakeStatus: e.response ? e.response.status : null,
      });
    });
    onCdp<WsFrame>(cdp, 'Network.webSocketFrameSent', (e) => {
      this.stats.wsFrame++;
      this.emitWsFrame(state, 'sent', e);
    });
    onCdp<WsFrame>(cdp, 'Network.webSocketFrameReceived', (e) => {
      this.stats.wsFrame++;
      this.emitWsFrame(state, 'received', e);
    });
    onCdp<WsFrameError>(cdp, 'Network.webSocketFrameError', (e) => {
      // 帧级错误：登记 net.failed（CDP 此事件只给 errorMessage，不伪造 code/reason）
      const w = state.ws.get(e.requestId);
      this.sink.emit({
        kind: 'net.failed',
        ts: this.toEpoch(state, e.requestId, e.timestamp),
        page: this.pageRef(state),
        pageId: state.pageId,
        cdpRequestId: e.requestId,
        url: w?.url ?? '',
        source: 'ws',
        errorText: e.errorMessage,
        byActionSeq: this.lastActionSeq,
      });
      this.stats.failed++;
    });
    onCdp<WsClosed>(cdp, 'Network.webSocketClosed', (e) => {
      const w = state.ws.get(e.requestId);
      this.stats.wsClose++;
      // CDP `webSocketClosed` 只给关闭时刻（无 code/reason——那需注入 patch，本票不做，如实缺省）
      this.emitWs(state, 'net.ws.close', e.requestId, e.timestamp, { wsUrl: w?.url ?? '' });
      state.ws.delete(e.requestId);
    });

    // ---- SSE：逐条消息（Playwright 层看不到，02 §4.2）----
    onCdp<CdpEventSourceMessage>(cdp, 'Network.eventSourceMessageReceived', (e) => {
      this.stats.sseMsg++;
      const ts = this.toEpoch(state, e.requestId, e.timestamp);
      const dataRaw = String(e.data ?? '');
      const truncated = dataRaw.length > SSE_DATA_INLINE_MAX;
      this.sink.emit({
        kind: 'net.sse.msg',
        ts,
        page: this.pageRef(state),
        pageId: state.pageId,
        cdpRequestId: e.requestId,
        eventName: String(e.eventName ?? ''),
        eventId: String(e.eventId ?? ''),
        dataLen: dataRaw.length,
        dataPreview: truncated ? dataRaw.slice(0, SSE_DATA_INLINE_MAX) : dataRaw,
        truncated,
        // 信号/时间戳来源标注（票 04 checklist⑤ + 原型 08 的 tsSrc 先例）
        src: 'sse',
        tsSrc: 'cdp-mono',
        tCDP: { mono: e.timestamp, wall: ts / 1000 },
        byActionSeq: this.lastActionSeq,
      });
    });
  }

  /** mono（CDP 秒）→ epoch ms：优先该 WS 连接的 offset，其次本 target 的 offset 中位数。 */
  private toEpoch(state: PageState, wsRequestId: string | null, mono: number): number {
    const wsOff = wsRequestId ? state.ws.get(wsRequestId)?.offsetMs : null;
    const off = typeof wsOff === 'number' ? wsOff : median(state.offsets);
    return off == null ? Math.round(mono * 1000) : Math.round(mono * 1000 + off);
  }

  private emitWs(state: PageState, kind: string, cdpRequestId: string, mono: number, extra: Record<string, unknown>): void {
    const ts = this.toEpoch(state, cdpRequestId, mono);
    this.sink.emit({
      kind,
      ts,
      page: this.pageRef(state),
      pageId: state.pageId,
      cdpRequestId,
      src: 'ws',
      tsSrc: 'cdp-mono',
      tCDP: { mono, wall: ts / 1000 },
      byActionSeq: this.lastActionSeq,
      ...extra,
    });
  }

  private emitWsFrame(state: PageState, direction: 'sent' | 'received', e: WsFrame): void {
    const ts = this.toEpoch(state, e.requestId, e.timestamp);
    const frame = e.response;
    const payloadData = String(frame?.payloadData ?? '');
    const opcode = Number(frame?.opcode ?? 0);
    const isText = opcode === 1;
    // 二进制帧 payloadData 已是 base64（CDP 约定）；文本帧为 UTF-8 原文
    const bytes = isText ? Buffer.byteLength(payloadData, 'utf8') : Math.floor((payloadData.length * 3) / 4);
    const truncated = bytes > INLINE_MAX_BYTES;
    const row: TimelineRowInput = {
      kind: 'net.ws.frame',
      ts,
      page: this.pageRef(state),
      pageId: state.pageId,
      cdpRequestId: e.requestId,
      wsUrl: state.ws.get(e.requestId)?.url ?? '',
      // 方向（02 §6 草案字段名）；**不做 payload 语义关联**（不臆测推送含义，spec §B 不变量 7）
      direction,
      opcode,
      size: bytes,
      truncated,
      payload: truncated ? null : isText ? { text: payloadData } : { base64: payloadData },
      src: 'ws',
      tsSrc: 'cdp-mono',
      tCDP: { mono: e.timestamp, wall: ts / 1000 },
      byActionSeq: this.lastActionSeq,
    };
    this.sink.emit(row);
  }
}
