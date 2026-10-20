/**
 * organize/organize-cli.ts — 整理子进程（工单01 最小版 → 工单12 整理骨架 M1/M2 → 工单13 M3 流程 → 工单14 M4 接口与关联 → 工单15 B 类脱敏 → 工单17 覆盖报告与补漏合并）
 *
 * 职责（工单 checklist）：
 *  - **只读 raw**、写 analysis：产出 B 类唯一入口 `analysis/index.json`
 *    （概览 / 统计 / entries 指针 / 词汇表 / 脱敏声明）；
 *  - **M1 身份分组**（工单09 Answer ①）：跨时间贪心代表制分组（IDENT_TH=0.92 冻结，参数纪律
 *    经 capture/params.ts；非法值回落）+ 三重保护（important 永不 slim / dialogOpen 异态 sim=0 /
 *    身份归属按 `snap.mark` 的 `page.url`、内容滞后件带 staleContent 注记）+ 灰区拒归留痕；
 *    产出 `analysis/snapshots.json`（身份组 + slimmed 瘦身映射，成员只保留 seq 证据，不删 A 类数据）；
 *  - **M2 页面归类**（工单09 Answer ②）：四类判据（dialog 硬信号 / home 双判据分歧并列不硬选 /
 *    module 前进出边 ≥2 / detail 入 1 出 0）+ 前进/回归转移边 + 弹窗 overlay；
 *    产出 `analysis/pages.json`（页面身份清单，每条目带 evidence seq）；
 *  - **M3 流程切片**（工单09 Answer ③ + 工单23 反证扩展，spec §6 V1 必修 2 动作归属修复）：
 *    片段 = page-open ∪ 相邻快照 gap > FLOW_GAP_MS；步 = 身份变化；enterVia/returnTo/submit 标注；
 *    动作按「所在片段 + 所属身份段」归步（60s STEP_ACTION_BACK_MS 只是段头回看上限，不串步）；
 *    提交后身份未变 → resultUnobserved=1，23 反证（主证据 bySubmitSeq 自归因 / 辅证据值变化，
 *    上界=下一 submit、显式排除 submit-before）命中置 0 并附 step.resultEvidence；
 *    产出 `analysis/flows.json`（片段 + 步骤序列，每条带 evidence seq）；
 *  - **M4 接口整理 + 08 双向归因**（工单09 Answer ④ + 工单08 Answer Q1–Q4）：
 *    endpoint 组 = method+host+path 归一（{n}/{uuid}/{hash}，复用 page-classify 的 normalizeUrlPattern）、
 *    参数形状 = query 键名频次（值不展开）、请求/响应计数与状态分布只出事实、WS 帧级计数并列无 payload
 *    语义；正向归因 basis 三档（url-evidence > window > last-of-many）+ Δ≤300ms 候选因果 / >300ms
 *    只标时间邻近 + alts 留痕；反向关联窗口 =（前 kept 快照, 本快照]、四分类
 *    single/multi:N/ws/other、manual-save 与 submit-before 不参与；因果词表只有候选强度分级（无确认级）；
 *    产出 `analysis/endpoints.json` 与 `analysis/correlation.json`（每条带 evidence seq；
 *    §7.5 键黑名单内建自检零命中——命中即整理失败，不静默）；
 *  - **B 类脱敏（工单10/15，export-time）**：规则三件套（内置默认库 config/default-rules.json +
 *    用户覆盖文件 + run 规则快照必落盘 analysis/redaction/rules.json）；对全部 B 类文档做
 *    序列化前统一脱敏 pass（四档动作 drop/placeholder/hash/mask，介质矩阵文本通道自动覆盖；
 *    截图/视频不做自动脱敏 → analysis/redaction/review-checklist.md 人工复核清单 +
 *    index.redaction.mediaCoverage.manualReview）；脱敏日志 analysis/redaction/log.json
 *    三方对应且不含原值；index.json.redaction 真实声明（诚实标注，禁止静默覆盖）；
 *    capture-time（采集期，ADR-0002）与 export-time（整理期）严格分离，两词不得混用；
 *  - 确定性：`generatedAt` 由原始时间线最大时间戳**确定性推导**，冻结键名保留并
 *    并列新增 `rawCompletedAt` 同值（schema CHANGELOG 工单21 追记）——同一份 raw
 *    反复整理产出字节一致（含 redaction/ 三件）；
 *  - 未正常封口的 raw 仍可整理，并在 index.json 如实标注降级（不假装链路完整）。
 *
 * 整理骨架（为后续票留接缝）：管线步骤化——B 类产物统一走「组装 → 脱敏 pass → 落盘」；
 * 票 16（证据包）/ 票 17（coverage.json）接入时对新增 B 类文档调用同一 redactDoc pass 即自动覆盖。
 *
 * 用法：node dist/src/organize/organize-cli.js <runId|runDir> [--out <outRoot>]
 * 单独重跑：npm run organize -- <runId>
 */
import fs from 'fs';
import path from 'path';
import { readManifest, updateManifest } from '../manifest';
import { resolveOutRoot } from '../paths';
import { readTimelineRowsWithBad, listTimelineShards } from '../timeline/writer';
import { loadParams } from '../capture/params';
import { groupIdentities, type SnapRowLike, type LoadedStruct, type M1Result } from './identity-groups';
import { classifyPages, type M2Result } from './page-classify';
import { extractFlows, type M3Result } from './flows';
import { analyzeCorrelation, correlateOptionsFromAttribution, type CorrelationResult } from './correlation';
import { organizeEndpoints, assertNoBannedKeys, scanBannedKeys, type EndpointsResult } from './endpoints';
import {
  loadRedactionRules,
  createRedactionEngine,
  buildRulesSnapshot,
  buildReviewChecklist,
  type ChecklistShot,
  type ChecklistVideo,
} from './redaction';
import { writeEvidencePack, applyEvidenceDoubleWrite, EVIDENCE_SOFT_CAP_BYTES } from './evidence';
import { extractCoverage, type CoverageResult } from './coverage';

export interface OrganizeResult {
  indexFile: string;
  pagesFile: string;
  snapshotsFile: string;
  flowsFile: string;
  endpointsFile: string;
  correlationFile: string;
  coverageFile: string;
  rawCompletedAt: number;
  timelineRows: number;
  badJsonRows: number;
  degraded: boolean;
  /** M1/M2 计数（工单12 additive）。 */
  identTh: number;
  identities: number;
  groups: number;
  slimmed: number;
  /** M3 计数（工单13 additive）。 */
  flows: { segments: number; steps: number; resultUnobserved: number };
  /** M4 计数（工单14 additive）。 */
  endpoints: number;
  wsConnections: number;
  attributedRequests: number;
  /** 票 17 additive：覆盖报告统计（细节见 analysis/coverage.json）。 */
  coverage: CoverageResult['summary'];
  /** 票 15 additive：export-time redaction 统计（细节见 analysis/redaction/ 三件）。 */
  redaction: { processed: number; fingerprint: string; overrideApplied: boolean };
  /** 票 16 additive：证据包统计（细节见 analysis/evidence/index.json）。 */
  evidence: {
    entries: number;
    textFiles: string[];
    visualFiles: number;
    videoSegments: number;
    totalBytes: number;
    softCapBytes: number;
    withinCap: boolean;
    sizeWarning: string | null;
    media: Record<string, { produced: boolean; rows?: number; files?: number }>;
    doubleWrite: Record<string, number>;
    /** 票 #65 additive：DOM 骨架（B 类证据包）统计。 */
    domSkeleton: { enabled: boolean; files: number; frames: number; bytes: number; truncated: boolean };
  };
}

interface ParsedRow {
  kind: string;
  ts: number;
  seq?: number;
  recv?: number;
  page?: { url?: string; title?: string };
  repairedAt?: number;
  repaired?: boolean;
  [key: string]: unknown;
}

const GENERATED_AT_BASIS =
  '从原始时间轴（A 类，内网留存）确定性推导：本字段取「原始记录中出现的全部时间戳的最大值」' +
  '作为本次采集的截止时刻，不是「整理程序运行的时刻」。同一份原始记录整理两次得到字节完全一致的产物，' +
  '可直接用哈希核验「结论没变」。整理程序的真实运行时刻记录在 run 根目录 manifest.json 的 organize 段。';

/** 读 raw 全部分片（只读），返回可解析行（按 seq 升序确定化）与坏行计数。 */
function readTimeline(runDir: string): { rows: ParsedRow[]; badJsonRows: number } {
  const { rows, badJsonRows } = readTimelineRowsWithBad(path.join(runDir, 'raw'));
  const sorted = [...rows].sort((a, b) => seqOf(a) - seqOf(b)); // V8 排序稳定：seq 相同保持文件序
  return { rows: sorted as ParsedRow[], badJsonRows };
}

function seqOf(row: Record<string, unknown>): number {
  return typeof row.seq === 'number' && Number.isFinite(row.seq) ? row.seq : Number.MAX_SAFE_INTEGER;
}

function deriveRawCompletedAt(rows: ParsedRow[]): number {
  let max = 0;
  for (const row of rows) {
    if (row.repairedAt !== undefined) continue; // 接线层补写行不参与推导（工单21 口径）
    for (const t of [row.ts, row.recv]) {
      if (typeof t === 'number' && Number.isFinite(t) && t > max) max = t;
    }
  }
  return max;
}

