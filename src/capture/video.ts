/**
 * capture/video.ts — 视频采集通道（票 07；03 定案 / spec §2.7 / §2.12 / 18 定案）
 *
 * 主通道 = **`page.screencast`**（Playwright 1.63 自带 ffmpeg 编 WebM/VP8）；
 * **`stop()` 分段落盘**——每段 = 一次 `start() → stop()`，`stop()` 返回时 `.webm` 才被写入
 * `raw/blobs/video/seg-000NN.webm`（实测：录制中该路径不存在，`stop()` 后出现且播放时长非零）。
 * 这正是 03 定案「`stop()` 分段落盘，不依赖 `close()` 才 flush」的落地——`recordVideo` 的
 * 「close 才 flush」缺陷由此规避。
 *
 * 档位（spec §7 冻结值，不得擅改）：**1280×720 / quality 80**。
 *
 * 轮转与配额（18 定案 / spec §2.12）：
 *  - 单段软上限 **300MB**：因产物只在 `stop()` 时物化，录制中途**无法**由文件大小观测体积，
 *    故轮转预算 = 用**已完成分段的实测码率**外推——下一次轮转时刻 = `segMaxBytes / bytesPerMs`
 *    （下限 `minSegmentMs` 防抖，上限 `MAX_SEGMENT_BUDGET_MS` 硬封顶）。
 *    **保守化（BLOCK-1 修复）**：`bytesPerMs` 取**历史最大值**（`max(seed, 各段实测码率)`），
 *    而非「最后一段的实测码率」——否则静默启动页的极低码率会把下一段预算撑到极长，随后页面一旦
 *    变活跃（实测码率跳升），该段体积会远超 `segMaxBytes`（审核实证达 8.8×–29×）。
 *    取历史最大 + 60s 硬上限后，低码率首段**不能**把下一段预算撑到无界。
 *    实测码率 ≈930kbps（spec §2.12 登记）时 300MB ≈ 45min。
 *  - **`video.seg-full` 是事后追认（复盘登记），不是事前上限强制**：分段收尾后才发现其体积
 *    ≥ 上限，故 `action` 措辞为 `rotate-recorded`（不写 `rotate`——那会暗示「因达上限而主动轮转」）。
 *    **每次轮转各登记一条**（`once:false`），使 `manifest.degrade[]` 中该码的条数与
 *    `manifest.capture.video.segFull` 的计数一致；每条在**下一段真正开始**时标注 `recoveredAt`。
 *  - 会话软上限 **2GiB**：累计分段体积 ≥ 上限时登记 `video.quota-exceeded`（`action: notify-only`），
 *    **不强制停**——继续录制（拍板口径：软上限提醒 + 人工决策）。
 *  - 编码器失败（`start()`/`stop()` 抛错、或分段落盘为空/缺失）→ `video.encoder-fail`
 *    （提醒 + 记码），**不自动停整个采集**（其它通道照常）。
 *
 * 负载外置（F7）：行内只留 `path`（**相对 `raw/`** 的 `blobs/video/seg-000NN.webm`）+ `size`，
 * `.webm` 一律外置；manifest / 行内绝不含宿主绝对路径。
 *
 * 只拍**活动页**（17 定案）：活动页切换时先收当前段、再在新页开新段（后台页不录）。
 *
 * 测试注入点（生产默认关闭；**冻结默认值不变**，同 `AC_NET_LIMITS_JSON` 范式）：
 *  - `AC_VIDEO_LIMITS_JSON`：小阈值触发轮转 / 会话配额；可含 `bytesPerMsSeed`（码率种子，
 *    使轮转节奏可预测，规避「首段码率随页面活动度漂移」导致的测试不稳定）；
 *  - `AC_VIDEO_FAULT_JSON`：`{encoderFail:true}` 驱动 `video.encoder-fail` 分支。
 */
import fs from 'fs';
import path from 'path';
import type { Page } from 'playwright';
import type { TimelineRowInput } from '../timeline/writer';

/** 冻结档位（spec §7：1280×720 q80；实现期不得擅改）。 */
export const VIDEO_PRESET = { width: 1280, height: 720, quality: 80 } as const;

