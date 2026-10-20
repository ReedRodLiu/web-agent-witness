/**
 * capture/assets.ts — 资源元数据清单 `capture-assets/v1`（票 #65；#61 / ADR-0008 §3.1）
 *
 * 定位：补齐 `script / stylesheet / image / font / wasm` 等**非网络白名单资源**在现有产物中
 * 不可见的问题（#55 G2）。只登记 `performance.getEntriesByType('resource')` 的元数据，
 * **不新增字节下载、不写 header / Cookie / body**。
 *
 * 落点：`run-<id>/raw/meta/assets.json`（A 类，本地-only，不进 analysis/bundle）。
 *
 * 纪律：
 *  - 取数在主页面与每个可读 frame 内执行；frame 求值失败 → 登记 `status:"blocked"`，不猜、不抛。
 *  - 去重 `frameRef + url + initiatorType`；同一 URL 多次加载保留首次并累计 `count`。
 *  - `sha256` 仅当资源字节已由既有 xhr/fetch body 通道落盘时才填写；本模块**不做额外下载**，故恒为
 *    `null`（明确如实，不伪造）。
 *  - URL 经组合根注入的 `sanitizeUrl`（capture-time 统一引擎）脱敏；命中 query 值计数落
 *    `redactions.urlQueryValues`，**不写原值**。
 *  - 上限 5,000 条 / 2 MB / 单 URL 64 KB；超限 `truncated:true` + `degradations[]`。
 *  - 跨域资源缺 `Timing-Allow-Origin` 时 `transferSize=0` / `duration=0` 如实记录。
 */
import fs from 'fs';
import path from 'path';
import type { Frame, Page } from 'playwright';
import { withTimeout } from './timeout';

export interface AssetLimits {
  /** 全局条目上限（冻结 5,000）。 */
  maxEntries: number;
  /** JSON 字节上限（冻结 2 MB）。 */
  maxBytes: number;
  /** 单 URL 字符串上限（冻结 64 KB）。 */
  maxUrlChars: number;
}

export const DEFAULT_ASSET_LIMITS: AssetLimits = {
  maxEntries: 5000,
  maxBytes: 2 * 1024 * 1024,
  maxUrlChars: 64 * 1024,
};

/** 测试用小阈值注入点（同 `AC_NET_LIMITS_JSON` 范式；生产不设 = 冻结默认值）。 */
export function resolveAssetLimits(env: Record<string, string | undefined> = process.env): AssetLimits {
  const limits = { ...DEFAULT_ASSET_LIMITS };
  const raw = env.AC_ASSET_LIMITS_JSON;
  if (!raw) return limits;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const k of Object.keys(DEFAULT_ASSET_LIMITS) as (keyof AssetLimits)[]) {
      const v = parsed[k];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) limits[k] = Math.floor(v);
    }
  } catch {
    /* 注入值非法：静默回落冻结默认值 */
  }
  return limits;
}

export type AssetResourceType =
  | 'script'
  | 'stylesheet'
  | 'image'
  | 'font'
  | 'wasm'
  | 'fetch'
  | 'xhr'
  | 'document'
  | 'other';

export interface AssetEntry {
  url: string;
  initiatorType: string;
  resourceType: AssetResourceType;
  transferSize: number;
  decodedBodySize: number;
  durationMs: number;
  startTime: number;
  sha256: string | null;
  status: 'metadata' | 'blocked';
  count?: number;
}

export interface AssetFrame {
  frameRef: string;
  url: string;
  viewport: { width: number; height: number; dpr: number };
  entries: AssetEntry[];
  truncated: boolean;
  status?: 'captured' | 'blocked';
  error?: string;
}

export interface AssetPage {
  pageRef: string;
  url: string;
  frames: AssetFrame[];
}

export interface AssetsDoc {
  schema: 'capture-assets/v1';
  runId: string;
  capturedAt: string;
  pages: AssetPage[];
  counts: {
    pages: number;
    frames: number;
    entries: number;
    byResourceType: Record<string, number>;
  };
  redactions: { urlQueryValues: number };
  degradations: Array<{ code: string; reason: string }>;
  truncated: boolean;
}