const ENTRIES_TEMPLATE: Record<string, string> = {
  pages: 'pages.json',
  flows: 'flows.json',
  endpoints: 'endpoints.json',
  correlation: 'correlation.json',
  snapshots: 'snapshots.json',
  coverage: 'coverage.json',
  // 票 16（ADR-0003 第 3 条「六清单 → 七清单」）：证据包落点 + 唯一入口
  evidence: 'evidence/index.json',
  redaction: 'redaction/（工单10 三件：rules.json 规则快照 / log.json 脱敏日志 / review-checklist.md 人工复核清单）',
};

const VOCABULARY: Record<string, string> = {
  seq: '时间线全局单调行号（会话内唯一、append-only 不回收）——全部证据指针的锚点（schema F2/F3）',
  ts: 'epoch 毫秒（统一主时钟）；recv 为 Node 到达时刻，仅监控用，不参与精确对齐（schema F6）',
  page: '行归属页面 {url,title}（多标签各行归属不串页，工单17）',
  'meta.session': '会话首行：runId / targetUrl / startedAt / tool（外部 AI 的第一眼）',
  'meta.seal': '收尾末行：reason（结束入口）与 count（总行数，与文件行数自洽）',
  'meta.integrity': '崩溃恢复留痕行（工单02）：撕裂尾行被强杀截断、坏字节已原样隔离；quarantine 指向相对 raw/ 的隔离文件',
  'action.click/input/change/submit': '用户业务操作（点击/键入/改值/提交）；工单01 最小集只记控件定位与 valueLen，值记录与掩码归工单03/11',
  'action.nav': '跨文档页面导航（Node 侧 framenavigated）',
  'action.route': 'SPA 路由变化（pushState/replaceState/popstate 钩子，hook=true 为非可信合成事件）',
  'action.page-open/page-close': '页面生命周期锚点（多标签归属）',
  target: '操作对象 {tag,name,type,href,path}：name=可见文字（可缺），path=CSS 短路径（匿名控件以此定位，工单01 F7）',
  byActionSeq: '到达序「最近操作」标注（非因果断言）——工单08 接入',
  // ---- 工单12 M1/M2 新概念（B 类字段释义自包含，工单09 登记 V1 要求）----
  页面身份:
    'pages.json 的一个条目 = 一个页面身份（id 形如 pg-001）：同一种页面状态在过程中反复出现时被收拢为一条；' +
    '分组只由 struct 内容相似度决定（工单09 M1，IDENT_TH=0.92），不以 URL 或操作 target.path 为身份键' +
    '（SPA 同 URL 不同结构 = 不同身份）；身份归属按 snap.mark 的 page.url（触发时刻）',
  slimmed:
    '快照瘦身标记（true = 该成员在 B 类不展开详情）：同身份非代表、非 important 的重复快照只保留 seq 证据；' +
    '代表与 important 成员（manual-save/submit-before 等）详情独立展开。不删除任何 A 类数据，' +
    '原始行与截图/结构树仍在 raw/（工单09 M1）',
  staleContent:
    '内容滞后注记（1 = 是）：快照触发时刻的 page.url 与其结构文件（struct-v0.1）内的 url 的 path 不一致——' +
    '即内容采集滞后于触发（工单06 S3 实证形态），读档方须按触发时刻 page.url 理解身份归属；' +
    'null = 该快照无可用结构文件、无法判定',
  structMissing:
    '该快照没有可用结构文件（行内 struct.ref 为 null、或指向的 blobs/struct/ 文件缺失/不可读）。' +
    '此类快照保守自成一组（无法比较相似度），如实标注、不整链失败',
  simToRep: '该成员与所在身份组代表的结构相似度（三位小数；代表的 simToRep 为 null）',
  greyZonePairs:
    '灰区相似对留痕：sim 落在 [IDENT_TH-0.02, IDENT_TH) 且同 path 的跨时间相似对，**拒归**（不合并为同一身份）' +
    '并成对留痕 {a=代表seq, b=被拒快照seq, sim} 供复核——降阈/改主键有害（工单20 裁定），本档案不降阈',
  'IDENT_TH': '身份分组阈值（冻结 0.92，工单09/20）：struct 离线树相似度 ≥ 该值才并入同一身份；' +
    '经 config/params.json organize 组可覆盖、非法值回落冻结值（params.identThSource 标注 default/override）',
  '前进边/回归边':
    '身份时间序列上相邻两拍身份不同的转移：目标身份此前出现过 = 回归边（returnEdges，不算下钻）；' +
    '否则 = 前进边（forwardEdges，下钻）。每条边 evidence = 相邻两拍的 timeline seq；' +
    'module（前进出边 ≥2）/ detail（前进入边 1 且前进出边 0）判据只使用前进边',
  dialogOverlays:
    '弹窗转移 overlay：来源身份 → 弹窗态身份（struct.dialogOpen 硬信号）的转移，不算下钻也不算返回；' +
    '弹窗态身份的 overlayOn 字段列出叠加它的来源身份',
  'category（页面归类）':
    '四类判据（工单09 M2 定案）：dialog-state = struct.dialogOpen 硬信号；home = 首个内容页身份与' +
    '最大回归次数身份双判据（一致才定案 summary.home，分歧 → homeCandidates 并列不硬选）；' +
    'module = 前进出边目标身份数 ≥2；detail = 前进入边 1 且前进出边 0；其余 = unclassified',
  urlPattern: '代表 URL 的模式归一（数字段→{n}、UUID→{uuid}、≥16位hex→{hash}）——仅辅助输出，不参与硬分类',
  // ---- 工单13 M3 流程（B 类字段释义自包含，工单09 登记 V1 要求）----
  '片段（flows）':
    'flows.json 的一个条目 = 一段连续业务操作（segment）：边界 = action.page-open（跨文档落新页，' +
    '发生在上一片段末拍之后）∪ 相邻 kept 快照间隔 > FLOW_GAP_MS（时间断层）。每段带 pageOpenSeq（锚点行）' +
    '与 evidence（成员快照 seq）',
  '步（路径步）':
    '片段内页面身份（M1 组）变化即一步：同身份连续快照合并为一步的停留。步带 startSnapSeq/endSnapSeq/snaps' +
    '（证据快照 seq）与 identity（= pages.json 的页面身份，可互查）',
  enterVia:
    '进入该步的方式（步首拍之前 ENTER_NEAR_MS=10000 窗内最近的 nav/route 行）：nav=跨文档导航 / ' +
    'route=SPA 路由 / interaction=页内交互（10s 窗内无 nav/route 证据，如实不猜）；enterViaSeq = 证据行 seq',
  returnTo:
    '该步的页面身份在本片段早前出现过（返回/回归；按片段判定）；returnToSeq = 早前同身份步的首拍 seq；' +
    'stepLabel=return-home 表示返回的是 home 身份（M2 home 双判据一致定案时）',
  actions:
    '步内操作计数（click/input/change/key/paste/submit，键不带 action. 前缀）。归属以身份窗口为界' +
    '（票 13 修复，spec V1 必修 2）：动作归给其发生时所在的身份段——步末拍之后、下一步首拍之前的动作' +
    '（含触发换页的点击/提交）归上一步；STEP_ACTION_BACK_MS=60000 只是片段首步的回看上限' +
    '（不越过本片段 page-open 锚），不会把上一步动作罩进下一步',
  'submit（步）':
    '该步首个 action.submit 行的 seq（步内提交）；「一步多次提交、仅部分观察到结果」的逐 submit 粒度为 V2 候选（口径 C），本版不展开',
  resultUnobserved:
    '结果态未观察到（1 = 缺口如实暴露，不假装链路完整）：提交后本片段第一个 kept 快照身份未变' +
    '（工单09 冻结判据）。下游 coverage.gaps 与 index.summary.flows 的计数由 flows.flows 派生；' +
    '确无结果态快照（真漏拍）时如实报 1，不以任何自报标记抵扣',
  resultEvidence:
    '反证留痕（工单23 additive）：仅对已标 resultUnobserved=1 的步评估——主证据 = 结果态快照行 ' +
    'bySubmitSeq === 本 submit.seq（自归因，无窗全段搜索、延迟到达也认）；辅证据 = why ∈ ' +
    '{dom-change, after-response} 且 valueFp.changed > 0（上界 = 下一 submit.ts，显式排除 ' +
    'submit-before 残差）。命中 → 置 0 并附 {snapSeq, why, submitSeq, via: result-anchor|value-fp, ' +
    'bySubmitSeq?, valueChanged?}；只信时间线实际证据。老数据（无证据字段）不产生该字段',
  FLOW_GAP_MS: '流程切片时间断层阈值（冻结 300000ms=5min，工单09/20）：相邻 kept 快照间隔超过它即切开片段；经 config/params.json organize 组可覆盖、非法值回落',
  ENTER_NEAR_MS: 'enterVia 判定窗（冻结 10000ms=10s，工单09/20）：步首拍之前该窗内最近的 nav/route 行决定进入方式',
  STEP_ACTION_BACK_MS:
    '段头动作回看上限（冻结 60000ms=60s，工单09/20）：片段首步可回看收录首拍之前 60s 内的动作' +
    '（不越过本片段 page-open 锚）；仅此一处回看，步间归属以身份窗口为界、不靠回看窗',
  evidence: '条目的证据指针 = A 类统一时间线的 seq 数组（每条派生记录都可回查原始行；外发副本见 evidence/ 证据包）',
  // ---- 工单14 M4 新概念（候选因果分级 / basis 三档 / src 分类 / 反向四分类；B 类字段释义自包含，工单09 登记 V1 要求）----
  'endpoint 组':
    '接口表的一条 = 同类请求的收敛组：method + host + path 归一（数字段→{n}、UUID→{uuid}、≥16位hex→{hash}）' +
    '相同即一组（工单09 ④）。只出事实（计数/状态分布/参数键名），不含接口用途——措辞只到候选因果，无确认级（§7.5）',
  paramKeys:
    '参数形状 = 组内请求 URL query 的键名频次（n = 组内携带该键的请求数，键名升序）；' +
    '只记键名、值一律不展开（值属业务数据，脱敏与展开归工单10/15）',
  'basis（归因依据三档）':
    '正向归因的依据分级（工单08 定案，候选强度从高到低）：url-evidence = submit 的 form action / click 的 href ' +
    '与请求 URL 同路（确定性观察）> window = 时间窗内唯一候选 > last-of-many = 多候选取最近（其余记 alts）；' +
    '窗内无动作 = 不归因（无条目，只说无归因、不臆测「系统自动」）',
  causality:
    '候选因果分级（工单08 定案，无确认因果级）：Δ = 请求起点 − 动作时刻；Δ≤TIME_ADJACENCY_MS(300ms) = ' +
    'candidate（候选因果），Δ>300ms = time-adjacency-only（只标时间邻近、并列不断言）。' +
    '误归因实锤全是 Δ>900ms 的周期埋点请求，分级即为此设',
  alts:
    '多候选并列留痕：时间窗内除主归因动作外的其余候选动作 seq（last-of-many 时非空）——' +
    '不替分析方选主；到达序线索（raw 行的 byActionSeq）与本字段分属两个语义，不混写',
  'cls（反向关联分类）':
    '页面变化 ← 刚返回响应 的反向关联分类（工单08 Q2 定案，即 08 src 信号源分类的分析侧形态）：' +
    'single = 窗口内恰一白名单响应；multi:N = 多条（candidates 列全部候选 seq，不选主）；' +
    'ws = 无响应但窗内有 WS 收帧；other = 无网络信号源（纯焦点态等变化照实标注）。' +
    '窗口 =（前 kept 快照 ts, 本快照 ts]；manual-save（用户主动）与 submit-before（前置态）不参与',
  src:
    'WS/SSE 行的信号来源通道标注（net.ws.*/net.sse.msg 行，src=ws/sse）——与分析侧反向关联分类' +
    '（cls 字段）同名不同域，已在 schema CHANGELOG 显式登记',
  'WS 帧计数并列':
    'WebSocket 关联深度定案（工单08 Q4）：帧级计数（opens/framesSent/framesReceived/closes）+ 时间线并列 + ' +
    'src 通道标注，不做 payload 内容语义关联（不臆测推送含义）；帧级行按 wsUrl 可回查复核计数',
  chains:
    '完整链候选：反向唯一响应 ↔ 其请求 ↔ 请求的正向归因动作 三环齐才组装（complete=1 只表示时序齐整）——' +
    '仍是候选因果，非业务语义断言；evidence = [动作, 请求, 响应, 快照] 四环 seq',
  '归因窗口参数':
    'PRE_MS=150（动作晚于请求起点的时钟偏差容忍）/ POST_MS=1500（动作→请求发出的最大间隔）/ ' +
    'TIME_ADJACENCY_MS=300（候选因果与时间邻近的分界）——工单08「待补样」参数，从 params attribution 组读，' +
    '经 config/params.json 可覆盖、非法值回落冻结值；误判优先查参数而非改机制',
  // ---- 工单15 B 类脱敏（export-time redaction；字段释义自包含）----
  'redaction（脱敏声明）':
    'index.redaction = 本档案的 export-time 脱敏声明（工单 10）：profile=规则档位（内置默认库 ' +
    'config/default-rules.json + 可选用户覆盖文件）；rulesFile=run 规则快照（redaction/rules.json，' +
    '含生效规则集指纹 fingerprint，必落盘——B 类自包含、可复现）；log=脱敏日志（redaction/log.json，' +
    '每条 {medium, where, rule, action, valueFp}，不含原值）；mediaCoverage=介质覆盖' +
    '（textAuto=本档案实际经过自动脱敏的文本介质通道；manualReview=走人工复核的视觉介质，覆盖截图与视频）；' +
    'stats=命中统计。截图与视频不做自动脱敏/模糊（工单 10 用户裁定）→ redaction/review-checklist.md',
  valueFp:
    '脱敏日志/复核清单中的原值指纹 = sha256 前 8 位（同值同指纹、不可逆、**不含原值**）——' +
    '与 capture-time 阻断指纹同一 fingerprint8 实现；审计可按指纹核对同一敏感值跨介质的出现，不可还原原值',
  'capture-time 与 export-time':
    '术语纪律（ADR-0002，两词不得混用）：capture-time secret suppression = 采集期、写盘之前对高危秘密的' +
    '阻断（原值永不落盘，只落指纹与形态标签，见 manifest.capture.suppression）；export-time redaction = ' +
    '整理期产出 B 类时对全部敏感字段按四档动作处理（本档案 redaction/ 三件承载）。两层机制严格分离，' +
    '规则库词表同源（默认库 KR00 = capture 引擎统一秘密键词表）',
  // ---- 票 17 覆盖报告（coverage.json；字段释义自包含）----
  discovery:
    'coverage.json 的元素级发现条目（工单 11 定案）：从每张快照的结构树（07）里抄出的「出现过的可操作控件」名单——' +
    'tag ∈ a/button/select/input/textarea 或 ARIA role 为 link/button/menuitem/tab 等即发现（div 型菜单/Tab 按 ' +
    'nav/menu 上下文 + 可访问名识别）；条目 {kind, zone, name, path, href, pageId, status, seenInSnaps[], interactions[]}。' +
    'run 内键 = (页面身份, 归一路径)，**name 不进键**（name 随状态可变，如购物车徽标计数；仅作展示属性并按 10 脱敏）',
  'reportView（七类视图）':
    '按《开发计划》§9 七类组织的覆盖视图：已访问菜单 / 发现未访问菜单 / 点击过按钮 / 出现未点击按钮 / ' +
    '访问过页面（**直接引用 pages.json，不重复造**）/ 打开过弹窗（**引用 dialogOpen 身份组**）/ 未探索业务入口' +
    '（发现未交互的链接与菜单项，按 footer/nav/content 分区）。主视图 = 站点级全局合并（17 Q6 拍板：同 URL ' +
    '多页面身份的共享控件合并为一条、保留全部 pageIds 证据），页面身份明细看 discovery[]',
  'runs（会话链）':
    'coverage.json 由哪些会话累加而成（工单 11 Q3）：每轮标注 role: base | gap-fill，补漏轮带 gapFillFor 指向 base。' +
    '「只补漏」是人的操作纪律（第二轮 = 新 runId 照常全量采集，采集器无特殊补漏模式）；合并只在覆盖报告视图层完成，' +
    '各 run 原始档案独立保留、不物理合并',
  '01-07 路径归一':
    '01 target.path（子先父后、` < ` 分隔、id 段带 class）与 07 struct.path（父先子后、`>` 分隔）是两种方言——' +
    '对齐前统一为：倒序反转 → `:nth-of-type(N)` → `:nth(N)` → id 段去 class 后缀（工单 11 定案；' +
    '实现侧唯一实现在 path-normalize.ts，不改 01 冻结语义与 07 冻结格式）',
  '五级对齐链':
    '判断「某个发现的控件被交互过」的匹配顺序（工单 11 Answer 权威表，命中即停）：exact-path（归一路径全等）→ ' +
    'ancestor-path（点击点在控件内部，如点在链接文字上算点了包住它的链接）→ name 精确 → 末段 id 感知宽松' +
    '（两侧都带 id 须同 id、都不带须同 tag，宁缺勿错配）→ 跨页 path+name 兜底。target.path 只是候选定位依据之一' +
    '（未锚定 = 待消歧信号），哪级都没命中就如实记未对齐进 gaps，不强行归属',
  'gaps（覆盖缺口）':
    '覆盖报告的缺口清单：resultUnobserved（结果态未观察到）/ greyZonePairs（灰区对）/ unattributedEndpoints（无归因接口）/ ' +
    'unclassifiedPages（未归类页）为 09 既有四键；unmatchedInteractions 为票 17 additive——对齐未命中的交互，' +
    '带原因码：element-not-in-any-snap = 交互了但任何快照都没拍到（快照盲区信号）/ ' +
    'region-click-no-interactive-ancestor = 点击落在没有交互祖先的区域（表单空白、错误提示文字），不归属',
  knownBlindSpots:
    '已知盲区（非空、如实声明）：**DOM 里不存在的功能发现不了**——发现集严格以快照结构树为准，权限不可见项' +
    '（DOM 无节点）永远不在发现名单；折叠/隐藏控件展开前不发现；展开时无快照 = 无证据不留痕。本报告不假装已穷尽',
  'unexploredEntries（未探索入口）':
    '发现未交互的链接与菜单项（带 href 导向性），按 footer/nav/content 分区——下一轮补漏的操作指南（工单 11 Q3）',
  '补漏合并（报告视图层）':
    '多轮覆盖合并在报告视图层完成（工单 11 Q3）：跨 run 匹配键 = 页面 URL path + 控件归一路径（站点级 rollup，' +
    '同键多页面身份保留全部 pageId 证据、不因键碰撞丢条目）；输出五类转移 already-interacted / ' +
    'promoted-by-gap-fill（补漏成功直接证据）/ new-in-delta-and-interacted / new-in-delta-discovered-only / ' +
    'still-uncovered（第三轮候选）。原始档案（A 类 raw 与各 run 的 analysis/）不物理合并',
  // ---- 票 16 证据包（ADR-0003 / 工单 14；字段释义自包含）----
  '证据包（evidence/）':
    'analysis/evidence/ = 可外发的**已脱敏证据副本**（ADR-0003）：把 analysis/ 单独拷到没有 raw 的机器上，' +
    '读档方仍能逐条打开每条结论背后的证据原文。必选介质 = actions.ndjson（操作事件行，含 submit.fields）/ ' +
    'network.ndjson（网络元数据行，url 与 header 已过脱敏）/ page-states.ndjson（每 kept 快照的页面状态锚点）/ ' +
    'structs/（struct-v0.1 结构树文本副本）/ screenshots/（视口图 + 长图，视觉介质走人工复核）；' +
    '按需介质 = body-digests.ndjson（body 键结构 + 截断采样）/ net-ws.ndjson（WS 帧）/ downloads.ndjson（下载记录元数据，' +
    '文件内容不进包）/ 视频段引用（只登记段与时间窗）。**按需介质无内容时如实不产出**（media[].produced=false），不伪造',
  evidencePack:
    '外发必达证据引用（ADR-0003 第 2 条双写）：`["evidence/<file>#<seq>",…]`——与 `evidence:[seq]`（A 类内网溯源锚）' +
    '逐条对应。从 analysis/index.json 出发两跳以内可打开（index → 清单条目内嵌 evidencePack → 打开对应文件按 seq 定位）。' +
    '长数组（如 endpoint evidence ≥8 条）取首 4 + 尾 4 并附 evidencePackTotal/evidencePackCapped，其余 seq 同文件可达',
  seqIndex:
    'evidence/index.json 的 seq → 介质文件定位表：每个**实际产出**的介质文件声明 kinds（含哪些 raw kind）、' +
    'rows（行数）与 seqRange（seq 区间）——不确定某 seq 属于哪个文件时据此选文件。只声明实际存在的文件（不虚报）。' +
    '`assertEvidenceReachable` 的 F 项逐条核验本声明与实际文件内容一致',
  selfContained:
    'index.json 顶层声明（ADR-0003 第 3 条）：true = 本包不含任何 A 类（raw/）依赖——证据副本随包携带，' +
    '外部读档方不看 raw 即可独立复核 pages/flows/endpoints/correlation/coverage 的每条结论；' +
    'false/缺失表示不满足外发自包含要求（验收判据：把 analysis/ 单独拷贝后八问仍可回答）',
};

