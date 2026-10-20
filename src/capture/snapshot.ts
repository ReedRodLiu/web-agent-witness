/**
 * capture/snapshot.ts — 快照触发、稳定判据、去重限流与视口截图（票 05；06 定案 + 20/ADR-0004 参数）
 *
 * 四触发机制（06 Q1 定案）：
 *  - `nav`          跨文档导航（Node 侧：`domcontentloaded`，**仅真实文档加载**）
 *  - `dom-change`   MutationObserver 聚合（页内 `snap-glue.ts`）+ 通用语义开合
 *                   dialog / menu / expand / tab / dropdown / edit 开合语义（`dialog-open` 等）
 *  - `submit-before` 表单提交**前**必拍（`action.submit` 落行后立即拍，不等稳定窗口）
 *  - `route`        SPA pushState/popstate（Node 侧四分类：path 重要 / query 记录 / hash 不触发 / same 丢弃）
 *
 * 稳定判据（06 Q2，spec §7 冻结值 + ADR-0004）：
 *  双静默窗口（显著变化 ≥ QUIET_SIG_MS 且任意变化/长任务 ≥ QUIET_ANY_MS）+ 网络在途 +
 *  `readyState !== 'loading'`；`MAX_WAIT_MS` 硬上限兜底（超时也拍）。
 *  **rAF 帧数不作忙碌判据**（只反映刷新率）。静默状态三字段状态 0 = 「从未发生」→ 写行时记 **null**
 *  （06 S2 修复，判定侧按无穷静默处理）。
 *
 * 去重与限流（06 Q3）：
 *  - 结构指纹相似度 ≥ `SIM_THRESHOLD=0.92`（**冻结**，仅内部构造注入点供测试改小）且非重要态 → skip（`skipReason:'dup'`）；
 *  - `MIN_INTERVAL_MS=2000`（冻结）**仅约束 generic 自动快照**；重要态（manual-save / submit-before /
 *    menu-open / dialog-open / expand-* / route-path …）**不受**去重与限流约束（important 旁路）。
 *  - **决策留痕**：keep / skip（含被去重、被限流）逐条落 `raw/meta/snapshots.json`
 *    （验收清单 §2.10 检查对象明写该文件）——「不因相似度高或来得太密而被悄悄吞掉」。
 *
 * 结果态快照保护（票 08；工单 19 定案 B+C 触发 + D1 值指纹 + 兜底三件套，**全部 additive**）：
 *
 *  1. `after-response` 触发（B 路径）：白名单响应结束点（`xhr` / `fetch` / `document`——含「表单提交
 *     整页刷新」的 document 型；挂接点在 `network.ts` 的 `requestfinished` 落行处，见
 *     `RESULT_TRIGGER_RESOURCE_TYPES`）挂 `why:'after-response'` 的「待观察」候选，页面稳定后经
 *     **no-change 前置门**才建快照。优先级取 **3**（非 important，<6）：高于 `dom-change`(2)——
 *     响应到达是比泛化 DOM 变更更具体的结果态信号，接管挂起的 dom-change；低于 `nav`(4)——
 *     跨文档加载语义优先（document 型提交的结果态行由 `nav` 承载，结果锚点由 `bySubmitSeq` 携带）。
 *
 *  2. **no-change 前置门口径**（「无变化的轮询响应不拍」）：与**上一次 kept 快照**的读数做严格对比——
 *     结构 sim ≥ `SIM_THRESHOLD` **且** 值指纹无变化（`valueChanged === false`）→ skip `'no-change'`。
 *     为什么不用「候选挂起时刻」做基准：响应结束点的页内求值与页内渲染存在竞态（渲染几乎必然先于
 *     Node 侧 `evaluate` 落地），基准会变成渲染后状态 → 真实结果态会被误判为「无变化」而吞掉；
 *     而「与上次 kept 一致」在无变化轮询下于任何时刻读数都相同（无竞态），有变化时二者必然不同。
 *     基准缺失（本页尚无 kept 快照 / 指纹求值失败）→ 门保持开放（宁可多拍不静默吞）。
 *
 *  3. `SUBMIT_GRACE_MS=5000` 宽限（C 机制）：`action.submit` 行落盘后 5s 内**临时免除 min-interval
 *     压制**（专修 F4「快返回结果被吞」；仅提交后窄窗口，不扩大普通限流范围——宽限外的轮询响应
 *     照常受 min-interval 约束）。宽限起点 = 最近一次 `action.submit` 行的落盘时刻（到达序，非因果；
 *     17 定案下快照只拍活动页，提交即发生在活动页）。
 *
 *  4. 值指纹 D1 旁路：值指纹 `valueFp`（表格/列表文本，`snap-fingerprint.ts` 下半部）**任何值变化**
 *     即 bypass 06 的结构 dup 判定（`sim ≥ 0.92` 但值变了 → 照常 keep，救回「值变化型更新
 *     sim 0.92–0.96 被判重丢弃」难例）；keep 与 skip 决策留痕都带 `valueFp` / `valueChanged` / `vSim`
 *     （schema 工单 19 追记②）。06 纯结构去重逻辑原样保留（D1 只是旁路分支）。值指纹求值失败 →
 *     `valueChanged=null` → 不旁路（新维度不可用时 06 独自决定，additive 不改既有路径）。
 *
 *  5. 兜底三件套（`ADD.*` 命名空间，**在 06 kept 决策之后做二次压缩**，不改 06 判定本身；仅作用
 *     结果态快照，**不作用 important**）：`same-value`（相邻同值合并——与上一次 kept **结果态**的
 *     值指纹相同）/ `result-merge`（与上一次 kept 结果态间隔 < `RESULT_MIN_GAP_MS=1000`）/
 *     `result-cap`（60s 滚动窗口内 kept 结果态已达 `RESULT_CAP_PER_MIN=15`）。被压制的候选各自
 *     在 ledger 里留 skip 决策 + 对应 skipReason（每个候选仍恰好一个终局）。
 *     「结果态候选」判定：非 important 且（`why==='after-response'` 或 候选建立时刻落在最近一次
 *     submit 的宽限窗口内）。逐 page 记账（17 定案下快照只拍活动页，与全局口径等效）。
 *
 *  6. `bySubmitSeq`：kept 的结果态快照行携带 submit 到达序标注（additive，08 byActionSeq 之外；
 *     供 09 M3 / 23 反证消费：主证据 = `bySubmitSeq === 本 submit.seq`）。锚点 = 候选建立时刻
 *     「最近一次 `action.submit` 行」的 seq（到达序标注、**非因果**，与 byActionSeq 同口径；
 *     因果判读归 organize 侧）。`submit-before` / `manual-save` 是前置态/用户主动态，**不带**
 *     `bySubmitSeq`（23 定案显式排除 submit-before；原型实测教训：api 秒回时响应可能先于
 *     submit-before 截图落地，前置态误标会污染判据）。
 *
 *  残留收口（PROGRESS §3.1 两条 owner=08）：
 *  - `fireNow` 的 rejection 处理：立即拍照通道（manual-save / submit-before）内任何异常都不再
 *    逃逸为 unhandled rejection；写盘异常按「行未落盘」同口径清理孤儿文件并留 fail 终局。
 *  - 手动保存静默丢弃：页面已关闭（`handleManualSave` 单页兜底 / `fireNow` 的 `ps.closed` 早期返回）
 *    时如实记 fail 决策（不新增状态种类）。注意 `fireNow` 的 `!isActivePage` 早期返回是 17 定案的
 *    有意行为（快照只拍活动页），**不是缺陷，保持现状**（已计 `inactiveSkipped`）。
 *
 * 负载外置（F7）：视口截图外置 `raw/blobs/shot/snap-<id>-v.png`（schema §1 命名），
 *  `snap.mark` 行内只留 `shot.ref{file,sha256,size}`；体积超 5MB 提醒阈值（18）→ 记 `snap.viewport-oversize`
 *  （**提醒不丢，仍落盘**）。行内 / manifest 一律不含宿主绝对路径。
 *
 * 结构引用（票 06 兑现 05 留下的接缝）：
 *  - 每次 kept 快照随图建立 `struct-v0.1` 语义树（`capture/struct.ts`），外置
 *    `raw/blobs/struct/snap-<id>.json`（JSON 明文、无 gzip）；行内只留
 *    `struct.ref{file,sha256,size}` + `budgetHit` / `nodes` / `frames` 可观察事实；
 *  - 触达语义预算 → 行内 `struct.budgetHit=true` **且**登记降级码 `struct.budget-hit`（18 定案 14 码之一）；
 *  - `--also-dom` 是**对比开关**（默认关）：开启时额外落 `raw/blobs/dom/snap-<id>.html`，DOM 不默认落盘。
 *
 * 范围边界（工单 05 明示，避免越界）：
 *  - **视频 / 长图归票 07**（本模块只做视口截图，不做 screencast / longPage 分块）；
 *  - 结果态保护（after-response / 值指纹 valueFp / SUBMIT_GRACE_MS / 限流兜底三件套 / bySubmitSeq）
 *    原计划归票 08——**本版已在本模块内落地**（见上「结果态快照保护」节，全部 additive）。
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Page } from 'playwright';
import type { TimelineRowInput } from '../timeline/writer';
// 票 20 P-1 / RC-KL-1：`emit` 的三态契约由**拥有 writer 状态知识的层**（session-boot）定义，
// 本模块只消费、不自行重判 buffer 状态（避免第二套判定逻辑）。
import type { RowSubmitResult } from '../timeline/session-boot';
import type { SnapshotParams } from './params';
import { STRUCT_PARAMS, captureStruct, type StructDoc, type StructParams } from './struct';
import { capturePageSkeleton, writeSkeletonSnapshot, trimSkeletonCapture, skeletonCaptureBytes, DOM_SKELETON_LIMITS } from './dom-skeleton';
import { sanitizeDomHtml } from './dom-redact';
import {
  StructuralFingerprint,
  RouteKind,
  classifyRoute,
  pageReadyState,
  pageStructuralFingerprint,
  pageValueFingerprint,
  structuralSimilarity,
  valueChangedCount,
  valueFingerprintHex,
  valueSimilarity,
  type ValueFingerprint,
} from './snap-fingerprint';
/**
 * 相似度阈值（06 冻结值；仅内部构造注入点可在测试中调小，冻结默认值不变）。 */
export const SIM_THRESHOLD = 0.92;
/** 稳定判据轮询间隔（实现细节，非冻结值）。 */
export const POLL_MS = 300;
/** 网络在途的等待上限（实现细节，非冻结值）：超过它即便仍有在途请求也继续判定（SSE 这类永不结束的流）。 */
export const NET_WAIT_CAP_MS = 2000;
/** 视口截图提醒阈值 5MB（18 定案：提醒不丢，仍落盘）。 */
export const VIEWPORT_OVERSIZE_BYTES = 5 * 1024 * 1024;
/**
 * 首行门等待上限（票 20 P-1，实现细节非冻结值）：wait 超过它即按既有逻辑继续（有界等待）。
 * 实测真实站点（冷 profile）启动窗口约 1.5–11s；20s 留足余量，同时保证候选终局不被无限期挂住。
 */