export interface AssetsSummary {
  enabled: true;
  path: 'raw/meta/assets.json';
  pages: number;
  frames: number;
  entries: number;
  bytes: number;
  truncated: boolean;
  byResourceType: Record<string, number>;
  redactions: { urlQueryValues: number };
  degradations: Array<{ code: string; reason: string }>;
  error?: string;
}

interface RawTimingEntry {
  name?: unknown;
  initiatorType?: unknown;
  transferSize?: unknown;
  decodedBodySize?: unknown;
  duration?: unknown;
  startTime?: unknown;
}

interface FrameProbe {
  viewport: { width: number; height: number; dpr: number };
  entries: RawTimingEntry[];
}

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.ico', '.svg']);
const FONT_EXT = new Set(['.woff', '.woff2', '.ttf', '.otf', '.eot']);

/** initiatorType + 扩展名归并（未知 → other；不猜站点语义）。 */
export function classifyResource(initiatorType: string, rawUrl: string): AssetResourceType {
  const it = String(initiatorType || '').toLowerCase();
  let ext = '';
  try {
    ext = path.extname(new URL(rawUrl).pathname).toLowerCase();
  } catch {
    const m = /\.([a-z0-9]{1,12})(?:[?#]|$)/i.exec(String(rawUrl || ''));
    ext = m ? '.' + m[1].toLowerCase() : '';
  }
  if (ext === '.wasm') return 'wasm';
  if (FONT_EXT.has(ext)) return 'font';
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return 'script';
  if (ext === '.css') return 'stylesheet';
  if (IMAGE_EXT.has(ext)) return 'image';
  if (it === 'script') return 'script';
  if (it === 'link' || it === 'css') return 'stylesheet';
  if (it === 'img' || it === 'image' || it === 'imageset') return 'image';
  if (it === 'xmlhttprequest') return 'xhr';
  if (it === 'fetch' || it === 'beacon' || it === 'ping') return 'fetch';
  if (it === 'iframe' || it === 'document' || it === 'navigation') return 'document';
  return 'other';
}

/** 页内取数（自包含；只读 performance timeline，不触碰 DOM / 网络）。 */
function frameProbeFn(): FrameProbe {
  const w = globalThis as unknown as {
    performance: { getEntriesByType: (t: string) => Array<Record<string, unknown>> };
    innerWidth?: number;
    innerHeight?: number;
    devicePixelRatio?: number;
  };
  let entries: RawTimingEntry[] = [];
  try {
    entries = w.performance.getEntriesByType('resource') as RawTimingEntry[];
  } catch {
    entries = [];
  }
  return {
    viewport: {
      width: Math.round(w.innerWidth || 0),
      height: Math.round(w.innerHeight || 0),
      dpr: Number(w.devicePixelRatio || 1),
    },
    entries: entries.map((e) => ({
      name: e.name,
      initiatorType: e.initiatorType,
      transferSize: e.transferSize,
      decodedBodySize: e.decodedBodySize,
      duration: e.duration,
      startTime: e.startTime,
    })),
  };
}

/** 安全 URL：sanitizeUrl 抛错时如实回退原值（由调用方计降级，不静默）。 */
function sanitizedUrl(raw: string, sanitize: (u: string) => string): string {
  try {
    return sanitize(String(raw || ''));
  } catch {
    return String(raw || '');
  }
}

/** 统计一次 URL 脱敏改写了多少个 query 值（只计数，不保留原值）。 */
function countRedactedQueryValues(rawUrl: string, sanitized: string): number {
  if (rawUrl === sanitized) return 0;
  try {
    const a = new URL(rawUrl);
    const b = new URL(sanitized);
    let n = 0;
    for (const key of new Set([...a.searchParams.keys(), ...b.searchParams.keys()])) {
      if ((a.searchParams.get(key) ?? '') !== (b.searchParams.get(key) ?? '')) n++;
    }
    return n;
  } catch {
    return 1; // 形态不可解析但确实被改写：如实计 1，不猜具体参数数
  }
}

function safePageUrl(page: Page): string {
  try {
    return page.url() || '';
  } catch {
    return '';
  }
}

function safeFrameUrl(frame: Frame): string {
  try {
    return frame.url() || '';
  } catch {
    return '';
  }
}

export interface BuildAssetsOptions {
  runId: string;
  /** capture-time 统一引擎的 URL 脱敏入口（组合根注入）。 */
  sanitizeUrl: (u: string) => string;
  /** 与 SnapshotCapture 共享的页面身份（p1、p2…）；缺省按 ctx.pages() 顺序。 */
  pageRefFor?: (page: Page) => string;
  limits?: Partial<AssetLimits>;
  /** 测试注入：固定 capturedAt（确定性）。 */
  now?: Date;
  onWarn?: (message: string) => void;
}

export interface BuildAssetsResult {
  doc: AssetsDoc;
  summary: Omit<AssetsSummary, 'bytes'>;
}

/**
 * 采集所有页面/可读 frame 的资源元数据。**不抛错**：单 frame 失败登记 blocked 后继续。
 * 调用方负责在页面仍存活时执行（finalize 前、ctx.close 前）。
 */
export async function buildAssetsDoc(pages: Page[], opts: BuildAssetsOptions): Promise<BuildAssetsResult> {
  const limits: AssetLimits = { ...DEFAULT_ASSET_LIMITS, ...(opts.limits ?? {}) };
  const warn = opts.onWarn ?? (() => {});
  const degradations: Array<{ code: string; reason: string }> = [];
  const doc: AssetsDoc = {
    schema: 'capture-assets/v1',
    runId: opts.runId,
    capturedAt: (opts.now ?? new Date()).toISOString(),
    pages: [],
    counts: { pages: 0, frames: 0, entries: 0, byResourceType: {} },
    redactions: { urlQueryValues: 0 },
    degradations,
    truncated: false,
  };

  let uniqueEntries = 0;
  let stoppedByLimit = false;
  let sanitizeFailures = 0;
  /** fail closed：URL 脱敏抛错时落 `<redacted>`，绝不回退原值。 */
  const sanitize = (u: string): string => {
    try {
      return opts.sanitizeUrl(u);
    } catch {
      sanitizeFailures++;
      return '<redacted>';
    }
  };

  for (let pi = 0; pi < pages.length; pi++) {
    const page = pages[pi];
    const pageRef = opts.pageRefFor ? opts.pageRefFor(page) : 'p' + (pi + 1);
    const pageUrlRaw = safePageUrl(page);
    const pageUrl = sanitizedUrl(pageUrlRaw, sanitize);
    doc.redactions.urlQueryValues += countRedactedQueryValues(pageUrlRaw, pageUrl);

    let frames: Frame[] = [];
    try {
      frames = page.frames();
    } catch (e) {
      warn('[assets] page.frames() 失败（如实登记 pages 级降级）：' + String((e as Error)?.message ?? e));
      frames = [];
    }
    const assetPage: AssetPage = { pageRef, url: pageUrl, frames: [] };
    doc.pages.push(assetPage);
    doc.counts.pages++;

    for (let fi = 0; fi < frames.length; fi++) {
      if (stoppedByLimit) break;
      const frame = frames[fi];
      const frameRef = 'f' + fi;
      const rawFrameUrl = safeFrameUrl(frame);
      const frameUrl = sanitizedUrl(rawFrameUrl, sanitize);
      doc.redactions.urlQueryValues += countRedactedQueryValues(rawFrameUrl, frameUrl);
      const entry: AssetFrame = {
        frameRef,
        url: frameUrl,
        viewport: { width: 0, height: 0, dpr: 1 },
        entries: [],
        truncated: false,
        status: 'captured',
      };
      let probe: FrameProbe;
      try {
        probe = (await withTimeout(frame.evaluate(frameProbeFn), 3000, 'assets frame.evaluate')) as FrameProbe;
      } catch (e) {
        entry.status = 'blocked';
        entry.error = String((e as Error)?.message ?? e).slice(0, 200);
        assetPage.frames.push(entry);
        doc.counts.frames++;
        continue;
      }
      entry.viewport = probe.viewport ?? entry.viewport;
      const seen = new Map<string, AssetEntry>();
      for (const raw of probe.entries ?? []) {
        const rawName = String(raw?.name ?? '');
        if (!rawName) continue;
        const url = sanitizedUrl(rawName, sanitize);
        doc.redactions.urlQueryValues += countRedactedQueryValues(rawName, url);
        if (url.length > limits.maxUrlChars) {
          doc.truncated = true;
          entry.truncated = true;
          degradations.push({
            code: 'ASSETS_URL_TRUNCATED',
            reason: '单条资源 URL 超过 ' + limits.maxUrlChars + ' 字符，已截断',
          });
        }
        const finalUrl = url.length > limits.maxUrlChars ? url.slice(0, limits.maxUrlChars) : url;
        const initiatorType = String(raw?.initiatorType ?? '');
        const key = finalUrl + '\u0000' + initiatorType;
        const hit = seen.get(key);
        if (hit) {
          hit.count = (hit.count ?? 1) + 1;
          continue;
        }
        if (uniqueEntries >= limits.maxEntries) {
          stoppedByLimit = true;
          doc.truncated = true;
          entry.truncated = true;
          degradations.push({
            code: 'ASSETS_TRUNCATED',
            reason: '去重后的资源条目超过上限 ' + limits.maxEntries + ' 条，按采集顺序截断',
          });
          break;
        }
        uniqueEntries++;
        const resEntry: AssetEntry = {
          url: finalUrl,
          initiatorType,
          resourceType: classifyResource(initiatorType, finalUrl),
          transferSize: Number(raw?.transferSize) || 0,
          decodedBodySize: Number(raw?.decodedBodySize) || 0,
          durationMs: Number(raw?.duration) || 0,
          startTime: Number(raw?.startTime) || 0,
          sha256: null, // 仅既有 xhr/fetch body 通道落盘时可填；本模块不做额外下载
          status: 'metadata',
          count: 1,
        };
        seen.set(key, resEntry);
        entry.entries.push(resEntry);
      }
      entry.truncated = entry.truncated || stoppedByLimit;
      assetPage.frames.push(entry);
      doc.counts.frames++;
    }
  }

  if (sanitizeFailures > 0) {
    degradations.push({
      code: 'ASSETS_URL_REDACTION_FAILED',
      reason: 'URL 脱敏失败 ' + sanitizeFailures + ' 次，已 fail closed 落 <redacted>（不写原值）',
    });
  }

  const recalcCounts = (): void => {
    doc.counts.entries = doc.pages.reduce((n, p) => n + p.frames.reduce((m, f) => m + f.entries.length, 0), 0);
    doc.counts.byResourceType = {};
    for (const p of doc.pages) {
      for (const f of p.frames) {
        for (const e of f.entries) {
          doc.counts.byResourceType[e.resourceType] = (doc.counts.byResourceType[e.resourceType] ?? 0) + 1;
        }
      }
    }
  };
  recalcCounts();

  // 2 MB 上限：按条目顺序截断（保留文档序前缀），truncated + degradation 如实登记。
  let json = JSON.stringify(doc, null, 1);
  if (Buffer.byteLength(json, 'utf8') > limits.maxBytes) {
    doc.truncated = true;
    degradations.push({
      code: 'ASSETS_TRUNCATED',
      reason: 'assets.json 超过 ' + limits.maxBytes + ' 字节上限，按采集顺序截断条目',
    });
    while (Buffer.byteLength(json, 'utf8') > limits.maxBytes) {
      let removed = false;
      for (let pi = doc.pages.length - 1; pi >= 0 && !removed; pi--) {
        const frames = doc.pages[pi].frames;
        for (let fi = frames.length - 1; fi >= 0 && !removed; fi--) {
          if (frames[fi].entries.length) {
            frames[fi].entries.pop();
            frames[fi].truncated = true;
            removed = true;
          }
        }
      }
      if (!removed) break;
      recalcCounts();
      json = JSON.stringify(doc, null, 1);
    }
  }

  return {
    doc,
    summary: {
      enabled: true,
      path: 'raw/meta/assets.json',
      pages: doc.counts.pages,
      frames: doc.counts.frames,
      entries: doc.counts.entries,
      truncated: doc.truncated,
      byResourceType: { ...doc.counts.byResourceType },
      redactions: { ...doc.redactions },
      degradations: [...degradations],
    },
  };
}

/** 写 `raw/meta/assets.json`，返回含实际字节数的 manifest 汇总。 */
export function writeAssetsDoc(
  rawDir: string,
  result: BuildAssetsResult,
): AssetsSummary {
  const dir = path.join(rawDir, 'meta');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'assets.json');
  const buf = Buffer.from(JSON.stringify(result.doc, null, 1) + '\n', 'utf8');
  fs.writeFileSync(file, buf);
  return { ...result.summary, bytes: buf.length };
}