export interface VideoLimits {
  /** 单段软上限（冻结默认 300MB）。 */
  segMaxBytes: number;
  /** 会话累计软上限（冻结默认 2GiB）。 */
  sessionSoftLimitBytes: number;
  /** 轮转预算下限（代码内常量，防抖动；非冻结值）。 */
  minSegmentMs: number;
  /** 轮转检查节拍（代码内常量；非冻结值）。 */
  tickMs: number;
  /**
   * 首段（尚无实测样本时）的码率种子 `bytesPerMs`（字节/毫秒；代码内常量，非冻结值）。
   * 默认 = `DEFAULT_BYTES_PER_MS`（930kbps，spec §2.12 ⑤ 实测量级）。
   * 测试注入位（`AC_VIDEO_LIMITS_JSON`）：注入小阈值时同时给一个种子，使轮转节奏可预测
   * （否则首段码率随页面活动度漂移，测试不稳定）。
   */
  bytesPerMsSeed: number;
}

/**
 * 首段轮转预算用的默认码率（字节/毫秒）：930kbps（spec §2.12 ⑤ 实测量级）。
 * 首段完成后即以**历史最大实测码率**替换（`bytesPerMs = max(bytesPerMs, size / elapsed)`）。
 */
export const DEFAULT_BYTES_PER_MS = (930 * 1000) / 8 / 1000;

/** 冻结默认值（spec §7 / 18 定案）；仅内部构造注入点可在测试中调小。 */
export const DEFAULT_VIDEO_LIMITS: VideoLimits = {
  segMaxBytes: 300 * 1024 * 1024,
  sessionSoftLimitBytes: 2 * 1024 * 1024 * 1024,
  minSegmentMs: 5000,
  tickMs: 1000,
  bytesPerMsSeed: DEFAULT_BYTES_PER_MS,
};

/**
 * 单段轮转预算的**硬时间上限**（代码内常量，非冻结值）。
 *
 * 必要性（BLOCK-1 修复）：轮转预算由「历史最大实测码率」外推，但首段可能测得极低码率
 * （静默启动页）；若不封顶，低码率会把一段的录制时长撑到极长，页面一旦变活跃，该段体积
 * 就会无界增长。60s 使「单段时长」有界，从而「单段体积」相对 `segMaxBytes` 有界。
 * 运行后果（有意取舍）：单段时长恒 ≤60s，故 930kbps 下单段约 7MB、远低于 300MB 软上限——
 * 轮转节奏由「尽量接近 300MB 才轮转」变为「至多 60s 一段」，单段体积更保守、分段数相应增多。
 */
export const MAX_SEGMENT_BUDGET_MS = 60000;

/**
 * `video.seg.size` 可接受的**相对 `segMaxBytes` 溢出余量**（口径见 CHANGELOG 追记）。
 *
 * 为什么不是 1.0：体积预算基于**历史码率**外推，而 `stop()` 才物化，无法事前精确停在 `segMaxBytes`；
 * 页面活动度突变（静默 → 动画）会让该段实测码率高于历史值，体积相应上浮。
 * 取 **2.5×** 的理由（保守化修复后实测标定）：
 *  ① 轮转按「历史最大码率」外推后，正常情况下单段应 ≤ `segMaxBytes`；溢出主要来自
 *     「轮转检查节拍 `tickMs`（下限 50ms）+ screencast stop 时延」叠加在预算上（`duration ≤
 *     budget + tick + latency`），乘上「码率跳升（新历史最大值）」的比值；
 *  ② 理论最坏 ≈ `(1 + (tick+latency)/budget) × peak/seed` ≈ (1 + 100/129) × 1 ≈ 1.8–2.0；
 *     本机实测（seed=116.25，min50/tick50，8 次 run）最坏 **1.45×**；
 *  ③ 审核实证的失控样本为 **8.8×–29×**，2.5× 足以把该缺陷判 FAIL（既非恒真、也不放走真缺陷）；
 *  ④ 硬时间上限 `MAX_SEGMENT_BUDGET_MS`（60s）进一步封顶最坏体积。
 * 本常量供断言与报告引用（冻结值 `segMaxBytes` 本身不变）。
 */
export const SEG_SIZE_ACCEPT_MARGIN = 2.5;