export const FIRST_ROW_GATE_WAIT_CAP_MS = 20_000;

/** 结构护栏冻结默认值的键值视图（判断「本 run 是否有护栏覆盖」用；冻结值本身不得改）。 */
function frozenStructLimits(): Record<string, number> {
  return STRUCT_PARAMS as unknown as Record<string, number>;
}

/** 触发优先级（06 表 + 票 08 `after-response`；≥6 = 重要态）。 */
const PRIORITY: Record<string, number> = {
  'submit-before': 8,
  'dialog-open': 6,
  'dialog-close': 6,
  'menu-open': 6,
  'menu-close': 6,
  'expand-open': 6,
  'expand-close': 6,
  'tab-switch': 6,
  'dropdown-change': 6,
  'edit-enter': 6,
  'edit-exit': 6,
  route: 5,
  nav: 4,
  // 票 08（19 定案 B 路径）：非 important（3 < 6）。取值理由见文件头「结果态快照保护」第 1 条：
  // 高于 dom-change(2)（更具体的结果态信号，接管挂起的 dom-change）、低于 nav(4)（跨文档加载语义优先）。
  'after-response': 3,
  'dom-change': 2,
};

/** 开合对合并：close 到来时若挂起候选恰为对应 open，则以结算态（close）落行（06 定案）。 */
const REPLACE_PAIR: Record<string, string> = {
  'dialog-close': 'dialog-open',
  'menu-close': 'menu-open',
  'expand-close': 'expand-open',
  'edit-exit': 'edit-enter',
};

export function isImportantWhy(why: string): boolean {
  return (PRIORITY[why] ?? 0) >= 6;
}

/**
 * 行落盘出口（capture-child 提供：经首行门 + TimelineWriter，绝不绕开写盘出口）。
 *
 * 票 20 P-1 / RC-KL-1 修复：**返回三态**（`written` / `buffered` / `dropped`），语义见
 * `timeline/session-boot.ts` 的 `RowSubmitResult`。
 *
 * 旧契约 `number | null` 把「已入缓冲、seq 待定」与「被丢弃、永不写」压成同一个 `null`，
 * 而两者对 blob 的处置**语义相反** ⇒ 快照层只能一律删⇒ 20s cap 超时路径产生**断链引用**。
 * **不得**用 `seq === null` 推导失败：`null` 可能只是 `buffered`。
 * `buffered` 期间**所有权已转给 writer**，blob 必须保留，且**不得**记为 snapshot write failure。
 */
export interface SnapshotSink {
  emit(input: TimelineRowInput): RowSubmitResult;
}

/**
 * 长图（fullPage）补拍接缝（票 07，additive；**局部插入，不改既有快照语义**）。
 *
 * 由组合根注入 `LongShotCapture`（`capture/longshot.ts`）。快照通道在**每次 kept** 时询问一次，
 * 是否真拍由实现自行闸门（低频 + 长页面）。返回 `null` = 本次不拍（不是失败）；
 * 抛错由快照通道如实告警，**不影响该快照本身**（截图与行照常落盘）。
 */
export interface LongShotProvider {
  maybeCapture(page: Page, snapshotId: string): Promise<{ field: object; files: string[] } | null>;
}

export interface SnapshotOptions {
  /** 本次 run 实际生效的快照参数（`manifest.params.snapshot` 同源）。 */
  params: SnapshotParams;
  /** run 目录下的 `raw/`（截图与决策留痕的落点）。 */
  rawDir: string;
  /** runId（写进 `raw/meta/snapshots.json` 便于对读；行内不重复）。 */
  runId?: string;
  /** 内部构造注入点（测试用；冻结默认值不变）。 */
  simThreshold?: number;
  pollMs?: number;
  netWaitCapMs?: number;
  viewportOversizeBytes?: number;
  /**
   * 结构序列化（票 06）的实际生效护栏：**冻结默认值不变**（spec §7：1200 / 24 / 3×6 / 5 / 4000），
   * 仅暴露内部构造注入点供测试用小阈值触发 `budgetHit`（与 `AC_NET_LIMITS_JSON` 同范式）。
   */
  structParams?: Partial<StructParams>;
  /** 结构序列化开关（缺省开启；关闭时行内如实标注 ref=null + 原因）。 */
  structEnabled?: boolean;
  /** `--also-dom` 对比开关（默认 false：DOM 不落盘）。 */
  alsoDom?: boolean;
  /**
   * `--also-dom-bundle`（默认 false；票 #65 / ADR-0008 §3.2）：向 B 类证据包写 DOM 骨架 JSON。
   * 与 `--also-dom` 独立；骨架在页内克隆生成，不要求原始 HTML 落盘。
   */
  alsoDomBundle?: boolean;
  /**
   * 结构产物 URL 型字段的**写盘前阻断**（ADR-0002）：由组合根注入现有实现
   * （capture-child 的 `suppressAuthParamsInUrl`，票 10 最小实现、将由票 11 统一），避免第二套规则引擎。
   */
  sanitizeArtifactUrl?: (url: string) => string;
  /**
   * **写盘前的结构 JSON 文本阻断**（票 11 additive 接缝，ADR-0002）：结构树是 capture 侧直写的
   * 文本介质，节点 value / 文本块 / name 可能携带高置信秘密形态（JWT / Bearer / AKIA / 私钥块 /
   * key=value 凭证）——序列化后、写盘前经统一引擎的值形态抑制处理（与 `sanitizeArtifactUrl` 同范式，
   * 由组合根注入，不自建规则引擎）。缺省时行为与票 06 一致（不改字节）。
   */
  sanitizeStructText?: (jsonText: string) => string;
  /** 网络在途请求数（由 network 通道提供；缺省 0 = 不以此为阻塞项）。 */
  inflight?: () => number;
  /** 降级登记出口（写 `manifest.degrade[]`；码表由 `capture/degrade.ts` 冻结）。 */
  onDegrade?: (code: string, reason: string, action: string) => void;
  onWarn?: (message: string) => void;
  /** 结束信号门禁：为 true 时停止一切等待（不再拍照）。 */
  isFinalizing?: () => boolean;
  /** 活动页判定（17 定案：快照/截图只拍活动页；后台页不拍不录）。 */
  isActivePage?: (page: Page) => boolean;
  /** 与 assets 清单共享的页面身份（p1、p2…）；缺省按首次快照顺序编号。 */
  pageRefFor?: (page: Page) => string;
  onLog?: (message: string) => void;
  /**
   * 票 09 additive 接缝：**kept 快照落行后**的回调（「随快照采」浏览器状态在此触发）。
   * 本票只加此一个局部接缝，不改动快照触发 / 稳定判据 / 去重限流 / 截图 / 结构的任何既有语义。
   */
  onSnapshotKept?: (ctx: { page: Page; snapshotId: string; snapSeq: number; url: string; title: string }) => void | Promise<void>;
  /**
   * 票 07 additive 接缝：长图（fullPage）分块补拍（低频；由实现自行闸门）。缺省不补拍。
   * 与 `onSnapshotKept` 的差别：本接缝的产物要**写进本行**（`snap.mark.longShot`），故在落行前调用。
   */
  longShot?: LongShotProvider;
  /**
   * 首行门等待（票 20 P-1 修复，additive）：在**发出** `snap.mark` 行之前等待首行 `meta.session` 落盘，
   * 使该行的 seq 在发出时即可确定。缺省 `undefined` = 不等待（行为与既有实现完全一致）。
   *
   * 为什么必须有：`SessionBoot.emitRow` 在首行落盘前把行**入缓冲**（行必写，只是 seq 待定），而
   * `SnapshotSink.emit` 只能同步返回——不等的话缓冲行拿到 null，会被误判为「行未落盘」，从而清掉
   * **仍将被引用**的截图/结构文件，时间线于是留下指向已清理文件的断链引用（票 20 P-1）。等待本身
   * 有界（`FIRST_ROW_GATE_WAIT_CAP_MS`）：超时按原逻辑继续，最坏退化为既有行为（行被丢弃 → 清理 → fail，
   * 档案仍自洽，不会产生断链引用），绝不无限期挂住本候选的终局。
   */
  awaitSessionRow?: () => Promise<void>;
  /**
   * 首行门等待上限的**内部构造注入点**（测试用；缺省 = {@link FIRST_ROW_GATE_WAIT_CAP_MS}，生产值不变）。
   *
   * 存在的理由：20s cap 超时是 RC-KL-1 的触发条件，回归必须能在**秒级**确定性复现该路径，
   * 而不必让每个测试真的等 20s。**这不是放松 cap** —— 生产缺省仍是 20s，
   * 且 `tests/p1-emit-contract.test.ts` 里另有一条用例断言缺省值本身未被改动。
   */
  firstRowGateWaitCapMs?: number;
}

interface PendingCandidate {
  why: string;
  important: boolean;
  routeInfo: { type: RouteKind; from: string; to: string } | null;
  /**
   * **进程内**终局标记，仅供幂等守卫使用——绝不序列化进任何产物（行/决策/结构件都不含本字段）。
   * 候选一旦经任一出口获得真实终局（keep / keep-important / skip / fail）即置 true；
   * 之后任何 `settlePending` 调用对它都是 no-op → 保证每个候选**恰好一次**可审计终局。
   */
  settled?: boolean;
  /** 候选建立时刻（epoch ms；结果态判定「是否落在 submit 宽限窗口内」的基准）。 */
  createdAt?: number;
  /** 建立时刻「最近一次 action.submit 行」的 seq（到达序；无则 null）。`bySubmitSeq` 的锚点。 */
  submitSeq?: number | null;
  /** 建立时刻「最近一次 action.submit 行」的落盘时刻（epoch ms；无则 null）。 */
  submitTs?: number | null;
}

interface PageState {
  page: Page;
  prevSig: StructuralFingerprint | null;
  prevSeq: number | null;
  /** 上一次 kept 快照的值指纹（票 08 D1 旁路与 no-change 门的对比基准；null = 尚无可比对象）。 */
  prevValue: ValueFingerprint | null;
  lastAutoTs: number;
  lastRouteUrl: string;
  pending: PendingCandidate | null;
  closed: boolean;
  // ---- 票 08 兜底三件套的逐 page 记账（只记 **kept 的结果态**快照；skip 不更新） ----
  /** 上一次 kept 结果态快照的时刻（result-merge 的间隔基准）。 */
  lastResultTs: number | null;
  /** 上一次 kept 结果态快照的值指纹 hex（same-value 的同值判定基准）。 */
  lastResultValueFp: string | null;
  /** kept 结果态快照时刻序列（result-cap 的 60s 滚动窗口；读取前先剪枝）。 */
  resultTimes: number[];
}

