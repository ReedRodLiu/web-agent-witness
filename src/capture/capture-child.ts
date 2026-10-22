/**
 * capture-child.ts — 采集子进程（工单01 最小端到端闭环；工单02 时钟校准与崩溃安全网接线；
 *                    票 03 操作捕获全通道与悬浮控件接线）
 *
 * 职责（spec §Implementation Decisions 1 / 14 / §2.1）：
 *  - 受控 Chromium（headful、持久化用户目录）打开目标站点；
 *  - 创建 run 目录、写 `meta.session` 首行、采集操作事件、收尾写 `meta.seal` 末行；
 *  - 三入口（float-stop / context-close / stdin-enter）**同路 finalize**（只走 requestFinalize）；
 *    stdin/信号入口在浏览器启动前就注册，故启动窗口内也能立刻收尾（D2 验证前提）。
 *  - demo 驱动路径：--demo <driver> 由 Node 侧用 Playwright 驱动页面执行操作（属「demo 驱动」不是
 *    「采集器接管输入」——采集器本身仍只观察；真人路径下采集器完全不碰输入）。
 *
 * 票 03 接线（操作捕获全通道，spec §2.1 / §2.2）：
 *  - **语义层与传输层分离**：页内注入脚本只负责「取事件 + 拼记录」，记录经传输层送出；
 *    传输层 = CDP `Runtime.addBinding`（`context.exposeBinding('__acSend')`）**优先**，
 *    本地 fetch collector（`capture/transport.ts`，127.0.0.1 随机端口）**回退**。
 *    两路到达数落 `manifest.capture.transport`，供「两路传输」实证。
 *  - 12 个 `action.*` kind 的落线分工：页内注入 9 个（click/contextmenu/input/change/submit/focus/
 *    key/paste/route），Node 侧 3 个（nav/page-open/page-close），另 `action.note` 由悬浮控件产生。
 *  - 目标站点形态假设一律**不**进框架：demo 驱动只拿到 `url`，自行解释其登录页/base 形态（见 fixture/）。
 *
 * 工单02 接线（只动时钟/完整性相关区域，不改操作事件语义）：
 *  - 页面级时钟校准（§2.13）：页内 addInitScript 早捕 timeOrigin（inject-script 发 `meta.clock`）
 *    + Node 侧首步 `evaluate` 同步一次；两类样本都写 `raw/meta/clock.json`，主页面快照内嵌
 *    `meta.session.clock`。`meta.clock` 是**校准记录**，不是时间线行。
 *  - 活动采集锁（repair.ts）：启动写 `.capture.lock`（含 pid），finalize 删除；崩溃残留的锁
 *    由启动扫描识别并补封口（`reason=seal-repaired-crash`）。
 *
 * 时钟纪律（schema §3 / spec §2.13 判据⑤）：信封 `ts` 是裸 epoch 毫秒主轴；事件自带刻度
 * （页内 `tPerf`、CDP `tCDP{mono,wall}`）平铺在独立字段，**绝不塞进 `ts`**；`recv` 只是 Node 到达
 * 时刻，**禁止**用它代替事件自带时钟做精确关联。本文件写 `ts: Date.now()` 仅限 Node 侧观察到的
 * 生命周期事件（page-open/nav/close）与 meta.* 行——这些事件没有更精细的自带刻度。
 *
 * 首行纪律（schema F2 冻结）：时间线首行**必须**是 `meta.session`。因 meta.session 要内嵌首步校准
 * 快照，只能等主页面导航完成；启动窗口内浏览器已派发的 page-open/nav 先入缓冲，meta.session 落盘后
 * 按到达顺序补写。该缓冲与「首行门」集中在 `timeline/session-boot.ts`（D2 修复）：
 *  - 门保证 `meta.session` 先于 `writer.seal()` 落盘——结束信号即使在启动窗口内抢先（关窗/回车/悬浮停止，
 *    三入口同路 requestFinalize），也由 `ensureSessionRow` 补落首行并在 seal 上如实标注「启动期截断」，
 *    绝不出现「首行 = meta.seal、已封口、无标注」的坏档；
 *  - seal 之后的行一律计数 + 告警，不静默丢弃；`writer.seal()` 返回 null（已封口）也不忽略。
 *
 * 票 04 接线（网络采集通道，spec §2.3 / F5）：
 *  - 主通道 = Playwright 高层事件（`request`/`response`/`requestfinished`/`requestfailed`），
 *    增强 = 每 page 一个 raw CDP `Network` 会话（`tCDP{mono,wall}` / `webSocket*` 帧级 / SSE 逐条消息）；
 *    实现集中在 `capture/network.ts`，本文件只做接线（逐页 attach、收尾 flush、manifest 统计）。
 *  - 行一律经**同一写盘出口**（首行门 `SessionBoot` → `TimelineWriter`），票 11 的
 *    `setRowSanitizer` / `setBlobSanitizer` 接缝据此统一改写；**不绕开 writer 直接写文件**。
 *  - 降级码经 `capture/degrade.ts` 登记（18 定案冻结 14 码），随 finalize 写 `manifest.degrade[]`。
 *  - 配额注入点：环境变量 `AC_NET_LIMITS_JSON`（测试用，冻结默认值不变，见 resolveNetLimits）。
 *
 * 票 07 接线（视频与长图；体积预算与 degrade[]，spec §2.7 / §2.12 / 18 定案）：
 *  - **视频通道**（`capture/video.ts`）：主通道 = `page.screencast`（WebM/VP8）1280×720 q80，
 *    **`stop()` 分段落盘**（每段 = start→stop，`.webm` 外置 `raw/blobs/video/`，行内只留
 *    `video.seg` 的 `seg/path/startMs/endMs/size`）；单段 300MB 轮转（`video.seg-full`）、
 *    会话 2GiB 软上限（`video.quota-exceeded`，**提醒不强制停**）、编码器失败（`video.encoder-fail`）；
 *    **先于导航开录**（覆盖会话主体 ≥90%），**在 `ctx.close()` 之前**收尾（screencast 依附于 page）；
 *  - **长图通道**（`capture/longshot.ts`）：fullPage 分块低频补拍（≥16384px 分块），
 *    单张 10MB 提醒阈值（`snap.long-oversize`，提醒不丢仍落盘），行内落 `snap.mark.longShot`；
 *  - **启动档位**（`capture/profile.ts`）：标准档（视频开 + 全通道 + body 200MB）/
 *    轻量档（视频关 / 长图关 / body 50MB），落 `manifest.capture.profile`；
 *  - **降级声明**（判据⑪）：可选通道在 `manifest.capture.degradeDeclarations` 显式声明
 *    （启用有证据 / 启用无证据 / 按档位关闭三态），核验方**不得以 N/A 逃逸**（堵 Ticket 22 审查 S-3）；
 *  - 配额注入点：env `AC_VIDEO_LIMITS_JSON` / `AC_LONG_SHOT_LIMITS_JSON` / `AC_VIDEO_FAULT_JSON`
 *    （测试用，冻结默认值不变，同 `AC_NET_LIMITS_JSON` 范式）。
 *
 * 注意区分：本文件的「传输层」只解决**采集器自身事件出口**（binding / fetch 回退），不是页面网络抓取。
 *
 * 票 09 接线（Console 与 Storage 通道，spec §2.8 / 工单16 定案）：
 *  - `console.entry`：**只开** `page.on('console')` + `page.on('pageerror')` **单通道**
 *    （不开 CDP Runtime/Log，避免体积翻倍）；error/warn 全留、log/info/debug 走采样通道并受会话总量
 *    配额约束（冻结 1–2MB 带内取 2MB），单条 ≤4KB、参数序列化深度 ≤3；超限记降级码 `console.quota`；
 *  - `storage.snapshot`：**随快照采**（快照通道的 `onSnapshotKept` 局部接缝）——逐键 `{key,valueType,valueLen}`，
 *    秘密键写盘前只落 `sha256:前8` 指纹 / `<password>` 占位符，**非秘密键不落值**；**KR10 缺口（password 漏拦）在此修复**；
 *  - `storage.cookies`：CDP `Network.getCookies`（HttpOnly 唯一通道；这是 **Cookie 通道**、与 console 单通道纪律无关），
 *    字段 name/value(指纹)/domain/path/httpOnly/secure/sameSite/expires；与网络层 Set-Cookie 观测**双来源合并去重**；
 *  - 配额注入点：环境变量 `AC_CONSOLE_LIMITS_JSON`（测试用，冻结默认值不变，见 resolveConsoleLimits）。
 *
 * 票 10 接线（下载行为记录，spec §2.9 / schema 工单15 追记）：
 *  - `download.record` 通道（`capture/download.ts`）挂 page 级 + context 级 `on('download')`（同一对象去重）；
 *  - 与网络通道联动：URL 相等配对 `requestSeq`；响应带 `Content-Disposition` 的导航请求登记为预期下载 →
 *    `net.failed(net::ERR_ABORTED)` 带 `expectedDownload` 标注（不误报为网络异常）；
 *  - 文件保存策略：默认校验和+嗅探（不存完整文件）/ ≤5MB 文本白名单完整落盘（会话 ≤50MB）/ ≥50MB 采样 ≤1MB；
 *  - 下载 URL 鉴权参数走 **writer 写盘前** 的窄范围阻断（`suppressAuthParamsInUrl`，最小实现，将由票 11 统一）。
 *
 * 票 05 接线（快照触发、稳定判据与截图；手动保存与备注，spec §2.4 / §2.7 / §2.12）：
 *  - 页内 `snap-glue`（`capture/snap-glue.ts`）发布静默状态（`window.__acSnapState`）与 `snap.suggest`；
 *  - Node 侧 `SnapshotCapture`（`capture/snapshot.ts`）做稳定判据轮询、结构指纹去重、min-interval 限流、
 *    important 旁路、视口截图外置与 `snap.mark` 落行、决策留痕 `raw/meta/snapshots.json`；
 *  - 参数集中化（20 定案）：`config/params.json` → `loadParams()` → `manifest.params`（生效值 + source + schemaVersion）；
 *  - 降级码复用 18 定案 14 码（本票相关：`snap.viewport-oversize`）。
 *
 * 票 06 接线（结构序列化 struct-v0.1，spec §2.6 / 工单 07 定案）：
 *  - `SnapshotCapture` 在每次 kept 快照随图建立语义树（`capture/struct.ts`：页内自包含 walker +
 *    Node 侧 `page.frames()` 跨域合并），外置 `raw/blobs/struct/snap-<id>.json`（JSON 明文），
 *    行内回填 `snap.mark.struct.ref`（票 05 的 `pendingTicket:'06'` 接缝就此填实）；
 *  - 护栏为代码内冻结常量（spec §7：1200 / 24 / 3×6 / 5 / 4000），**不进 manifest.params**；
 *    测试用小阈值走 env `AC_STRUCT_LIMITS_JSON`（冻结默认值不变）；触达预算 → 降级码 `struct.budget-hit`；
 *  - `--also-dom` 是**对比开关**（默认关）：开启时才落 `raw/blobs/dom/snap-<id>.html`（DOM 不默认落盘）。
 *
 * 票 08 接线（结果态快照保护，spec §2.5 / 工单 19 定案，全部 additive）：
 *  - **触发（B 路径）**：网络通道在白名单（`xhr` / `fetch` / `document`，见
 *    `RESULT_TRIGGER_RESOURCE_TYPES`）响应结束点（`requestfinished`）回调
 *    `onResponseFinished` → `SnapshotCapture.afterResponse` 挂 `why:'after-response'` 的
 *    「待观察」候选；页面稳定后经 no-change 前置门才建快照（口径见 snapshot.ts 文件头）；
 *  - **触发（C 机制）**：`action.submit` 行落盘后 `noteSubmitSeq(row.seq, row.ts)` 记 submit 到达序
 *    锚点——结果态行 `bySubmitSeq` 的锚点 + `SUBMIT_GRACE_MS=5000` 宽限窗口的起点（宽限内免 min-interval）；
 *  - **去重 / 限流兜底 / 行标注**：值指纹 D1 旁路与兜底三件套（same-value / result-merge /
 *    result-cap）、结果态行 `bySubmitSeq` 均在 `snapshot.ts` 内实现，本文件只做接线。
 *
 * 硬约束：manifest 任何写入不携带宿主绝对路径（会被复制进外发包）；采集器不接管输入；
 * 框架代码（本文件与 inject-script / snap-glue / snapshot / struct）不针对 fixture 硬编码选择器/URL/登录页形态。
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { chromium, BrowserContext, Page } from 'playwright';
import { TimelineWriter, ClockSample, TimelinePage, TimelineRowInput } from '../timeline/writer';
import { SessionBoot, type RowSubmitResult } from '../timeline/session-boot';
import { writeLock, removeLock } from '../timeline/repair';
import { createManifest, updateManifest } from '../manifest';
import { generateRunId } from '../run-id';
import { resolveOutRoot, repoRoot } from '../paths';
import { CAPTURE_TOOL_VERSION, nodeVersion, playwrightVersion } from '../version';
import { parseArgs, argValue, hasFlag, resolveTargetUrl } from '../cli-args';
import { buildInjectScript } from './inject-script';
import { buildSnapGlue } from './snap-glue';
import { SnapshotCapture } from './snapshot';
import { buildAssetsDoc, writeAssetsDoc, resolveAssetLimits, type AssetsSummary } from './assets';
import { resolveStructLimits } from './struct';
import { loadParams, manifestParamsView } from './params';
import { startCollector, CollectorHandle } from './transport';
import { NetworkCapture, NetLimits, DEFAULT_NET_LIMITS } from './network';
import { VideoCapture, VideoLimits, DEFAULT_VIDEO_LIMITS, VIDEO_PRESET } from './video';
import { LongShotCapture, resolveLongShotLimits, DEFAULT_LONG_SHOT_LIMITS } from './longshot';
import { resolveProfile, ProfileSpec } from './profile';
import { ConsoleCapture, ConsoleLimits, DEFAULT_CONSOLE_LIMITS } from './console';
import { StorageCapture } from './storage';
import {
  DownloadCapture,
  DownloadLimits,
  DownloadFaults,
  DEFAULT_DOWNLOAD_LIMITS,
} from './download';
import {
  createSuppressEngine,
  suppressRow,
  type SuppressEngine,
  type SuppressOverrides,
  PASSWORD_PLACEHOLDER,
  BODY_SCAN_CAP_BYTES,
} from './suppress';
import { DegradeRegistry } from './degrade';

interface ParsedCli {
  runDir: string;
  url: string;
  mode: 'human' | 'demo';
  demoDriver?: string;
  demoStop: string;
  /** `--also-dom`：结构序列化的**对比开关**（默认关，DOM 不落盘；票 06 / 07 定案）。 */
  alsoDom: boolean;
  /** `--also-dom-bundle`：DOM 骨架 JSON 进 B 类证据包（默认关；票 #65 / ADR-0008）。 */
  alsoDomBundle: boolean;
  /** 启动档位原值（`--profile`；缺省走 `AC_PROFILE` → 标准档；票 07）。 */
  profileArg?: string;
  /** 使用仓库内持久化、隔离的 Edge profile，供已连接的 Computer Use 扩展共享标签。 */
  edgeSharedProfile: boolean;
}