/**
 * 单次 screencast 操作（start / stop）的等待上限（代码内常量，非冻结值）。
 *
 * 必要性：Playwright 的 screencast `start()` / `stop()`（含 `artifact.saveAs`）内部走 `kNoTimeout`——
 * 若页面卡在未完成的导航上（如「文档响应永不结束」），它们可能长时间不返回。
 * 而「`meta.seal` 必须落盘」是崩溃安全网的硬契约，**绝不能被某个通道的收尾无限期阻塞**。
 * 超时一律按编码器失败如实记码（`video.encoder-fail`），继续采集/收尾——不静默、不假装录到了。
 */
export const SCREENCAST_OP_TIMEOUT_MS = 10000;

/** 给一个 Promise 加有界等待：在 `ms` 内**结算（成功或失败）**返回 true；超时返回 false。 */
function withTimeout(p: Promise<unknown>, ms: number): Promise<boolean> {
  const settled = p.then(
    () => true,
    () => true,
  );
  return new Promise<boolean>((resolve) => {
    const t = setTimeout(() => resolve(false), ms);
    if (t.unref) t.unref();
    void settled.then(() => {
      clearTimeout(t);
      resolve(true);
    });
  });
}

/** 行落盘出口（capture-child 提供：经首行门 + TimelineWriter，绝不绕开写盘出口）。 */
export interface VideoSink {
  emit(input: TimelineRowInput): number | null;
}

export interface VideoOptions {
  /** run 目录下的 `raw/`（`.webm` 落 `blobs/video/`）。 */
  rawDir: string;
  limits?: Partial<VideoLimits>;
  /** 降级登记出口（写 `manifest.degrade[]`；码表由 `capture/degrade.ts` 冻结 14 码）。 */
  onDegrade?: (code: string, reason: string, action: string, opts?: { once?: boolean }) => void;
  /** 某降级码恢复时的回调（additive；落 `recoveredAt`）。 */
  onRecover?: (code: string, atMs: number) => void;
  onWarn?: (message: string) => void;
  onLog?: (message: string) => void;
  /** 构造注入点（测试用）：强制编码器失败。 */
  forceEncoderFail?: boolean;
}

export interface VideoSegmentRow {
  seg: number;
  path: string;
  startMs: number;
  endMs: number;
  size: number;
}

export interface VideoSummary {
  enabled: boolean;
  /** 冻结档位（读档方据此核对视频是否按 03 定案录制）。 */
  preset: { width: number; height: number; quality: number };
  /** 本 run 实际生效的限额（注入时如实反映；空 = 冻结默认值全量生效）。 */
  limits: VideoLimits;
  segments: number;
  segmentsBytes: number;
  /** 本 run 单段体积最大值（字节；供「不显著超过 segMaxBytes」的上界断言引用）。 */
  maxSegmentBytes: number;
  rotations: number;
  segFull: number;
  quotaHit: boolean;
  quotaAtBytes: number | null;
  encoderFails: number;
  encoderBroken: boolean;
  measuredBytesPerMs: number;
  /** 相邻分段最大间隔（ms）——判据③「相邻分段间隔 ≤1s」的事实读数。 */
  maxGapMs: number;
  /** 覆盖区间（首段 startMs → 末段 endMs）。 */
  spanMs: number;
  dir: string;
  lastError: string | null;
}

interface CurrentSegment {
  page: Page;
  abs: string;
  rel: string;
  seg: number;
  startMs: number;
}

export class VideoCapture {
  private readonly sink: VideoSink;
  private readonly dir: string;
  private readonly limits: VideoLimits;
  private readonly onDegrade: (code: string, reason: string, action: string, opts?: { once?: boolean }) => void;
  private readonly onRecover: (code: string, atMs: number) => void;
  private readonly onWarn: (message: string) => void;
  private readonly onLog: (message: string) => void;
  private readonly forceEncoderFail: boolean;

  /** 串行化链：rotations / 活动页切换 / 收尾互不并发（screencast 是单实例状态机）。 */
  private chain: Promise<void> = Promise.resolve();
  private timer: NodeJS.Timeout | null = null;
  private counter = 0;
  private current: CurrentSegment | null = null;
  private recording = false;
  private recordingPage: Page | null = null;
  /** 期望被录的活动页（活动页切换时与新页比对）。 */
  private targetPage: Page | null = null;
  private segments: VideoSegmentRow[] = [];
  private totalBytes = 0;
  private maxSegmentBytes = 0;
  /** 轮转预算用的码率（字节/毫秒）：种子起步，逐段取**历史最大**（保守化，见文件头注释）。 */
  private bytesPerMs: number;
  private rotations = 0;
  private segFull = 0;
  /** 有「已登记但尚未恢复」的 `video.seg-full`（下一段真正开始时标注它自身的 recoveredAt）。 */
  private segFullPendingRecover = false;
  private quotaHit = false;
  private quotaAtBytes: number | null = null;
  private encoderFails = 0;
  private encoderBroken = false;
  private lastError: string | null = null;
  private stopped = false;