interface DecisionRecord {
  ts: number;
  page: string;
  why: string;
  important: number;
  decision: 'keep' | 'keep-important' | 'skip' | 'fail';
  skipReason?: string;
  sim?: number | null;
  threshold?: number;
  prevSeq?: number | null;
  seq?: number;
  waited?: number;
  error?: string;
  // ---- 票 08 additive 决策留痕（schema 工单 19 追记②；随 keep/skip 决策落盘） ----
  /** 值指纹（表格/列表文本 sha256 hex；求值失败或不可得时缺省/null）。 */
  valueFp?: string | null;
  /** 值是否变化（相对上一次 kept 快照；无可比对象 = null——不可伪造「没变」）。 */
  valueChanged?: boolean | null;
  /** 值相似度（0–1；无可比对象 = null）。 */
  vSim?: number | null;
}

export interface SnapshotSummary {
  kept: number;
  skipped: number;
  failed: number;
  shots: number;
  shotsBytes: number;
  oversize: number;
  inactiveSkipped: number;
  decisionsWritten: number;
  skipReasons: Record<string, number>;
  why: Record<string, number>;
  decisionsFile: string;
  /** 结构序列化（票 06，只出事实）：落盘数 / 字节 / 失败数 / 触达预算数 / 跨域 frame 数 / DOM 对比件数。 */
  structs: number;
  structsBytes: number;
  structFailed: number;
  structBudgetHit: number;
  structFrames: number;
  structDomWritten: number;
  structDir: string;
  /** DOM 骨架（票 #65，只出事实）：快照数 / 文件数 / 字节 / 是否触达上限。 */
  domBundleEnabled: boolean;
  domBundleSnapshots: number;
  domBundleFrames: number;
  domBundleBytes: number;
  domBundleTruncated: boolean;
  /** 长图（fullPage）分块补拍（票 07，只出事实）：补拍次数 / 分块数 / 字节 / 超提醒阈值分块数。 */
  longShots: number;
  longShotChunks: number;
  longShotBytes: number;
  longShotOversize: number;
}

/** 稳定判据读数（写进 `snap.mark.stable`）。 */
export interface SettleReading {
  waited: number;
  sinceSig: number | null;
  sinceAny: number | null;
  sinceLong: number | null;
  netInflight: number;
  readyState: string;
}

function zoomOrNull(v: number | null | undefined): number | null {
  if (v == null) return null;
  if (v === 0) return null; // 0 = 「从未发生」→ 记 null（06 S2 修复口径）
  return Math.round(v);
}

export class SnapshotCapture {
  private readonly sink: SnapshotSink;
  private readonly params: SnapshotParams;
  private readonly rawDir: string;
  private readonly shotsDir: string;
  private readonly structDir: string;
  private readonly domDir: string;
  private readonly metaDir: string;
  private readonly runId: string;
  private readonly simThreshold: number;
  private readonly pollMs: number;
  private readonly netWaitCapMs: number;
  /** 首行门等待上限（缺省=FIRST_ROW_GATE_WAIT_CAP_MS；仅内部构造注入点可调，RC-KL-1 回归用）。 */
  private readonly firstRowGateWaitCapMs: number;
  private readonly viewportOversizeBytes: number;
  private readonly structParams: Partial<StructParams>;
  private readonly structEnabled: boolean;
  private readonly alsoDom: boolean;
  private readonly alsoDomBundle: boolean;
  private readonly domSkeletonDir: string;
  private readonly sanitizeArtifactUrl: ((url: string) => string) | null;
  private readonly sanitizeStructText: ((jsonText: string) => string) | null;
  private readonly inflight: () => number;
  private readonly onDegrade: (code: string, reason: string, action: string) => void;
  private readonly onWarn: (message: string) => void;
  private readonly isFinalizing: () => boolean;
  private readonly isActivePage: (page: Page) => boolean;
  private readonly pageRefFor: ((page: Page) => string) | null;
  private readonly onLog: (message: string) => void;
  private readonly onSnapshotKept:
    | ((ctx: { page: Page; snapshotId: string; snapSeq: number; url: string; title: string }) => void | Promise<void>)
    | null;
  private readonly longShot: LongShotProvider | null;
  /** 首行门等待（票 20 P-1）：非 null 时在发出 snap.mark 行前等待 meta.session 落盘定序。 */
  private readonly awaitSessionRow: (() => Promise<void>) | null;
  private longShots = 0;
  private longShotChunks = 0;
  private longShotBytes = 0;
  private longShotOversize = 0;
  private readonly states = new Map<Page, PageState>();
  private decisions: DecisionRecord[] = [];
  private snapCounter = 0;
  private kept = 0;
  private skipped = 0;
  private failed = 0;
  private shotsBytes = 0;
  private oversize = 0;
  private inactiveSkipped = 0;
  private skipReasons: Record<string, number> = {};
  private whyCounts: Record<string, number> = {};
  private structs = 0;
  private structsBytes = 0;
  private structFailed = 0;
  private structBudgetHit = 0;
  private structFrames = 0;
  private structDomWritten = 0;
  private domBundleSnapshots = 0;
  private domBundleFrames = 0;
  private domBundleBytes = 0;
  private domBundleTruncated = false;
  private domUrlRedactions = 0;
  private domStyleUrlRedactions = 0;
  private readonly pageRefs = new Map<Page, string>();
  private stopped = false;

  constructor(sink: SnapshotSink, opts: SnapshotOptions) {
    this.sink = sink;
    this.params = opts.params;
    this.rawDir = opts.rawDir;
    this.shotsDir = path.join(opts.rawDir, 'blobs', 'shot');
    this.structDir = path.join(opts.rawDir, 'blobs', 'struct');
    this.domDir = path.join(opts.rawDir, 'blobs', 'dom');
    this.metaDir = path.join(opts.rawDir, 'meta');
    this.runId = opts.runId ?? '';
    this.simThreshold = typeof opts.simThreshold === 'number' ? opts.simThreshold : SIM_THRESHOLD;
    this.pollMs = typeof opts.pollMs === 'number' ? opts.pollMs : POLL_MS;
    this.netWaitCapMs = typeof opts.netWaitCapMs === 'number' ? opts.netWaitCapMs : NET_WAIT_CAP_MS;
    this.firstRowGateWaitCapMs =
      typeof opts.firstRowGateWaitCapMs === 'number' ? opts.firstRowGateWaitCapMs : FIRST_ROW_GATE_WAIT_CAP_MS;
    this.viewportOversizeBytes =
      typeof opts.viewportOversizeBytes === 'number' ? opts.viewportOversizeBytes : VIEWPORT_OVERSIZE_BYTES;
    this.structParams = opts.structParams ?? {};
    this.structEnabled = opts.structEnabled !== false;
    this.alsoDom = opts.alsoDom === true;
    this.alsoDomBundle = opts.alsoDomBundle === true;
    this.domSkeletonDir = path.join(opts.rawDir, 'blobs', 'dom-skeleton');
    this.sanitizeArtifactUrl = opts.sanitizeArtifactUrl ?? null;
    this.sanitizeStructText = opts.sanitizeStructText ?? null;
    this.inflight = opts.inflight ?? (() => 0);
    this.onDegrade = opts.onDegrade ?? (() => {});
    this.onWarn = opts.onWarn ?? (() => {});
    this.isFinalizing = opts.isFinalizing ?? (() => false);
    this.isActivePage = opts.isActivePage ?? (() => true);
    this.pageRefFor = opts.pageRefFor ?? null;
    this.onLog = opts.onLog ?? (() => {});
    this.onSnapshotKept = opts.onSnapshotKept ?? null;
    this.longShot = opts.longShot ?? null;
    this.awaitSessionRow = opts.awaitSessionRow ?? null;
    fs.mkdirSync(this.shotsDir, { recursive: true });
    fs.mkdirSync(this.metaDir, { recursive: true });
    if (this.structEnabled) fs.mkdirSync(this.structDir, { recursive: true });
    if (this.alsoDomBundle) fs.mkdirSync(this.domSkeletonDir, { recursive: true });
    this.writeDecisions();
  }

  /** 决策留痕文件（验收清单 §2.10 检查对象）：`raw/meta/snapshots.json`。 */
  get decisionsFile(): string {
    return path.join(this.metaDir, 'snapshots.json');
  }

  /**
   * 逐 page 接线：`domcontentloaded`（**仅真实跨文档加载**）→ 重置路由基准 + 触发 `nav`。
   *
   * 路由基准重置点必须在 `domcontentloaded`（06 P2 实证修复）：`framenavigated` 对**同文档**
   * pushState 也会触发，据其重置 `lastRouteUrl` 会把基准提前刷成新 URL → 紧随其后的 route 记录被误判
   * `same` 而静默丢弃。票 03 已在 capture-child 用 `framenavigated` 记 `action.nav` 行（那是「导航事实」，
   * 语义不同、保留不动）；本模块的**路由基准**单独挂在 `domcontentloaded` 上。
   */
  wire(page: Page): void {
    const ps = this.getState(page);
    try {
      page.on('domcontentloaded', () => {
        if (this.stopped || ps.closed || this.isFinalizing()) return;
        let url = '';
        try {
          url = page.url() || '';
        } catch {
          return;
        }
        ps.lastRouteUrl = url; // 基准重置点（仅真实文档加载）
        this.scheduleCandidate(page, 'nav', {});
      });
      page.on('close', () => {
        ps.closed = true;
        // 经唯一结算出口：页面关闭时若仍有挂起候选，如实记 fail（不让候选无痕消失）。
        this.settleAnyPending(ps, '页面已关闭，挂起候选未及拍照（如实记录，不伪装成已拍）');
      });
    } catch {
      /* 页面已关闭等：忽略 */
    }
  }

  /** 操作行落盘后回填 seq（`snap.mark.byActionSeq` = 到达序「最近操作」标注，非因果）。 */
  noteActionSeq(seq: number): void {
    this.lastActionSeq = seq;
  }

  private lastActionSeq: number | null = null;

  /**
   * `action.submit` 行落盘后回填（票 08）：submit 到达序锚点（`bySubmitSeq`）与
   * `SUBMIT_GRACE_MS` 宽限窗口的起点。接线范式与 `noteActionSeq` 相同
   * （capture-child 在 `action.submit` 行落盘的 `onRowWritten` 回调里调用）。
   */
  noteSubmitSeq(seq: number, ts: number): void {
    this.lastSubmit = { seq, ts };
  }

  private lastSubmit: { seq: number; ts: number } | null = null;

