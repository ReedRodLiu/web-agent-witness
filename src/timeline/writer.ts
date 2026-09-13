/**
 * timeline/writer.ts — 统一时间线 writer（docs/schema-v0.1.md §2，F2/F3 冻结契约）
 *
 * - 单 writer 串行 append → 全局唯一 seq（NDJSON / UTF-8 / append-only）；
 * - 信封：v=1 / seq / kind / ts(epoch ms) / recv(Node 到达时刻) / page{url,title}；
 *   内容字段（含 tCDP/tPerf 平铺原始刻度、ref 外置指针）由调用方随行提交；
 * - 大负载外置 `raw/blobs/`、行内只留 ref（`writeBlob` 提供外置能力，调用方负责在行内只放 ref）；
 * - 时间线**主文件恒为 `raw/timeline.ndjson`**（冻结契约 schema Q3 / F2 的字面口径）；主文件超阈值
 *   （默认 128MB，冻结值；可注入内部构造参数供测试）才滚动续号，滚动片依次
 *   `timeline-000001.ndjson → timeline-000002.ndjson → …`，seq 跨片连续不重置（工单02 修正）；
 * - 兼容读取遗留的纯编号分片 run（票 01 之前/之中的产物，无 `timeline.ndjson`）；
 * - 每 page 时钟校准样本写 `raw/meta/clock.json`（工单02，§2.13 / §3）；
 * - `meta.seal` 末行：seal 之后一律丢弃后续写入（保证 seal = 末行契约）；
 * - 撕裂尾行隔离 + 启动补封口由 `repair.ts` 负责（工单02，§2.14）；本文件只提供重开续写能力；
 * - capture-time 秘密阻断接缝（ADR-0002，工单11 接入）：setRowSanitizer —— 写盘前对行做最后改写。
 *
 * 时钟纪律（schema §3 / spec §2.13 判据⑤）：`ts` 是裸 epoch 毫秒主轴；事件自带刻度
 * （页面 `tPerf`、CDP `tCDP{mono,wall}`）平铺在独立字段，**绝不塞进 `ts`**；`recv` 仅作 Node 到达
 * 时刻的粗粒度兜底监控，**禁止**用它代替事件自带时钟做精确关联。本 writer 只负责把调用方给的
 * 字段原样落盘，调用方须遵守上述纪律（见 capture-child.ts 注释与 organize 关联实现）。
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/** 冻结的默认滚动阈值（spec §7 / schema Q3）：128MB。参数集中化归工单20，本类仅暴露内部构造注入点。 */
export const ROLL_THRESHOLD_BYTES_DEFAULT = 128 * 1024 * 1024;

export interface TimelinePage {
  url: string;
  title?: string;
}

/** 调用方提交的行：kind/ts/page 必填，其余为该 kind 的内容字段（含 tCDP/tPerf/ref 等）。 */
export interface TimelineRowInput {
  kind: string;
  ts: number;
  page: TimelinePage;
  [key: string]: unknown;
}

/** 落盘后的行（信封已补齐）。 */
export interface TimelineRow {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  recv: number;
  page: TimelinePage;
  [key: string]: unknown;
}

/** 大负载外置后的行内 ref（schema §2 负载规则）。 */
export interface BlobRef {
  file: string; // 相对 raw/ 的路径，如 "blobs/body-<sha8>.json"
  sha256: string;
  size: number;
}

/** capture-time 写盘前改写接缝（工单11 接入点）。 */
export type RowSanitizer = (row: TimelineRow) => TimelineRow;

/**
 * capture-time **大负载写盘前**改写接缝（工单11 接入点）。
 * ADR-0002 第 3 个拦截点即「`requestfinished` 后 body 落盘前」——`ref` 行改不了 blob 里的字节，
 * 故 body/大负载的内容扫描必须发生在 `writeBlob` 写入之前；本票（04）只留接缝，不注册实现。
 * `meta.mime`（票 11 additive 可选字段）：body 的 MIME——引擎据此落实「超 128KB 跳过全量扫描，
 * 已知高危 MIME 仍扫」的 13 定案口径；不传时按扩展名判定。
 */
export type BlobSanitizer = (content: Buffer, meta: { prefix: string; ext: string; mime?: string }) => Buffer;

/** 时钟校准样本（schema §3：`raw/meta/clock.json` 每行）。 */
export interface ClockSample {
  pageId: string;
  timeOrigin: number; // performance.timeOrigin（epoch ms）
  syncedAt: number; // 同步时刻 epoch ms
  nodeNow: number; // Node 侧 Date.now() 同步采样
  perfNow: number; // 页面侧 performance.now() 同步采样
  offsetSamples?: number[]; // nodeNow - (timeOrigin + perfNow) 漂移样本
}

