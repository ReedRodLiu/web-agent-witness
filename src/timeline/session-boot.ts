/**
 * timeline/session-boot.ts — 启动窗口的行缓冲与「首行恒为 meta.session」门（票 02 D2 修复）
 *
 * 背景（schema F2 冻结）：时间线**首行必须是 `meta.session`**；而 meta.session 要内嵌首步时钟校准
 * 快照（§3），只能等主页面导航 + 首步 `evaluate` 之后才可写。于是存在一个**启动窗口**
 * （context 建立 → 首步 `goto({waitUntil:'domcontentloaded'})` 完成）：浏览器已会派发
 * `action.page-open` / `action.nav`，而用户也可能在此窗口内结束采集（关窗 / 回车 / 悬浮停止——
 * 三入口同路 `requestFinalize`）。慢站点上该窗口可达秒级。
 *
 * 修复前缺陷（D2，独立审核实测复现）：`context.on('close')` 早于 `meta.session` 落盘注册，若用户在
 * 启动窗口内关窗，`requestFinalize` 会先 `writer.seal()`，随后 meta.session 的写入因 writer 已 sealed
 * 而**静默返回 null 被丢弃** —— 产出一个「首行 = meta.seal、已封口（因此永不补封口）、无任何降级标注」
 * 的坏档，且日志还打印与事实相反的成功信息。
 *
 * 本模块把该窗口的两件事收在一处（capture-child 与本仓库回归测试**共用同一实现**）：
 *  ① **缓冲**：meta.session 之前的行暂存、保持到达顺序，待首行落盘后按序补写（seq 在补写时才分配，
 *     故首行恒为 meta.session 且首行 seq=1）；
 *  ② **门**：`ensureSessionRow` 幂等保证 meta.session 先于 `writer.seal` 落盘。结束信号即使抢先，
 *     也由它补落首行并如实标记 `preempted`（调用方据此在 seal 上写降级标注），绝不出现
 *     「首行 = meta.seal」的坏档；
 *  ③ **不静默**：seal 之后的行一律计数 + 告警（`emitRow` 返回 false），不无声丢弃。
 *
 * 首行纪律与时钟纪律见 capture-child.ts 与 schema §2/§3。
 */
import { TimelineWriter, TimelineRow, TimelineRowInput } from './writer';

export interface SessionBootOptions {
  /** 告警出口（capture-child 接到 console；测试接到数组以断言「确实告警」）。 */
  onWarn?: (message: string) => void;
  /**
   * 每行**成功落盘后**的回调（additive；票 04 接入点）。
   * 用途：让 Node 侧知道某行的最终 `seq`（启动窗口内缓冲的行在补写时才定序）——
   * 票 04 用它标注「最近操作 seq」（`byActionSeq`）与 `net.request` 行的 seq。
   * 仅在 `writer.write` 真正返回行时触发；被丢弃/被拒的行不触发。
   */
  onRowWritten?: (input: TimelineRowInput, row: TimelineRow) => void;
}

export interface SessionRowResult {
  /** meta.session 是否已落盘（幂等：此前已写过则恒为 true）。 */
  written: boolean;
  /** 是否由结束信号抢先（正常流程未走到首行 / writer 已被封口）——为 true 时该 run 应被标注为异常档。 */
  preempted: boolean;
}

export class SessionBoot {
  private readonly writer: TimelineWriter;
  private readonly warn: (message: string) => void;
  private readonly onRowWritten: (input: TimelineRowInput, row: TimelineRow) => void;
  private buffer: TimelineRowInput[] = [];
  private written = false;
  private preempted = false;
  private dropped = 0;
  /** 首行门承诺的 resolve（票 20 P-1；见 whenSessionRowWritten）。声明在 gate 之前以保初始化顺序。 */
  private firstRowResolve: (() => void) | null = null;
  private firstRowSettled = false;
  private readonly firstRowGate = new Promise<void>((resolve) => {
    this.firstRowResolve = resolve;
  });

  constructor(writer: TimelineWriter, opts?: SessionBootOptions) {
    this.writer = writer;
    this.warn = opts?.onWarn ?? (() => {});
    this.onRowWritten = opts?.onRowWritten ?? (() => {});
  }

  get sessionRowWritten(): boolean {
    return this.written;
  }

  get preemptedByFinalize(): boolean {
    return this.preempted;
  }

