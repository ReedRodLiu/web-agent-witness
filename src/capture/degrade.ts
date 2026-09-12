/**
 * capture/degrade.ts — 采集期降级登记（工单 18 定案：`manifest.degrade[]`，命名空间 `capture.degrade`）
 *
 * 背景（spec §2.12 / 18 定案）：
 *  - 拍板口径 = **软上限提醒 + 人工决策，不自动停 / 不自动丢**（唯一例外：`console.quota` 沿用 16 丢弃口径）；
 *  - 降级码词表 **14 码冻结**：`disk.low-water` / `video.seg-full` / `video.quota-exceeded` /
 *    `video.encoder-fail` / `body.cap-10mb` / `body.evicted` / `body.session-quota` /
 *    `snap.long-oversize` / `snap.viewport-oversize` / `struct.budget-hit` / `net.quota` /
 *    `console.quota` / `session.crash-recovered` / `session.seal-repaired`；
 *  - 每条 `{code, atSeq?, reason, recoveredAt?, action}`；`session.*` 两码记录事件于 `degrade[]`，
 *    **不重写** 21 的 `capture.status` / `sealReason` 字段值。
 *
 * 纪律：本模块**只接受冻结码表内的码**——传入码表外的码即抛错（防止实现私自发明降级码绕过验收）。
 * 「不静默失败」的落点：任何越界/读取失败都必须经此处登记，并随 finalize 写入 `manifest.degrade[]`。
 */

/** 冻结的 14 个降级码（18 定案；不得在此之外发明新码）。 */
export const DEGRADE_CODES = [  'disk.low-water',
  'video.seg-full',
  'video.quota-exceeded',
  'video.encoder-fail',
  'body.cap-10mb',
  'body.evicted',
  'body.session-quota',
  'snap.long-oversize',
  'snap.viewport-oversize',
  'struct.budget-hit',
  'net.quota',
  'console.quota',
  'session.crash-recovered',
  'session.seal-repaired',
] as const;

export type DegradeCode = (typeof DEGRADE_CODES)[number];

export interface DegradeEntry {
  code: DegradeCode;
  /** 降级发生时刻最近的已落盘 seq（未知则缺省）。 */
  atSeq?: number;
  reason: string;
  recoveredAt?: number;
  /** 18 定案口径：本条降级实际采取的动作（提醒不强制丢 / 跳过读取……），如实记录不粉饰。 */
  action: string;
}

export class DegradeRegistry {
  private readonly entries: DegradeEntry[] = [];
  private readonly seen = new Set<string>();

  /**
   * 登记一条降级。`code` 必须在冻结 14 码内，否则抛错（防私自发明降级码）。
   * 同一 `code` 默认只登记一次（避免同一会话内同一码刷屏）；`once:false` 可强制多条。
   */
  add(code: string, reason: string, opts?: { atSeq?: number; action?: string; once?: boolean }): boolean {
    if (!(DEGRADE_CODES as readonly string[]).includes(code)) {
      throw new Error('非法降级码（不在 18 定案冻结的 14 码内）：' + code);
    }
    const once = opts?.once !== false;
    if (once && this.seen.has(code)) return false;
    this.seen.add(code);
    const entry: DegradeEntry = {
      code: code as DegradeCode,
      reason,
      action: opts?.action ?? 'record-and-continue',
    };
    if (typeof opts?.atSeq === 'number' && Number.isFinite(opts.atSeq)) entry.atSeq = opts.atSeq;
    this.entries.push(entry);
    return true;
  }

  /**
   * 标注某降级码「已恢复」（additive；18 定案 `{code, atSeq?, reason, recoveredAt?, action}` 的
   * `recoveredAt` 落地）：把最后一次以该码登记的条目的 `recoveredAt` 置为给定时刻。
   * 未登记过该码则无操作（不凭空造条目）。返回是否确实标注了恢复。
   *
   * 用途（票 07）：`video.seg-full`（单段达上限已轮转）在下一段真正开始录制时算「恢复」——
   * 轮转是提醒 + 记码 + 继续录，不是自动停。
   */
  recover(code: string, atMs: number): boolean {
    if (!(DEGRADE_CODES as readonly string[]).includes(code)) {
      throw new Error('非法降级码（不在 18 定案冻结的 14 码内）：' + code);
    }
    if (!Number.isFinite(atMs)) return false;
    for (let i = this.entries.length - 1; i >= 0; i--) {
      if (this.entries[i].code === code) {
        this.entries[i].recoveredAt = atMs;
        return true;
      }
    }
    return false;
  }

  /** 已登记条目（按登记顺序）。 */
  list(): DegradeEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  has(code: string): boolean {
    return this.seen.has(code);
  }

  get count(): number {
    return this.entries.length;
  }
}
