/**
 * timeline/writer.ts — 统一时间线 writer（docs/schema-v0.1.md §2，F2/F3 冻结契约）
 *
 * - 单 writer 串行 append → 全局唯一 seq（NDJSON / UTF-8 / append-only）；
 * - 信封：v=1 / seq / kind / ts(epoch ms) / recv(Node 到达时刻) / page{url,title}；
 *   内容字段由调用方随行提交（构造完整后再写，写盘后不再改）；
 * - 大负载外置 `raw/blobs/`、行内只留 ref —— 由调用方负责（本票最小闭环无外置负载通道）；
 * - `meta.seal` 末行：seal 之后一律丢弃后续写入（保证 seal = 末行契约）；
 * - capture-time 秘密阻断接缝（ADR-0002，工单11 接入）：setRowSanitizer ——
 *   写盘前对行做最后改写。本票只留接口，不实现任何规则（防 Speculative Generality）。
 *
 * 本票（工单01）不做：128MB 滚动分片、tCDP/tPerf 时钟校准、撕裂尾行隔离 —— 工单02。
 */
import fs from 'fs';
import path from 'path';

export interface TimelinePage {
  url: string;
  title?: string;
}

/** 调用方提交的行：kind/ts/page 必填，其余为该 kind 的内容字段。 */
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

/** capture-time 写盘前改写接缝（工单11 接入）。 */
export type RowSanitizer = (row: TimelineRow) => TimelineRow;

function normalizePage(page: unknown): TimelinePage {
  if (page && typeof page === 'object') {
    const p = page as TimelinePage;
    return { url: String(p.url ?? ''), title: String(p.title ?? '') };
  }
  return { url: '', title: '' };
}

export class TimelineWriter {
  private readonly file: string;
  private seq = 0;
  private rowCount = 0;
  private sealed = false;
  private sanitizer: RowSanitizer | null = null;
  private readonly byKind = new Map<string, number>();

  /** @param rawDir run 目录下的 raw/ 目录（不存在则创建） */
  constructor(rawDir: string) {
    fs.mkdirSync(rawDir, { recursive: true });
    this.file = path.join(rawDir, 'timeline.ndjson');
  }

  get timelineFile(): string {
    return this.file;
  }

  /** 已写入的总行数（含 meta.seal）。 */
  get count(): number {
    return this.rowCount;
  }

  get isSealed(): boolean {
    return this.sealed;
  }

  get countsByKind(): Record<string, number> {
    return Object.fromEntries(this.byKind);
  }

  /**
   * capture-time 秘密阻断接缝（ADR-0002 / 工单11 接入点）。
   * 写盘前对每一行做最后改写；本票不注册任何实现。
   */
  setRowSanitizer(fn: RowSanitizer): void {
    this.sanitizer = fn;
  }

  /**
   * 提交一行。行内容必须在调用前构造完整（信封 v/seq/recv 由 writer 补齐）。
   * seal 之后返回 null 并丢弃（meta.seal = 时间线末行契约）。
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
    this.append(row);
    return row;
  }

  /**
   * 写 `meta.seal` 末行（含 reason 与 count）并封口。
   * count 语义 = 含 seal 行在内的总行数（verify:archive 以「末行 count == 文件总行数」断言自洽）。
   * 重复 seal 幂等：返回 null。
   */
  seal(reason: string): TimelineRow | null {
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
    fs.appendFileSync(this.file, JSON.stringify(row) + '\n', 'utf8');
    this.rowCount++;
    this.byKind.set(row.kind, (this.byKind.get(row.kind) ?? 0) + 1);
  }
}