// ============================================================ 管线步骤（工单12 整理骨架；票 14 M4 已接入，票 13 在步骤 7 接续）

/** step M1-prep：收集 snap.mark kept 行（seq 升序）并装载各自 struct 文件（只读 raw/blobs/struct/）。 */
function collectSnapshots(rows: ParsedRow[], runDir: string): {
  snapRows: SnapRowLike[];
  structs: Map<number, LoadedStruct>;
} {
  const snapRows = rows
    .filter((r) => r.kind === 'snap.mark')
    .sort((a, b) => seqOf(a) - seqOf(b)) as unknown as SnapRowLike[];
  const structs = new Map<number, LoadedStruct>();
  for (const row of snapRows) {
    const st = row.struct as { ref?: { file?: unknown } | null } | null | undefined;
    const file = st && st.ref && typeof st.ref === 'object' ? st.ref.file : null;
    if (typeof file !== 'string' || !file) {
      structs.set(row.seq, { doc: null, status: 'missing' });
      continue;
    }
    try {
      const abs = path.join(runDir, 'raw', file);
      const doc = JSON.parse(fs.readFileSync(abs, 'utf8')) as LoadedStruct['doc'];
      structs.set(row.seq, { doc, status: 'ok' });
    } catch {
      // ref 指向的文件缺失/不可读：保守自成组并如实标注（structMissing），不让整理整链失败。
      // 不落错误原文进 B 类——fs 错误消息含宿主绝对路径，违反 B 类无宿主路径纪律。
      structs.set(row.seq, { doc: null, status: 'unreadable' });
    }
  }
  return { snapRows, structs };
}