  constructor(sink: VideoSink, opts: VideoOptions) {
    this.sink = sink;
    this.dir = path.join(opts.rawDir, 'blobs', 'video');
    this.limits = { ...DEFAULT_VIDEO_LIMITS, ...(opts.limits ?? {}) };
    this.bytesPerMs = this.limits.bytesPerMsSeed;
    this.onDegrade = opts.onDegrade ?? (() => {});
    this.onRecover = opts.onRecover ?? (() => {});
    this.onWarn = opts.onWarn ?? (() => {});
    this.onLog = opts.onLog ?? (() => {});
    this.forceEncoderFail = opts.forceEncoderFail === true;
  }

  get effectiveLimits(): VideoLimits {
    return { ...this.limits };
  }

  get isRecording(): boolean {
    return this.recording;
  }

  /** 开始录制（第一段）。返回是否成功开录。 */
  async start(page: Page): Promise<boolean> {
    this.targetPage = page;
    const ok = await this.run(() => this.startSegment(page));
    if (ok) this.startTicker();
    return ok;
  }

  /**
   * 活动页切换（17 定案：只拍活动页）：先收当前段（如正在录旧页），再在新页开新段。
   * 同页调用为幂等 no-op；收尾后调用不生效。
   */
  setActivePage(page: Page | null): void {
    if (!page || this.stopped) return;
    this.targetPage = page;
    if (this.recordingPage === page) return;
    void this.run(async () => {
      if (this.stopped || this.encoderBroken) return;
      if (this.current && this.current.page !== page) await this.stopSegment();
      if (!this.stopped && !this.recording) await this.startSegment(page);
    }).catch(() => undefined);
  }

  /** 收尾：停表 + 收掉当前段（`.webm` 落盘 + `video.seg` 注册行）。须在 `ctx.close()` 之前调用。 */
  async flush(): Promise<void> {
    this.stopped = true;
    this.stopTicker();
    await this.run(async () => {
      await this.stopSegment();
    });
  }

  summary(): VideoSummary {
    let maxGapMs = 0;
    for (let i = 1; i < this.segments.length; i++) {
      const g = this.segments[i].startMs - this.segments[i - 1].endMs;
      if (g > maxGapMs) maxGapMs = g;
    }
    const spanMs = this.segments.length
      ? this.segments[this.segments.length - 1].endMs - this.segments[0].startMs
      : 0;
    return {
      enabled: true,
      preset: { ...VIDEO_PRESET },
      limits: { ...this.limits },
      segments: this.segments.length,
      segmentsBytes: this.totalBytes,
      maxSegmentBytes: this.maxSegmentBytes,
      rotations: this.rotations,
      segFull: this.segFull,
      quotaHit: this.quotaHit,
      quotaAtBytes: this.quotaAtBytes,
      encoderFails: this.encoderFails,
      encoderBroken: this.encoderBroken,
      measuredBytesPerMs: Number(this.bytesPerMs.toFixed(4)),
      maxGapMs,
      spanMs,
      dir: 'raw/blobs/video/',
      lastError: this.lastError,
    };
  }

  /** 已落盘分段（只读；供测试/核验对读）。 */
  segmentRows(): VideoSegmentRow[] {
    return this.segments.map((s) => ({ ...s }));
  }

  // ------------------------------------------------------------------ 内部
  /** 串行化所有 screencast 操作（单实例状态机，不允许并发 start/stop）。 */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private startTicker(): void {
    if (this.timer || this.stopped) return;
    const loop = (): void => {
      if (this.stopped) return;
      this.timer = setTimeout(() => {
        void this.tick();
        loop();
      }, Math.max(50, this.limits.tickMs));
      if (this.timer.unref) this.timer.unref();
    };
    loop();
  }