  /**
   * 白名单响应结束点 → `why:'after-response'` 的「待观察」候选（票 08，19 定案 B 路径）。
   *
   * 挂接点在 `network.ts` 的 `requestfinished` 落行处（触发白名单 `xhr` / `fetch` / `document`，
   * 见 `RESULT_TRIGGER_RESOURCE_TYPES`——document 型覆盖「表单提交整页刷新」路径）。
   * 候选照常经稳定判据（双静默窗口 + 网络在途 + MAX_WAIT 兜底），稳定后经 no-change 前置门
   * 才建快照（见文件头「结果态快照保护」第 2 条口径）。本方法不做页内求值——no-change 门的
   * 对比基准是「上一次 kept 快照」的读数（见口径注释的竞态论证），候选建立时刻无需额外取样。
   */
  afterResponse(page: Page, _resourceType: string): void {
    if (this.stopped || this.isFinalizing()) return;
    this.scheduleCandidate(page, 'after-response', {});
  }

  /** 按 URL 解析 Page（与 01/06 同口径：先精确匹配 page.url，再退到 frame.url）。 */
  resolvePage(url: string): Page | null {
    if (!url) return null;
    for (const ps of this.states.values()) {
      try {
        if ((ps.page.url() || '') === url) return ps.page;
        if (ps.page.frames().some((f) => (f.url() || '') === url)) return ps.page;
      } catch {
        /* ignore */
      }
    }
    return null;
  }

  /** 页内 `snap.suggest` → 候选（dom-change / 语义开合）。 */
  handleSuggest(rec: Record<string, unknown>): void {
    if (this.stopped || this.isFinalizing()) return;
    const why = typeof rec.why === 'string' ? rec.why : '';
    if (!why || why === 'route') return; // route 只在 Node 侧分类后调度
    const url = String((rec.page as Record<string, unknown> | undefined)?.url ?? '');
    const page = this.resolvePage(url);
    if (!page) return;
    this.scheduleCandidate(page, why, {});
  }

  /**
   * `action.route` → 四分类后调度（06 Q4）。
   * `same` 丢弃（不建快照）；`hash` 不触发（纯锚点）；`query` 记录（触发但不标重要）；
   * `path` = 业务页面语义切换 → **important**。
   */
  handleRoute(rec: Record<string, unknown>): void {
    if (this.stopped || this.isFinalizing()) return;
    const url = String((rec.page as Record<string, unknown> | undefined)?.url ?? '');
    const page = this.resolvePage(url);
    if (!page) return;
    const ps = this.getState(page);
    const from = ps.lastRouteUrl || '';
    const to = url || '';
    const type = classifyRoute(from, to);
    ps.lastRouteUrl = to || ps.lastRouteUrl;
    if (type === 'same' || type === 'hash') return;
    this.scheduleCandidate(page, 'route', { routeInfo: { type, from, to } });
  }

  /** `submit-before`：提交**前**必拍（不等稳定窗口；important 旁路）。 */
  submitBefore(rec?: Record<string, unknown>): void {
    if (this.stopped || this.isFinalizing()) return;
    const url = String((rec?.page as Record<string, unknown> | undefined)?.url ?? '');
    const page = this.resolvePage(url);
    if (!page) return;
    void this.fireNow(page, 'submit-before');
  }

  /** `dropdown-change`：原生 select 改值（`action.change` + `tag:'select'`）→ important 语义触发。 */
  dropdownChanged(page: Page): void {
    if (this.stopped || this.isFinalizing()) return;
    this.scheduleCandidate(page, 'dropdown-change', {});
  }

  /** 手动保存（05 定案）：立即发 `snap.mark`（`why:'manual-save'`）并**必截图**，不去重不等待。 */
  handleManualSave(rec: Record<string, unknown>): void {
    if (this.stopped || this.isFinalizing()) return;
    const url = String((rec.page as Record<string, unknown> | undefined)?.url ?? '');
    const page = this.resolvePage(url);
    if (!page && this.states.size === 1) {
      // 单页会话下的兜底：记录里的 URL 与 page.url 时序错位（导航中）时仍应按手动保存落图。
      const only = [...this.states.values()][0];
      if (only && !only.closed) {
        void this.fireNow(only.page, 'manual-save');
        return;
      }
      // 票 08 残留收口（PROGRESS §3.1）：唯一页面已关闭 → 手动保存无法拍照。
      // 不再静默 return——如实记 fail 终局（既有词汇 + 自由文本 error，不新增状态种类）。
      this.recordDecision({
        ts: Date.now(),
        page: url,
        why: 'manual-save',
        important: 1,
        decision: 'fail',
        error: '手动保存时页面已关闭，无法截图（如实记录，不伪装成已拍）',
      });
      return;
    }
    if (!page) {
      this.recordDecision({
        ts: Date.now(),
        page: url,
        why: 'manual-save',
        important: 1,
        decision: 'fail',
        error: '手动保存找不到对应页面（无法截图）',
      });
      return;
    }
    void this.fireNow(page, 'manual-save');
  }

  /** 收尾：中止等待、落决策留痕（不丢已发生的决策）。 */
  flush(): void {
    this.stopped = true;
    for (const ps of this.states.values()) {
      // 经唯一结算出口（与 page-close / settleLoop 各早退共用同一幂等出口）。
      this.settleAnyPending(ps, '采集收尾时该候选仍在等待稳定窗口，未拍照（如实记录，不伪装成已拍）');
    }
    this.writeDomRedactions();
    this.writeDecisions();
  }

  /**
   * `--also-dom` 的 URL 脱敏计数（票 #65）：只写计数，不写原值；默认不开 `--also-dom` 时不产出。
   */
  private writeDomRedactions(): void {
    if (!this.alsoDom) return;
    const doc = {
      schema: 'dom-redactions/v1',
      runId: this.runId,
      generatedAt: Date.now(),
      files: this.structDomWritten,
      urlAttributes: this.domUrlRedactions,
      styleUrls: this.domStyleUrlRedactions,
      note:
        '仅计数，不含原值。对 raw/blobs/dom/*.html 的 src/href/action/formaction 与 url(...) 在写盘前执行 capture-time URL 脱敏（ADR-0002）；其余秘密形态（password/Authorization/Cookie 等）不在原始 DOM 通道做 capture-time 改写（既有 A 类边界，见 schema 工单10 追记⑧），外传仍按 review-checklist 人工复核。',
    };
    try {
      fs.mkdirSync(this.metaDir, { recursive: true });
      fs.writeFileSync(path.join(this.metaDir, 'dom-redactions.json'), JSON.stringify(doc, null, 1) + '\n', 'utf8');
    } catch (e) {
      this.onWarn('写 raw/meta/dom-redactions.json 失败（不阻塞收尾）：' + String((e as Error)?.message ?? e));
    }
  }

  /** manifest 统计（只出事实）。 */
  summary(): SnapshotSummary {
    return {
      kept: this.kept,
      skipped: this.skipped,
      failed: this.failed,
      shots: this.kept,
      shotsBytes: this.shotsBytes,
      oversize: this.oversize,
      inactiveSkipped: this.inactiveSkipped,
      decisionsWritten: this.decisions.length,
      skipReasons: { ...this.skipReasons },
      why: { ...this.whyCounts },
      decisionsFile: 'raw/meta/snapshots.json',
      structs: this.structs,
      structsBytes: this.structsBytes,
      structFailed: this.structFailed,
      structBudgetHit: this.structBudgetHit,
      structFrames: this.structFrames,
      structDomWritten: this.structDomWritten,
      structDir: 'raw/blobs/struct/',
      domBundleEnabled: this.alsoDomBundle,
      domBundleSnapshots: this.domBundleSnapshots,
      domBundleFrames: this.domBundleFrames,
      domBundleBytes: this.domBundleBytes,
      domBundleTruncated: this.domBundleTruncated,
      longShots: this.longShots,
      longShotChunks: this.longShotChunks,
      longShotBytes: this.longShotBytes,
      longShotOversize: this.longShotOversize,
    };
  }

  // ------------------------------------------------------------------ 内部
  private getState(page: Page): PageState {
    let ps = this.states.get(page);
    if (!ps) {
      ps = {
        page,
        prevSig: null,
        prevSeq: null,
        prevValue: null,
        lastAutoTs: 0,
        lastRouteUrl: '',
        pending: null,
        closed: false,
        lastResultTs: null,
        lastResultValueFp: null,
        resultTimes: [],
      };
      this.states.set(page, ps);
      try {
        ps.lastRouteUrl = page.url() || '';
      } catch {
        ps.lastRouteUrl = '';
      }
    }
    return ps;
  }

  private safeUrl(page: Page): string {
    try {
      return page.url() || '';
    } catch {
      return '';
    }
  }

  /**
   * URL 值清洗（票 #66）：直写 raw 的产物（决策留痕 `raw/meta/snapshots.json`）不经行级接缝，
   * 其中的页面 URL 必须经**同一** capture-time URL 清洗出口（组合根注入 `sanitizeArtifactUrl`）。
   * 注入缺失时原样返回（无注入 = 无 URL 通道，如实不猜）。
   */
  private sanitizeUrlValue(url: string): string {
    const v = String(url ?? '');
    if (!v || !this.sanitizeArtifactUrl) return v;
    try {
      return this.sanitizeArtifactUrl(v);
    } catch {
      // fail closed：决策留痕是直写 raw 的文本，清洗失败不得回退可能含凭据的原值。
      return '<redacted>';
    }
  }

  private scheduleCandidate(
    page: Page,
    why: string,
    opts: { routeInfo?: PendingCandidate['routeInfo'] },
  ): void {
    if (this.stopped || this.isFinalizing()) return;
    const ps = this.getState(page);
    if (ps.closed) return;
    // 17 定案：快照/截图只拍活动页（后台页不拍不录）——非活动页的建议如实计数后忽略。
    if (!this.isActivePage(page)) {
      this.inactiveSkipped++;
      return;
    }
    const important =
      why === 'route'
        ? opts.routeInfo?.type === 'path'
        : isImportantWhy(why);
    // 票 08：候选建立时刻的 submit 到达序锚点（bySubmitSeq 的锚点 + 结果态判定的宽限基准）。
    const anchor = this.lastSubmit;
    const prev = ps.pending;
    if (prev) {
      // 挂起候选合并：开合对以结算态落行；更高优先级 why 接管；important 一旦为真即保持。
      if (REPLACE_PAIR[why] && prev.why === REPLACE_PAIR[why]) prev.why = why;
      else if ((PRIORITY[why] ?? 0) > (PRIORITY[prev.why] ?? 0)) prev.why = why;
      if (important) prev.important = true;
      if (opts.routeInfo) prev.routeInfo = opts.routeInfo;
      // submit 锚点按到达序取最新（后到的 submit 覆盖旧锚点；候选自身沿用原建立时刻）。
      if (anchor && (prev.submitTs == null || anchor.ts >= prev.submitTs)) {
        prev.submitSeq = anchor.seq;
        prev.submitTs = anchor.ts;
      }
      return;
    }
    const cand: PendingCandidate = {
      why,
      important,
      routeInfo: opts.routeInfo ?? null,
      createdAt: Date.now(),
      submitSeq: anchor ? anchor.seq : null,
      submitTs: anchor ? anchor.ts : null,
    };
    ps.pending = cand;
    void this.settleLoop(page, ps, cand).catch(() => {
      // 保留 .catch：异步循环不得产生未处理 rejection；结算走唯一出口，不裸置 pending=null。
      this.settlePending(ps, cand, '稳定窗口等待循环异常退出，候选未拍照（如实记录，不伪装成已拍）');
    });
  }