/** 组装 snapshots.json 文档（B 类条目自带 evidence）。 */
function buildSnapshotsDoc(runId: string, rawCompletedAt: number, identTh: number, identThSource: string, m1: M1Result): Record<string, unknown> {
  return {
    v: 1,
    kind: 'b-archive.snapshots',
    schema: 'docs/schema-v0.1.md CHANGELOG 工单09 追记（跨时间身份分组 + slimmed 瘦身映射；字段释义见 index.json vocabulary）',
    runId,
    generatedAt: rawCompletedAt,
    rawCompletedAt,
    params: { identTh, identThSource },
    groups: m1.groups,
    greyZonePairs: m1.greyZonePairs,
    summary: m1.summary,
  };
}

/** 组装 pages.json 文档（B 类条目自带 evidence）。 */
function buildPagesDoc(runId: string, rawCompletedAt: number, m2: M2Result): Record<string, unknown> {
  return {
    v: 1,
    kind: 'b-archive.pages',
    schema: 'docs/schema-v0.1.md CHANGELOG 工单09 追记（页面身份与四类归类；字段释义见 index.json vocabulary）',
    runId,
    generatedAt: rawCompletedAt,
    rawCompletedAt,
    pages: m2.pages,
    summary: m2.summary,
  };
}

/** 组装 flows.json 文档（B 类条目自带 evidence；resultUnobserved 反证语义见工单23 追记）。 */
function buildFlowsDoc(runId: string, rawCompletedAt: number, m3: M3Result): Record<string, unknown> {
  return {
    v: 1,
    kind: 'b-archive.flows',
    schema:
      'docs/schema-v0.1.md CHANGELOG 工单09 追记（业务流程切片与路径步）+ 工单23 追记' +
      '（resultUnobserved 反证与 step.resultEvidence；老数据不产生该字段）；字段释义见 index.json vocabulary',
    runId,
    generatedAt: rawCompletedAt,
    rawCompletedAt,
    flows: m3.flows,
    summary: m3.summary,
  };
}

/** 组装 endpoints.json 文档（B 类条目自带 evidence；§7.5：无用途/语义字段，键黑名单自检零命中）。 */
function buildEndpointsDoc(runId: string, rawCompletedAt: number, apis: EndpointsResult): Record<string, unknown> {
  return {
    v: 1,
    kind: 'b-archive.endpoints',
    schema:
      'docs/schema-v0.1.md CHANGELOG 工单09 追记（接口表 = method+host+path 归一分组、参数只记键名、' +
      '状态分布只出事实、WS 帧级计数并列无 payload 语义；§7.5 红线：无用途/语义字段，序列化键黑名单自检零命中；' +
      '字段释义见 index.json vocabulary）',
    runId,
    generatedAt: rawCompletedAt,
    rawCompletedAt,
    endpoints: apis.endpoints,
    ws: apis.ws,
    summary: apis.summary,
  };
}

/** 组装 correlation.json 文档（08 因果关联独立承载落点；候选因果分级词表，无确认级）。 */
function buildCorrelationDoc(
  runId: string,
  rawCompletedAt: number,
  params: { preMs: number; preMsSource: string; postMs: number; postMsSource: string; timeAdjacencyMs: number; timeAdjacencyMsSource: string },
  corr: CorrelationResult,
): Record<string, unknown> {
  return {
    v: 1,
    kind: 'b-archive.correlation',
    schema:
      'docs/schema-v0.1.md CHANGELOG 工单09 追记（08 因果关联独立承载：正向归因 basis 三档 ' +
      'url-evidence > window > last-of-many + Δ≤300ms 候选因果 / >300ms 只标时间邻近 + alts 留痕；' +
      '反向关联窗口 =（前 kept 快照, 本快照]、四分类 single/multi:N/ws/other，manual-save 与 submit-before ' +
      '不参与；WS 帧级并列无 payload 语义。因果词表只有候选强度分级，无确认级——§7.5 不臆测。' +
      '字段释义见 index.json vocabulary）',
    runId,
    generatedAt: rawCompletedAt,
    rawCompletedAt,
    params,
    forward: corr.forward,
    reverse: corr.reverse,
    chains: corr.chains,
    summary: corr.summary,
  };
}

function writeJson(file: string, obj: unknown): void {
  fs.writeFileSync(file, JSON.stringify(obj, null, 1) + '\n', 'utf8');
}

/**
 * 整理管线本体（对 raw 只读）。抛异常表示整理失败；CLI 壳负责 manifest 回写与退出码。
 * `opts.gapFillFor`（票 17，工单 11 Q3）：base run 目录——把 base 的 coverage.json 与本 run 的
 * 覆盖报告在报告视图层合并（runs[] 会话链 + 五类转移）；base 的原始档案零改动。
 *
 * 管线步骤（步骤化骨架——票 13（M3 流程）、票 14（M4 接口）、票 17（覆盖报告）均已接入）：
 *   1. 读时间线（含坏行计数、seq 确定化）
 *   2. 确定性时钟推导（工单21 方案甲）
 *   3. 参数装载（IDENT_TH / FLOW_GAP_MS / ENTER_NEAR_MS / STEP_ACTION_BACK_MS + 归因三参数；非法值回落冻结值）
 *   4. 快照收集与 struct 装载
 *   5. M1 身份分组（工单09 ①）
 *   6. M2 页面归类（工单09 ②）
 *   7. M3 流程切片（工单13：page-open ∪ gap 切片 + 步骤-动作归属修复 + resultUnobserved/23 反证）
 *   8. M4 接口整理 + 08 双向归因（工单09 ④ + 工单08 Q1–Q4）+ §7.5 键黑名单自检
 *   8.5 覆盖报告（票 17）：发现扫描（struct）× 交互对账（01 事件流）→ discovery / reportView 七类 / runs；
 *       可选 gap-fill 报告视图层合并
 *   9. export-time 脱敏（工单15）：规则三件套装载 → 六份明细文档统一脱敏 pass（序列化前）→
 *      index 过同一 pass → 截图/视频人工复核清单 → index.redaction 真实声明回填
 *  10. B 类产物落盘（pages / snapshots / flows / endpoints / correlation / coverage / index + redaction/ 三件）+ manifest 回写（CLI 壳）
 */