  private stopTicker(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** 轮转检查：按实测码率外推的单段预算到点即轮转（stop → 记码 → start）。 */
  private async tick(): Promise<void> {
    if (this.stopped || this.encoderBroken || !this.recording || !this.current) return;
    const elapsed = Date.now() - this.current.startMs;
    const budget = this.segmentBudgetMs();
    if (elapsed < budget) return;
    await this.run(async () => {
      if (this.stopped || !this.recording || !this.current) return;
      await this.stopSegment();
      if (this.stopped) return;
      if (this.targetPage && !this.encoderBroken) await this.startSegment(this.targetPage);
    }).catch(() => undefined);
  }

  /**
   * 单段轮转预算（ms）：`segMaxBytes / bytesPerMs`，下限 `minSegmentMs`（防抖）、
   * 上限 `MAX_SEGMENT_BUDGET_MS`（硬封顶，防低码率把预算撑到无界）。
   * `bytesPerMs` 已是「历史最大实测码率」（保守化），见 `stopSegment`。
   */
  private segmentBudgetMs(): number {
    const byBytes = this.limits.segMaxBytes / Math.max(0.0001, this.bytesPerMs);
    const floored = Math.max(this.limits.minSegmentMs, byBytes);
    return Math.min(MAX_SEGMENT_BUDGET_MS, floored);
  }

  private async startSegment(page: Page): Promise<boolean> {
    if (this.stopped || this.encoderBroken) return false;
    if (this.recording) return true; // 幂等：已有一段在录
    const seg = this.counter + 1;
    const name = 'seg-' + String(seg).padStart(5, '0') + '.webm';
    const abs = path.join(this.dir, name);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
    } catch (e) {
      this.failEncoder('无法创建 blobs/video/ 目录：' + String((e as Error)?.message ?? e));
      return false;
    }
    const startMs = Date.now();
    const startErr = await this.runScreencastOp(
      () => {
        if (this.forceEncoderFail) throw new Error('注入编码器失败（AC_VIDEO_FAULT_JSON）');
        return page.screencast.start({
          path: abs,
          size: { width: VIDEO_PRESET.width, height: VIDEO_PRESET.height },
          quality: VIDEO_PRESET.quality,
        });
      },
      'start()',
    );
    if (startErr) {
      this.failEncoder(startErr);
      return false;
    }
    this.counter = seg;
    this.current = { page, abs, rel: 'blobs/video/' + name, seg, startMs };
    this.recording = true;
    this.recordingPage = page;
    // `video.seg-full` 的「恢复」：上一段的轮转登记在**本段真正开录**时算恢复连续视觉，
    // 标注**那条登记自身**的 `recoveredAt`（逐次登记、逐次恢复，不被后续轮转覆写）。
    if (this.segFullPendingRecover) {
      this.segFullPendingRecover = false;
      this.onRecover('video.seg-full', startMs);
    }
    this.onLog('  video.seg#' + seg + ' 开始录制（' + VIDEO_PRESET.width + '×' + VIDEO_PRESET.height +
      ' q' + VIDEO_PRESET.quality + '）→ ' + this.current.rel);
    return true;
  }