  /**
   * 立即拍照（不等稳定窗口）：submit-before / manual-save 这类「时点即语义」的调用点。
   *
   * 票 08 残留收口（PROGRESS §3.1）：本通道过去经 `void this.fireNow(...)` 调用、内部异常
   * （如 `sink.emit` → `writer.append` 写盘 I/O 失败）会逃逸成 unhandled rejection 且该次拍照
   * **无终局留痕**。现在：① `ps.closed` 早期返回改为如实记 fail（不再静默丢弃）；
   * ② 整个 `fireSnapshot` 包裹 try/catch——异常时若该候选尚无终局（`settled` 守卫防与
   * keep/skip/fail 重复记账），补一条 fail 决策（既有词汇 + 自由文本 error，不新增状态种类）。
   * 注意：`!isActivePage` 早期返回是 **17 定案的有意行为**（快照只拍活动页），**不是缺陷，
   * 保持现状**（已计 `inactiveSkipped`）。
   */
  private async fireNow(page: Page, why: string): Promise<void> {
    const ps = this.getState(page);
    if (ps.closed) {
      this.recordDecision({
        ts: Date.now(),
        page: this.safeUrl(page),
        why,
        important: 1,
        decision: 'fail',
        error: '页面已关闭，无法立即拍照（如实记录，不伪装成已拍）',
      });
      return;
    }
    if (!this.isActivePage(page)) {
      this.inactiveSkipped++;
      return;
    }
    const cand: PendingCandidate = {
      why,
      important: true,
      routeInfo: null,
      createdAt: Date.now(),
      submitSeq: null,
      submitTs: null,
    };
    try {
      await this.fireSnapshot(page, ps, cand, {
        waited: 0,
        sinceSig: 0,
        sinceAny: 0,
        sinceLong: 0,
        netInflight: this.inflight(),
        readyState: 'immediate',
      });
    } catch (e) {
      // 异常兜底：fireSnapshot 内部各步骤已尽量自捕（截图/结构/落行），此处只接「仍漏出」的异常。
      // settled 守卫保证：真实终局已记（keep/skip/fail）时不得追加第二条。
      if (!cand.settled) {
        cand.settled = true;
        this.recordDecision({
          ts: Date.now(),
          page: this.safeUrl(page),
          why,
          important: 1,
          decision: 'fail',
          error: '立即拍照通道异常：' + String((e as Error)?.message ?? e).slice(0, 200),
        });
      }
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  /**
   * 有界等待（票 20 P-1）：`p` 结算即清掉计时器（避免长会话里堆积无用定时器）；超时按既有逻辑继续。
   */
  private async waitBounded(p: Promise<void>, capMs: number): Promise<void> {
    let timer: NodeJS.Timeout | null = null;
    try {
      await Promise.race([p, new Promise<void>((r) => { timer = setTimeout(r, capMs); })]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * 稳定判据轮询（06 Q2）：双静默窗口 + longtask + 网络在途 + readyState，MAX_WAIT_MS 硬上限兜底。
   */
  private async settleLoop(page: Page, ps: PageState, cand: PendingCandidate): Promise<void> {
    const startWait = Date.now();
    let sinceSig: number | null = null;
    let sinceAny: number | null = null;
    let sinceLong: number | null = null;
    let readyState = '';
    while (!this.stopped && !this.isFinalizing()) {
      await this.sleep(this.pollMs);
      if (ps.closed || ps.pending !== cand) {
        // `ps.pending !== cand` = 该候选已被别的出口结算（cand.settled 已置真）→ settlePending 的 settled 守卫
        // 令此处为幂等 no-op（不重复记账）；若仅因页面关闭进入（pending 仍是本候选），以「页面已关闭」如实结算。
        this.settlePending(ps, cand, '页面已关闭，挂起候选未及拍照（如实记录，不伪装成已拍）');
        return;
      }
      try {
        if (page.isClosed()) {
          ps.closed = true;
          this.settlePending(ps, cand, '页面已关闭，挂起候选未及拍照（如实记录，不伪装成已拍）');
          return;
        }
      } catch {
        ps.closed = true;
        this.settlePending(ps, cand, '读取页面关闭状态失败（疑似页面已关闭），挂起候选未及拍照（如实记录，不伪装成已拍）');
        return;
      }
      const waited = Date.now() - startWait;
      let st: { lastSig?: number; lastAny?: number; lastLongTask?: number } | null = null;
      try {
        st = (await page.evaluate(() => {
          const w = globalThis as unknown as {
            __acSnapState?: { lastSig?: number; lastAny?: number; lastLongTask?: number };
          };
          return w.__acSnapState ?? null;
        })) as { lastSig?: number; lastAny?: number; lastLongTask?: number } | null;
        readyState = await page.evaluate(pageReadyState);
      } catch {
        this.settlePending(ps, cand, '稳定判据求值失败（页面 evaluate 抛错），候选未拍照（如实记录，不伪装成已拍）');
        return;
      }
      const now = Date.now();
      sinceSig = st && st.lastSig ? Math.max(0, now - st.lastSig) : null;
      sinceAny = st && st.lastAny ? Math.max(0, now - st.lastAny) : null;
      sinceLong = st && st.lastLongTask ? Math.max(0, now - st.lastLongTask) : null;
      const sinceOrInf = (v: number | null): number => (v == null ? 1e9 : v);
      const netInflight = this.inflight();
      const netOk = netInflight <= 0 || waited > this.netWaitCapMs;
      const quiet =
        sinceOrInf(sinceSig) >= this.params.QUIET_SIG_MS &&
        sinceOrInf(sinceAny) >= this.params.QUIET_ANY_MS &&
        sinceOrInf(sinceLong) >= this.params.QUIET_ANY_MS;
      if ((quiet || waited > this.params.MAX_WAIT_MS) && netOk && readyState !== 'loading') {
        ps.pending = null;
        await this.fireSnapshot(page, ps, cand, {
          waited,
          sinceSig,
          sinceAny,
          sinceLong,
          netInflight,
          readyState,
        });
        return;
      }
    }
    // 循环因 stopped / isFinalizing 退出：若 flush() 已抢先结算则为幂等 no-op；否则在此终结，
    // 闭合「候选在收尾竞态中无痕消失」的缺口。
    this.settlePending(ps, cand, '稳定窗口等待因收尾/结束信号中止，候选未拍照（如实记录，不伪装成已拍）');
  }

  /**
   * 拍照决策（06 骨架 + 票 08 additive 层，顺序即原型 19 定案）：
   * 限流（含 submit 宽限免除）→ 结构/值指纹 → no-change 前置门（after-response）→
   * 去重（含 D1 值指纹旁路）→ 兜底三件套（结果态二次压缩）→ 截图 → 落行 → 决策留痕。
   */
  private async fireSnapshot(
    page: Page,
    ps: PageState,
    cand: PendingCandidate,
    stable: SettleReading,
  ): Promise<void> {
    if (this.stopped || ps.closed) {
      this.settlePending(ps, cand, '采集已停止或页面已关闭，挂起候选未及拍照（如实记录，不伪装成已拍）');
      return;
    }
    let url = '';
    let title = '';
    try {
      url = page.url() || '';
      title = await page.title();
    } catch {
      this.settlePending(ps, cand, '读取页面标题失败（疑似页面已关闭），挂起候选未及拍照（如实记录，不伪装成已拍）');
      return;
    }
    if (!url || url.startsWith('about:')) {
      // 明确可达（如仍在 about:blank 的弹窗、已导航至 about:blank 的页面）：挂起候选必须留终局，不得无痕丢弃。
      this.settlePending(ps, cand, '页面处于 about:blank（无有效 URL），挂起候选未及拍照（如实记录，不伪装成已拍）');
      return;
    }

    const why = cand.why;
    const important = cand.important;
    const now = Date.now();

    // ① 限流：`MIN_INTERVAL_MS` **仅约束 generic 自动快照**（important 与手动/提交前不受约束）。
    //    票 08（19 定案 C 机制）：最近一次 `action.submit` 行落盘后 `SUBMIT_GRACE_MS` 内**临时免除**——
    //    专修 F4「快返回结果被 min-interval 吞掉」；仅提交后窄窗口，不扩大普通限流范围。
    const isAutoGeneric = why !== 'manual-save' && why !== 'submit-before' && !important;
    const inSubmitGrace =
      this.lastSubmit != null && now - this.lastSubmit.ts < this.params.SUBMIT_GRACE_MS;
    if (isAutoGeneric && !inSubmitGrace && ps.lastAutoTs && now - ps.lastAutoTs < this.params.MIN_INTERVAL_MS) {
      this.recordDecision({
        ts: now,
        page: url,
        why,
        important: 0,
        decision: 'skip',
        skipReason: 'min-interval',
        waited: stable.waited,
        prevSeq: ps.prevSeq,
      });
      cand.settled = true; // 真实终局（skip）→ 后续任何 settlePending 不得追加伪 fail
      return;
    }

    // ② 指纹（页内求值）：结构指纹（06 冻结口径，去重输入）+ 值指纹（票 08 新维度，恒观测）。
    //    任一求值失败 → null（不伪造）：值指纹不可得时 `valueChanged=null` → D1 不旁路（06 独自决定）。
    let sig: StructuralFingerprint | null = null;
    try {
      sig = (await page.evaluate(pageStructuralFingerprint)) as StructuralFingerprint;
    } catch {
      sig = null; // 指纹不可得：不伪造，按「无可比对象」处理（去重不生效，宁可多拍不静默吞）
    }
    let value: ValueFingerprint | null = null;
    try {
      value = (await page.evaluate(pageValueFingerprint)) as ValueFingerprint;
    } catch {
      value = null;
    }
    const sim = ps.prevSig && sig ? structuralSimilarity(ps.prevSig, sig) : null;
    const curValueFp = valueFingerprintHex(value);
    const vSim = ps.prevValue && value ? valueSimilarity(ps.prevValue, value) : null;
    const valueChanged: boolean | null =
      ps.prevValue && value ? valueFingerprintHex(ps.prevValue) !== curValueFp : null;
    const changedCount = valueChangedCount(ps.prevValue, value);
    // 决策留痕公共段（schema 工单 19 追记②：随 keep/skip 决策落盘；无可比对象 = null，不伪造）
    const valueTrace = { valueFp: curValueFp, valueChanged, vSim };

    // ③ no-change 前置门（票 08，19 定案 B 路径）：`after-response` 候选必须证明「页面确实变了」
    //    才建快照——「无变化的轮询响应不拍」。口径：结构 sim ≥ SIM_THRESHOLD **且** 值指纹无变化。
    //    基准 = 上一次 kept 快照的读数（竞态论证见文件头「结果态快照保护」第 2 条）；
    //    基准缺失（本页尚无 kept 快照 / 指纹求值失败）→ 门保持开放（宁可多拍不静默吞）。
    if (
      why === 'after-response' &&
      !important &&
      sim != null &&
      sim >= this.simThreshold &&
      valueChanged === false
    ) {
      this.recordDecision({
        ts: now,
        page: url,
        why,
        important: 0,
        decision: 'skip',
        skipReason: 'no-change',
        sim,
        threshold: this.simThreshold,
        prevSeq: ps.prevSeq,
        waited: stable.waited,
        ...valueTrace,
      });
      cand.settled = true;
      return;
    }

    // ④ 去重：sim ≥ SIM_THRESHOLD 且非重要态 → skip（决策留痕含被去重一类）。
    //    票 08（19 定案 D1 值指纹严格）：**任何值变化即 bypass 本判定**（sim 0.92–0.96 的值变化型
    //    更新照常 keep）；06 纯结构去重逻辑原样保留，本分支只是 additive 旁路。值指纹不可得
    //    （valueChanged=null）时不旁路——新维度不可用时 06 独自决定（additive 零漂移）。
    if (!important && sim != null && sim >= this.simThreshold && valueChanged !== true) {
      this.recordDecision({
        ts: now,
        page: url,
        why,
        important: 0,
        decision: 'skip',
        skipReason: 'dup',
        sim,
        threshold: this.simThreshold,
        prevSeq: ps.prevSeq,
        waited: stable.waited,
        ...valueTrace,
      });
      cand.settled = true; // 真实终局（skip）→ 后续任何 settlePending 不得追加伪 fail
      return;
    }

    // ⑤ 兜底三件套（票 08，19 定案；`ADD.*` 命名空间）：**在 06 kept 决策之后做二次压缩**，
    //    不改 06 判定本身；仅作用结果态快照，不作用 important。逐 page 记账（17 定案下快照只拍
    //    活动页，与全局口径等效）；只记 **kept** 的结果态（skip 不更新基准）。
    const resultState =
      !important &&
      (why === 'after-response' ||
        (cand.submitTs != null && (cand.createdAt ?? now) - cand.submitTs <= this.params.SUBMIT_GRACE_MS));
    if (resultState) {
      ps.resultTimes = ps.resultTimes.filter((t) => now - t <= 60_000);
      // same-value：与上一次 kept 结果态**同值** → 合并（相邻同值不拍；结构维度由 06/④ 已判过）。
      if (ps.lastResultValueFp != null && curValueFp != null && curValueFp === ps.lastResultValueFp) {
        this.recordDecision({
          ts: now,
          page: url,
          why,
          important: 0,
          decision: 'skip',
          skipReason: 'same-value',
          sim,
          threshold: this.simThreshold,
          prevSeq: ps.prevSeq,
          waited: stable.waited,
          ...valueTrace,
        });
        cand.settled = true;
        return;
      }
      // result-merge：与上一次 kept 结果态间隔 < RESULT_MIN_GAP_MS（冻结 1000）→ 短间隔合并。
      if (ps.lastResultTs != null && now - ps.lastResultTs < this.params.RESULT_MIN_GAP_MS) {
        this.recordDecision({
          ts: now,
          page: url,
          why,
          important: 0,
          decision: 'skip',
          skipReason: 'result-merge',
          sim,
          threshold: this.simThreshold,
          prevSeq: ps.prevSeq,
          waited: stable.waited,
          ...valueTrace,
        });
        cand.settled = true;
        return;
      }
      // result-cap：60s 滚动窗口内 kept 结果态已达 RESULT_CAP_PER_MIN（冻结 15）→ 每分钟上限。
      if (ps.resultTimes.length >= this.params.RESULT_CAP_PER_MIN) {
        this.recordDecision({
          ts: now,
          page: url,
          why,
          important: 0,
          decision: 'skip',
          skipReason: 'result-cap',
          sim,
          threshold: this.simThreshold,
          prevSeq: ps.prevSeq,
          waited: stable.waited,
          ...valueTrace,
        });
        cand.settled = true;
        return;
      }
    }

    // ⑥ 视口截图 → 外置 blobs/shot/（真实文件；kept 快照必有图）
    const snapshotId = 'snap-' + String(++this.snapCounter).padStart(5, '0');
    const shotName = snapshotId + '-v.png';
    const shotAbs = path.join(this.shotsDir, shotName);
    let shot: { file: string; sha256: string; size: number } | null = null;
    try {
      shot = await this.captureViewportShot(page, shotAbs, shotName);
    } catch (e) {
      // 重要态截图失败：重试一次（导航竞态常见），仍失败则如实记 fail（不伪装成已拍）。
      try {
        shot = await this.captureViewportShot(page, shotAbs, shotName);
      } catch (e2) {
        // 清理可能已写出的半截截图文件（口径纪律：失败路径不留孤儿文件、不产生 ±1 错位或复用）。
        try {
          fs.rmSync(shotAbs, { force: true });
        } catch {
          /* 清理失败不影响事实记录 */
        }
        this.recordDecision({
          ts: now,
          page: url,
          why,
          important: important ? 1 : 0,
          decision: 'fail',
          error: '视口截图失败：' + String((e2 as Error)?.message ?? e2).slice(0, 200),
        });
        cand.settled = true; // 真实终局（fail）→ 幂等守卫，防后续追加第二条
        return;
      }
    }

    const decision = important ? (why === 'manual-save' ? 'bypass-manual' : 'bypass-important') : 'keep';

    // ④′ 结构序列化（票 06；07 定案 struct-v0.1）：语义树随快照建立，外置 blobs/struct/（JSON 明文）。
    //     失败不破坏快照本身：行内 struct.ref=null + error 如实标注（不静默、不假装已填）。
    const st = await this.captureStructFile(page, snapshotId);
    const domBundle = this.alsoDomBundle ? await this.captureDomBundle(page, snapshotId) : null;

    // ④″ 长图（fullPage）分块补拍（票 07 additive 接缝，低频 + 长页面才拍）。
    //     失败**不影响该快照本身**：截图与行照常落盘，仅如实告警。
    let longField: Record<string, unknown> | null = null;
    let longFiles: string[] = [];
    if (this.longShot) {
      try {
        const lr = await this.longShot.maybeCapture(page, snapshotId);
        if (lr) {
          longField = lr.field as Record<string, unknown>;
          longFiles = lr.files;
        }
      } catch (e) {
        this.onWarn('长图补拍失败（该快照本身不受影响）：' + String((e as Error)?.message ?? e));
      }
    }

    const row: TimelineRowInput = {
      kind: 'snap.mark',
      ts: now,
      page: { url, title },
      snapshotId,
      why,
      important: important ? 1 : 0,
      stable: {
        waitMs: stable.waited,
        quietSig: zoomOrNull(stable.sinceSig),
        quietAny: zoomOrNull(stable.sinceAny),
        longQuiet: zoomOrNull(stable.sinceLong),
        netInflight: stable.netInflight,
        readyState: stable.readyState,
      },
      sim: { score: sim, threshold: this.simThreshold, decision, prevSeq: ps.prevSeq },
      shot: { ref: { file: 'blobs/shot/' + shotName, sha256: shot.sha256, size: shot.size } },
      // 结构引用（票 06 兑现票 05 的 pendingTicket='06' 接缝）：`ref` 指向同 snap 的语义树外置文件；
      // `budgetHit` / `nodes` / `frames` 是读档方判断「树是否被截断」的可观察事实。
      struct: st.row,
    };
    if (domBundle) row.domBundle = domBundle;
    if (longField) row.longShot = longField;
    if (cand.routeInfo) row.routeInfo = cand.routeInfo;
    if (this.lastActionSeq != null) row.byActionSeq = this.lastActionSeq;
    // 票 08 additive 行字段：值指纹维度（观测与决策解耦，恒记录；求值失败时如实缺省——不伪造）。
    // 形态 `{fp, n, changed, vSim}`：23 反证辅证据读 `valueFp.changed > 0`（schema 工单 23 追记②）。
    if (curValueFp != null) {
      row.valueFp = { fp: curValueFp, n: value ? value.nodes : null, changed: changedCount, vSim };
    }
    // 票 08 additive 行字段：submit 到达序标注。仅 **kept 的结果态**快照携带（见文件头第 6 条口径）：
    // submit-before / manual-save 是前置态/用户主动态，不带（23 定案显式排除 submit-before）。
    if (resultState && cand.submitSeq != null) row.bySubmitSeq = cand.submitSeq;

    // 票 20 P-1 修复（首行门）：snap.mark 行若在 meta.session 落盘前发出，会被 SessionBoot 缓冲——
    // 此时 emit 同步拿不到 seq，会被误判为「行未落盘」而清掉**仍将被引用**的截图/结构文件（断链引用）。
    // 先等首行门打开（正常路径恒已打开，等待立即结算），再发出。
    //
    // ⚠️ cap 超时后**不再**假定「行必被丢弃」：20s cap 耗尽时首行门可能仍未开，行确已入缓冲且后续会被补写。
    //   旧实现此处按「seq===null ⇒ 删图」处理 ⇒ 补写后形成断链引用（探针实证 dangling=1）。
    //   现改为**照常发出**，把判定交给 sink 返回的三态（见下）。
    //   cap 本身**不放松**（仍 20s，有界等待不变），也不靠 retry/加长超时掩盖。
    if (this.awaitSessionRow) {
      try {
        await this.waitBounded(this.awaitSessionRow(), this.firstRowGateWaitCapMs);
      } catch {
        /* 等待异常不阻塞发行为：照常发出，由 sink 三态决定处置 */
      }
    }

    // 落行（票 08 残留收口：sink.emit 抛错——时间线 I/O 失败等——与「行确被丢弃」同口径处理，
    // 不再逃逸为 unhandled rejection）。
    let outcome: RowSubmitResult | null = null;
    let emitError: unknown = null;
    try {
      outcome = this.sink.emit(row);
    } catch (e) {
      emitError = e;
    }

    // ★ 三态处置（票 20 P-1 / RC-KL-1）。**只有 `dropped` 才允许删 blob / 记 fail。**
    //  - written  ：已定序 ⇒ blob 保留，正常记账（下方继续）。
    //  - buffered ：**所有权已转给 writer，后续保证补写**（由 ensureSessionRow 按到达序 flush）
    //               ⇒ blob 必须保留，**且不得记为 snapshot write failure**（否则台账与时间线矛盾）。
    //               seq 此刻未定 ⇒ prevSeq 记 null（诚实：尚无定序号），不伪造。
    //  - dropped  ：writer 明确未接受、无未来写入义务 ⇒ 删 blob + 如实记 fail（与既有口径一致）。
    if (outcome === null || outcome.state === 'dropped') {
      // 行确被丢弃（收尾抢先 / 写盘异常 / writer 拒绝）→ 不静默：如实记 fail，并清掉这张
      // **无人引用**的截图与结构文件（避免 blobs/ 里留下孤儿文件；决策留痕已记下「这次没拍成」）。
      try {
        fs.rmSync(shotAbs, { force: true });
      } catch {
        /* 清理失败不影响事实记录 */
      }
      for (const f of [...st.files, ...longFiles]) {
        try {
          fs.rmSync(f, { force: true });
        } catch {
          /* 清理失败不影响事实记录 */
        }
      }
      this.recordDecision({
        ts: now,
        page: url,
        why,
        important: important ? 1 : 0,
        decision: 'fail',
        error:
          emitError != null
            ? 'snap.mark 行未落盘（写盘异常：' + String((emitError as Error)?.message ?? emitError).slice(0, 160) + '），截图已清理'
            : 'snap.mark 行未落盘（' +
              (outcome && outcome.state === 'dropped' ? outcome.reason : '写入被收尾抢先') +
              '），截图已清理',
      });
      cand.settled = true; // 真实终局（fail）→ 幂等守卫，防后续追加第二条
      return;
    }

    // buffered 与 written 共用「blob 保留 + 正常记账」；差别仅在 seq 是否已定。
    const written = outcome.state === 'written' ? outcome.seq : null;

    if (why !== 'manual-save') ps.lastAutoTs = now;
    ps.prevSig = sig;
    ps.prevValue = value;
    ps.prevSeq = written;
    if (resultState) {
      // 兜底三件套的 kept 记账（结果态快照的间隔 / 同值 / 上限基准；skip 不更新）。
      ps.lastResultTs = now;
      ps.lastResultValueFp = curValueFp;
      ps.resultTimes.push(now);
    }
    this.shotsBytes += shot.size;
    this.whyCounts[why] = (this.whyCounts[why] ?? 0) + 1;
    if (st.row.ref) {
      this.structs++;
      this.structsBytes += (st.row.ref as { size: number }).size;
      if (st.row.budgetHit === true) this.structBudgetHit++;
      this.structFrames += Number(st.row.frames ?? 0);
    } else {
      this.structFailed++;
    }
    if (st.domRef) {
      this.structDomWritten++;
      this.structsBytes += st.domRef.size;
    }
    const domBundleField = row.domBundle as
      | { enabled?: boolean; skipped?: boolean; error?: unknown; frames?: unknown; bytes?: unknown; truncated?: unknown }
      | undefined;
    if (domBundleField && domBundleField.enabled === true && !domBundleField.skipped && !domBundleField.error) {
      this.domBundleSnapshots++;
      this.domBundleFrames += Number(domBundleField.frames ?? 0);
      this.domBundleBytes += Number(domBundleField.bytes ?? 0);
      if (domBundleField.truncated === true) this.domBundleTruncated = true;
    } else if (domBundleField && domBundleField.truncated === true) {
      this.domBundleTruncated = true;
    }
    if (longField) {
      // 长图（票 07）：只出事实——补拍次数 / 分块数 / 字节 / 超阈值分块数。
      const chunksArr = Array.isArray(longField.chunks) ? (longField.chunks as Array<{ ref?: { size?: number } }>) : [];
      this.longShots++;
      this.longShotChunks += chunksArr.length;
      for (const c of chunksArr) if (typeof c.ref?.size === 'number') this.longShotBytes += c.ref.size;
      if (typeof longField.oversize === 'number') this.longShotOversize += longField.oversize;
    }
    this.recordDecision({
      ts: now,
      page: url,
      why,
      important: important ? 1 : 0,
      decision: important ? 'keep-important' : 'keep',
      sim,
      threshold: this.simThreshold,
      // `buffered` 时 seq 尚未定序 ⇒ 记 undefined（=「暂无」），**不伪造、不用 0 冒充**。
      // 消费者据`typeof seq === 'number'` 判断该快照是否已定序即可。
      seq: written ?? undefined,
      waited: stable.waited,
      ...valueTrace,
    });
    cand.settled = true; // 真实终局（keep / keep-important）→ 后续 settlePending 不得追加伪 fail
    // 票 09 additive 接缝：kept 快照落行后触发「随快照采」浏览器状态（storage.snapshot / storage.cookies）。
    // 局部插入，不改动上方任何快照语义；失败只告警，不破坏已落盘的快照。
    //
    // `buffered` 例外：该行的 seq 此刻尚未定序，而本接缝的 `snapSeq` 必须是**真实已落盘**的 seq
    // （storage.snapshot 以它作外键；写错/写 null 会造出新的悬空引用）。
    // 故缓冲期**跳过**本接缝并如实告警——它会在随后第一张已定序的快照上被采集。
    // 不在此处「猜」seq、不加塞临时回调：那是超出本工单范围的接线扩张。
    if (this.onSnapshotKept && written == null) {
      this.onWarn('随快照采浏览器状态：本次快照行仍在首行门缓冲中（seq 未定），已跳过本接缝（将在后续快照上采集）');
    } else if (this.onSnapshotKept) {
      try {
        await this.onSnapshotKept({ page, snapshotId, snapSeq: written as number, url, title });
      } catch (e) {
        this.onWarn('随快照采浏览器状态失败（快照本身不受影响）：' + String((e as Error)?.message ?? e));
      }
    }
    this.onLog(
      '  #' + written + ' snap.mark why=' + why + (important ? ' [重要]' : '') +
        ' sim=' + (sim == null ? '-' : sim.toFixed(3)) + ' wait=' + stable.waited + 'ms shot=' + shotName +
        (resultState ? ' [结果态]' : '') +
        (st.row.ref
          ? ' struct=' + String((st.row.ref as { file: string }).file) + ' nodes=' + String(st.row.nodes) +
            (st.row.budgetHit ? ' [budgetHit]' : '')
          : ' struct=FAIL(' + String(st.row.error ?? '') + ')') +
        (longField ? ' longShot=' + String(longField.chunkCount) + '块' : ''),
    );
  }

  /**
   * 建立结构序列化文件（票 06）：语义树外置 `raw/blobs/struct/snap-<id>.json`（JSON 明文、无 gzip），
   * 返回行内 `struct` 字段（`ref{file,sha256,size}` + budgetHit/nodes/frames）与待清理文件列表。
   *
   * 失败语义：结构建立失败**不影响该快照本身**（截图与行照常落盘），行内 `ref=null` + `error` 如实标注，
   * 并计入 `manifest.capture.snapshot.structFailed`——不静默、不假装已填。
   */
  private async captureStructFile(
    page: Page,
    snapshotId: string,
  ): Promise<{
    row: Record<string, unknown>;
    files: string[];
    domRef: { file: string; sha256: string; size: number } | null;
  }> {
    const files: string[] = [];
    if (!this.structEnabled) {
      return {
        row: { ref: null, format: 'struct-v0.1', enabled: false, note: '结构序列化通道被关闭（structEnabled=false）' },
        files,
        domRef: null,
      };
    }
    let doc: StructDoc;
    let domHtml: string | null = null;
    try {
      const cap = await captureStruct(page, {
        params: this.structParams,
        alsoDom: this.alsoDom,
        sanitizeUrl: this.sanitizeArtifactUrl ?? undefined,
        onWarn: (m) => this.onWarn('[结构] ' + m),
      });
      doc = cap.struct;
      domHtml = cap.domHtml;
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).slice(0, 200);
      this.onWarn('结构序列化失败（该快照仍保留截图与 snap.mark 行）：' + msg);
      return {
        row: { ref: null, format: 'struct-v0.1', error: 'struct-capture-failed: ' + msg },
        files,
        domRef: null,
      };
    }

    const name = snapshotId + '.json';
    const abs = path.join(this.structDir, name);
    let written: { file: string; sha256: string; size: number };
    try {
      fs.mkdirSync(this.structDir, { recursive: true });
      // JSON 明文落盘（07 定案：gzip 不默认启用）。票 11 起：结构树是 capture 侧直写的文本介质，
      // 写盘前对序列化后的 JSON 做**值形态**高危秘密阻断（统一引擎注入的 sanitizeStructText；
      // URL 型字段已由 sanitizeArtifactUrl 在 captureStruct 内处理）——原值永不落盘，sha256 反映改写后字节。
      const jsonText = this.sanitizeStructText
        ? this.sanitizeStructText(JSON.stringify(doc, null, 1) + '\n')
        : JSON.stringify(doc, null, 1) + '\n';
      const buf = Buffer.from(jsonText, 'utf8');
      fs.writeFileSync(abs, buf);
      written = { file: 'blobs/struct/' + name, sha256: crypto.createHash('sha256').update(buf).digest('hex'), size: buf.length };
      files.push(abs);
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).slice(0, 200);
      this.onWarn('结构文件写盘失败：' + msg);
      return {
        row: { ref: null, format: 'struct-v0.1', error: 'struct-write-failed: ' + msg },
        files,
        domRef: null,
      };
    }

    const meta = (doc.meta ?? {}) as Record<string, unknown>;
    const budgetHit = meta.budgetHit === 1;
    if (budgetHit) {
      // 18 定案 14 码之一（07 冻结机制）：触达语义预算 → 记降级码；提醒不丢，树照常落盘（截断即事实）。
      this.onDegrade(
        'struct.budget-hit',
        '结构树触达语义预算（reason=' + String(meta.budgetReason ?? '-') + '）：nodes=' + String(meta.nodes) +
          ' / 节点上限=' + String((doc.guardrails ?? {}).maxNodes) + '（提醒不丢，树以截断形态落盘）',
        'notify-only',
      );
    }

    let domRef: { file: string; sha256: string; size: number } | null = null;
    if (domHtml != null) {
      // `--also-dom` 仅对比开关：DOM 不默认落盘（07 定案「语义树单留」）。
      // 票 #65 安全修正：写盘前对 URL 属性与 `url(...)` 做 capture-time 脱敏（ADR-0002，
      // 原值永不写盘）；命中计数落 raw/meta/dom-redactions.json。
      if (this.sanitizeArtifactUrl) {
        try {
          const red = sanitizeDomHtml(domHtml, this.safeUrl(page), this.sanitizeArtifactUrl);
          domHtml = red.html;
          this.domUrlRedactions += red.urlAttributes;
          this.domStyleUrlRedactions += red.styleUrls;
        } catch (e) {
          domHtml = null; // fail closed：脱敏失败绝不写原始 DOM
          this.onWarn('--also-dom URL 脱敏失败（本快照不写原始 DOM，避免原值落盘）：' + String((e as Error)?.message ?? e));
        }
      }
      if (domHtml != null) {
        const domName = snapshotId + '.html';
        const domAbs = path.join(this.domDir, domName);
        try {
          fs.mkdirSync(this.domDir, { recursive: true });
          const buf = Buffer.from(domHtml, 'utf8');
          fs.writeFileSync(domAbs, buf);
          domRef = { file: 'blobs/dom/' + domName, sha256: crypto.createHash('sha256').update(buf).digest('hex'), size: buf.length };
          files.push(domAbs);
        } catch (e) {
          this.onWarn('--also-dom 落盘失败（不影响语义树）：' + String((e as Error)?.message ?? e));
          domRef = null;
        }
      }
    }

    const row: Record<string, unknown> = {
      ref: written,
      format: doc.format,
      budgetHit,
      nodes: typeof meta.nodes === 'number' ? meta.nodes : null,
      frames: Array.isArray(doc.frames) ? doc.frames.length : 0,
      landmarks: Array.isArray(doc.landmarks) ? doc.landmarks.length : 0,
    };
    if (domRef) row.domRef = domRef;
    return { row, files, domRef };
  }

  /** 页面身份（p1、p2…；按首次快照顺序稳定）。 */
  private pageRefOf(page: Page): string {
    if (this.pageRefFor) return this.pageRefFor(page);
    let ref = this.pageRefs.get(page);
    if (!ref) {
      ref = 'p' + (this.pageRefs.size + 1);
      this.pageRefs.set(page, ref);
    }
    return ref;
  }

  /**
   * `--also-dom-bundle`：为一个快照采集并落盘 DOM 骨架（票 #65 / ADR-0008 §3.2）。
   *
   * 与结构树通道**独立**：即便 structEnabled=false 也可工作；失败只告警，不影响快照行/截图。
   * run 级 10MB 上限：超出后不再写后续快照，行内如实标注 `skipped/run-cap`。
   */
  private async captureDomBundle(page: Page, snapshotId: string): Promise<Record<string, unknown>> {
    try {
      const cap = await capturePageSkeleton(page, {
        runId: this.runId,
        snapId: snapshotId,
        pageRef: this.pageRefOf(page),
        sanitizeUrl: this.sanitizeArtifactUrl ?? undefined,
        onWarn: (m) => this.onWarn('[DOM骨架] ' + m),
      });
      const projected = skeletonCaptureBytes(cap);
      if (this.domBundleBytes + projected > DOM_SKELETON_LIMITS.maxRunBytes) {
        const remaining = Math.max(0, DOM_SKELETON_LIMITS.maxRunBytes - this.domBundleBytes);
        trimSkeletonCapture(cap, remaining);
        if (cap.truncated) this.domBundleTruncated = true;
        if (skeletonCaptureBytes(cap) > remaining) {
          return {
            enabled: true,
            skipped: true,
            reason: 'run-cap',
            note: 'DOM 骨架触达 10MB/run 上限，本快照不再写入（如实标注，不伪造）',
          };
        }
      }
      const written = writeSkeletonSnapshot(this.rawDir, cap);
      const captured = cap.frames.filter((f) => f.doc != null).length;
      return {
        enabled: true,
        dir: 'blobs/dom-skeleton/' + snapshotId + '/',
        index: written.indexFile,
        frames: captured,
        blocked: cap.frames.filter((f) => f.status === 'blocked').length,
        nodes: cap.frames.reduce((n, f) => n + f.nodeCount, 0),
        bytes: written.bytes,
        truncated: cap.truncated,
      };
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).slice(0, 200);
      this.onWarn('DOM 骨架采集/落盘失败（该快照仍保留截图与行）：' + msg);
      return { enabled: true, error: 'dom-skeleton-failed: ' + msg };
    }
  }

  /** 视口截图 → `raw/blobs/shot/<name>`，返回行内 ref 三件（file 相对 raw/）。 */
  private async captureViewportShot(
    page: Page,
    abs: string,
    name: string,
  ): Promise<{ file: string; sha256: string; size: number }> {
    fs.mkdirSync(this.shotsDir, { recursive: true });
    await page.screenshot({ path: abs, fullPage: false }); // 视口截图（长图归票 07）
    const buf = fs.readFileSync(abs);
    const size = buf.length;
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    if (size > this.viewportOversizeBytes) {
      // 18 定案：提醒不丢——记降级码 + 计数，文件仍然落盘并被 ref 引用。
      this.oversize++;
      this.onDegrade(
        'snap.viewport-oversize',
        '视口截图 ' + size + ' 字节 > 提醒阈值 ' + this.viewportOversizeBytes + '（提醒不丢，仍落盘）',
        'notify-only',
      );
    }
    return { file: 'blobs/shot/' + name, sha256, size };
  }

  /**
   * 挂起候选的**终局结算出口**：以候选自身的 `settled` 标记做幂等守卫——同一候选
   * 无论哪条路径（page-close / settleLoop 各早退 / scheduleCandidate catch / flush /
   * fireSnapshot 内各早退）先到，都**恰好**记一次终局，后到者一律 no-op。
   *
   * 用既有 `fail` + 自由文本 `error` 表达「未及拍照」的终局，**不新增 state 种类**。
   */
  private settlePending(ps: PageState, cand: PendingCandidate, error: string): void {
    if (cand.settled) return; // 该候选已获真实终局（keep/skip/fail）→ 幂等 no-op，防重复记账
    cand.settled = true;
    if (ps.pending === cand) ps.pending = null; // 仅当 pending 槽仍指本候选时清空（null-safe）
    this.recordDecision({
      ts: Date.now(),
      page: this.safeUrl(ps.page),
      why: cand.why,
      important: cand.important ? 1 : 0,
      decision: 'fail',
      error,
    });
  }

  /** 结算「当前恰好有挂起候选」的状态（page-close / flush 用）。 */
  private settleAnyPending(ps: PageState, error: string): void {
    const c = ps.pending;
    if (c) this.settlePending(ps, c, error);
  }

  /**
   * 决策留痕唯一出口：计数**结构性地**从落账动作派生（keep/skip/fail 三计数与 `decisions[]` 恒同源）。
   * 任何调用点不得再自行 `kept++ / skipped++ / failed++`，否则台账无法对账。
   */
  private recordDecision(d: DecisionRecord): void {
    this.decisions.push(d);
    if (d.decision === 'skip' && d.skipReason) {
      this.skipReasons[d.skipReason] = (this.skipReasons[d.skipReason] ?? 0) + 1;
    }
    if (d.decision === 'fail') this.failed++;
    else if (d.decision === 'skip') this.skipped++;
    else this.kept++; // 'keep' | 'keep-important'
    this.writeDecisions();
  }

  private writeDecisions(): void {
    const doc = {
      schema: 'docs/schema-v0.1.md §2（snap.mark 决策留痕；验收清单 §2.10 检查对象 raw/meta/snapshots.json）',
      runId: this.runId,
      purpose: '快照 keep / skip 决策逐条留痕——被去重（dup）与被限流（min-interval）不得静默跳过；票 08 起含结果态保护（after-response / no-change 门 / same-value / result-merge / result-cap）与值指纹维度（valueFp / valueChanged / vSim）',
      params: {
        QUIET_SIG_MS: this.params.QUIET_SIG_MS,
        QUIET_ANY_MS: this.params.QUIET_ANY_MS,
        MIN_INTERVAL_MS: this.params.MIN_INTERVAL_MS,
        MAX_WAIT_MS: this.params.MAX_WAIT_MS,
        // 票 08（19 定案，additive）：结果态三参数的实际生效值。
        SUBMIT_GRACE_MS: this.params.SUBMIT_GRACE_MS,
        RESULT_MIN_GAP_MS: this.params.RESULT_MIN_GAP_MS,
        RESULT_CAP_PER_MIN: this.params.RESULT_CAP_PER_MIN,
      },
      simThreshold: this.simThreshold,
      // 票 #66：决策留痕直写 raw/meta/snapshots.json（不经行级接缝）——`page` 是页面 URL，
      // 必须经**同一** URL 清洗出口，否则页面 URL 的凭据参数会原样落盘。
      decisions: this.decisions.map((d) => ({ ...d, page: this.sanitizeUrlValue(d.page) })),
      // 结构序列化事实（票 06；只出事实，不下结论）：落盘数 / 字节 / 失败 / 触达预算 / 跨域 frame / DOM 对比件。
      struct: {
        enabled: this.structEnabled,
        alsoDom: this.alsoDom,
        written: this.structs,
        writtenBytes: this.structsBytes,
        failed: this.structFailed,
        budgetHit: this.structBudgetHit,
        frames: this.structFrames,
        domWritten: this.structDomWritten,
        dir: 'raw/blobs/struct/',
        // 只记**偏离冻结默认值**的护栏覆盖（测试注入用）；空对象 = 冻结默认值全量生效。
        limitOverrides: Object.fromEntries(
          Object.entries(this.structParams).filter(([k, v]) => frozenStructLimits()[k] !== v),
        ),
      },
      // DOM 骨架（票 #65；只出事实）：开关 / 快照数 / 文件数 / 字节 / 截断 / 原始 DOM URL 脱敏计数。
      domBundle: {
        enabled: this.alsoDomBundle,
        snapshots: this.domBundleSnapshots,
        frames: this.domBundleFrames,
        bytes: this.domBundleBytes,
        truncated: this.domBundleTruncated,
        dir: 'raw/blobs/dom-skeleton/',
        domRedactions: {
          enabled: this.alsoDom,
          urlAttributes: this.domUrlRedactions,
          styleUrls: this.domStyleUrlRedactions,
        },
      },
      // 长图（fullPage）分块补拍事实（票 07；只出事实）：补拍次数 / 分块数 / 字节 / 超阈值分块数。
      longShot: {
        enabled: this.longShot != null,
        shots: this.longShots,
        chunks: this.longShotChunks,
        bytes: this.longShotBytes,
        oversize: this.longShotOversize,
        dir: 'raw/blobs/shot/',
      },
      summary: {
        kept: this.kept,
        skipped: this.skipped,
        failed: this.failed,
        skipReasons: { ...this.skipReasons },
        why: { ...this.whyCounts },
      },
    };
    try {
      fs.writeFileSync(this.decisionsFile, JSON.stringify(doc, null, 1) + '\n', 'utf8');
    } catch (e) {
      this.onWarn('写入 raw/meta/snapshots.json 失败：' + String((e as Error)?.message ?? e));
    }
  }
}