function normalizePage(page: unknown): TimelinePage {
  if (page && typeof page === 'object') {
    const p = page as TimelinePage;
    return { url: String(p.url ?? ''), title: String(p.title ?? '') };
  }
  return { url: '', title: '' };
}

function zeroPad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

/** 冻结主文件名（schema Q3 / F2 字面口径）：第 1 片一律是它，不参与编号命名。 */
const MAIN_TIMELINE_FILE = 'timeline.ndjson';

/**
 * 分片文件名：序号 0 = 冻结主文件 `timeline.ndjson`；序号 ≥1 = 滚动片 `timeline-00000N.ndjson`。
 * （滚动只发生在主文件超 128MB 阈值之后，故「首片 = timeline.ndjson」恒成立。）
 */
function shardFileName(index: number): string {
  return index <= 0 ? MAIN_TIMELINE_FILE : `timeline-${zeroPad(index, 6)}.ndjson`;
}

/**
 * 分片排序序号：`timeline.ndjson` = 0（视为第 1 片，永远排最前），`timeline-00000N.ndjson` = N。
 * 两者并存时序号不同（0 vs 1），排序结果唯一确定，不依赖 V8 排序稳定性。
 */
function shardIndex(name: string): number {
  const m = /^timeline(?:-(\d{6}))?\.ndjson$/.exec(name);
  if (!m) return Number.MAX_SAFE_INTEGER;
  return m[1] ? parseInt(m[1], 10) : 0;
}

/** 列出 run 的 timeline 分片文件（绝对路径），按分片序号升序（主文件 `timeline.ndjson` 排除最前）。 */
export function listTimelineShards(rawDir: string): string[] {
  if (!fs.existsSync(rawDir)) return [];
  const files = fs.readdirSync(rawDir).filter((f) => {
    const m = /^timeline(?:-(\d{6}))?\.ndjson$/.exec(f);
    return !!m;
  });
  files.sort((a, b) => {
    const ia = shardIndex(a);
    const ib = shardIndex(b);
    // 序号不同按序号；序号相同（理论不可达）按文件名，保证顺序确定。
    return ia - ib || (a < b ? -1 : a > b ? 1 : 0);
  });
  return files.map((f) => path.join(rawDir, f));
}

/** 读取全部分片、按序拼接为行对象数组（仅解析成功的完整行）。 */
export function readTimelineRows(rawDir: string): Record<string, unknown>[] {
  return readTimelineRowsWithBad(rawDir).rows;
}

/** 同 readTimelineRows，但额外返回无法解析的完整行数（badJsonRows，供完整性核验）。 */
export function readTimelineRowsWithBad(rawDir: string): { rows: Record<string, unknown>[]; badJsonRows: number } {
  const rows: Record<string, unknown>[] = [];
  let badJsonRows = 0;
  for (const file of listTimelineShards(rawDir)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line) as Record<string, unknown>);
      } catch {
        badJsonRows++;
      }
    }
  }
  return { rows, badJsonRows };
}

/** 该 run 的时间线是否已正常封口（末行 kind === meta.seal）。 */
export function isRunSealed(rawDir: string): boolean {
  const rows = readTimelineRows(rawDir);
  for (let i = rows.length - 1; i >= 0; i--) {
    const k = rows[i].kind;
    if (k === 'meta.seal') return true;
    if (k) return false; // 末行是其它 kind → 未封口
  }
  return false;
}

export class TimelineWriter {
  private readonly rawDir: string;
  private readonly metaDir: string;
  private readonly blobsDir: string;
  private readonly rollThreshold: number;
  private seq = 0;
  private rowCount = 0;
  /** 当前分片序号（0 = 主文件 timeline.ndjson；≥1 = 滚动片），rollIfNeeded 时递增。 */
  private shardIndex = 0;
  private currentFile: string;
  private currentBytes = 0;
  private rowsInCurrentFile = 0;
  private sealed = false;
  private sanitizer: RowSanitizer | null = null;
  private blobSanitizer: BlobSanitizer | null = null;
  private clockPages: ClockSample[] = [];