  get droppedAfterSealCount(): number {
    return this.dropped;
  }

  get bufferedCount(): number {
    return this.buffer.length;
  }

  /**
   * 统一出口：meta.session 之前入缓冲（保持到达顺序），之后直写 writer。
   * seal 之后**不静默丢弃**：计数 + 告警并返回 false（调用方可据此感知）。
   */
  emitRow(input: TimelineRowInput): boolean {
    if (this.writer.isSealed) {
      this.dropped++;
      this.warn('时间线已封口，丢弃 1 行（kind=' + String(input?.kind) + '）；累计丢弃 ' + this.dropped + ' 行');
      return false;
    }
    if (!this.written) {
      this.buffer.push(input);
      return true;
    }
    const row = this.writer.write(input);
    if (row) this.onRowWritten(input, row);
    return true;
  }

  /**
   * 首行门承诺（票 20 P-1 修复，additive）：`meta.session` 已落盘、或 writer 已封口（缓冲被丢弃）后 resolve。
   *
   * 用途：让「发出行之后必须拿到该行**真实 seq**」的写入方（快照通道——`snap.mark` 的截图/结构 `ref`
   * 必须与行一一对应）在启动窗口内等待定序。否则 `emitRow` 返回的「已入缓冲」（行**必写**，只是 seq
   * 待定）会被误读成「行未落盘」，调用方据此清掉**仍将被引用**的 blob → 时间线留下断链引用。
   *
   * 恒可达（不悬挂的论证）：capture-child 的正常路径（首步时钟校准后的 `ensureSessionRow`）与结束路径
   * （`requestFinalize` 的首行门）**必有一处**调用 `ensureSessionRow`；其三条出口（已写过 / 已封口 /
   * 写入被拒与成功）全部 settle 本承诺。调用方仍按有界等待使用（见 `SnapshotCapture.awaitSessionRow`）。
   */
  async whenSessionRowWritten(): Promise<void> {
    return this.firstRowGate;
  }

  private settleFirstRowGate(): void {
    if (this.firstRowSettled) return;
    this.firstRowSettled = true;
    if (this.firstRowResolve) this.firstRowResolve();
  }

  /**
   * 首行门：保证 `meta.session` 先落盘（幂等）。**调用方必须在 `writer.seal()` 之前先调用本方法。**
   * - 正常流程：`fromFinalize` 省略/false；
   * - 结束信号抢先（`finalizing` 已置位，首步校准可能未完成）：`fromFinalize=true` → 补落首行并标记
   *   `preempted`，调用方据此在 seal 上写降级标注（如实、不伪装成正常收尾）；
   * - writer 已被抢先封口：记录 `preempted`、丢弃缓冲行并计数、告警，返回 `written=false`——
   *   绝不静默。
   */
  ensureSessionRow(input: TimelineRowInput, opts?: { fromFinalize?: boolean }): SessionRowResult {
    if (this.written) {
      this.settleFirstRowGate();
      return { written: true, preempted: false };
    }
    if (this.writer.isSealed) {
      this.preempted = true;
      const n = this.buffer.length;
      this.dropped += n;
      this.buffer.length = 0;
      this.warn(
        'writer 已封口：meta.session 无法落盘，首行契约被打破（本 run 为异常档' + (n > 0 ? '；另丢弃缓冲行 ' + n + ' 条' : '') + '）',
      );
      this.settleFirstRowGate();
      return { written: false, preempted: true };
    }

    const preempted = opts?.fromFinalize === true;
    const row = this.writer.write(input);
    if (!row) {
      // writer 未封口时 write 返回 null 只会因 kind/ts 非法 —— 同样是首行契约被打破，如实告警。
      this.preempted = true;
      this.warn('meta.session 写入被拒（kind/ts 非法），首行契约被打破');
      this.settleFirstRowGate();
      return { written: false, preempted: true };
    }

    this.written = true;
    if (row) this.onRowWritten(input, row);
    for (const buffered of this.buffer) {
      const written = this.writer.write(buffered);
      if (written) this.onRowWritten(buffered, written);
    }
    this.buffer.length = 0;

    if (preempted) {
      this.preempted = true;
      this.warn('启动窗口内收到结束信号：meta.session 于校准快照生成前落盘（clock 可能为 null），本 run 为启动期截断产物');
    }
    this.settleFirstRowGate();
    return { written: true, preempted };
  }
}