  private async stopSegment(): Promise<void> {
    const cur = this.current;
    if (!cur || !this.recording) return;
    this.current = null;
    this.recording = false;
    this.recordingPage = null;
    const stopErr = await this.runScreencastOp(() => cur.page.screencast.stop(), 'stop()');
    if (stopErr) {
      // stop() 失败/超时：分段落盘可能未完成——如实记码，不伪造 video.seg 行。
      this.encoderFails++;
      this.lastError = stopErr.slice(0, 200);
      this.onDegrade(
        'video.encoder-fail',
        '视频分段收尾失败：screencast ' + stopErr + '（该分段未取得可用产物；提醒 + 记码，不自动停采集）',
        'record-and-continue',
      );
      this.onWarn('视频分段收尾失败：' + stopErr);
      return;
    }
    const endMs = Date.now();
    let size = 0;
    try {
      size = fs.statSync(cur.abs).size;
    } catch {
      size = 0;
    }
    if (!(size > 0)) {
      this.encoderFails++;
      this.lastError = '分段落盘为空或缺失：' + cur.rel;
      this.onDegrade(
        'video.encoder-fail',
        '分段落盘为空/缺失（' + cur.rel + '）：无法提供可播证据（提醒 + 记码，不自动停采集）',
        'record-and-continue',
      );
      this.onWarn('视频分段为空：' + cur.rel);
      return;
    }

    const row: VideoSegmentRow = { seg: cur.seg, path: cur.rel, startMs: cur.startMs, endMs, size };
    this.segments.push(row);
    this.totalBytes += size;
    if (size > this.maxSegmentBytes) this.maxSegmentBytes = size;
    const elapsed = Math.max(1, endMs - cur.startMs);
    // 保守化（BLOCK-1）：取**历史最大**实测码率，绝不因某段偏低而放松（放大）后续预算。
    this.bytesPerMs = Math.max(this.bytesPerMs, size / elapsed);

    this.sink.emit({
      kind: 'video.seg',
      ts: endMs,
      page: this.pageMeta(cur.page),
      seg: cur.seg,
      path: cur.rel,
      startMs: cur.startMs,
      endMs,
      size,
    } as TimelineRowInput);

    // 单段达上限 → **事后追认**（此时该段已收尾才发现超限）：逐次登记降级码（`once:false`，
    // 使 degrade[] 条数与 `manifest.capture.video.segFull` 计数一致）；`action` 措辞如实为
    // `rotate-recorded`（记录一次已发生的轮转），不写 `rotate`（那会暗示「因达上限而主动轮转」）。
    // 该条目的恢复在**下一段真正开始**时标注（`recoveredAt`，见 startSegment），不被后续轮转覆写。
    if (size >= this.limits.segMaxBytes) {
      this.segFull++;
      this.segFullPendingRecover = true;
      this.rotations++;
      this.onDegrade(
        'video.seg-full',
        '视频分段 ' + cur.rel + ' 体积 ' + size + ' 字节 ≥ 单段上限 ' + this.limits.segMaxBytes +
          '（第 ' + this.segFull + ' 次；**事后追认**：该段收尾后才发现超限，非事前主动轮转；继续录制，提醒不丢）',
        'rotate-recorded',
        { once: false },
      );
    }
    // 会话软上限：提醒不强制停（继续录制，人工决策）。
    if (this.totalBytes >= this.limits.sessionSoftLimitBytes && !this.quotaHit) {
      this.quotaHit = true;
      this.quotaAtBytes = this.totalBytes;
      this.onDegrade(
        'video.quota-exceeded',
        '视频会话累计 ' + this.totalBytes + ' 字节 ≥ 会话软上限 ' + this.limits.sessionSoftLimitBytes +
          '（提醒不强制停：继续录制，由人工决策）',
        'notify-only',
      );
    }
    this.onLog('  video.seg#' + cur.seg + ' 落盘 ' + cur.rel + '（' + size + ' 字节 / ' + elapsed + 'ms）');
  }

  /**
   * 执行一次 screencast 操作（start/stop）并加**有界等待**。成功返回 `null`；
   * 抛错或超时返回可读原因（调用方据此记 `video.encoder-fail`，不阻塞采集/收尾）。
   */
  private async runScreencastOp(fn: () => Promise<unknown>, op: string): Promise<string | null> {
    let err: string | null = null;
    let p: Promise<unknown>;
    try {
      p = Promise.resolve(fn());
    } catch (e) {
      return op + ' 抛错：' + String((e as Error)?.message ?? e);
    }
    p.catch((e) => {
      err = String((e as Error)?.message ?? e);
    });
    const finished = await withTimeout(p, SCREENCAST_OP_TIMEOUT_MS);
    if (!finished) {
      return op + ' 超时（' + SCREENCAST_OP_TIMEOUT_MS + 'ms 未返回；页面可能卡在未完成的导航上）';
    }
    return err ? op + ' 抛错：' + err : null;
  }

  private failEncoder(msg: string): void {
    this.encoderFails++;
    this.encoderBroken = true;
    this.lastError = String(msg).slice(0, 200);
    this.onDegrade(
      'video.encoder-fail',
      'screencast 启动失败（视频通道不可用，其余通道照常采集）：' + this.lastError,
      'record-and-continue',
    );
    this.onWarn('视频编码器不可用（video.encoder-fail）：' + this.lastError);
  }

  private pageMeta(page: Page): { url: string; title: string } {
    let url = '';
    try {
      url = page.url() || '';
    } catch {
      url = '';
    }
    return { url, title: '' };
  }
}
