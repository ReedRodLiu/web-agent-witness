/**
 * capture/longshot.ts — 长图（fullPage）分块低频补拍（票 07；spec §2.7 / §2.12 / 18 定案）
 *
 * 定位（spec §2.7）：「longPage（≥16384px）分块低频补拍，连续视觉由视频兜底」。
 *  - **分块**：单张截图高度上限 `LONG_SHOT_CHUNK_PX = 16384`（冻结值，spec §2.7 字面）；
 *    页面高度 ≥ 该阈值必须切成多块（每块 ≤16384px），逐块落 `raw/blobs/shot/`；
 *  - **低频**：同一 page 两次补拍之间至少隔 `minIntervalMs`（代码内常量，非冻结值），
 *    由 `maybeCapture()` 自行闸门——快照通道每次 kept 都来问，是否真拍由本模块决定；
 *  - **提醒阈值 10MB**（冻结值，18 定案）：单张长图 ≥ 该阈值时登记降级码 `snap.long-oversize`，
 *    **提醒不丢、仍落盘**（文件保留并被行内 `ref` 引用）。
 *
 * 落盘命名（与 schema §1 目录树的 `-full.jpg` 口径一致）：
 *  - 单块：`blobs/shot/snap-00001-full.jpg`
 *  - 多块：`blobs/shot/snap-00001-full-01.jpg` …（块序两位补零）
 *
 * 实现口径：分块用 `page.screenshot({ fullPage: true, clip: { x, y, width, height } })`
 * （Playwright 1.63 实测：`fullPage` + 文档坐标 `clip` 组合可精确切块，块尺寸与请求一致）。
 * 行内只留 `ref{file,sha256,size}`（F7 外置判据），绝不内联图像字节，也绝不含宿主绝对路径。
 *
 * 测试注入点（生产默认关闭；**冻结默认值不变**，同 `AC_NET_LIMITS_JSON` 范式）：
 * `AC_LONG_SHOT_LIMITS_JSON`（可注入 `chunkPx` / `reminderBytes` / `minIntervalMs` / `minPageHeightPx` / `quality`）。
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Page } from 'playwright';

/** 单张长图高度上限（冻结值，spec §2.7：「≥16384px 需分块」）。 */
export const LONG_SHOT_CHUNK_PX = 16384;
/** 单张长图提醒阈值 10MB（冻结值，18 定案：提醒不丢、仍落盘）。 */
export const LONG_SHOT_REMINDER_BYTES = 10 * 1024 * 1024;

export interface LongShotLimits {
  /** 单块高度上限（冻结默认 16384）。 */
  chunkPx: number;
  /** 单张提醒阈值（冻结默认 10MB）。 */
  reminderBytes: number;
  /** 低频闸门：同页两次补拍的最小间隔（代码内常量，非冻结值）。 */
  minIntervalMs: number;
  /**
   * 页面高度达到该值才认为「长页面」需要补拍（代码内常量，非冻结值）。
   * 默认 = `chunkPx`（16384）：spec §2.7 的原话是「**longPage（≥16384px）**分块低频补拍，
   * 连续视觉由视频兜底」——普通页面（< 16384px）由视口截图 + 视频覆盖，不额外落长图，
   * 避免给每个 run 平添一张整页截图（体积与耗时）。
   */
  minPageHeightPx: number;
  /** JPEG 编码质量（代码内常量，非冻结值）。 */
  quality: number;
}

export const DEFAULT_LONG_SHOT_LIMITS: LongShotLimits = {
  chunkPx: LONG_SHOT_CHUNK_PX,
  reminderBytes: LONG_SHOT_REMINDER_BYTES,
  minIntervalMs: 30000,
  minPageHeightPx: LONG_SHOT_CHUNK_PX,
  quality: 60,
};

export interface LongShotChunk {
  index: number;
  /** 该块在文档坐标中的 y 起点。 */
  y: number;
  heightPx: number;
  ref: { file: string; sha256: string; size: number };
}

export interface LongShotField {
  chunkCount: number;
  chunks: LongShotChunk[];
  pageHeightPx: number;
  pageWidthPx: number;
  chunkPx: number;
  reminderBytes: number;
  /** 超过提醒阈值的块数（0 = 未触达；提醒不丢，文件仍落盘）。 */
  oversize: number;
}

export interface LongShotResult {
  /** 写进 `snap.mark.longShot` 的内容字段（additive）。 */
  field: LongShotField;
  /** 已落盘文件（行未落盘时调用方据此清理孤儿文件）。 */
  files: string[];
}

export interface LongShotOptions {
  /** run 目录下的 `raw/`（长图落 `blobs/shot/`）。 */
  rawDir: string;
  limits?: Partial<LongShotLimits>;
  /** 降级登记出口（写 `manifest.degrade[]`；码表由 `capture/degrade.ts` 冻结 14 码）。 */
  onDegrade?: (code: string, reason: string, action: string) => void;
  onWarn?: (message: string) => void;
}

export interface LongShotSummary {
  enabled: boolean;
  limits: LongShotLimits;
  shots: number;
  chunks: number;
  bytes: number;
  oversize: number;
  maxPageHeightPx: number;
  dir: string;
}

interface PageMetrics {
  heightPx: number;
  widthPx: number;
}

export class LongShotCapture {
  private readonly shotsDir: string;
  private readonly limits: LongShotLimits;
  private readonly onDegrade: (code: string, reason: string, action: string) => void;
  private readonly onWarn: (message: string) => void;
  /** 逐页低频闸门：page → 上次补拍时刻。 */
  private readonly lastAt = new WeakMap<Page, number>();
  private shots = 0;
  private chunks = 0;
  private bytes = 0;
  private oversize = 0;
  private maxPageHeightPx = 0;
  private stopped = false;

