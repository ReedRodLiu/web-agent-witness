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

/**
 * **行的提交结果（三态，票 20 P-1 / RC-KL-1 修复）** —— 由本模块（唯一拥有 writer 状态知识的层）给出。
 *
 * 为什么必须是三态而不是 `number | null`：旧契约把「已入缓冲、seq 待定」与「被丢弃、永不写」**压成同一个
 * `null`**，而这两件事对调用方的处置**语义相反**（前者 blob 必须保留、后者可删）。
 * 20s cap 超时恰好制造前一种情形 ⇒ 快照层一律删图 ⇒ 随后 buffer 补写 ⇒ **断链引用**。
 *
 * 语义（**不得**用 `seq === null` 反推失败）：
 *  - `written`  —— 行已由 writer 落盘并定序；`seq` 是正式序号。blob **必须保留**。
 *  - `buffered` —— 行**已被本模块接收并持有**，待`meta.session` 落盘后由 `ensureSessionRow` 按到达序补写。
 *                 **不携带 seq**（此时尚未定序，伪造即造假）；**不表示失败**。blob **必须保留**。
 *  - `dropped`  —— writer **明确未接受**该行且**无未来写入义务**（当前仅：writer 已封口）。
 *                 调用方才可删blob / 记 fail。`reason` 必填（不得静默）。
 *
 * **「buffered 后必写」的保证由本模块提供，但有两条已知例外**（独立审查 2026-10-06 探针实证，勿删）：
 * 依据：`emitRow`/`submitRow` 首行即检查 `writer.isSealed` 并返回 `dropped` ⇒ 已封口的行**根本不会进 buffer**；
 * 补写走同一个 `writer.write`，其返回 `null` 只在 `sealed` 或 `kind`/`ts` 非法时发生。
 * - **例外 P1**：调用 `ensureSessionRow` 之前 writer 已被抢先封口 ⇒ 走下方 `isSealed` 分支，**丢弃整个 buffer**。
 * - **例外 P2**：`ensureSessionRow` 自身被拒（`meta.session` 的 kind/ts 非法）⇒ 走「写入被拒」分支，**不 flush**。
 * 两者都会让已缓冲的行**永不落盘**，而调用方按契约已保留 blob ⇒ 产生**孤儿 blob**（行从未写、文件留着）。
 * **生产可达性**：`requestFinalize` 强制先 `ensureSessionRow` 再 `writer.seal`（见 capture-child），
 * 且 `meta.session` 由 `buildSessionRow()` 构造、kind/ts 恒合法 ⇒ 两例外在生产路径**均不可达**（已实证）。
 * ⚠️ **正因为存在例外，调用方不得把「buffered」当成「行一定存在」做更激进的推断**
 * （例如据此删引用、或把 seq 当已定）。本契约只保证「**不得删 blob**」这一条。
 */
export type RowSubmitResult =
  | { state: 'written'; seq: number }
  | { state: 'buffered' }
  | { state: 'dropped'; reason: string };

/** `buffered` 的统一构造（便于测试与调用方断言形状一致）。 */
function buffered(): RowSubmitResult {
  return { state: 'buffered' };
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
   *
   * @deprecated **保留原 `boolean` 形状不动**（RC-KL-1 修复的「无 silent change」硬要求）。
   * 新代码请用 {@link submitRow} ——它能区分「已入缓冲（seq 待定）」与「被丢弃」，
   * 而这正是 P-1 断链引用的根因：`emitRow`对二者都返回 `true`，
   * `capture-child.emitRowWithSeq` 再因 seq 未定而返回 `null`，快照层便误删仍将被引用的 blob。
   *
   * ⚠️ **本方法与 {@link submitRow} 的返回值不是简单派生**（刻意如此）：
   * 未封口但 `writer.write` 拒绝（kind/ts 非法）时，本方法**历史上返回 `true`**，
   * 而 `submitRow` 如实返回 `dropped`。改掉这一点会让既有 consumer 看到 silent change，
   * 故此处保留原行为；该差异本身另记为待收项（`submitRow` 才是正确出口）。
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
   * 提交一行的**三态**结果（票 20 P-1 / RC-KL-1 修复的唯一推荐出口）。
   *
   * 与 {@link emitRow} 的关系：`emitRow` = `submitRow(...).state !== 'dropped'`（纯派生，无独立逻辑）。
   * 关键语义差异（**旧契约无法表达的那一维**）：
   *   - `written` ⇒ 有正式 seq；
   *   - `buffered` ⇒ **已被接收、后续保证补写**，但尚无 seq。`emitRow` 对它返回 `true`，
   *     而 `capture-child.emitRowWithSeq` 因 seq 回调未触发而返回 `null` —— 调用方若按`null` 判失败，
   *     就会删掉仍将被引用的 blob（20s cap 超时路径 ⇒ 断链引用）。
   *
   * 保持不变的部分：落盘顺序、缓冲 FIFO、`onRowWritten` 时机、seal 后计数 + 告警、schema 零改动。
   */
  submitRow(input: TimelineRowInput): RowSubmitResult {
    if (this.writer.isSealed) {
      this.dropped++;
      this.warn('时间线已封口，丢弃 1 行（kind=' + String(input?.kind) + '）；累计丢弃 ' + this.dropped + ' 行');
      return { state: 'dropped', reason: '时间线已封口（writer.isSealed），无未来写入义务' };
    }
    if (!this.written) {
      // 已入缓冲 ⇒ 所有权在本模块 ⇒ 后续由 ensureSessionRow 按到达序补写。**不伪造 seq。**
      this.buffer.push(input);
      return buffered();
    }
    const row = this.writer.write(input);
    if (!row) {
      // 未封口却写失败 ⇒ 只可能是 kind/ts 非法（writer 的唯一非 sealed 拒绝原因）。
      // 此时 writer **没有**接收该行 ⇒ 属 dropped（未来不会出现引用该 blob 的行）。
      return { state: 'dropped', reason: 'writer.write 拒绝该行（kind/ts 非法）' };
    }
    this.onRowWritten(input, row);
    return { state: 'written', seq: row.seq };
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