  /** @param rawDir run 目录下的 raw/ 目录（不存在则创建） */
  constructor(rawDir: string, opts?: { maxFileBytes?: number }) {
    this.rawDir = rawDir;
    fs.mkdirSync(rawDir, { recursive: true });
    this.metaDir = path.join(rawDir, 'meta');
    this.blobsDir = path.join(rawDir, 'blobs');
    fs.mkdirSync(this.metaDir, { recursive: true });
    this.rollThreshold = opts?.maxFileBytes ?? ROLL_THRESHOLD_BYTES_DEFAULT;
    this.shardIndex = 0; // 首片 = 冻结主文件 raw/timeline.ndjson
    this.currentFile = path.join(rawDir, shardFileName(0));
    this.currentBytes = fs.existsSync(this.currentFile) ? fs.statSync(this.currentFile).size : 0;
  }

  /**
   * 重开一个已存在的 run 的 writer，从磁盘恢复 seq / 分片序号 / 字节数 / 封口状态，可继续 append。
   * 续写片 = 磁盘上的**末片**（按分片序号），滚动时自该序号 +1 续号——遗留纯编号分片 run 亦不撞号。
   */
  static reopen(rawDir: string, opts?: { maxFileBytes?: number }): TimelineWriter {
    const w = new TimelineWriter(rawDir, opts);
    const shards = listTimelineShards(rawDir);
    let maxSeq = 0;
    let total = 0;
    for (const f of shards) {
      const text = fs.readFileSync(f, 'utf8');
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          const r = JSON.parse(line) as TimelineRow;
          if (typeof r.seq === 'number' && r.seq > maxSeq) maxSeq = r.seq;
          total++;
        } catch {
          /* 坏行不计 */
        }
      }
    }
    w.seq = maxSeq;
    w.rowCount = total;
    w.shardIndex = shards.length ? shardIndex(path.basename(shards[shards.length - 1])) : 0;
    w.currentFile = shards.length ? shards[shards.length - 1] : path.join(rawDir, shardFileName(0));
    w.currentBytes = fs.existsSync(w.currentFile) ? fs.statSync(w.currentFile).size : 0;
    w.sealed = isRunSealed(rawDir);
    return w;
  }

  get timelineFile(): string {
    return this.currentFile;
  }

  get shardFiles(): string[] {
    return listTimelineShards(this.rawDir);
  }

  /** 已写入的总行数（含 meta.seal）。 */
  get count(): number {
    return this.rowCount;
  }

  get isSealed(): boolean {
    return this.sealed;
  }

  /**
   * capture-time 秘密阻断接缝（ADR-0002 / 工单11 接入点）。
   * 写盘前对每一行做最后改写；本票不注册任何实现。
   */
  setRowSanitizer(fn: RowSanitizer): void {
    this.sanitizer = fn;
  }

  /**
   * capture-time 大负载阻断接缝（ADR-0002 第 3 个拦截点：body 落盘前）。
   * 写盘前对 blob 内容做最后改写；本票不注册任何实现。
   */
  setBlobSanitizer(fn: BlobSanitizer): void {
    this.blobSanitizer = fn;
  }

  /**
   * 提交一行。行内容必须在调用前构造完整（信封 v/seq/recv 由 writer 补齐）。
   * seal 之后返回 null 并丢弃（meta.seal = 时间线末行契约）。
   * 若当前分片写入后将超阈值且当前分片已有内容，则滚动到下一分片（seq 不重置）。
   */
  write(input: TimelineRowInput): TimelineRow | null {
    if (this.sealed) return null;
    if (!input || typeof input.kind !== 'string' || !input.kind) return null;
    if (typeof input.ts !== 'number' || !Number.isFinite(input.ts)) return null;
    const { kind, ts, page, ...content } = input;
    let row: TimelineRow = {
      v: 1,
      seq: ++this.seq,
      kind,
      ts,
      recv: Date.now(),
      page: normalizePage(page),
      ...content,
    };
    if (this.sanitizer) {
      const out = this.sanitizer(row);
      if (out && typeof out === 'object') row = out;
    }
    this.rollIfNeeded(row);
    this.append(row);
    return row;
  }

  private rollIfNeeded(row: TimelineRow): void {
    const lineLen = Buffer.byteLength(JSON.stringify(row) + '\n', 'utf8');
    if (this.rowsInCurrentFile > 0 && this.currentBytes + lineLen > this.rollThreshold) {
      this.shardIndex++;
      this.currentFile = path.join(this.rawDir, shardFileName(this.shardIndex));
      this.currentBytes = 0;
      this.rowsInCurrentFile = 0;
    }
  }

  /**
   * 写 `meta.seal` 末行（含 reason 与 count）并封口。
   * count 语义 = 含 seal 行在内的总行数。
   * extra 用于附加字段（如崩溃补封口的 `repaired` 标注）。重复 seal 幂等：返回 null。
   */
  seal(reason: string, extra?: Record<string, unknown>): TimelineRow | null {
    if (this.sealed) return null;
    const row: TimelineRow = {
      v: 1,
      seq: ++this.seq,
      kind: 'meta.seal',
      ts: Date.now(),
      recv: Date.now(),
      page: { url: '', title: '' },
      reason,
      count: this.rowCount + 1,
      ...(extra ?? {}),
    };
    if (this.sanitizer) {
      const out = this.sanitizer(row);
      if (out && typeof out === 'object') Object.assign(row, out);
    }
    this.append(row);
    this.sealed = true;
    return row;
  }

  private append(row: TimelineRow): void {
    fs.appendFileSync(this.currentFile, JSON.stringify(row) + '\n', 'utf8');
    this.currentBytes += Buffer.byteLength(JSON.stringify(row) + '\n', 'utf8');
    this.rowsInCurrentFile++;
    this.rowCount++;
  }

  /**
   * 大负载外置：将内容写入 `raw/blobs/<prefix>-<sha8>.<ext>`，返回行内 ref（file/sha256/size）。
   * 调用方负责在时间线行内只放 ref 而非内联大负载（schema §2 负载规则 / F7 冻结）。
   * `opts.mime`（票 11 additive）：blob 的 MIME，供 capture-time 引擎判定「已知高危 MIME 超 128KB 仍扫」。
   */
  writeBlob(content: string | Buffer, opts?: { prefix?: string; ext?: string; mime?: string }): BlobRef {
    let buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    const prefix = opts?.prefix ?? 'blob';
    const ext = (opts?.ext ? (opts.ext.startsWith('.') ? opts.ext.slice(1) : opts.ext) : 'bin') || 'bin';
    const mime = typeof opts?.mime === 'string' && opts.mime ? opts.mime : undefined;
    // 写盘前接缝（ADR-0002：body 落盘前的高危秘密阻断由工单11 注册；本票不注册实现）
    if (this.blobSanitizer) {
      const out = this.blobSanitizer(buf, { prefix, ext, mime });
      if (Buffer.isBuffer(out)) buf = out;
    }
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const sha8 = sha.slice(0, 8);
    const fileName = `${prefix}-${sha8}.${ext}`;
    fs.mkdirSync(this.blobsDir, { recursive: true });
    const abs = path.join(this.blobsDir, fileName);
    fs.writeFileSync(abs, buf);
    return { file: `blobs/${fileName}`, sha256: sha, size: buf.length };
  }

  /** 追加一条页面时钟校准样本并刷新 `raw/meta/clock.json`（schema §3 权威校准记录）。 */
  addClockSample(sample: ClockSample): void {
    const existing = this.clockPages.find((s) => s.pageId === sample.pageId);
    if (existing) {
      existing.offsetSamples = existing.offsetSamples ?? [];
      if (sample.offsetSamples) existing.offsetSamples.push(...sample.offsetSamples);
      else if (typeof sample.nodeNow === 'number' && typeof sample.timeOrigin === 'number' && typeof sample.perfNow === 'number') {
        existing.offsetSamples.push(sample.nodeNow - (sample.timeOrigin + sample.perfNow));
      }
      existing.syncedAt = sample.syncedAt;
      existing.nodeNow = sample.nodeNow;
      existing.perfNow = sample.perfNow;
      existing.timeOrigin = sample.timeOrigin;
    } else {
      const offset =
        typeof sample.nodeNow === 'number' && typeof sample.timeOrigin === 'number' && typeof sample.perfNow === 'number'
          ? [sample.nodeNow - (sample.timeOrigin + sample.perfNow)]
          : [];
      this.clockPages.push({ ...sample, offsetSamples: sample.offsetSamples ?? offset });
    }
    this.flushClock();
  }

  private flushClock(): void {
    const offsets: number[] = [];
    for (const s of this.clockPages) for (const o of s.offsetSamples ?? []) if (Number.isFinite(o)) offsets.push(o);
    offsets.sort((a, b) => a - b);
    const median = offsets.length ? offsets[Math.floor(offsets.length / 2)] : null;
    const doc = {
      schema: 'docs/schema-v0.1.md §3（页面级时钟校准样本，权威校准记录）',
      pages: this.clockPages,
      summary: {
        sampleCount: this.clockPages.length,
        offsetMedianMs: median,
        note: 'epoch = page.timeOrigin + perfNow；offset = nodeNow - (timeOrigin+perfNow)。用于修正历史行 ts，而非重采。',
      },
    };
    fs.writeFileSync(path.join(this.metaDir, 'clock.json'), JSON.stringify(doc, null, 1) + '\n', 'utf8');
  }
}