/** CDP binding 主通道安装结果（B2：失败降级为 fetch 回退，不抛错）。 */
export interface BindingChannelResult {
  ok: boolean;
  error?: string;
}

/** 主通道安装所需的最小宿主接口（只暴露 exposeBinding，便于失败注入测试；不 mock 内部实现）。 */
export interface BindingHost {
  exposeBinding(name: string, cb: (source: unknown, payload: unknown) => void): Promise<void>;
}

/**
 * 安装 CDP `Runtime.addBinding` 主通道（`exposeBinding('__acSend')`）。
 *
 * 失败时**不抛出**：捕获异常并返回 `{ok:false}`，由调用方降级为 fetch 回退通道并如实登记。
 * 否则 `exposeBinding` 抛错会让子进程 `exit 1`（启动失败），回退通道在生产集成层根本无从生效（B2）。
 * 单条记录处理异常亦不影响整体（批量 try/catch，与页内语义层一致）。
 */
export async function installBindingChannel(
  host: BindingHost,
  onRecords: (records: unknown[]) => void,
): Promise<BindingChannelResult> {
  try {
    await host.exposeBinding('__acSend', (_source: unknown, payload: unknown) => {
      try {
        const arr = Array.isArray(payload) ? payload : [payload];
        onRecords(arr);
      } catch {
        /* 单条损坏不影响整体 */
      }
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) };
  }
}

/**
 * 网络配额的实际生效值：**冻结默认值不变**（spec §7：10MB / 5MB 可靠 / 200MB 软配额），
 * 仅暴露一个**内部构造注入点**供测试用小阈值触发降级码（与票 02 的 `maxFileBytes` 同范式）。
 * 测试用环境变量 `AC_NET_LIMITS_JSON`（形如 `{"maxBodyBytes":2048,...}`），生产不设即用冻结默认值。
 * 非数字 / 负值一律忽略（防止注入把冻结值弄成非法）。
 */
export function resolveNetLimits(
  env: Record<string, string | undefined> = process.env,
  opts?: { bodySessionQuotaBytes?: number },
): NetLimits {
  const limits: NetLimits = { ...DEFAULT_NET_LIMITS };
  // 启动档位（票 07）提供的 body 配额基线：标准档 200MB（= 冻结默认）/ 轻量档 50MB。
  // 仍是「默认基线」——`AC_NET_LIMITS_JSON` 注入可覆盖（测试接缝优先，同既有范式）。
  if (typeof opts?.bodySessionQuotaBytes === 'number' && opts.bodySessionQuotaBytes > 0) {
    limits.sessionBodyQuotaBytes = opts.bodySessionQuotaBytes;
  }
  const raw = env.AC_NET_LIMITS_JSON;
  if (!raw) return limits;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const k of Object.keys(DEFAULT_NET_LIMITS) as (keyof NetLimits)[]) {
      const v = parsed[k];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) limits[k] = v;
    }
  } catch {
    /* 注入值非法：静默回落冻结默认值（不因测试注入失败而改变生产行为） */
  }
  return limits;
}

/**
 * 下载文件保存策略的实际生效值：**冻结默认值不变**（spec §7：≤5MB 白名单 / 会话 ≤50MB / ≥50MB 存 ≤1MB），
 * 仅暴露内部构造注入点供测试用小阈值触发策略分支（与 `resolveNetLimits` 同范式，env `AC_DOWNLOAD_LIMITS_JSON`）。
 * 非数字 / 非正值一律忽略。
 */
export function resolveDownloadLimits(env: Record<string, string | undefined> = process.env): DownloadLimits {
  const limits: DownloadLimits = { ...DEFAULT_DOWNLOAD_LIMITS };
  const raw = env.AC_DOWNLOAD_LIMITS_JSON;
  if (!raw) return limits;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const k of Object.keys(DEFAULT_DOWNLOAD_LIMITS) as (keyof DownloadLimits)[]) {
      const v = parsed[k];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) limits[k] = v;
    }
  } catch {
    /* 注入值非法：静默回落冻结默认值 */
  }
  return limits;
}

/**
 * 下载失败分支的测试注入点（生产默认关闭）。本环境真实 Chromium 把「服务端中途断开」也报为 `canceled`，
 * 未取到真实的「浏览器侧非 canceled 失败」与「归档步失败」样本，故仅以注入方式驱动这两条分支的断言。
 */
export function resolveDownloadFaults(env: Record<string, string | undefined> = process.env): DownloadFaults {
  const faults: DownloadFaults = {};
  const raw = env.AC_DOWNLOAD_FAULT_JSON;
  if (!raw) return faults;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.browserFailure === 'string' && parsed.browserFailure) faults.browserFailure = parsed.browserFailure;
    if (parsed.archivalFailure === true) faults.archivalFailure = true;
  } catch {
    /* 注入值非法：静默忽略 */
  }
  return faults;
}