  constructor(opts: LongShotOptions) {
    this.shotsDir = path.join(opts.rawDir, 'blobs', 'shot');
    this.limits = { ...DEFAULT_LONG_SHOT_LIMITS, ...(opts.limits ?? {}) };
    this.onDegrade = opts.onDegrade ?? (() => {});
    this.onWarn = opts.onWarn ?? (() => {});
  }

  get effectiveLimits(): LongShotLimits {
    return { ...this.limits };
  }

  flush(): void {
    this.stopped = true;
  }

  summary(): LongShotSummary {
    return {
      enabled: true,
      limits: { ...this.limits },
      shots: this.shots,
      chunks: this.chunks,
      bytes: this.bytes,
      oversize: this.oversize,
      maxPageHeightPx: this.maxPageHeightPx,
      dir: 'raw/blobs/shot/',
    };
  }

  /**
   * 视情况补拍长图（低频 + 长页面 + 未收尾才拍）。返回 null 表示本次不拍（不是失败）。
   * 失败时抛错由调用方如实告警——**不影响该快照本身**。
   */
  async maybeCapture(page: Page, snapshotId: string): Promise<LongShotResult | null> {
    if (this.stopped) return null;
    const now = Date.now();
    const prev = this.lastAt.get(page);
    if (prev != null && now - prev < this.limits.minIntervalMs) return null;
    const m = await this.measure(page);
    if (!m || m.heightPx < this.limits.minPageHeightPx) return null;
    this.lastAt.set(page, now);
    return this.captureChunks(page, snapshotId, m);
  }

  private async measure(page: Page): Promise<PageMetrics | null> {
    try {
      const m = (await page.evaluate(() => {
        const d = (globalThis as unknown as {
          document: {
            documentElement: { scrollHeight: number; clientWidth: number };
            body?: { scrollHeight?: number } | null;
          };
        }).document;
        const h = Math.max(d.documentElement.scrollHeight, d.body?.scrollHeight ?? 0);
        const w = d.documentElement.clientWidth || 0;
        return { heightPx: Math.ceil(h), widthPx: Math.ceil(w) };
      })) as PageMetrics;
      if (!(m.heightPx > 0) || !(m.widthPx > 0)) return null; // 尺寸不可得：不拍（不伪造）
      return m;
    } catch {
      return null;
    }
  }

  private async captureChunks(page: Page, snapshotId: string, m: PageMetrics): Promise<LongShotResult> {
    const chunkPx = Math.max(1, Math.floor(this.limits.chunkPx));
    const chunkCount = Math.max(1, Math.ceil(m.heightPx / chunkPx));
    const files: string[] = [];
    const chunks: LongShotChunk[] = [];
    let oversize = 0;
    fs.mkdirSync(this.shotsDir, { recursive: true });

    for (let i = 0; i < chunkCount; i++) {
      const y = i * chunkPx;
      const height = Math.min(chunkPx, m.heightPx - y);
      const suffix = chunkCount === 1 ? 'full' : 'full-' + String(i + 1).padStart(2, '0');
      const name = snapshotId + '-' + suffix + '.jpg';
      const abs = path.join(this.shotsDir, name);
      await page.screenshot({
        path: abs,
        fullPage: true,
        clip: { x: 0, y, width: m.widthPx, height },
        type: 'jpeg',
        quality: this.limits.quality,
      });
      const buf = fs.readFileSync(abs);
      files.push(abs);
      chunks.push({
        index: i,
        y,
        heightPx: height,
        ref: {
          file: 'blobs/shot/' + name,
          sha256: crypto.createHash('sha256').update(buf).digest('hex'),
          size: buf.length,
        },
      });
      if (buf.length >= this.limits.reminderBytes) {
        oversize++;
        // 18 定案：提醒不丢——记降级码 + 计数，文件仍然落盘并被行内 ref 引用。
        this.onDegrade(
          'snap.long-oversize',
          '长图分块 ' + name + ' 体积 ' + buf.length + ' 字节 ≥ 提醒阈值 ' + this.limits.reminderBytes +
            '（提醒不丢，仍落盘）',
          'notify-only',
        );
      }
    }

    this.shots++;
    this.chunks += chunks.length;
    this.bytes += chunks.reduce((a, c) => a + c.ref.size, 0);
    this.oversize += oversize;
    if (m.heightPx > this.maxPageHeightPx) this.maxPageHeightPx = m.heightPx;

    return {
      field: {
        chunkCount: chunks.length,
        chunks,
        pageHeightPx: m.heightPx,
        pageWidthPx: m.widthPx,
        chunkPx,
        reminderBytes: this.limits.reminderBytes,
        oversize,
      },
      files,
    };
  }
}

/**
 * 解析长图限额的**实际生效值**：冻结默认值不变，仅 `AC_LONG_SHOT_LIMITS_JSON` 注入点可调
 * （与 `AC_NET_LIMITS_JSON` / `AC_STRUCT_LIMITS_JSON` 同范式）。非法值一律忽略。
 */
export function resolveLongShotLimits(env: Record<string, string | undefined> = process.env): Partial<LongShotLimits> {
  const raw = env.AC_LONG_SHOT_LIMITS_JSON;
  if (!raw) return {};
  const out: Partial<LongShotLimits> = {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const k of Object.keys(DEFAULT_LONG_SHOT_LIMITS) as (keyof LongShotLimits)[]) {
      const v = parsed[k];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = v;
    }
  } catch {
    /* 注入值非法：静默回落冻结默认值（不因测试注入失败而改变生产行为） */
  }
  return out;
}