export function runOrganize(runDir: string, opts?: { gapFillFor?: string; evidence?: { shots?: 'all' | 'rep-important' | 'reps'; structs?: 'all' | 'reps' } }): OrganizeResult {
  const runId = path.basename(runDir);
  const manifest = readManifest(runDir);
  const rawDir = path.join(runDir, 'raw');
  const shards = listTimelineShards(rawDir);
  if (shards.length === 0) {
    throw new Error(`找不到时间线：${path.join(rawDir, 'timeline-*.ndjson')}（raw 未采集或 run 目录不完整）`);
  }

  // ---- step 1: 读时间线 ----
  const { rows, badJsonRows } = readTimeline(runDir);

  // ---- step 2: 确定性时钟（工单21 方案甲）----
  let rawCompletedAt = deriveRawCompletedAt(rows);
  let timeBasisFallback: string | null = null;
  if (rawCompletedAt === 0) {
    const startedAt = manifest && (manifest.startedAt as number | undefined);
    if (typeof startedAt === 'number' && startedAt > 0) {
      rawCompletedAt = startedAt;
      timeBasisFallback = 'manifest.startedAt';
    } else {
      timeBasisFallback = 'missing';
    }
  }

  // ---- step 3: 参数（工单20 纪律：config/params.json + AC_PARAMS_JSON，非法值回落冻结值）----
  const params = loadParams();
  const identTh = params.params.organize.IDENT_TH;
  const identThSource = params.sources.organize.IDENT_TH;
  const flowGapMs = params.params.organize.FLOW_GAP_MS;
  const enterNearMs = params.params.organize.ENTER_NEAR_MS;
  const stepActionBackMs = params.params.organize.STEP_ACTION_BACK_MS;

  // ---- 概览 / 统计（index.json，工单01 既有语义不变）----
  const session = rows.find((r) => r.kind === 'meta.session');
  const sealRow = [...rows].reverse().find((r) => r.kind === 'meta.seal');
  const sealRepaired = !!sealRow && sealRow.repaired === true;
  // 崩溃恢复产物：raw/meta/integrity.json（撕裂尾行隔离 + 补封口标注），整理侧只读不写。
  // 该文件由崩溃安全网写入，理论上可能自身被强杀写坏 —— 读不动时**如实标注不可读**，不让整理整链失败。
  const integrityPath = path.join(runDir, 'raw', 'meta', 'integrity.json');
  let integrity: Record<string, unknown> | null = null;
  let integrityUnreadable = false;
  if (fs.existsSync(integrityPath)) {
    try {
      integrity = JSON.parse(fs.readFileSync(integrityPath, 'utf8')) as Record<string, unknown>;
    } catch {
      integrityUnreadable = true;
    }
  }
  const byKind: Record<string, number> = {};
  for (const row of rows) byKind[row.kind] = (byKind[row.kind] ?? 0) + 1;
  const firstNav = rows.find(
    (r) => r.kind === 'action.nav' && typeof r.page?.url === 'string' && r.page.url && !r.page.url.startsWith('about:'),
  );
  const pagesSeen = new Set<string>(
    rows.filter((r) => r.kind.startsWith('action.')).map((r) => String(r.page?.url ?? '')).filter(Boolean),
  );
  const mode = manifest && typeof manifest.mode === 'string' ? manifest.mode : null;
  // 降级判据：未封口 / 有坏行 / 末行 seal 由崩溃安全网补写（非采集进程原笔）/ 完整性记录不可读 /
  // 采集进程如实标注的启动期截断（票02 D2：首行门补落 meta.session，seal 带 degraded=true）。
  const sealDegraded = !!sealRow && sealRow.degraded === true;
  const degraded = !sealRow || badJsonRows > 0 || sealRepaired || integrityUnreadable || sealDegraded;
  const firstTs = session && typeof session.ts === 'number' ? session.ts : null;
  const durationMs = firstTs != null && rawCompletedAt >= firstTs ? rawCompletedAt - firstTs : null;

  // ---- step 4: 快照收集与 struct 装载（只读 raw/blobs/struct/）----
  const { snapRows, structs } = collectSnapshots(rows, runDir);

  // ---- step 5: M1 身份分组（工单09 Answer ①）----
  const m1 = groupIdentities(snapRows, structs, identTh);

  // ---- step 6: M2 页面归类（工单09 Answer ②）----
  const m2 = classifyPages(m1, snapRows, rows as unknown as Array<Record<string, unknown>>);

  // ---- step 7（工单13 M3 流程切片）：page-open ∪ gap 切片、步=身份变化、动作归属修复、
  //      resultUnobserved（工单23 反证：主证据 bySubmitSeq 自归因 / 辅证据值变化，上界=下一 submit）
  const m3 = extractFlows(m1, m2, snapRows, rows as unknown as Array<Record<string, unknown>>, {
    flowGapMs,
    enterNearMs,
    stepActionBackMs,
  });
  // ---- step 8（工单09 ④ M4 接口整理 + 工单08 Q1–Q4 双向归因）----
  const attribution = params.params.attribution;
  const corr = analyzeCorrelation(rows, correlateOptionsFromAttribution(attribution));
  const apis = organizeEndpoints(rows, corr);
  // §7.5 红线内建自检（工单09 Answer ④）：序列化键黑名单零命中——命中即抛错 = 整理失败，绝不静默产出。
  const bannedKeyHits = [...scanBannedKeys({ endpoints: apis.endpoints, ws: apis.ws, summary: apis.summary }), ...scanBannedKeys({ forward: corr.forward, reverse: corr.reverse, chains: corr.chains, summary: corr.summary })];
  assertNoBannedKeys({ endpoints: apis.endpoints, ws: apis.ws, summary: apis.summary }, 'endpoints.json');
  assertNoBannedKeys({ forward: corr.forward, reverse: corr.reverse, chains: corr.chains, summary: corr.summary }, 'correlation.json');
  apis.summary.bannedKeyHits = bannedKeyHits.length; // assert 通过 → 恒 0（只出事实，证明自检真实执行过）
  corr.summary.bannedKeyHits = bannedKeyHits.length;

  // ---- step 8.5（票 17 覆盖报告）：发现扫描（struct）× 交互对账（01 事件流）→ discovery/reportView/runs ----
  // 多轮补漏（工单 11 Q3）：--gap-fill-for 指向 base run——读取 base 的 coverage.json 在报告视图层合并；
  // base 缺覆盖报告时如实失败（不静默产出半份合并报告），base 档案零改动。
  let gapFill: { baseRunId: string; baseDoc: Record<string, unknown> } | undefined;
  if (opts?.gapFillFor) {
    const baseDir = opts.gapFillFor;
    const baseCoverageFile = path.join(baseDir, 'analysis', 'coverage.json');
    if (!fs.existsSync(baseCoverageFile)) {
      throw new Error(
        `补漏合并需要 base run 的 analysis/coverage.json（gapFillFor=${path.basename(baseDir)}）：` +
          '请先整理 base run（npm run organize -- ' + path.basename(baseDir) + '）再重跑本 run 的补漏合并',
      );
    }
    let baseDoc: Record<string, unknown>;
    try {
      baseDoc = JSON.parse(fs.readFileSync(baseCoverageFile, 'utf8')) as Record<string, unknown>;
    } catch {
      throw new Error(`base run 的 coverage.json 不可读（gapFillFor=${path.basename(baseDir)}）：请重新整理 base run`);
    }
    gapFill = { baseRunId: path.basename(baseDir), baseDoc };
  }
  const coverage = extractCoverage({
    runId,
    rawCompletedAt,
    timelineRows: rows as unknown as Array<Record<string, unknown>>,
    snapRows,
    structs,
    m1,
    m2,
    m3,
    endpoints: apis.endpoints.map((e) => ({ endpoint: e.endpoint, calls: e.calls, attributed: e.attributed })),
    gapFill,
  });

  // ---- step 9（工单15）：B 类脱敏（export-time redaction）——规则三件套 + 序列化前统一 pass ----
  // 规则三件套（工单 10 Q3）：内置默认库 + 用户覆盖文件（缺省不存在）→ run 规则快照在 step 10 必落盘。
  const redactionLoaded = loadRedactionRules();
  const redactionEngine = createRedactionEngine(redactionLoaded);

  // ---- step 10: B 类产物落盘（先明细后入口；键序 = 组装序，确定）----
  const analysisDir = path.join(runDir, 'analysis');
  fs.mkdirSync(analysisDir, { recursive: true });
  // 五份明细文档先在内存组装 → 统一脱敏 pass（票 15：where 指针 = 落盘后的 JSON 指针，键序 = 组装序确定）
  // → 落盘。票 17（coverage.json）已接入同一 redactDoc；票 16（证据包）接入时对新增 B 类文档调用同一 pass 即自动覆盖。
  const snapshotsDoc = buildSnapshotsDoc(runId, rawCompletedAt, identTh, identThSource, m1);
  const pagesDoc = buildPagesDoc(runId, rawCompletedAt, m2);
  const flowsDoc = buildFlowsDoc(runId, rawCompletedAt, m3);
  const endpointsDoc = buildEndpointsDoc(runId, rawCompletedAt, apis);
  const correlationDoc = buildCorrelationDoc(runId, rawCompletedAt, {
    preMs: attribution.PRE_MS,
    preMsSource: params.sources.attribution.PRE_MS,
    postMs: attribution.POST_MS,
    postMsSource: params.sources.attribution.POST_MS,
    timeAdjacencyMs: attribution.TIME_ADJACENCY_MS,
    timeAdjacencyMsSource: params.sources.attribution.TIME_ADJACENCY_MS,
  }, corr);
  const coverageDoc = coverage.doc;

  // ---- step 10.0（票 16 证据包）：先按类型分文件 + seq 索引生成 `analysis/evidence/`，再双写六清单 ----
  // 职责 = 打包/索引/引用已存在的证据（不重新解释业务）。文本介质全部走**上面同一** redactionEngine
  // （同一 pass / 同一生效规则集）；视觉介质不做自动脱敏，走 review-checklist 人工复核（工单 10 裁定）。
  // 落位 = `<runId>/analysis/evidence/`（spec §430 冲突 1 裁定：冻结文档为准），出包侧递归复制自然同步进
  // `bundle/analysis/evidence/`（export-bundle.copyDir）。
  const evidencePack = writeEvidencePack({
    runDir,
    analysisDir,
    runId,
    rawCompletedAt,
    rows: rows as unknown as Array<Record<string, unknown>>,
    engine: redactionEngine,
    loaded: redactionLoaded,
    identityReps: m1.groups.map((g) => g.repSeq),
    opts: { shots: opts?.evidence?.shots, structs: opts?.evidence?.structs },
  });
  // evidence 双写：`evidence:[seq]` 原样保留 + 新增 `evidencePack`（外发必达）；correlation 逐条 actionPack/reqPack。
  const doubleWrite = applyEvidenceDoubleWrite(
    { pages: pagesDoc, flows: flowsDoc, endpoints: endpointsDoc, correlation: correlationDoc, snapshots: snapshotsDoc, coverage: coverageDoc },
    evidencePack.seqIndex,
  );
  // 双写后再过同一脱敏 pass（evidencePack 引用本身无敏感值；与六清单同 pass 保证口径一致）
  redactionEngine.redactDoc(snapshotsDoc, 'snapshots.json');
  redactionEngine.redactDoc(pagesDoc, 'pages.json');
  redactionEngine.redactDoc(flowsDoc, 'flows.json');
  redactionEngine.redactDoc(endpointsDoc, 'endpoints.json');
  redactionEngine.redactDoc(correlationDoc, 'correlation.json');
  redactionEngine.redactDoc(coverageDoc, 'coverage.json');
  const snapshotsFile = path.join(analysisDir, 'snapshots.json');
  const pagesFile = path.join(analysisDir, 'pages.json');
  const flowsFile = path.join(analysisDir, 'flows.json');
  const endpointsFile = path.join(analysisDir, 'endpoints.json');
  const correlationFile = path.join(analysisDir, 'correlation.json');
  const coverageFile = path.join(analysisDir, 'coverage.json');
  const indexFile = path.join(analysisDir, 'index.json');
  writeJson(snapshotsFile, snapshotsDoc);
  writeJson(pagesFile, pagesDoc);
  writeJson(flowsFile, flowsDoc);
  writeJson(endpointsFile, endpointsDoc);
  writeJson(correlationFile, correlationDoc);
  writeJson(coverageFile, coverageDoc);

  const index = {
    v: 1,
    kind: 'b-archive.index',
    schema: 'docs/schema-v0.1.md §5（B 类唯一入口 = analysis/index.json）',
    runId,
    mode,
    generatedAt: rawCompletedAt,
    rawCompletedAt,
    generatedAtBasis: GENERATED_AT_BASIS + (timeBasisFallback ? `【时间基准兜底：${timeBasisFallback}】` : ''),
    overview: {
      targetUrl: (session?.targetUrl as string | undefined) ?? (manifest?.targetUrl as string | undefined) ?? null,
      startedAt: firstTs,
      lastEventAt: rawCompletedAt,
      firstNav: firstNav ? { url: firstNav.page?.url ?? null, title: firstNav.page?.title ?? null } : null,
      pagesSeen: pagesSeen.size,
      seal: {
        sealed: !!sealRow,
        reason: sealRow ? String(sealRow.reason ?? null) : null,
        repaired: sealRepaired || undefined,
        degraded: sealDegraded || undefined,
        note: sealRepaired
          ? '时间线由崩溃安全网补写封口（reason=seal-repaired-crash，非采集进程原笔）；原始完整性记录见 A 类元数据目录（内网留存、不外发）'
          : sealRow
            ? (sealDegraded
                ? String(sealRow.note ?? '时间线被采集进程如实标注为降级（启动期截断）。')
                : undefined)
            : '时间线没有 meta.seal 末行：采集进程未正常收尾（或收尾行被补写前的崩溃打断）',
      },
      integrity: integrity
        ? {
            repairedAt: integrity.repairedAt,
            badJsonRows: integrity.badJsonRows,
            tornTail: (integrity.tornTail as { fileRel?: string } | undefined)?.fileRel ?? null,
            repairedSeal: integrity.repairedSeal,
            // 时间线内 meta.integrity 留痕行的 seq（证据指针，可直接回查该行）
            timelineSeq: integrity.integritySeq ?? null,
            degradeCodes: integrity.degradeCodes ?? [],
          }
        : null,
      integrityUnreadable: integrityUnreadable || undefined,
      degraded,
      degradedNote: degraded
        ? '本档案是降级产物：只反映已落盘的那部分记录，统计不代表用户完整的操作过程。'
        : undefined,
    },
    summary: {
      timelineRows: rows.length,
      badJsonRows,
      byKind,
      durationMs,
      // 工单12 additive：M1/M2 统计（细节见 pages.json / snapshots.json）
      snapshots: {
        snapshots: m1.summary.snapshots,
        groups: m1.summary.groups,
        slimmed: m1.summary.slimmed,
        greyZonePairs: m1.summary.greyZonePairs,
        structMissingSnaps: m1.summary.structMissingSnaps,
        identTh,
      },
      pages: {
        identities: m2.summary.identities,
        byCategory: m2.summary.byCategory,
        home: m2.summary.home,
        homeCandidates: m2.summary.homeCandidates,
      },
      // 工单13 additive：M3 统计（细节见 flows.json；resultUnobserved 由 flows.flows 派生，含 23 反证后计数）
      flows: {
        segments: m3.summary.segments,
        steps: m3.summary.steps,
        resultUnobserved: m3.summary.resultUnobserved,
      },
      // 工单14 additive：M4 统计（细节见 endpoints.json / correlation.json）
      endpoints: {
        endpoints: apis.summary.endpoints,
        requests: apis.summary.requests,
        responses: apis.summary.responses,
        byAttribution: apis.summary.byAttribution,
        wsConnections: apis.summary.ws.connections,
        bannedKeyHits: apis.summary.bannedKeyHits,
      },
      correlation: {
        requests: corr.summary.requests,
        reverse: corr.summary.reverse,
        chains: corr.summary.chains,
        bannedKeyHits: corr.summary.bannedKeyHits,
      },
      // 票 17 additive：覆盖报告统计（细节见 coverage.json）
      coverage: {
        discovered: coverage.summary.discovered,
        interacted: coverage.summary.interacted,
        discoveredOnly: coverage.summary.discoveredOnly,
        unmatched: coverage.summary.unmatched,
        collectorUiExcluded: coverage.summary.collectorUiExcluded,
        pageLevelSubmits: coverage.summary.pageLevelSubmits,
        runs: coverage.summary.runs,
      },
    },
    entries: { ...ENTRIES_TEMPLATE },
    vocabulary: VOCABULARY,
    // 票 16（ADR-0003 三判据 / 14 Answer 6）：B 类自包含声明 + 证据包入口。
    // `selfContained:true` = 本包不含任何 A 类（raw/）依赖：把 analysis/ 单独拷到无 raw 环境，
    // 七清单每条结论背后的证据副本都随包携带、两跳以内可打开（verify 的 assertEvidenceReachable 核验）。
    selfContained: true,
    selfContainedNote:
      '本包不含任何 A 类（raw/）依赖。evidence 双写：evidence=[seq] 为 A 类内网溯源锚（本包同时携带其已脱敏副本，故同样可达），' +
      'evidencePack=["evidence/<file>#<seq>"] 为外发必达引用——从 analysis/index.json 出发两跳以内可打开每条证据。' +
      '证据包落位 analysis/evidence/（入口 evidence/index.json）；视觉介质走 redaction/review-checklist.md 人工复核。',
    evidence: null as Record<string, unknown> | null,
    // 票 15：占位段 → 真实声明。先以 null 占位（index 自身也过同一脱敏 pass），pass 后回填真实声明。
    redaction: null as Record<string, unknown> | null,
  };
  // index 自身过同一脱敏 pass（overview.targetUrl / firstNav 等 URL/文本字段）
  redactionEngine.redactDoc(index, 'index.json');

  // ---- 视觉介质盘点（工单 10 用户裁定：截图/视频不做自动脱敏）→ 人工复核清单 + 真实声明回填 ----
  const seqTs = new Map<number, number>();
  for (const r of rows) {
    if (typeof r.seq !== 'number' || !Number.isFinite(r.seq) || seqTs.has(r.seq)) continue;
    if (typeof r.ts === 'number' && Number.isFinite(r.ts)) seqTs.set(r.seq, r.ts);
  }
  const checklistShots: ChecklistShot[] = [];
  for (const r of rows) {
    if (r.kind !== 'snap.mark') continue;
    const shot = r.shot as { ref?: { file?: unknown } } | undefined;
    const file = shot && shot.ref && typeof shot.ref === 'object' && typeof (shot.ref as { file?: unknown }).file === 'string'
      ? (shot.ref as { file: string }).file
      : null;
    if (!file) continue;
    checklistShots.push({
      seq: r.seq as number,
      ts: typeof r.ts === 'number' && Number.isFinite(r.ts) ? r.ts : 0,
      snapshotId: typeof r.snapshotId === 'string' ? r.snapshotId : null,
      shotFile: file,
    });
  }
  // 票 16 互认（ADR-0003 ⑤ / 票面第 6 条）：证据包内每个视觉引用都必须能在本清单中被定位。
  // 证据包截图/长图是 raw 截图的**已改名副本**（`evidence/screenshots/<basename>`）——按 basename
  // 回挂到同一行（`packPath` 列），不重复造行；找不到宿主行的独立副本单列一行（如实，不隐藏）。
  const packByBase = new Map<string, string>();
  for (const rel of evidencePack.visualFiles) packByBase.set(path.basename(rel), rel);
  for (const s of checklistShots) {
    const own = packByBase.get(path.basename(s.shotFile));
    if (own) {
      s.packPath = own;
      packByBase.delete(path.basename(s.shotFile));
    }
  }
  for (const [base, rel] of packByBase) {
    checklistShots.push({ seq: 0, ts: 0, snapshotId: base.replace(/-v\.png$/, '').replace(/-full(-\d+)?\.jpg$/, ''), shotFile: '(仅证据包内存在)', packPath: rel });
  }
  const checklistVideos: ChecklistVideo[] = [];
  for (const r of rows) {
    if (r.kind !== 'video.seg') continue;
    const p = String(r.path ?? '');
    if (!p) continue;
    checklistVideos.push({
      path: p,
      seg: typeof r.seg === 'number' ? r.seg : null,
      startMs: typeof r.startMs === 'number' && Number.isFinite(r.startMs) ? r.startMs : null,
      endMs: typeof r.endMs === 'number' && Number.isFinite(r.endMs) ? r.endMs : null,
    });
  }
  const checklist = buildReviewChecklist(checklistShots, checklistVideos, seqTs, redactionEngine.log());
  const redactionStats = redactionEngine.stats();
  const suppressionFp = (manifest?.capture as { suppression?: { rulesFingerprint?: unknown } } | undefined)?.suppression
    ?.rulesFingerprint;
  index.redaction = {
    profile: redactionLoaded.ruleset.profile,
    profileNote:
      '工单 10 四档动作：drop=删值 / placeholder=类型占位符 / hash=sha256 前 8（同值同指纹） / ' +
      'mask=类型保留掩码。本档案的脱敏全部发生在整理期（export-time）；规则三件套见 rulesFile 与 captureEngineEquivalence 登记',
    rulesFile: 'redaction/rules.json',
    log: 'redaction/log.json',
    reviewChecklist: 'redaction/review-checklist.md',
    mediaCoverage: {
      // textAuto = 本档案实际经过自动脱敏的文本介质通道（未出现的介质不虚报，见 sourceNote）
      textAuto: redactionEngine.scannedChannels(),
      // manualReview 覆盖截图与视频两介质（0 也如实列出——工单 10 用户裁定）
      manualReview: checklist.manualReview,
    },
    stats: {
      processed: redactionStats.processed,
      byAction: redactionStats.byAction,
      byMedium: redactionStats.byMedium,
      byRule: redactionStats.byRule,
      // 票 16 additive：证据包文本介质同走同一 pass，逐个如实列出（读档方可核对覆盖范围）
      files: [
        'correlation.json',
        'coverage.json',
        'endpoints.json',
        'evidence/actions.ndjson',
        'evidence/body-digests.ndjson',
        'evidence/downloads.ndjson',
        'evidence/index.json',
        'evidence/net-ws.ndjson',
        'evidence/network.ndjson',
        'evidence/page-states.ndjson',
        'evidence/structs/',
        'flows.json',
        'index.json',
        'pages.json',
        'snapshots.json',
      ],
    },
    sourceNote:
      '诚实标注：本档案（B 类 analysis/）为外发交付单元，A 类 raw/ 不外发（外发纪律）。' +
      '本档案的脱敏全部发生在整理期（export-time redaction，工单 10 四档动作）；高危秘密（密码/Authorization/Cookie/' +
      'Token/API Key 等）已在采集期（capture-time，ADR-0002）写盘前阻断、只以 sha256:前8 指纹形态存在——两层机制严格分离。' +
      '截图与视频不做自动脱敏（工单 10 用户裁定），外传前按 review-checklist 逐张人工过目。' +
      '本档案当前不包含 netHeader/netBody/console/storage/html 介质文本（票 16 证据包接入时由同一 pass 覆盖），' +
      'textAuto 只列实际出现的通道——未覆盖的介质如实声明，禁止静默覆盖上游标注。',
    // 票 16 additive：sourceNote 原文**逐字保留**（禁止静默覆盖上游标注）；票 16 带来的口径变化
    // 以独立字段如实追加，明确标注「属票 16 修订」，不改写原文。
    sourceNoteAmendment:
      '【票 16 证据包修订，additive】evidence/ 证据包已接入同一 redactDoc pass：evidence/network.ndjson 的 ' +
      'headers 走 headerKey 靶层（netHeader 通道生效）、net.body 摘要走 netBody、action.submit.fields 走 ' +
      'pair-aware（name 决定 value 规则）——故 sourceNote 原文「本档案当前不包含 netHeader/netBody 介质文本」' +
      '仅对**七清单本体**成立，对 evidence/ 证据包不成立（见 mediaCoverage.textAuto 的实际通道与 ' +
      'evidence/index.json.redaction）。console/storage/html 仍未纳入证据包介质（如实声明）。',
    evidence: {
      index: 'evidence/index.json',
      selfContained: true,
      doubleWrite: 'evidence:[seq]（A 类内网溯源，本包同时携带其副本故亦可达）+ evidencePack:["evidence/<file>#<seq>"]（外发必达）',
      media: Object.fromEntries(Object.entries(evidencePack.media).map(([k, v]) => [k, v.produced])),
      rulesFingerprint: redactionEngine.fingerprint,
      size: { measuredBytes: evidencePack.totalBytes, softCapBytes: evidencePack.softCapBytes, withinCap: evidencePack.sizeWarning === null },
      counts: evidencePack.counts,
      doubleWriteRefs: doubleWrite,
    },
    downloads: {
      // 票 15 权威覆盖登记（PROGRESS §3.1 残留）：schema 工单 15 追记⑤「organize 期 10 掩码预览」的权威产出点。
      suggestedFilenameRedacted: {
        authoritative: 'organize（export-time）',
        // 票 16 additive：消费落点由「当前无清单」转为**实际落点** evidence/downloads.ndjson；
        // capture 期 previewRedactedFilename（src/capture/download.ts）的预览值被本权威值覆盖（不得沿用）。
        consumer: 'evidence/downloads.ndjson（票 16 已落地：每行 suggestedFilenameRedacted = engine.redactFilename(原文件名)，并标 suggestedFilenameRedactedSource=organize-export-time；capture 期预览值被权威覆盖）',
        capability: 'engine.redactFilename（10 值规则；掩码形态含星号/尖括号，作落盘名使用前由消费方按平台约束映射）',
        downloadRecords: rows.filter((r) => r.kind === 'download.record').length,
      },
    },
  };
  // 票 16：顶层 `evidence` 入口声明（票面第 4 条 / 14 Answer 6）。
  index.evidence = {
    index: 'evidence/index.json',
    selfContained: true,
    mediaSummary: Object.fromEntries(
      Object.entries(evidencePack.media).map(([k, v]) => [k, v.rows != null ? v.rows : (v.files ?? 0)]),
    ),
    notIncluded: 'evidence/index.json#notIncluded（未纳入的 raw kind 与理由，如实声明，不假装全量）',
    size: { measuredBytes: evidencePack.totalBytes, softCapBytes: evidencePack.softCapBytes, withinCap: evidencePack.sizeWarning === null, warning: evidencePack.sizeWarning },
  };
  writeJson(indexFile, index);

  // ---- redaction/ 三件落盘（工单 10：run 规则快照必落盘；日志与复核清单为 B 类交付件）----
  const redactionDir = path.join(analysisDir, 'redaction');
  fs.mkdirSync(redactionDir, { recursive: true });
  writeJson(path.join(redactionDir, 'rules.json'), buildRulesSnapshot(redactionLoaded, {
    runId,
    rawCompletedAt,
    manifestSuppressionFingerprint: typeof suppressionFp === 'string' && suppressionFp ? suppressionFp : null,
  }));
  writeJson(path.join(redactionDir, 'log.json'), {
    v: 1,
    kind: 'redaction.log',
    schema:
      'docs/schema-v0.1.md CHANGELOG 工单10 追记（脱敏日志每条 {medium, where, rule, action, valueFp}；' +
      '与 A 类原文 seq / B 类脱敏值三方对应；不含原值）',
    runId,
    generatedAt: rawCompletedAt,
    rawCompletedAt,
    note:
      '脱敏日志（export-time redaction log）：where = B 类位置指针（analysis 内相对文件 + JSON Pointer，可程序化回查脱敏后叶子）；' +
      'valueFp = 原值 sha256 前 8 位指纹（同值同指纹、不含原值、不可逆）；seq = 所属 B 类条目的 evidence 锚（A 类原文时间线行）。' +
      '三方对应：A 类原文 seq ↔ B 类脱敏值（where 回查）↔ 本日志 where+指纹。',
    entries: redactionEngine.log(),
    stats: {
      total: redactionStats.processed,
      byAction: redactionStats.byAction,
      byMedium: redactionStats.byMedium,
      byRule: redactionStats.byRule,
    },
  });
  fs.writeFileSync(path.join(redactionDir, 'review-checklist.md'), checklist.text, 'utf8');

  return {
    indexFile,
    pagesFile,
    snapshotsFile,
    flowsFile,
    endpointsFile,
    correlationFile,
    coverageFile,
    rawCompletedAt,
    timelineRows: rows.length,
    badJsonRows,
    degraded,
    identTh,
    identities: m2.summary.identities,
    groups: m1.summary.groups,
    slimmed: m1.summary.slimmed,
    flows: m3.summary,
    endpoints: apis.summary.endpoints,
    wsConnections: apis.summary.ws.connections,
    attributedRequests: corr.summary.requests.attributed,
    coverage: coverage.summary,
    redaction: {
      processed: redactionStats.processed,
      fingerprint: redactionLoaded.fingerprint,
      overrideApplied: redactionLoaded.overrideApplied,
    },
    evidence: {
      entries: evidencePack.seqIndex.size,
      textFiles: evidencePack.textFiles,
      visualFiles: evidencePack.visualFiles.length,
      videoSegments: evidencePack.videoSegments.length,
      totalBytes: evidencePack.totalBytes,
      softCapBytes: evidencePack.softCapBytes,
      withinCap: evidencePack.sizeWarning === null,
      sizeWarning: evidencePack.sizeWarning,
      media: Object.fromEntries(Object.entries(evidencePack.media).map(([k, v]) => [k, { produced: v.produced, rows: v.rows, files: v.files }])),
      domSkeleton: {
        enabled: evidencePack.counts.dom > 0 || rows.some((r) => r.kind === 'snap.mark' && (r.domBundle as { enabled?: unknown } | undefined)?.enabled === true),
        files: evidencePack.domFiles,
        frames: evidencePack.domFrames,
        bytes: evidencePack.domBytes,
        truncated: evidencePack.domTruncated,
      },
      doubleWrite,
    },
  };
}