/**
 * console 档位的实际生效值：**冻结默认值不变**（spec §7：会话配额 1–2MB / 单条 4KB / 深度 3），
 * 仅暴露内部构造注入点供测试用小阈值触发降级码 `console.quota`（与 `resolveNetLimits` 同范式，
 * env `AC_CONSOLE_LIMITS_JSON`）。非数字 / 负值一律忽略。
 */
export function resolveConsoleLimits(env: Record<string, string | undefined> = process.env): ConsoleLimits {
  const limits: ConsoleLimits = { ...DEFAULT_CONSOLE_LIMITS };
  const raw = env.AC_CONSOLE_LIMITS_JSON;
  if (!raw) return limits;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const k of Object.keys(DEFAULT_CONSOLE_LIMITS) as (keyof ConsoleLimits)[]) {
      const v = parsed[k];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) limits[k] = v;
    }
  } catch {
    /* 注入值非法：静默回落冻结默认值（不因测试注入失败而改变生产行为） */
  }
  return limits;
}

/**
 * capture-time 统一规则引擎的用户覆盖入口（票 11；规则三件套之「用户覆盖文件」的 capture 侧接缝）。
 * 可选文件 `config/suppress-overrides.json`（相对仓库根；**配置**，非档案——档案落点纪律不受影响）：
 * `{ "extraSecretKeyPattern": "mycorppass", "extraHighRiskHeaders": ["x-corp-signature"] }`。
 * 非法 / 缺失一律回落内置默认库（**冻结语义不变**，与 `loadParams` 同范式）；覆盖状态与规则指纹
 * 随 `manifest.capture.suppression` 如实登记（run 规则快照的权威落点 `analysis/redaction/rules.json`
 * 由票 15 organize 期产出，此处不发明新档案文件位置）。
 */
export function loadSuppressOverrides(rootDir: string = repoRoot()): { overrides: SuppressOverrides; file: string; loaded: boolean } {
  const file = 'config/suppress-overrides.json';
  try {
    const abs = path.join(rootDir, file);
    if (!fs.existsSync(abs)) return { overrides: {}, file, loaded: false };
    const parsed = JSON.parse(fs.readFileSync(abs, 'utf8')) as Record<string, unknown>;
    const overrides: SuppressOverrides = {};
    if (typeof parsed.extraSecretKeyPattern === 'string' && parsed.extraSecretKeyPattern.trim()) {
      overrides.extraSecretKeyPattern = parsed.extraSecretKeyPattern.trim();
    }
    if (Array.isArray(parsed.extraHighRiskHeaders)) {
      const hs = parsed.extraHighRiskHeaders.map((h) => String(h ?? '').trim()).filter(Boolean);
      if (hs.length) overrides.extraHighRiskHeaders = hs;
    }
    return { overrides, file, loaded: Boolean(overrides.extraSecretKeyPattern || overrides.extraHighRiskHeaders) };
  } catch {
    return { overrides: {}, file, loaded: false }; // 覆盖文件损坏：如实回落内置默认库
  }
}

/**
 * 视频限额的实际生效值：**冻结默认值不变**（spec §7：单段 300MB / 会话 2GiB），
 * 仅暴露内部构造注入点供测试用小阈值触发轮转与会话配额（与 `resolveNetLimits` 同范式，
 * env `AC_VIDEO_LIMITS_JSON`）。非数字 / 非正值一律忽略。
 */
export function resolveVideoLimits(env: Record<string, string | undefined> = process.env): VideoLimits {
  const limits: VideoLimits = { ...DEFAULT_VIDEO_LIMITS };
  const raw = env.AC_VIDEO_LIMITS_JSON;
  if (!raw) return limits;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const k of Object.keys(DEFAULT_VIDEO_LIMITS) as (keyof VideoLimits)[]) {
      const v = parsed[k];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) limits[k] = v;
    }
  } catch {
    /* 注入值非法：静默回落冻结默认值（不因测试注入失败而改变生产行为） */
  }
  return limits;
}

/**
 * 视频编码器失败分支的测试注入点（生产默认关闭）：`AC_VIDEO_FAULT_JSON` = `{encoderFail:true}`
 * 驱动 `video.encoder-fail` 降级码（真实环境难以确定性制造 screencast 启动失败）。
 */
export function resolveVideoFaults(env: Record<string, string | undefined> = process.env): { encoderFail: boolean } {
  const raw = env.AC_VIDEO_FAULT_JSON;
  if (!raw) return { encoderFail: false };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return { encoderFail: parsed.encoderFail === true };
  } catch {
    return { encoderFail: false };
  }
}

function parseCli(): ParsedCli {
  const args = parseArgs(process.argv.slice(2));
  const runDir = argValue(args, 'run-dir');
  if (!runDir) {
    throw new Error('采集子进程必须收到 --run-dir <abs>');
  }
  const url = argValue(args, 'url') || '';
  const mode: 'human' | 'demo' = hasFlag(args, 'demo') ? 'demo' : 'human';
  const demoDriver = mode === 'demo' ? argValue(args, 'demo') : undefined;
  const demoStop = argValue(args, 'demo-stop') || 'float';
  return {
    runDir,
    url,
    mode,
    demoDriver,
    demoStop,
    alsoDom: hasFlag(args, 'also-dom'),
    alsoDomBundle: hasFlag(args, 'also-dom-bundle'),
    profileArg: argValue(args, 'profile'),
    edgeSharedProfile: hasFlag(args, 'edge-shared-profile'),
  };
}