// ---------------------------------------------------------------- CLI 壳
function resolveRunDir(arg: string | undefined, outRoot: string): string | null {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(outRoot, arg);
  return fs.existsSync(p) ? p : null;
}

function main(): void {
  const args = process.argv.slice(2);
  const runArg = args.find((a) => !a.startsWith('--'));
  const outFlagIdx = args.indexOf('--out');
  const outRoot = resolveOutRoot(outFlagIdx >= 0 ? args[outFlagIdx + 1] : undefined);
  const runDir = resolveRunDir(runArg, outRoot);
  // 票 17 多轮补漏入口（工单 11 Q3）：--gap-fill-for <baseRunId|baseRunDir>——第二轮照常全量采集，
  // 整理时把 base 的覆盖报告与本轮在报告视图层合并（base 档案零改动）。
  const gapFillFlagIdx = args.indexOf('--gap-fill-for');
  const gapFillForRaw = gapFillFlagIdx >= 0 ? args[gapFillFlagIdx + 1] : undefined;
  if (gapFillForRaw === undefined && gapFillFlagIdx >= 0) {
    console.error('[整理] --gap-fill-for 需要一个参数（base runId 或 run 目录）');
    process.exit(2);
  }
  const gapFillForDir = gapFillForRaw !== undefined ? (resolveRunDir(gapFillForRaw, outRoot) ?? undefined) : undefined;
  if (gapFillForRaw !== undefined && !gapFillForDir) {
    console.error('[整理] 找不到 base run：' + gapFillForRaw + '（先整理 base run 再合并）');
    process.exit(2);
  }
  if (!runDir) {
    console.error('[整理] 找不到 run：' + (runArg ?? '(未提供)'));
    console.error('用法: npm run organize -- <runId> [--gap-fill-for <baseRunId>] [--evidence-shots all|rep-important|reps] [--evidence-structs all|reps]   （runId 形如 run-2026-09-11T003045-abcd，run 目录位于 out/）');
    process.exit(2);
  }
  // 票 16 证据包裁剪档（工单 14 Answer 2：截图永远是第一贡献者，超 50MB 软上限时切档，不静默截断）
  const shotsIdx = args.indexOf('--evidence-shots');
  const structsIdx = args.indexOf('--evidence-structs');
  const pick = <T extends string>(flag: string | undefined, allowed: readonly T[], dflt: T): T => {
    if (flag === undefined || flag.startsWith('--')) return dflt;
    if ((allowed as readonly string[]).includes(flag)) return flag as T;
    console.error('[整理] 非法裁剪档：' + flag + '（允许 ' + allowed.join('|') + '），回落默认档 ' + dflt);
    return dflt;
  };
  const evidenceOpts = {
    shots: pick(shotsIdx >= 0 ? args[shotsIdx + 1] : undefined, ['all', 'rep-important', 'reps'] as const, 'rep-important' as const),
    structs: pick(structsIdx >= 0 ? args[structsIdx + 1] : undefined, ['all', 'reps'] as const, 'all' as const),
  };
  const runId = path.basename(runDir);
  const t0 = Date.now();
  try {
    const result = runOrganize(runDir, { gapFillFor: gapFillForDir, evidence: evidenceOpts });
    updateManifest(runDir, {
      organize: {
        status: 'ok',
        startedAt: t0,
        finishedAt: Date.now(), // 墙上时钟只出现在 manifest 过程段，不进 B 类产物
        durationMs: Date.now() - t0,
        outDir: 'analysis/',
        files: [
          'analysis/index.json',
          'analysis/pages.json',
          'analysis/snapshots.json',
          'analysis/flows.json',
          'analysis/endpoints.json',
          'analysis/correlation.json',
          'analysis/coverage.json',
          'analysis/evidence/index.json',
          'analysis/evidence/actions.ndjson',
          'analysis/evidence/network.ndjson',
          'analysis/evidence/page-states.ndjson',
          'analysis/evidence/structs/',
          'analysis/evidence/screenshots/',
          'analysis/evidence/dom/',
          'analysis/redaction/rules.json',
          'analysis/redaction/log.json',
          'analysis/redaction/review-checklist.md',
        ],
        degraded: result.degraded,
        determinism: {
          rawCompletedAt: result.rawCompletedAt,
          timelineRows: result.timelineRows,
          badJsonRows: result.badJsonRows,
          note: '同一份 raw 反复整理，analysis/index.json、pages.json、snapshots.json、flows.json、endpoints.json、correlation.json、coverage.json、evidence/ 证据包（含截图/长图/结构树副本，按内容拷贝）与 redaction/ 三件字节一致。',
        },
        identities: result.identities,
        groups: result.groups,
        slimmed: result.slimmed,
        flows: result.flows,
        endpoints: result.endpoints,
        attributedRequests: result.attributedRequests,
        redaction: result.redaction,
        evidence: result.evidence,
        domSkeleton: result.evidence.domSkeleton,
      },
    });
    console.log(
      `[整理] 完成：index/pages/snapshots/flows/endpoints/correlation/coverage 七件 + evidence 证据包（${result.evidence.entries} 条 seq 索引 / ` +
        `${result.evidence.textFiles.length} 个文本介质 / ${result.evidence.visualFiles} 个视觉介质，整包 ${(result.evidence.totalBytes / 1048576).toFixed(2)}MB，软上限 ${(result.evidence.softCapBytes / 1048576).toFixed(0)}MB，` +
        `自包含同 Pass 脱敏）+ redaction 三件（${result.timelineRows} 行时间线，` +
        `${result.groups} 身份组 / ${result.identities} 页面身份 / ${result.flows.segments} 片段 ${result.flows.steps} 步（resultUnobserved ${result.flows.resultUnobserved}）/ ` +
        `${result.endpoints} endpoint 组（正向归因 ${result.attributedRequests} 请求）/ ${result.wsConnections} WS 连接，` +
        `slimmed ${result.slimmed}，脱敏命中 ${result.redaction.processed}，降级=${result.degraded}），耗时 ${Date.now() - t0}ms`,
    );
  } catch (err) {
    const msg = String((err as Error)?.message ?? err);
    try {
      updateManifest(runDir, {
        organize: {
          status: 'failed',
          durationMs: Date.now() - t0,
          error: msg,
          remedy: `npm run organize -- ${runId}   （raw 未被改动，可直接重跑）`,
        },
      });
    } catch {
      /* manifest 回写失败不掩盖原始错误 */
    }
    console.error('[整理] 失败: ' + msg);
    console.error('[整理] A 类原始档案完好（整理只读 raw）。补救命令: npm run organize -- ' + runId);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}