// ---------------------------------------------------------------- 主流程
async function run(opts: ParsedCli): Promise<void> {
  const runDir = opts.runDir;
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  // 活动采集锁：写入 pid；finalize 时删除；崩溃残留的死锁由启动时扫描补封口识别。
  writeLock(runDir);
  // 默认每次 run 使用隔离 profile；Edge 扩展联调使用专用持久 profile，
  // 供官方 Computer Use 扩展一次安装后复用，使 Playwright 与扩展看到同一 Edge 实例/标签。
  // 该 profile 与用户日常 Edge profile 分离，且绝不在 run 启动时清理；扩展须安装在此 profile。
  const profileDir = opts.edgeSharedProfile
    ? path.join(repoRoot(), 'profile', 'edge-shared')
    : path.join(repoRoot(), 'profile', path.basename(runDir));
  if (!opts.edgeSharedProfile) {
    fs.rmSync(profileDir, { recursive: true, force: true });
  }
  fs.mkdirSync(profileDir, { recursive: true });

  const writer = new TimelineWriter(rawDir);
  let finalizing = false;
  let finalized = false;
  let ctx: BrowserContext | null = null;
  // 收尾完成信号：三入口同路 requestFinalize 末尾 resolve；主流程末尾 await 它。
  let resolveDone: (() => void) | null = null;
  /** 资源元数据清单（票 #65）：finalize 时在页面存活期间采一次，随 manifest.capture.assets 登记。 */
  let assetsSummary: AssetsSummary | null = null;
  /** 页面身份（p1、p2…）：assets 与 DOM 骨架共用同一注册表，保证两侧 pageRef 可 join。 */
  const pageRefs = new Map<Page, string>();
  const pageRefFor = (page: Page): string => {
    let ref = pageRefs.get(page);
    if (!ref) {
      ref = 'p' + (pageRefs.size + 1);
      pageRefs.set(page, ref);
    }
    return ref;
  };
  const done = new Promise<void>((resolve) => { resolveDone = resolve; });
  // 启动窗口缓冲 + 首行门（schema F2；D2 修复，实现见 timeline/session-boot.ts）。
  const boot = new SessionBoot(writer, {
    onWarn: (m) => log('[警告] ' + m),
    // 票 04：行落盘后回填 seq —— 供 byActionSeq（最近操作，非因果）与 net.request 行的 seq 使用。
    onRowWritten: (input, row) => {
      if (seqCapture) seqCapture(row);
      if (typeof input.kind === 'string' && input.kind.startsWith('action.')) {
        netCapture?.noteActionSeq(row.seq);
        // 票 05：snap.mark 的 byActionSeq（到达序「最近操作」标注，非因果）
        snapshotCapture?.noteActionSeq(row.seq);
        // 票 10：download.record 的 triggerSeq（同口径「最近操作」到达序标注，非因果）
        downloadCapture?.noteActionSeq(row.seq);
        // 票 08（19 定案）：submit 到达序锚点（结果态快照行的 bySubmitSeq + SUBMIT_GRACE_MS 宽限起点）。
        if (input.kind === 'action.submit') snapshotCapture?.noteSubmitSeq(row.seq, row.ts);
      }
      if (input.kind === 'net.request' && typeof input.requestId === 'string') {
        netCapture?.noteRequestSeq(input.requestId, row.seq);
      }
    },
  });
  /** 单次提交的行 seq 回填槽（同步写入时有效；缓冲行在补写时才定序，此时返回 null）。 */
  let seqCapture: ((row: { seq: number }) => void) | null = null;
  // 降级登记（18 定案：manifest.degrade[]，冻结 14 码）。
  const degrade = new DegradeRegistry();
  // 启动档位（票 07 / 18 定案④）：标准档（视频开 + 全通道 + body 200MB）/ 轻量档（视频关 / 长图关 / body 50MB）。
  const profileSpec: ProfileSpec = resolveProfile(process.env, opts.profileArg);
  // 参数集中化（20 定案）：配置文件 + 运行期覆盖 → 本 run 实际生效值（落 manifest.params）。
  const resolvedParams = loadParams();
  // capture-time 高危秘密阻断（ADR-0002 / spec §2.10 / 工单 13 Answer，票 11 统一引擎）：
  // 三个写盘点全部在**写盘前**改写自己落盘的数据形态（不改浏览器实际请求、不需 CDP 拦截）：
  //  ① 行级接缝（setRowSanitizer）：net.request 的 headers/url + 请求侧 Cookie（context.cookies 补捕获）、
  //     net.response 响应头（含 Set-Cookie）、net.ws.frame / net.sse.msg 载荷、action 值、
  //     download.record 采样、snap.mark 路由 URL——URL 型字段（url/page.url/target.href）为票 10
  //     冻结语义的统一化（键名清单为其超集，指纹同一）；
  //  ② blob 级接缝（setBlobSanitizer）：`requestfinished` 后 body 落盘前（128KB cap / 高危 MIME 仍扫）、
  //     下载文本白名单内容——截图/视频/DOM 对比件不适用 capture-time（ADR-0002 决策③）；
  //  ③ 结构树接缝（sanitizeStructText / sanitizeArtifactUrl）：票 06 既有 URL 接缝 + 票 11 值形态接缝。
  // 规则来源 = 脱敏规则三件套（内置默认库 + 可选用户覆盖文件 + run 快照），仅调用时机提前到采集期；
  // 票 09 console 值形态抑制与票 10 suppressAuthParamsInUrl 窄规则由本引擎吸收（各自保留薄壳导出）。
  const suppressOverrides = loadSuppressOverrides();
  const suppressEngine: SuppressEngine = createSuppressEngine({ overrides: suppressOverrides.overrides });
  writer.setRowSanitizer((row) => suppressRow(row, suppressEngine));
  writer.setBlobSanitizer((buf, meta) => suppressEngine.suppressBlob(buf, meta));
  // 网络采集通道（票 04）：行经同一写盘出口（首行门 + TimelineWriter），大负载经 writeBlob 外置。
  let netCapture: NetworkCapture | null = null;
  // 下载通道（票 10）：page/context `on('download')` + 与网络通道的 URL 配对 / expectedDownload 标注。
  let downloadCapture: DownloadCapture | null = null;
  // console 通道（票 09）：只开 page.on('console') + pageerror（单通道纪律）；construction 在 collector 起好后进行。
  let consoleCapture: ConsoleCapture | null = null;
  // storage 通道（票 09）：随快照采 + CDP Network.getCookies + 网络 Set-Cookie 双来源合并去重。
  let storageCapture: StorageCapture | null = null;
  // 视频通道（票 07）：`page.screencast` 分段录制；档位关闭时不构造（manifest 由降级声明如实标注）。
  let videoCapture: VideoCapture | null = null;
  // 长图通道（票 07）：fullPage 分块低频补拍；档位关闭时不构造。
  let longShotCapture: LongShotCapture | null = null;
  netCapture = new NetworkCapture(
    {
      emit: (input) => {
        let seq: number | null = null;
        seqCapture = (row) => { seq = row.seq; };
        try {
          boot.emitRow(input);
        } finally {
          seqCapture = null;
        }
        return seq;
      },
      writeBlob: (content, opts) => writer.writeBlob(content, opts),
    },
    {
      limits: resolveNetLimits(process.env, { bodySessionQuotaBytes: profileSpec.bodySessionQuotaBytes }),
      sanitizeUrl: (url) => suppressEngine.captureUrl(url),
      onDegrade: (code, reason, action) => {
        degrade.add(code, reason, { atSeq: writer.count, action });
        log('[降级] ' + code + '：' + reason);
      },
      onWarn: (m) => log('[警告] ' + m),
      // 票 10：响应带 Content-Disposition 的导航请求 → 登记为预期下载（后续 ERR_ABORTED 带 expectedDownload 标注）
      onDownloadCandidate: (info) => downloadCapture?.noteCandidate(info),
      // 票 08（19 定案 B 路径）：白名单（xhr/fetch/document）响应结束点 → 快照通道挂 after-response
      // 「待观察」候选（页面稳定后经 no-change 前置门才建快照；document 型覆盖「表单提交整页刷新」）。
      onResponseFinished: (info) => {
        if (snapshotCapture) snapshotCapture.afterResponse(info.page, info.resourceType);
      },
    },
  );
  // 下载通道（票 10）：单 kind + state 生命周期；默认校验和+嗅探、≤5MB 文本白名单落盘、≥50MB 采样兜底。
  // ⚠️ 精确理由（勿泛化）：download.record 行**确实带 blob 引用**（附件采样），
  //   但**下载通道在任何 emit 结果下都不会删除已写出的 blob**（无「行未落盘即清理」的逻辑），
  //   因此 `null`（未落盘/缓冲待定）无需区分 buffered/dropped ⇒ 无断链风险面。
  //   ⚠️ 反之，`net.body` 行**也带 blob 引用**（`network.ts` 的 `ref`），却同样走 `number | null`；
  //   它目前安全**只因net 通道也不删 blob** —— 这是约定而非类型约束。
  //   若将来给 net / download 通道加「行未落盘即删 blob」的逻辑，**必须**同时切到 `emitRowWithOutcome`。
  downloadCapture = new DownloadCapture(
    { emit: (input) => emitRowWithSeq(input), writeBlob: (content, opts) => writer.writeBlob(content, opts) },
    {
      limits: resolveDownloadLimits(),
      net: {
        findRequestByUrl: (url) => (netCapture ? netCapture.findRequestByUrl(url) : null),
        noteExpectedDownload: (url) => netCapture?.noteExpectedDownload(url),
      },
      onWarn: (m) => log('[警告] ' + m),
      faults: resolveDownloadFaults(),
    },
  );
  // 长图通道（票 07）：fullPage 分块低频补拍（≥16384px 分块）；轻量档关闭（manifest 由降级声明如实标注）。
  if (profileSpec.longShot) {
    longShotCapture = new LongShotCapture({
      rawDir,
      limits: resolveLongShotLimits(),
      onDegrade: (code, reason, action) => {
        degrade.add(code, reason, { atSeq: writer.count, action });
        log('[降级] ' + code + '：' + reason);
      },
      onWarn: (m) => log('[警告] ' + m),
    });
  }
  // 视频通道（票 07）：`page.screencast`（WebM/VP8）1280×720 q80，`stop()` 分段落盘；
  // 单段 300MB 轮转 / 会话 2GiB 软上限（提醒不强制停）/ 编码器失败如实记码。轻量档关闭。
  if (profileSpec.video) {
    videoCapture = new VideoCapture(
      { emit: (input) => emitRowWithSeq(input) },
      {
        rawDir,
        limits: resolveVideoLimits(),
        // 编码器失败注入点（生产默认关闭）：驱动 `video.encoder-fail` 分支。
        forceEncoderFail: resolveVideoFaults().encoderFail,
        // `opts.once===false` 供「逐次登记」的码使用（`video.seg-full` 每次轮转各登记一条，
        // 使 degrade[] 条数与 manifest.capture.video.segFull 计数一致；其余码沿用默认去重）。
        onDegrade: (code, reason, action, opts) => {
          degrade.add(code, reason, { atSeq: writer.count, action, once: opts?.once });
          log('[降级] ' + code + '：' + reason);
        },
        onRecover: (code, atMs) => degrade.recover(code, atMs),
        onWarn: (m) => log('[警告] ' + m),
        onLog: (m) => log(m),
      },
    );
  }
  // 快照通道（票 05）：稳定判据 / 去重 / 限流 / important 旁路 / 视口截图 / snap.mark 落行。
  // 「网络在途」直接取网络通道的在途计数（同一条时间线上的同一批请求，不另起监听）。
  let snapshotCapture: SnapshotCapture | null = null;
  snapshotCapture = new SnapshotCapture(
    { emit: (input) => emitRowWithOutcome(input) },
    {
      params: resolvedParams.params.snapshot,
      rawDir,
      runId: path.basename(runDir),
      // 票 20 P-1 修复（首行门）：启动窗口内（meta.session 尚未落盘）snap.mark 行会被首行门缓冲。
      // 先有界等待首行门（cap 20s，生产值不变）再发出；**cap 超时也不假定行被丢弃** ——
      // 改由 sink 返回的三态决定处置（`buffered` 保留 blob 且不记 fail，见 SnapshotSink 注释）。
      awaitSessionRow: () => boot.whenSessionRowWritten(),
      // 长图（票 07 additive 接缝）：低频 + 长页面才拍；表内落 snap.mark.longShot。
      longShot: longShotCapture ?? undefined,
      inflight: () => (netCapture ? netCapture.inflightRequests : 0),
      onDegrade: (code, reason, action) => {
        degrade.add(code, reason, { atSeq: writer.count, action });
        log('[降级] ' + code + '：' + reason);
      },
      onWarn: (m) => log('[警告] ' + m),
      isFinalizing: () => finalizing,
      // 17 定案：快照/截图只拍活动页（后台页不拍不录，如实计数不静默）。
      isActivePage: (page) => activePage == null || page === activePage,
      // 与 assets 清单共享页面身份（票 #65）。
      pageRefFor,
      // 结构序列化（票 06）：护栏冻结默认值不变，仅暴露内部构造注入点（env `AC_STRUCT_LIMITS_JSON`）。
      structParams: resolveStructLimits(),
      alsoDom: opts.alsoDom,
      alsoDomBundle: opts.alsoDomBundle,
      // ADR-0002 写盘前阻断：结构产物的 URL 型字段与时间线行走**同一**统一引擎（票 11 起；
      // 票 10 的窄规则已由统一引擎吸收），节点文本另经值形态阻断（suppressStructText 接缝）。
      // 票 #66：统一出口 = 引擎的 `captureUrl`（壳层 `hwUserToken` → `<redacted>` + 其余键 → 指纹）。
      sanitizeArtifactUrl: (u) => suppressEngine.captureUrl(u),
      sanitizeStructText: (t) => suppressEngine.suppressJsonText(t), // 结构 JSON 必须走 JSON 感知层（防 key=value 正则吞引号破坏 JSON）
      onLog: (m) => log(m),
      // 票 09 additive 接缝：kept 快照落行后「随快照采」浏览器状态（storage.snapshot / storage.cookies）。
      onSnapshotKept: (ctx) => storageCapture?.collectForSnapshot(ctx),
    },
  );
  /** 活动页（17 定案）：初始 = 首个受控页面；此后每次页内操作把记录所属页置为活动页。 */
  let activePage: Page | null = null;
  // 传输层（票 03）：binding 优先 + 本地 fetch collector 回退；两路到达数供 manifest/实证。
  let collector: CollectorHandle | null = null;
  let bindingArrivals = 0;
  // 主通道可用性（B2）：ok = binding 装好；unavailable = 安装失败已降级为 fetch 回退；not-attempted = 启动期被结束信号抢先未接线。
  let bindingStatus: 'ok' | 'unavailable' | 'not-attempted' = 'not-attempted';
  // 无有效 ts 而被丢弃的记录数（B3：与首行门 droppedAfterSealCount 同范式——计数 + 告警 + 落 manifest，不静默丢）。
  let droppedNoTimestamp = 0;

  /** 启动期被结束信号抢先时，meta.seal 上携带的降级标注（不伪装成正常收尾）。 */
  const SEAL_BOOT_PREEMPTED = {
    degraded: true,
    note:
      '启动窗口内收到结束信号：meta.session 于首步时钟校准快照生成前落盘（clock=null），' +
      '本 run 为启动期截断产物，未捕获完整操作过程。',
  };

  // manifest（启动即创建；不含任何宿主绝对路径）
  createManifest(runDir, {
    startedAt: Date.now(),
    targetUrl: opts.url ? suppressEngine.captureUrl(opts.url) : '',
    mode: opts.mode,
    tool: {
      capture: CAPTURE_TOOL_VERSION,
      playwright: playwrightVersion(),
      node: nodeVersion(),
    },
    // 参数集中化（20 定案，additive）：本 run 实际生效的 11 参数 + 逐参数 source + schemaVersion。
    params: manifestParamsView(resolvedParams),
    capture: {
      status: 'running',
      mode: opts.mode,
      stopMode: opts.demoStop,
      ready: true,
      // 启动档位（票 07 / 18 定案④）：标准档 / 轻量档。
      profile: profileSpec.profile,
    },
  });

  function log(...a: unknown[]): void {
    console.log('[采集]', ...a);
  }

  // ---------------------------------------------------- finalize（三入口同路）
  async function requestFinalize(reason: string): Promise<void> {
    if (finalizing) return;
    finalizing = true;
    log('收到结束信号：' + reason + '，正在收尾…');

    // 门（schema F2 / D2 修复）：**seal 之前必须保证 meta.session 已落盘**。
    // 若结束信号在启动窗口内抢先（正常流程还没走到首行），此处补落首行并如实标记为「启动期截断」；
    // 若 writer 已被抢先封口，ensureSessionRow 会告警并把丢弃行计数——绝不静默。
    // 刻意放在 ctx.close() 之前：即便关窗过程中主流程被中断退出，首行也已先于 seal 落盘。
    const gate = boot.ensureSessionRow(buildSessionRow(), { fromFinalize: true });
    if (!gate.written) log('[警告] meta.session 未能落盘：首行契约被打破（本 run 为异常档）。');
    if (boot.droppedAfterSealCount > 0) log('[警告] 收尾时已丢弃 ' + boot.droppedAfterSealCount + ' 行（写入被 seal 抢先）。');

    // 下载通道收尾（票 10）：**在 ctx.close() 之前**定格——未完成的下载如实落 `interrupted`。
    // 顺序有讲究：关闭上下文会把进行中的下载报成 `canceled`，从而掩盖「会话结束仍未完成」这一事实；
    // 先于 ctx.close() 结算才能如实区分 interrupted 与浏览器侧 canceled。
    if (downloadCapture) downloadCapture.flush();
    // 视频通道收尾（票 07）：**必须在 ctx.close() 之前**——screencast 依附于 page，
    // 上下文关闭后 `stop()` 无法再分段落盘。此处收掉当前段（`.webm` 落盘 + `video.seg` 注册行）。
    // 内部对每次 screencast start/stop 都做**有界等待**（Playwright 侧走 `kNoTimeout`）：超时即如实记
    // `video.encoder-fail` 并继续，保证「seal 必须落盘」不被某个通道的收尾无限期阻塞（见 video.ts）。
    if (videoCapture) await videoCapture.flush();
    if (longShotCapture) longShotCapture.flush();
    // console 通道收尾（票 09）：停止接收并等待已入队条目处理完（不丢尾部日志）；storage 通道同理。
    if (consoleCapture) await consoleCapture.flush();
    if (storageCapture) storageCapture.flush();

    // 资源元数据（票 #65 / ADR-0008 §3.1）：**必须在 ctx.close() 之前**取数（页面仍存活）。
    // 写盘顺序按契约：assets.json → manifest.capture.assets → seal。失败只登记降级，不阻塞收尾。
    if (ctx) {
      try {
        const built = await buildAssetsDoc(ctx.pages(), {
          runId: path.basename(runDir),
          sanitizeUrl: (u) => suppressEngine.captureUrl(u),
          pageRefFor,
          limits: resolveAssetLimits(),
          onWarn: (m) => log('[警告] ' + m),
        });
        assetsSummary = writeAssetsDoc(rawDir, built);
        updateManifest(runDir, { capture: { assets: assetsSummary } });
        log('[资源] assets.json entries=' + assetsSummary.entries + ' bytes=' + assetsSummary.bytes +
          ' truncated=' + assetsSummary.truncated);
      } catch (e) {
        const msg = String((e as Error)?.message ?? e).slice(0, 200);
        assetsSummary = {
          enabled: true,
          path: 'raw/meta/assets.json',
          pages: 0,
          frames: 0,
          entries: 0,
          bytes: 0,
          truncated: false,
          byResourceType: {},
          redactions: { urlQueryValues: 0 },
          degradations: [{ code: 'ASSETS_CAPTURE_FAILED', reason: msg }],
          error: msg,
        };
        updateManifest(runDir, { capture: { assets: assetsSummary } });
        log('[警告] 资源元数据采集失败（不阻塞收尾）：' + msg);
      }
    }

    try {
      if (ctx) {
        try { await ctx.close(); } catch { /* 关闭失败不阻塞 */ }
      }
    } catch { /* ignore */ }

    // 网络通道收尾（票 04）：停止接收新事件，并为「只到 response、未到 requestfinished」的请求
    // （下载请求 / SSE 这类永不结束的流）补落 net.response —— 保证白名单内每次交互都有 request+response。
    if (netCapture) netCapture.flush();
    // 快照通道收尾（票 05）：中止仍在等待稳定窗口的候选并落 `raw/meta/snapshots.json` 决策留痕。
    // 刻意在 seal 之前：保证决策留痕在收尾前定格，且 seal 之后不再有快照写入。
    if (snapshotCapture) snapshotCapture.flush();

    // 传输层收尾：先关 ctx（页内 keepalive 请求已结算），再关回退 collector，最后封口——
    // 保证「两路到达数」在 seal 之前定格，且 seal 之后不再有任何传输回调写行。
    const transport = {
      binding: bindingArrivals,
      fallback: collector ? collector.received() : 0,
      // B2：主通道安装结果（ok=装好；unavailable=binding 安装失败已降级为 fetch 回退；not-attempted=启动期被结束信号抢先未接线）。
      bindingStatus,
    };
    if (collector) { collector.close(); collector = null; }

    // 写 meta.seal 末行（含 reason 与 count）。writer.seal 之后任何写入都被丢弃（保证末行契约）。
    // 返回值可为 null（已封口）——不忽略，异常路径记日志。
    const sealRow = writer.seal(reason, gate.preempted ? SEAL_BOOT_PREEMPTED : undefined);
    if (!sealRow) log('[警告] writer 已封口：本次 seal 未写入（幂等保护）。');
    removeLock(runDir); // 正常收尾删除活动锁；崩溃残留的死锁由启动时扫描补封口识别
    const networkSummary = netCapture ? netCapture.summary() : null;
    const snapshotSummary = snapshotCapture ? snapshotCapture.summary() : null;
    const downloadSummary = downloadCapture ? downloadCapture.summary() : null;
    const consoleSummary = consoleCapture ? consoleCapture.summary() : null;
    const storageSummary = storageCapture ? storageCapture.summary() : null;
    // 视频通道（票 07）：档位关闭时也如实出一份 summary（enabled:false + 冻结档位/配额），
    // 让读档方看到「本 run 按哪个档位、用什么档位参数」，而不是一片空白。
    const videoSummary: Record<string, unknown> = videoCapture
      ? (videoCapture.summary() as unknown as Record<string, unknown>)
      : { enabled: false, preset: { ...VIDEO_PRESET }, limits: { ...DEFAULT_VIDEO_LIMITS } };
    const longShotSummary: Record<string, unknown> = longShotCapture
      ? (longShotCapture.summary() as unknown as Record<string, unknown>)
      : { enabled: false, limits: { ...DEFAULT_LONG_SHOT_LIMITS, ...resolveLongShotLimits() } };
    const videoSegments = Number(videoSummary.segments ?? 0);
    const longShotShots = Number(snapshotSummary?.longShots ?? 0);
    // 判据⑪（堵 Ticket 22 审查 S-3 的 N/A 逃逸口）：可选通道**必须**在 manifest 留降级声明——
    // 启用且产出证据 / 启用但无证据 / 按档位关闭，三态都显式可断言，核验方不得写 N/A。
    const degradeDeclarations = [
      {
        channel: 'video',
        enabled: profileSpec.video,
        status: !profileSpec.video
          ? 'disabled-by-profile'
          : videoSegments > 0
            ? 'enabled-with-evidence'
            : 'enabled-no-evidence',
        reason: profileSpec.video
          ? '启动档位=' + profileSpec.profile + '：视频通道按 03 定案录制（page.screencast，1280×720 q80，stop() 分段落盘）'
          : '启动档位=' + profileSpec.profile + '：视频通道关闭（spec §2.12 轻量档口径），本 run 无视频证据',
        evidence: {
          dir: 'raw/blobs/video/',
          segments: videoSegments,
          segmentsBytes: Number(videoSummary.segmentsBytes ?? 0),
          quotaHit: videoSummary.quotaHit === true,
          encoderBroken: videoSummary.encoderBroken === true,
        },
        action: profileSpec.video ? 'record-and-continue' : 'manual-decision',
      },
      {
        channel: 'longShot',
        enabled: profileSpec.longShot,
        status: !profileSpec.longShot
          ? 'disabled-by-profile'
          : longShotShots > 0
            ? 'enabled-with-evidence'
            : 'enabled-no-evidence',
        reason: profileSpec.longShot
          ? '启动档位=' + profileSpec.profile + '：长图（fullPage）分块低频补拍开启（可滚动页面即补拍，≥16384px 才分块，单张 10MB 提醒）'
          : '启动档位=' + profileSpec.profile + '：长图（fullPage）补拍关闭（spec §2.12 轻量档口径）',
        evidence: {
          dir: 'raw/blobs/shot/',
          shots: longShotShots,
          chunks: Number(snapshotSummary?.longShotChunks ?? 0),
          oversize: Number(snapshotSummary?.longShotOversize ?? 0),
        },
        action: profileSpec.longShot ? 'record-and-continue' : 'manual-decision',
      },
    ];
    updateManifest(runDir, {
      // 降级登记（18 定案：namespace capture.degrade，冻结 14 码，每条 {code, atSeq?, reason, action}）
      degrade: degrade.list(),
      capture: {
        // 启动档位 + 可选通道降级声明（票 07；判据⑪：档位关闭的通道必须显式声明，不得 N/A 逃逸）。
        profile: profileSpec.profile,
        degradeDeclarations,
        // 视频通道真实统计（票 07：只出事实——分段数/字节/轮转/配额/编码器失败/连续性读数）
        video: videoSummary,
        // 长图通道真实统计（票 07：只出事实——补拍次数/分块数/字节/超阈值分块数）
        longShot: longShotSummary,
        // 资源元数据清单（票 #65 / ADR-0008 §3.1；只出事实）
        assets: assetsSummary ?? {
          enabled: true,
          path: 'raw/meta/assets.json',
          pages: 0,
          frames: 0,
          entries: 0,
          bytes: 0,
          truncated: false,
          byResourceType: {},
          redactions: { urlQueryValues: 0 },
          degradations: [{ code: 'ASSETS_NOT_CAPTURED', reason: '收尾时 context 不可用，未采集资源元数据' }],
        },
        // DOM 骨架（票 #65 / ADR-0008 §3.2；只出事实）
        domBundle: snapshotSummary
          ? {
              enabled: snapshotSummary.domBundleEnabled,
              snapshots: snapshotSummary.domBundleSnapshots,
              frames: snapshotSummary.domBundleFrames,
              bytes: snapshotSummary.domBundleBytes,
              truncated: snapshotSummary.domBundleTruncated,
              dir: 'raw/blobs/dom-skeleton/',
            }
          : { enabled: opts.alsoDomBundle, snapshots: 0, frames: 0, bytes: 0, truncated: false, dir: 'raw/blobs/dom-skeleton/' },
        status: 'sealed',
        sealReason: reason,
        events: writer.count,
        sealedAt: Date.now(),
        // 启动期截断的事实也落到 manifest（与 meta.seal 的标注一致，不矛盾）
        bootPreempted: gate.preempted || undefined,
        droppedAfterSeal: boot.droppedAfterSealCount,
        // B3：无有效 ts 被丢弃的行数（与 droppedAfterSeal 同范式——计数 + 告警 + 落 manifest，不静默丢）。
        droppedNoTimestamp,
        // 传输层两路到达数（票 03）：binding = CDP Runtime.addBinding 主通道，fallback = fetch collector。
        transport,
        // 网络通道真实统计（票 04：只出事实，不下结论；含降级/未配对/未 finish 计数）
        network: networkSummary,
        // 快照通道真实统计（票 05：只出事实——kept/skip 分类、被去重与被限流计数、截图体积）
        snapshot: snapshotSummary,
        // 下载通道真实统计（票 10：只出事实——生命周期计数、来源分类、保存策略落点、可疑下载、固有限制声明）
        download: downloadSummary,
        // console 通道真实统计（票 09：分级计数 / 采样丢弃 / 配额触顶 / 工具噪声 / pageerror）
        console: consoleSummary,
        // storage 通道真实统计（票 09：逐键条目 / 秘密键 / Cookie / HttpOnly / 双来源合并 / CDP 失败）
        storage: storageSummary,
        // capture-time 高危秘密阻断（票 11，additive 只出事实）：统一引擎命中计数 + 本次实际生效
        // 规则指纹与覆盖状态。run 规则快照的**权威落点** = analysis/redaction/rules.json（10 定案，
        // 票 15 organize 期产出）——此处不发明新档案文件位置，只以 manifest 登记 capture 侧事实。
        suppression: {
          ...suppressEngine.summary(),
          overrideFile: suppressOverrides.file,
          overrideFileLoaded: suppressOverrides.loaded,
          passwordPlaceholder: PASSWORD_PLACEHOLDER,
          bodyScanCapBytes: BODY_SCAN_CAP_BYTES,
        },
        channels: {
          action: true,
          // 票 04 启用网络通道（白名单 xhr/fetch/document/eventsource）
          network: true,
          // 票 05 启用快照通道（四触发 + 稳定判据 + 结构指纹去重限流 + 视口截图）
          snapshot: true,
          // 票 10 启用下载通道（download.record：生命周期 + 四类来源 + 保存策略）
          download: true,
          // 票 06 启用结构序列化通道（struct-v0.1 语义树 + legend 释义；--also-dom 仅对比开关）
          struct: true,
          // 票 07 视频通道（page.screencast 分段落盘）：由启动档位决定（标准档开 / 轻量档关）。
          video: profileSpec.video,
          // 票 07 长图通道（fullPage 分块低频补拍）：由启动档位决定（标准档开 / 轻量档关）。
          longShot: profileSpec.longShot,
          // 票 09 启用 console / storage 通道（单通道 console + 随快照采 storage + CDP Cookie）
          console: true,
          storage: true,
          // 票 #65：资源元数据（A 类 raw）+ DOM 骨架（B 类，默认关；由 --also-dom-bundle 开启）。
          assets: true,
          domBundle: opts.alsoDomBundle,
        },
      },
    });
    log('共捕获 ' + writer.count + ' 条事件 → ' + writer.timelineFile +
      '（传输层：binding=' + transport.binding + ' / fallback=' + transport.fallback + '）');
    log('[档位] ' + profileSpec.profile + '：视频=' + profileSpec.video + ' / 长图=' + profileSpec.longShot +
      ' / body 会话配额=' + profileSpec.bodySessionQuotaBytes + ' 字节');
    if (networkSummary) log('[网络] ' + JSON.stringify(networkSummary));
    if (downloadSummary) log('[下载] ' + JSON.stringify(downloadSummary));
    finalized = true;
    if (resolveDone) resolveDone();
  }

  // ---------------------------------------------------- 桥：页内事件 → 时间线
  /**
   * 统一出口（启动窗口缓冲 + seal 之后不静默丢行）：实现集中在 `timeline/session-boot.ts`。
   * 硬约束（schema F2 冻结）：时间线**首行必须是 meta.session**；meta.session 要内嵌首步时钟校准快照
   * （§3），只能等主页面导航完成，故启动窗口内的 page-open/nav 先缓冲、待首行落盘后按到达顺序补写
   * （seq 在补写时才分配，首行恒为 meta.session 且首行 seq=1）。缓冲只在启动窗口内生效，不引入持久队列。
   */
  function emitRow(input: TimelineRowInput): void {
    boot.emitRow(input);
  }

  /**
   * 提交一行并返回**三态提交结果**（票 20 P-1 / RC-KL-1 修复）。
   *
   * 旧形状是 `number | null`（seq 或 null），它把「已入 SessionBoot 缓冲、后续保证补写」与
   * 「被丢弃、永不写」压成同一个 `null` —— 快照通道因此在 20s cap 超时路径上误删仍将被引用的blob，
   * 随后缓冲补写形成**断链引用**（探针 `.scratch/t20-review-4/probe-p1-timeout.cjs` 实证）。
   *
   * 现在把判定交回**拥有 writer 状态知识的层**（`boot.submitRow`）：本函数只做 seq 捕获与转译，
   * **不自行推断 buffer 状态**（避免第二套判定逻辑 = 新的规则分叉）。
   * seq 仍只来自 `onRowWritten` 回调（唯一真值来源，冻结方言不动）。
   */
  function emitRowWithOutcome(input: TimelineRowInput): RowSubmitResult {
    let seq: number | null = null;
    seqCapture = (row) => { seq = row.seq; };
    let result: RowSubmitResult;
    try {
      result = boot.submitRow(input);
    } finally {
      seqCapture = null;
    }
    // `written` 必须带真实 seq（以回调捕获的 seq 为准，不凭空赋值）。
    if (result.state === 'written') return { state: 'written', seq: seq ?? result.seq };
    return result;
  }

  /**
   * 提交一行并返回已分配的 seq（未落盘 / 启动窗口内缓冲尚未定序时返回 null）。
   *
   * ⚠️ **保留给既有 consumer（网络/ 下载/ console / storage 等）**：它们的行不带 blob 引用，
   * `null` 的处置（记账/ 不建引用）与三态无冲突。**返回 null 不代表失败** ——
   * 快照通道请用 {@link emitRowWithOutcome}，它能区分 buffered 与 dropped。
   */
  function emitRowWithSeq(input: TimelineRowInput): number | null {
    let seq: number | null = null;
    seqCapture = (row) => { seq = row.seq; };
    try {
      boot.emitRow(input);
    } finally {
      seqCapture = null;
    }
    return seq;
  }

  /** 主页面时钟校准快照（供 meta.session 内嵌精简快照）；启动期被结束信号抢占时保持 null。 */
  let mainClockSnapshot: Record<string, unknown> | null = null;

  /** 构建 meta.session 首行（时钟快照可为 null——启动窗口内被结束信号抢先时尚未校准，已由 seal 如实标注）。 */
  function buildSessionRow(): TimelineRowInput {
    return {
      kind: 'meta.session',
      ts: Date.now(),
      page: { url: opts.url || 'about:blank' },
      runId: path.basename(runDir),
      targetUrl: opts.url || '',
      startedAt: Date.now(),
      clock: mainClockSnapshot,
      tool: {
        capture: CAPTURE_TOOL_VERSION,
        playwright: playwrightVersion(),
        node: nodeVersion(),
      },
      mode: opts.mode,
    };
  }

  /** 由页内 meta.clock 样本构建 ClockSample 并写 raw/meta/clock.json（不算时间线行）。 */
  function registerClockSample(rec: Record<string, unknown>): void {
    const timeOrigin = Number(rec.timeOrigin);
    const perfNow = Number(rec.perfNow);
    if (!Number.isFinite(timeOrigin) || !Number.isFinite(perfNow)) return;
    const nodeNow = Date.now();
    // 票 #66：`pageId` 取的是**页面 URL**（iframe 的 URL 可能自带 `hwUserToken` 等凭据）——
    // clock.json 由 writer 直写、不经行级接缝，故此处必须显式走同一 URL 清洗出口。
    const rawPageUrl = String((rec.page as Record<string, unknown> | undefined)?.url ?? 'unknown');
    const sample: ClockSample = {
      pageId: rawPageUrl === 'unknown' ? rawPageUrl : suppressEngine.captureUrl(rawPageUrl),
      timeOrigin,
      syncedAt: nodeNow,
      nodeNow,
      perfNow,
      offsetSamples: [nodeNow - (timeOrigin + perfNow)],
    };
    writer.addClockSample(sample);
  }

  /**
   * 页内记录 → 时间线行（唯一入口）。
   * 类型化构造而非 `as never` 逃逸：信封必填字段（kind/ts/page）在此显式归一，
   * 其余该 kind 的内容字段（含 tPerf/frameDepth 等）原样透传（TimelineRowInput 带索引签名）。
   */
  function handleRecord(rec: Record<string, unknown>): void {
    if (finalizing) return;
    if (!rec || typeof rec.kind !== 'string' || !rec.kind) return;
    if (rec.kind === 'meta.clock') {
      registerClockSample(rec); // 页内早期捕获的 timeOrigin 校准样本（校准记录，不是时间线行）
      return;
    }
    if (rec.kind === 'meta.stop') {
      void requestFinalize('float-stop');
      return;
    }
    // ---- 票 05：快照相关记录（都不是「时间线行本体」，交给快照调度器）----
    if (rec.kind === 'snap.suggest') {
      // 页内状态变化信号（dom-change / 语义开合）→ Node 侧候选 + 稳定判据（不落行）
      snapshotCapture?.handleSuggest(rec);
      return;
    }
    if (rec.kind === 'snap.mark') {
      // 手动保存（05 定案：`why:'manual-save'` 必截图、不去重不限流）；其余 why 不由页内产生。
      if (rec.why === 'manual-save') snapshotCapture?.handleManualSave(rec);
      return;
    }
    const ts = Number(rec.ts);
    if (!Number.isFinite(ts)) {
      // 不静默丢行（B3，与首行门 droppedAfterSealCount 同范式）：计数 + 告警 + 落 manifest。
      droppedNoTimestamp++;
      log('[警告] 丢弃无有效 ts 的记录（累计 ' + droppedNoTimestamp + ' 条）：kind=' + rec.kind);
      return;
    }
    const page = (rec.page && typeof rec.page === 'object' ? rec.page : { url: '' }) as TimelinePage;
    const row: TimelineRowInput = { ...rec, kind: rec.kind, ts, page };
    emitRow(row);

    // ---- 票 05：由已落线操作行派生的快照触发 ----
    // 活动页（17 定案）：页内操作所属页即活动页——快照/截图只拍活动页。
    const url = String(page.url || '');
    if (rec.kind.startsWith('action.')) {
      const p = snapshotCapture?.resolvePage(url) ?? null;
      if (p) {
        activePage = p;
        // 视频只拍活动页（17 定案）：活动页切换时轮转（先收旧页当前段，再在新页开新段）。
        videoCapture?.setActivePage(p);
      }
    }
    if (rec.kind === 'action.submit') {
      snapshotCapture?.submitBefore({ page });
    } else if (rec.kind === 'action.route') {
      snapshotCapture?.handleRoute({ page });
    } else if (rec.kind === 'action.change') {
      const tag = String((rec.target as Record<string, unknown> | undefined)?.tag ?? '').toLowerCase();
      if (tag === 'select') {
        const p = snapshotCapture?.resolvePage(url) ?? null;
        if (p) snapshotCapture?.dropdownChanged(p);
      }
    }
  }

  // ---------------------------------------------------- 结束入口：stdin 回车 / 信号（三入口同路）
  // 刻意在**浏览器启动之前**注册：启动窗口（context 建立 → 首步 goto 完成）内用户按回车 / Ctrl+C /
  // 发信号也应能立刻收尾（与关窗 context-close、悬浮 float-stop 同一条 requestFinalize 门禁）。
  // 这条同路性正是 D2 的验证前提——drill 无 GUI 句柄，用 stdin 回车在启动窗口内触发同一门禁。
  const readline = require('readline');
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', () => { if (!finalizing) void requestFinalize('stdin-enter'); });
  process.stdin.on('data', (b: Buffer) => { if (b[0] === 3 && !finalizing) void requestFinalize('Ctrl+C'); });
  process.on('SIGINT', () => { if (!finalizing) void requestFinalize('SIGINT'); });
  process.on('SIGTERM', () => { if (!finalizing) void requestFinalize('SIGTERM'); });

  // ---------------------------------------------------- 传输层 + 浏览器
  // 传输层（spec §2.1）：先起本地 fetch collector（回退通道），再建 context 并挂 CDP binding（主通道）。
  // 注入脚本据此拿到回退端点；两条路径的记录都汇入同一个 handleRecord。
  // 不设 executablePath 兜底：一律使用 Playwright **受管浏览器**（版本对齐由 Playwright 保证；
  // 曾用于离线兜底的 env 覆盖已删除——它会让测试可能在非受管浏览器上「假通过」）。
  try {
    collector = await startCollector((rec) => {
      try {
        handleRecord(rec as Record<string, unknown>);
      } catch { /* 单条损坏不影响整体 */ }
    });
    log('fetch collector 回退通道已就绪（回退端点端口 ' + new URL(collector.url).port + '）');
  } catch (e) {
    collector = null; // 回退通道不可用不影响主通道（binding），如实记录不静默
    log('[警告] fetch collector 启动失败（回退通道不可用，仅走 CDP binding）：' + ((e as Error)?.message ?? e));
  }
  // console 通道（票 09）：**只开** `page.on('console')` + `page.on('pageerror')` 单通道
  // （不开 CDP Runtime/Log，避免体积翻倍）；error/warn 全留、log/info/debug 走采样通道并受会话总量配额约束。
  consoleCapture = new ConsoleCapture(
    { emit: (input) => boot.emitRow(input) },
    {
      limits: resolveConsoleLimits(),
      // 票 11：console 值形态抑制走统一引擎实例（命中计数入 manifest.capture.suppression）
      engine: suppressEngine,
      onDegrade: (code, reason, action) => {
        degrade.add(code, reason, { atSeq: writer.count, action });
        log('[降级] ' + code + '：' + reason);
      },
      onWarn: (m) => log('[警告] ' + m),
      // 采集器自身端点（fetch 回退 collector）来源的 console 归 `origin:'collector'`（checklist ⑨）。
      collectorOrigin: collector ? new URL(collector.url).origin : '',
    },
  );
  // storage 通道（票 09）：`storage.snapshot` 随快照采；`storage.cookies` 走 CDP `Network.getCookies`
  // （HttpOnly 唯一通道，属 **Cookie 通道** 而非 console 通道）；与网络层 Set-Cookie 观测双来源合并去重。
  storageCapture = new StorageCapture(
    { emit: (input) => boot.emitRow(input) },
    {
      networkCookieSource: () => (netCapture ? netCapture.cookieObservations() : []),
      // 票 11：storage 秘密键判定走统一引擎实例（KR10 语义不变；命中计数入 manifest）
      engine: suppressEngine,
      onWarn: (m) => log('[警告] ' + m),
    },
  );
  const launchOpts: Parameters<typeof chromium.launchPersistentContext>[1] = {
    headless: false, // 工单01：headful（受控浏览器）
    viewport: null,
    // Shared Edge warns about disabling AutomationControlled; capture only observes
    // human input and does not need to conceal browser automation in this profile.
    args: opts.edgeSharedProfile
      ? ['--start-maximized']
      : ['--start-maximized', '--disable-blink-features=AutomationControlled'],
    acceptDownloads: true,
    // Playwright otherwise adds `--no-sandbox`; Edge reports it as unsupported.
    // Enable the browser sandbox only for the opt-in shared Edge profile.
    chromiumSandbox: opts.edgeSharedProfile ? true : undefined,
    // Playwright disables browser extensions by default. Keep that default for normal
    // capture runs; the opt-in persistent Edge profile must allow the official CUA
    // extension to be installed and connect to this browser instance.
    ignoreDefaultArgs: opts.edgeSharedProfile ? ['--disable-extensions'] : undefined,
    ...(opts.edgeSharedProfile ? { channel: 'msedge' } : {}),
  };
  if (opts.edgeSharedProfile) {
    log('使用隔离且持久化的 Microsoft Edge profile：' + profileDir + '（须在此 profile 安装官方 Computer Use 扩展）');
  }
  const context = await chromium.launchPersistentContext(profileDir, launchOpts);
  ctx = context;

  // 启动窗口内可能已被结束信号抢先（结束入口在浏览器启动前已注册）——此时不再接线/导航，
  // 直接关掉刚起来的浏览器，避免残留进程；meta.session 已由首行门补落并如实标注。
  if (!finalizing) {
    // 传输层主通道（spec §2.1）：CDP Runtime.addBinding（bridge）优先，由 installBindingChannel 安装。
    // B2：exposeBinding 失败**不抛错**——降级为 fetch 回退，bindingStatus='unavailable'，如实登记；
    //     否则子进程会 exit 1，fetch 回退在生产集成层根本无从生效。两者共用 handleRecord，语义层不感知传输差异。
    const bindingResult = await installBindingChannel(
      context as unknown as BindingHost,
      (records: unknown[]) => {
        try {
          for (const r of records as Record<string, unknown>[]) {
            bindingArrivals++;
            handleRecord(r);
          }
        } catch { /* 单条损坏不影响整体 */ }
      },
    );
    bindingStatus = bindingResult.ok ? 'ok' : 'unavailable';
    if (!bindingResult.ok) {
      log('[警告] CDP binding 主通道安装失败，降级为 fetch 回退：' + (bindingResult.error ?? '未知错误'));
    }
    await context.addInitScript(buildInjectScript({ collectorUrl: collector ? collector.url : '' }));
    // 页内快照触发 glue（票 05）：MutationObserver 聚合 + longtask 观测 + 静默状态（__acSnapState）
    // + 通用语义开合启发式（dialog/menu/expand/tab/edit）→ snap.suggest。与操作捕获同一传输层契约。
    await context.addInitScript(buildSnapGlue({ collectorUrl: collector ? collector.url : '' }));

    // ---------------------------------------------------- 页面接线
    function wirePage(page: Page): void {
      const cur = (() => { try { return page.url() || ''; } catch { return ''; } })();
      if (/^(edge|chrome|devtools|chrome-extension|edge-extension|view-source):/i.test(cur)) {
        log('忽略浏览器内置页：' + cur.slice(0, 60));
        return;
      }
      if (!finalizing) {
        emitRow({ kind: 'action.page-open', ts: Date.now(), page: { url: cur || '(new)', title: '' } });
      }
      // 网络采集通道（票 04）：主通道 = Playwright 高层事件，增强 = 每页 CDP 会话（tCDP/WS/SSE）。
      // 只观察不改动浏览器网络行为（不 route / 不重放 / 不改请求）。
      if (netCapture) void netCapture.attach(page);
      // 快照通道（票 05）：路由基准重置（domcontentloaded）+ nav 触发 + 页面关闭清理。
      snapshotCapture?.wire(page);
      // 下载通道（票 10）：page 级 `on('download')`（与 context 级共用去重表；两处都挂，实测均可靠触发）
      downloadCapture?.wirePage(page);
      // console 通道（票 09）：page 级 console / pageerror 单通道接线
      consoleCapture?.wire(page);
      // storage 通道（票 09）：为该 page 准备 CDP Cookie 会话（随快照采时读 LocalStorage/SessionStorage）
      storageCapture?.wire(page);
      // 活动页（17 定案）：首个受控页面即初始活动页；此后由页内操作更新（handleRecord）。
      if (activePage == null) activePage = page;
      page.on('framenavigated', (frame) => {
        if (finalizing) return;
        if (frame !== page.mainFrame()) return;
        const url = frame.url() || '';
        emitRow({ kind: 'action.nav', ts: Date.now(), page: { url, title: '' } });
      });
      page.on('close', () => {
        if (finalizing) return;
        emitRow({ kind: 'action.page-close', ts: Date.now(), page: { url: '(closed)' } });
      });
    }

    context.on('page', (page) => wirePage(page));
    context.pages().forEach(wirePage);
    // 下载通道（票 10）：context 级 `on('download')`（覆盖所有页面，含后续新开的标签）。
    if (downloadCapture) downloadCapture.wireContext(context);
    context.on('close', () => {
      if (finalizing) return; // 已由其它入口收尾：不打印「触发收尾」的误导日志
      log('context 关闭，触发 context-close 收尾');
      void requestFinalize('context-close');
    });
  } else {
    try { await context.close(); } catch { /* 已收尾：关闭失败不阻塞 */ }
  }

  // 末行守门：关最后一个窗才 seal（context.close 已覆盖；中间窗只记 page-close）
  // 若启动窗口内已被结束信号抢占，context 可能已关闭 → 不再取页/导航（首行门随后补落 meta.session）。
  let mainPage: Page | null = null;
  try {
    if (!finalizing) mainPage = context.pages()[0] || (await context.newPage());
  } catch (e) {
    if (!finalizing) throw e;
    log('启动窗口内 context 已关闭：跳过取页与导航。');
  }
  // 视频通道（票 07）：**先于导航开录**——判据③要求覆盖会话主体 ≥90%，早开录才不会让
  // 启动阶段（导航 + 首步时钟校准）落在视频之外。失败只记 `video.encoder-fail`，不阻断采集。
  if (mainPage && !finalizing && videoCapture) {
    await videoCapture.start(mainPage);
  }
  if (mainPage && opts.url) {
    // 网络增强通道（CDP）需先于导航就绪，否则首个文档请求赶在 Network.enable 之前（tCDP 缺失）。
    if (netCapture) await netCapture.attach(mainPage);
    try {
      await mainPage.goto(opts.url, { waitUntil: 'domcontentloaded' });
    } catch (e) {
      if (!finalizing) throw e; // 真实导航失败照常上抛
      log('导航在启动窗口内被结束信号中断：' + ((e as Error)?.message ?? e));
    }
  }

  // ---------------------------------------------------- 首步时钟同步（spec §2.13 / schema §3）
  // 每 page 的 timeOrigin 由 addInitScript 早期捕获（见 inject-script 的 meta.clock 发送）；
  // 此处 Node 侧对主页面首步 evaluate 同步一次，写 raw/meta/clock.json 并内嵌精简快照进 meta.session。
  // 若结束信号已在启动窗口内抢先，则跳过校准（clock 为 null，由 meta.seal 的降级标注如实说明）。
  if (mainPage && !finalizing) {
    try {
      const c = await mainPage.evaluate(() => {
        const g = globalThis as unknown as { performance: { timeOrigin: number; now: () => number }; location: { href: string } };
        return {
          timeOrigin: g.performance.timeOrigin,
          perfNow: g.performance.now(),
          wall: Date.now(),
          url: g.location.href,
        };
      });
      const timeOrigin = Number(c.timeOrigin);
      const perfNow = Number(c.perfNow);
      const wall = Number(c.wall);
      const sample: ClockSample = {
        // 票 #66：pageId 是**页面 URL**——与页内 meta.clock 样本同一处理（走 URL 清洗出口）。
        pageId: suppressEngine.captureUrl(String(c.url)),
        timeOrigin,
        syncedAt: wall,
        nodeNow: wall,
        perfNow,
        offsetSamples: [wall - (timeOrigin + perfNow)],
      };
      writer.addClockSample(sample);
      mainClockSnapshot = {
        timeOrigin,
        syncedAt: wall,
        nodeNow: wall,
        perfNow,
        offsetMs: wall - (timeOrigin + perfNow),
      };
    } catch {
      mainClockSnapshot = null; // 时钟同步失败不阻塞采集；calibration 缺失会在 integrity/organize 如实标注
    }
  }

  // meta.session 首行（schema F2/F3：首行 = meta.session，内嵌精简校准快照）。
  // 门（D2 修复）：首行恒先于 seal 落盘；若结束信号抢先，则由这里补落并如实标记（clock 可能为 null）。
  const bootGate = boot.ensureSessionRow(buildSessionRow(), { fromFinalize: finalizing });
  // 仅在**真正由正常流程**写下首行时打印成功信息；启动期被结束信号抢先时不打印与事实相反的成功日志。
  if (bootGate.written && !boot.preemptedByFinalize) log('meta.session 已写，runId=' + path.basename(runDir));

  // 结束入口（stdin 回车 / 信号）已在浏览器启动前注册——见上文「三入口同路」。

  // ---------------------------------------------------- demo 驱动路径（A9 门禁：mode=demo）
  if (mainPage && !finalizing && opts.mode === 'demo' && opts.demoDriver) {
    const driverPath = path.isAbsolute(opts.demoDriver)
      ? opts.demoDriver
      : path.resolve(repoRoot(), opts.demoDriver);
    const driver = require(driverPath) as (page: Page, d: { url: string; stopMode: string }) => Promise<void>;
    // 只把目标 url 交给驱动：「登录页在 /login」一类的站点形态假设一律留在脚手架（fixture/demo-driver.js），
    // 不进框架代码——通用框架原则（框架不得针对靶场特判）。
    await driver(mainPage, { url: opts.url || '', stopMode: opts.demoStop });
    // 驱动完成后按 --demo-stop 触发结束（三入口同路 requestFinalize）
    if (opts.demoStop === 'close') {
      await context.close(); // 触发 context-close
    } else if (opts.demoStop === 'enter') {
      // 模拟终端回车：直接走 stdin-enter 收尾（与真人回车同路 requestFinalize）
      if (!finalizing) void requestFinalize('stdin-enter');
    } else {
      // float：点真实悬浮控件「结束采集」按钮，真正走 float-stop 入口
      try {
        // 面板默认折叠；**已展开时不要再点 tab**（否则反而收起，stop 按钮不可见）。按页面状态判断，不盲点。
        const panelOpen = await mainPage
          .evaluate(() => {
            const g = globalThis as unknown as {
              document: { querySelector: (s: string) => { style?: { display?: string } } | null };
            };
            const p = g.document.querySelector('#ac-float .ac-panel');
            return !!(p && p.style && p.style.display === 'block');
          })
          .catch(() => false);
        if (!panelOpen) await mainPage.click('#ac-float .ac-tab', { timeout: 2000 }).catch(() => {});
        await mainPage.click('#ac-float [data-act="stop"]', { timeout: 5000 });
      } catch {
        // 兜底：若悬浮控件「结束采集」按钮点击失败（未渲染 / 被移除 / 超时），走**可区分**的
        // float-stop-fallback 收尾，与「真点了悬浮按钮」（meta.stop → float-stop）区分开（B1，A9 门禁薄弱面）。
        if (!finalizing) void requestFinalize('float-stop-fallback');
      }
    }
  }

  // ---------------------------------------------------- 等待收尾
  // done 由 requestFinalize 末尾 resolve；若结束信号已在启动窗口内完成整轮收尾，此处立即返回。
  await done;
  // 给写入/关闭一点缓冲
  await new Promise((r) => setTimeout(r, 200));
  if (!finalized) {
    // 极端兜底：Promise 已 resolve 但 finalize 未跑（不该发生）
    await requestFinalize('timeout');
  }
  log('采集子进程结束。');
  process.exit(0);
}

if (require.main === module) {
  (async () => {
    try {
      const opts = parseCli();
      await run(opts);
    } catch (err) {
      const msg = (err && (err as Error).message) || String(err);
      console.error('[采集] 启动失败：' + msg);
      process.exit(1);
    }
  })();
}
