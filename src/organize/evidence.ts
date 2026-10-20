/**
 * organize/evidence.ts — 票 16：可外发脱敏证据包（`analysis/evidence/`，ADR-0003 兑现）
 *
 * 定位：把 `analysis/` 单独拷到一台没有 raw 的机器上，外部 AI 仍能逐条打开每条结论背后的
 * **证据原文**——不是一串打不开的指针。职责 = **打包、索引、引用已经存在的证据**，不是再次解释业务。
 *
 * 定案来源（实现不得偏离）：
 *  - ADR-0003 三判据：必须可访问 / 必须自洽 / 两跳以内可读到；
 *  - 工单 14 Answer 1–8（HITL 拍板，约束力最高）：内容清单（必选五类 + 按需三类）、目录组织
 *    （按类型分文件 + seq 索引）、`evidence` 双写语义、50MB 整包软上限、review-checklist 互认；
 *  - 票面 11 条 bullet；三条强制接缝（submit.fields pair-aware / suggestedFilenameRedacted 权威值 /
 *    rulesFingerprint 同源）；
 *  - 落位：`analysis/evidence/`（spec §430 冲突 1 裁定——冻结文档为准），不落 bundle/ 独有；
 *    `bundle/analysis/evidence/` 由出包侧递归复制自然同步（export-bundle.copyDir）。
 *
 * 介质与落点（工单 14 Answer 1）：
 *   必选 actions.ndjson / network.ndjson / page-states.ndjson / structs/ / screenshots/
 *   按需 body-digests.ndjson / net-ws.ndjson / downloads.ndjson / 视频段引用（形态预留）
 *   `evidence/index.json` = 证据包唯一入口（介质表 + 导航说明 + seqIndex）。
 *   **按需文件无内容时如实不产出**（不写伪造 demo 行——「不把文件存在当作能力已覆盖」的镜像纪律）。
 *
 * 脱敏：本模块**不自行脱敏**——由调用方传入**七清单同一** `redactionEngine`，对每个文本介质文档
 * 调 `redactDoc(doc, '<analysis 相对路径>', {userDataKeys:true, headerKeys:true})`（同一 pass、
 * 同一生效规则集；证据包 doc 是 raw 的**内容副本**，故开 userDataKeys——具名控件按键名/pair-aware；
 * 网络行开 headerKeys——HTTP 头名靶层）。视觉介质（截图/长图/视频）不做自动脱敏（工单 10 用户裁定），
 * 走 `redaction/review-checklist.md` 人工复核；本模块把包内视觉引用登记进证据包索引，
 * 并由调用方把包内路径映射追加进该清单（互认）。
 *
 * 确定性：无 Date.now / 无随机；行序 = seq 升序；对象键序 = 构建序；二进制副本按内容拷贝。
 * 同一份 raw 反复整理，`evidence/` 全部文件字节一致（含 `generatedAt` 确定性推导口径）。
 *
 * 路径纪律：包内文本**不含 A 类 raw 路径字面量**（`raw/blobs|timeline|meta|logs` 零命中）。
 * 结构树引用用包内路径（`evidence/structs/<id>.json`）；`raw/` 下的引用一律不落。
 */
import fs from 'fs';
import path from 'path';
import { SECRET_KEY_RE_SOURCE } from '../capture/suppress';
import type { LoadedRules, RedactionEngine } from './redaction';

// ------------------------------------------------------------------ 常量（冻结值 + 契约面）

/**
 * 整包软上限 50MB（工单 14 用户 HITL 拍板；spec §7 冻结值总表「证据包」行）。
 * 超出**不静默截断**：在 `evidence/index.json.size` 给出切裁剪档提示（`--evidence-shots` /
 * `--evidence-structs`），由人决定。
 */
export const EVIDENCE_SOFT_CAP_BYTES = 50 * 1024 * 1024;
/** 测试注入点（同 `AC_NET_LIMITS_JSON` 范式：只注入小阈值走同一代码路径，冻结默认值不变）。 */
const CAP_ENV = 'AC_EVIDENCE_CAP_BYTES';
/** endpoint 等长数组的包内引用上限（首 4 + 尾 4；其余 seq 同文件可达，不破坏两跳）。 */
export const EVIDENCE_PACK_CAP_DEFAULT = 8;

/**
 * `action.*` 操作事件 kind 白名单（schema §4 12 个 + 05 定案 `action.note`）。
 * 契约口径（14 Answer 1「必选=操作事件行」）：时间线里凡 `action.*` 操作事件行一律入包。
 * 白名单缺项 = 静默丢 kind（14 审查 F1 实证：漏 change/submit/contextmenu/page-close 会使
 * 被清单引用的 seq 在包内无正文）——票 16 用 REQUIRED_KIND_FILE + 断言 H 系统性堵住。
 */
export const ACTION_KINDS = [
  'click', 'contextmenu', 'input', 'change', 'submit', 'focus',
  'key', 'paste', 'nav', 'route', 'page-open', 'page-close', 'note',
].map((k) => 'action.' + k);
const ACTION_KIND_SET = new Set(ACTION_KINDS);

/**
 * 契约必发 kind → 包内落点（「raw 有 ⇒ 包内必须有」的系统性守卫，防「再丢一个 kind」）。
 * 按需介质同样登记：raw 有 net.body/WS/下载行时，包内必须能解析其 seq（否则引用悬空）。
 */
export const REQUIRED_KIND_FILE: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const k of ACTION_KINDS) m.set(k, 'evidence/actions.ndjson');
  for (const k of ['net.request', 'net.response', 'net.failed']) m.set(k, 'evidence/network.ndjson');
  m.set('net.body', 'evidence/body-digests.ndjson');
  m.set('net.ws.open', 'evidence/net-ws.ndjson');
  m.set('net.ws.frame', 'evidence/net-ws.ndjson');
  m.set('net.ws.close', 'evidence/net-ws.ndjson');
  m.set('snap.mark', 'evidence/page-states.ndjson');
  m.set('download.record', 'evidence/downloads.ndjson');
  return m;
})();

/** 不入证据包的 raw kind 族（如实声明，防「看起来像全量」的误读）。 */
const NOT_INCLUDED: Array<{ kind: string; reason: string }> = [
  { kind: 'meta.session / meta.seal / meta.integrity', reason: '会话元数据（非证据）：会话要点在 evidence/index.json.session 声明，收尾/完整性事实见 run manifest 与 A 类元数据目录（内网留存、不外发，故本包不写其路径字面量）' },
  { kind: 'console.entry', reason: 'console 通道（16 定案）：本票未纳入证据包介质清单（14 Answer 1 未列）；如需外发须走同一 redactDoc pass 与 schema additive 追记' },
  { kind: 'storage.snapshot', reason: 'storage 通道（16 定案）：同上未纳入；键值多为凭证类高风险面，外发须专门裁定' },
  { kind: 'storage.cookies', reason: 'storage 通道（16 定案）：同上未纳入；cookie 值在 capture 期已指纹化（ADR-0002），外发形态须专门裁定（与 storage.snapshot 同族）' },
  { kind: 'video.seg 文件内容', reason: '视频为视觉介质（体量大、不做自动脱敏）：包内只登记段与时间窗引用，外传前按 review-checklist 人工复核（工单 10 用户裁定）' },
];

// ------------------------------------------------------------------ 类型

export type EvidenceRow = Record<string, unknown>;

export interface EvidenceOptions {
  /** 截图裁剪档：all=全留 / rep-important=身份代表 + important（默认，14 Answer 1）/ reps=仅身份代表。 */
  shots?: 'all' | 'rep-important' | 'reps';
  /** 结构树裁剪档：all=全留（默认）/ reps=仅身份代表。 */
  structs?: 'all' | 'reps';
  /** 整包软上限（字节）；缺省读测试注入点/冻结默认 50MB。 */
  capBytes?: number;
  /** 包内引用上限（endpoints 等长数组）。 */
  packCap?: number;
}

export interface EvidenceMediaEntry {
  /** 行数（ndjson 介质）或文件数（目录介质）。 */
  rows?: number;
  files?: number;
  /** 契约定位（必选 / 按需），供读档方判断「缺失」是裁剪还是异常。 */
  required: string;
  /** 是否实际产出（按需介质无内容时 false——如实，不伪造）。 */
  produced: boolean;
  note?: string;
}

export interface EvidencePackResult {
  indexRel: string;
  /** seq → 包内落点（双写引用解析表；与 `evidence/index.json.seqIndex` 同源）。 */
  seqIndex: Map<number, { file: string; media: string }>;
  media: Record<string, EvidenceMediaEntry>;
  /** 包内文本介质（analysis 相对路径），供审计/清单。 */
  textFiles: string[];
  /** 包内视觉介质（截图/长图，analysis 相对路径）——须能在 review-checklist.md 定位。 */
  visualFiles: string[];
  videoSegments: Array<{ seg: number | null; startMs: number | null; endMs: number | null; size: number | null }>;
  /** 证据包全部文件字节和（含 index.json）。 */
  totalBytes: number;
  softCapBytes: number;
  sizeWarning: string | null;
  counts: { actions: number; network: number; pageStates: number; structs: number; screenshots: number; dom: number; bodyDigests: number; netWs: number; downloads: number; rowsWithoutSeqRef: number };
  /** DOM 骨架是否有任一帧触达 2MB/frame 或 run 级上限（如实透传 raw index）。 */
  domTruncated: boolean;
  /** DOM 骨架实际复制进包的 frame 数 / 原始字节数（票 #65 manifest 用）。 */
  domFrames: number;
  domBytes: number;
  /** 实际写入 evidence/dom 的 JSON 文件数（index + frame）。 */
  domFiles: number;
}

// ------------------------------------------------------------------ 小工具

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}
function seqOf(r: EvidenceRow): number | null {
  return isFiniteNum(r.seq) ? r.seq : null;
}
function strOf(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}
function pageUrlOf(r: EvidenceRow): string | null {
  const p = r.page as { url?: unknown } | null | undefined;
  return p && typeof p === 'object' ? (strOf(p.url) ?? null) : null;
}
function pageTitleOf(r: EvidenceRow): string | null {
  const p = r.page as { title?: unknown } | null | undefined;
  return p && typeof p === 'object' ? (strOf(p.title) ?? null) : null;
}
function jsonDoc<T>(r: EvidenceRow, key: string): T | null {
  const v = r[key];
  return v != null && typeof v === 'object' && !Array.isArray(v) ? (v as T) : null;
}
/** 从源行 `src` 搬运白名单字段到目标行 `dst`（只在有值时搬，不新造、不写 null 占位——prototype 同口径）。 */
function pickRows(dst: EvidenceRow, src: EvidenceRow, keys: string[]): void {
  for (const k of keys) {
    const v = src[k];
    if (v !== undefined && v !== null) dst[k] = v;
  }
}

/** 读 raw 下 blob 文本（只读；拒绝绝对路径与上跳——防越界读取）。 */
function readRawText(runDir: string, rel: string | null): string | null {
  if (!rel || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) return null;
  try {
    return fs.readFileSync(path.join(runDir, 'raw', rel), 'utf8');
  } catch {
    return null;
  }
}

function collectKeys(node: unknown, depth: number): string[] {
  const keys: string[] = [];
  const walk = (n: unknown, prefix: string, d: number): void => {
    if (d > depth || n == null || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      if (n.length) walk(n[0], prefix + '[]', d + 1);
      return;
    }
    for (const [k, v] of Object.entries(n as Record<string, unknown>)) {
      keys.push(prefix ? prefix + '.' + k : k);
      if (v != null && typeof v === 'object') walk(v, prefix ? prefix + '.' + k : k, d + 1);
    }
  };
  walk(node, '', 0);
  return keys.slice(0, 40);
}

function truncateSample(node: unknown): unknown {
  if (node == null || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.slice(0, 3).map(truncateSample);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    out[k] = v != null && typeof v === 'object' ? truncateSample(v) : typeof v === 'string' && v.length > 128 ? v.slice(0, 128) + '…' : v;
  }
  return out;
}

function resolveCapBytes(explicit?: number): number {
  if (isFiniteNum(explicit) && explicit > 0) return explicit;
  const raw = process.env[CAP_ENV];
  if (raw) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return EVIDENCE_SOFT_CAP_BYTES;
}

// ------------------------------------------------------------------ seq → 包内落点

/** seq → {file, media}：单份真值表（双写引用与 seqIndex 声明都由它派生，杜绝两处漂移）。 */
export function buildEvidenceSeqIndex(rows: EvidenceRow[]): Map<number, { file: string; media: string }> {
  const idx = new Map<number, { file: string; media: string }>();
  for (const r of rows) {
    const seq = seqOf(r);
    if (seq == null) continue;
    const kind = strOf(r.kind) ?? '';
    const file = REQUIRED_KIND_FILE.get(kind);
    if (!file) continue;
    const media = ACTION_KIND_SET.has(kind)
      ? 'action'
      : kind === 'snap.mark'
        ? 'page-state'
        : kind === 'net.body'
          ? 'body-digest'
          : kind === 'download.record'
            ? 'download'
            : kind.startsWith('net.ws.')
              ? 'network-ws'
              : 'network';
    idx.set(seq, { file, media });
  }
  return idx;
}

export function evidenceRef(seqIndex: Map<number, { file: string }>, seq: number): string | null {
  const e = seqIndex.get(seq);
  return e ? e.file + '#' + seq : null;
}

/** 一批 seq → 包内引用；超过 cap 时取首 4 + 尾 4（其余同文件可达，两跳结论不受影响）。 */
export function packRefs(
  seqs: number[],
  seqIndex: Map<number, { file: string }>,
  cap: number,
): { refs: string[]; total: number; capped: boolean } {
  const resolve = (s: number): string | null => evidenceRef(seqIndex, s);
  const out: string[] = [];
  if (seqs.length <= cap) {
    for (const s of seqs) {
      const r = resolve(s);
      if (r) out.push(r);
    }
  } else {
    for (const s of seqs.slice(0, 4)) {
      const r = resolve(s);
      if (r) out.push(r);
    }
    for (const s of seqs.slice(-4)) {
      const r = resolve(s);
      if (r && !out.includes(r)) out.push(r);
    }
  }
  return { refs: out, total: seqs.length, capped: seqs.length > cap };
}

// ------------------------------------------------------------------ 主流程

export interface WriteEvidenceArgs {
  runDir: string;
  analysisDir: string;
  runId: string;
  rawCompletedAt: number;
  /** 时间线行（只读；seq 升序由本函数自行确定化）。 */
  rows: EvidenceRow[];
  /** **七清单同一**脱敏引擎实例（同一 pass / 同一生效规则集）。 */
  engine: RedactionEngine;
  loaded: LoadedRules;
  /** M1 身份组代表 seq（截图/结构树裁剪档的「身份代表」依据）。 */
  identityReps?: number[];
  opts?: EvidenceOptions;
}

/** 内存中的待落盘文件（先脱敏、后序列化，字节和可先于 index.json 计算）。 */
interface PendingFile {
  rel: string;
  kind: 'json' | 'ndjson' | 'binary';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  doc?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rows?: any[];
  srcPath?: string;
  /**
   * 无 URL/action 形态的键的兜底介质（默认 struct）。
   * `body-digests.ndjson` 是 raw 网络 body 的内容副本 → `netBody`（KR11/KR12/KR13 为该介质专属键名规则）。
   */
  fallbackMedium?: string;
}

function serializePending(f: PendingFile): { rel: string; bytes: Buffer } {
  if (f.kind === 'binary') return { rel: f.rel, bytes: fs.readFileSync(f.srcPath as string) };
  if (f.kind === 'ndjson') {
    const rows = (f.rows ?? []) as unknown[];
    const text = rows.map((r) => JSON.stringify(r)).join('\n');
    return { rel: f.rel, bytes: Buffer.from(rows.length ? text + '\n' : '', 'utf8') };
  }
  return { rel: f.rel, bytes: Buffer.from(JSON.stringify(f.doc, null, 1) + '\n', 'utf8') };
}

export function writeEvidencePack(args: WriteEvidenceArgs): EvidencePackResult {
  const { runDir, analysisDir, runId, rawCompletedAt, engine, loaded } = args;
  const o: Required<Pick<EvidenceOptions, 'shots' | 'structs' | 'packCap'>> = {
    shots: args.opts?.shots ?? 'rep-important',
    structs: args.opts?.structs ?? 'all',
    packCap: args.opts?.packCap ?? EVIDENCE_PACK_CAP_DEFAULT,
  };
  const softCapBytes = resolveCapBytes(args.opts?.capBytes);
  const rows = [...args.rows].sort((a, b) => (seqOf(a) ?? Number.MAX_SAFE_INTEGER) - (seqOf(b) ?? Number.MAX_SAFE_INTEGER));
  const seqIndex = buildEvidenceSeqIndex(rows);
  const evDir = path.join(analysisDir, 'evidence');
  const structDir = path.join(evDir, 'structs');
  const shotsDir = path.join(evDir, 'screenshots');

  const pending: PendingFile[] = [];
  const textFiles: string[] = [];
  const visualFiles: string[] = [];
  let rowsWithoutSeqRef = 0;

  // ---- 1) actions.ndjson：操作事件行（回答「点击/输入/提交了什么」）----
  const actions: EvidenceRow[] = [];
  for (const r of rows) {
    const kind = strOf(r.kind) ?? '';
    if (!ACTION_KIND_SET.has(kind)) continue;
    const seq = seqOf(r);
    if (seq == null) {
      rowsWithoutSeqRef++;
      continue;
    }
    const row: EvidenceRow = { seq, ts: isFiniteNum(r.ts) ? r.ts : null, kind };
    const page: EvidenceRow = { url: pageUrlOf(r) };
    const title = pageTitleOf(r);
    if (title) page.title = title;
    row.page = page;
    const tgt = jsonDoc<EvidenceRow>(r, 'target');
    if (tgt) {
      const t: EvidenceRow = {};
      pickRows(t, tgt, ['tag', 'name', 'role', 'href', 'ctrlType', 'path', 'action', 'type', 'value']);
      row.target = t;
    }
    pickRows(row, r, ['key', 'valueLen', 'value', 'note', 'ctxText', 'clickCount', 'mods', 'byActionSeq', 'frameDepth', 'valueFp']);
    // submit.fields：**「提交了什么」的唯一证据**（14 Answer 1「操作事件行」的一部分）。
    // 值不做预脱敏——由同一 redactDoc pass（userDataKeys=true，pair-aware）处理。
    if (Array.isArray(r.fields)) {
      row.fields = (r.fields as EvidenceRow[]).map((f) => ({ name: f.name, type: f.type, value: f.value }));
    }
    const tgtUrl = strOf(r.url);
    if (tgtUrl) row.url = tgtUrl;
    actions.push(row);
  }
  pending.push({ rel: 'evidence/actions.ndjson', kind: 'ndjson', rows: actions });
  textFiles.push('evidence/actions.ndjson');

  // ---- 2) network.ndjson：网络元数据行（url query / header 已过规则）----
  const network: EvidenceRow[] = [];
  for (const r of rows) {
    const kind = strOf(r.kind) ?? '';
    if (kind !== 'net.request' && kind !== 'net.response' && kind !== 'net.failed') continue;
    const seq = seqOf(r);
    if (seq == null) {
      rowsWithoutSeqRef++;
      continue;
    }
    const row: EvidenceRow = { seq, ts: isFiniteNum(r.ts) ? r.ts : null, kind, url: strOf(r.url) ?? null };
    const page: EvidenceRow = { url: pageUrlOf(r) };
    row.page = page;
    pickRows(row, r, ['requestId', 'for', 'method', 'resourceType', 'isNavigationRequest', 'status', 'statusText', 'mimeType', 'errorText', 'failureText', 'timing', 'sizes', 'cache', 'byActionSeq', 'noRequestFinished', 'expectedDownload']);
    const headers = jsonDoc<EvidenceRow>(r, 'headers');
    if (headers) row.headers = headers; // headerKeys 靶层脱敏（KR01/KR02/KR03/KR04）
    network.push(row);
  }
  pending.push({ rel: 'evidence/network.ndjson', kind: 'ndjson', rows: network });
  textFiles.push('evidence/network.ndjson');

  // ---- 3) net-ws.ndjson（按需）----
  const wsRows: EvidenceRow[] = [];
  for (const r of rows) {
    const kind = strOf(r.kind) ?? '';
    if (!kind.startsWith('net.ws.')) continue;
    const seq = seqOf(r);
    if (seq == null) {
      rowsWithoutSeqRef++;
      continue;
    }
    const row: EvidenceRow = { seq, ts: isFiniteNum(r.ts) ? r.ts : null, kind, wsUrl: strOf(r.wsUrl) ?? null };
    const page: EvidenceRow = { url: pageUrlOf(r) };
    row.page = page;
    pickRows(row, r, ['direction', 'opcode', 'size', 'truncated', 'handshakeStatus', 'src', 'tsSrc', 'byActionSeq']);
    const payload = jsonDoc<EvidenceRow>(r, 'payload');
    if (payload && kind === 'net.ws.frame') {
      const txt = strOf(payload.text);
      if (txt != null) {
        const p = String(txt);
        row.payloadTruncated = p.length > 200;
        row.payload = { text: p.slice(0, 200) };
      }
    }
    wsRows.push(row);
  }

  // ---- 4) body-digests.ndjson（按需）：键结构 + 截断采样（过 netBody 脱敏）----
  const bodyDigests: EvidenceRow[] = [];
  for (const r of rows) {
    if (strOf(r.kind) !== 'net.body') continue;
    const seq = seqOf(r);
    if (seq == null) {
      rowsWithoutSeqRef++;
      continue;
    }
    const ref = jsonDoc<{ file?: unknown }>(r, 'ref');
    const text = readRawText(runDir, ref ? strOf(ref.file) : null);
    const size = jsonDoc<{ decoded?: unknown }>(r, 'size');
    const digest: EvidenceRow = { truncated: r.truncated === true };
    digest.origBytes = isFiniteNum(size?.decoded) ? size!.decoded : text ? text.length : null;
    if (text != null) {
      let parsed: unknown = null;
      let isJsonDoc = false;
      try {
        parsed = JSON.parse(text);
        isJsonDoc = true;
      } catch {
        isJsonDoc = false;
      }
      if (isJsonDoc) {
        // 【dynamic-key 安全轮】内容副本的**用户数据键域**：动态/映射键（键名自身命中值形态，
        // 或位于凭证/会话/接口密钥容器内）改写为确定性指纹代理（engine 声明式入口，同一
        // 指纹体系）。`digest.keys[]` 与 `digest.sample` 均由**改名后**的对象派生——同源
        // 保证代理名同时出现在两处，且原键不再出现在任何一处。
        engine.redactUserDataKeys(parsed, {
          file: 'evidence/body-digests.ndjson',
          pointer: '/rows/' + String(bodyDigests.length) + '/digest/sample',
          medium: 'netBody',
          evidence: [seq],
        });
        digest.keys = collectKeys(parsed, 3);
        digest.sample = truncateSample(parsed);
      } else {
        digest.sampleText = text.slice(0, 2048);
        digest.sampleBytes = Math.min(text.length, 2048);
      }
    } else {
      digest.note = 'body 内容不可读（blob 缺失/越界 ref）——如实标注，不伪造摘要';
    }
    const row: EvidenceRow = { seq, ts: isFiniteNum(r.ts) ? r.ts : null, kind: 'net.body', for: strOf(r.for) ?? null, dir: strOf(r.dir) ?? null, url: strOf(r.url) ?? null, resourceType: strOf(r.resourceType) ?? null, mimeType: strOf(r.mimeType) ?? null, digest };
    pickRows(row, r, ['forSeq', 'truncated', 'range', 'sha256']);
    bodyDigests.push(row);
  }

  // ---- 5) downloads.ndjson（按需）：下载记录元数据（内容不进包，15 定案）----
  const downloads: EvidenceRow[] = [];
  for (const r of rows) {
    if (strOf(r.kind) !== 'download.record') continue;
    const seq = seqOf(r);
    if (seq == null) {
      rowsWithoutSeqRef++;
      continue;
    }
    const rawName = strOf(r.suggestedFilename) ?? '';
    const row: EvidenceRow = {
      seq,
      ts: isFiniteNum(r.ts) ? r.ts : null,
      kind: 'download.record',
      downloadId: strOf(r.downloadId) ?? null,
      url: strOf(r.url) ?? null,
      // 【强制接缝 2】权威值 = organize（export-time）10 值规则掩码。
      // capture 期 previewRedactedFilename 只覆盖手机号/IPv4 两类形态，**不得**作为最终脱敏结果
      // （PROGRESS §3.1 `suggestedFilenameRedacted` 残留行 / schema 工单 10 追记⑤）。
      suggestedFilenameRedacted: rawName ? engine.redactFilename(rawName) : null,
      suggestedFilenameRedactedSource: 'organize-export-time',
      contentIncluded: false, // 下载文件内容不外发（15 定案）
    };
    pickRows(row, r, ['sourceType', 'state', 'ext', 'triggerSeq', 'requestSeq', 'requestResourceType', 'size', 'sha256', 'magicBytes', 'follows', 'stage', 'error', 'textHeadSample']);
    downloads.push(row);
  }

  // ---- 6) 快照锚点层（structs/ + screenshots/ + page-states.ndjson）----
  const snaps = rows.filter((r) => strOf(r.kind) === 'snap.mark');
  const repSet = new Set(args.identityReps ?? []);
  const wantStruct = (seq: number): boolean => o.structs === 'all' || repSet.has(seq);
  const wantShot = (seq: number, important: boolean): boolean => {
    if (o.shots === 'all') return true;
    if (o.shots === 'reps') return repSet.has(seq);
    return repSet.has(seq) || important;
  };
  const structCopied = new Set<string>();
  const shotCopied = new Set<string>();
  const domCopied = new Set<string>();
  const domFramesCopied = new Map<string, number>();
  const domBytesCopied = new Map<string, number>();
  let domTruncated = false;
  const snapshotIdOf = (r: EvidenceRow, fallbackSeq: number): string => strOf(r.snapshotId) ?? 'snap-' + String(fallbackSeq).padStart(5, '0');

  // 视觉/结构副本落空原因（如实区分，票 16 验收 NOTE 收口）：裁剪档决定不留 = crop-policy；
  // blob 缺失/不可读 = blob-missing；信封形态无法识别（如旧版扁平 `{file}` 而非冻结的 `{ref:{file}}`）
  // = envelope-unrecognized。三者对外含义不同，不得一律标成裁剪档（「缺失须明确表达」）。
  const omitStructReason = new Map<string, 'crop-policy' | 'blob-missing' | 'envelope-unrecognized'>();
  const omitShotReason = new Map<string, 'crop-policy' | 'blob-missing' | 'envelope-unrecognized'>();
  const omitLongShotReason = new Map<string, 'crop-policy' | 'blob-missing' | 'envelope-unrecognized'>();
  const omitDomReason = new Map<string, 'blob-missing' | 'envelope-unrecognized' | 'run-cap' | 'capture-error'>();

  // 先复制结构树与截图（page-states 引用只指向实际入包文件）
  for (const r of snaps) {
    const seq = seqOf(r) ?? 0;
    const sid = snapshotIdOf(r, seq);
    const important = r.important === 1 || r.important === true;
    const stNode = jsonDoc<EvidenceRow>(r, 'struct');
    const stRef = jsonDoc<{ file?: unknown }>(stNode ?? {}, 'ref');
    if (stNode == null) {
      /* 该快照无 struct 字段：page-states 行也不写 struct，无需记原因 */
    } else if (!wantStruct(seq)) {
      omitStructReason.set(sid, 'crop-policy');
    } else if (!stRef || !strOf(stRef.file)) {
      omitStructReason.set(sid, 'envelope-unrecognized'); // 信封无 ref.file（旧版扁平 {file} 或异常）
    } else if (!structCopied.has(sid)) {
      const abs = path.join(runDir, 'raw', strOf(stRef.file) as string);
      try {
        const doc = JSON.parse(fs.readFileSync(abs, 'utf8')) as unknown;
        pending.push({ rel: 'evidence/structs/' + sid + '.json', kind: 'json', doc });
        textFiles.push('evidence/structs/' + sid + '.json');
        structCopied.add(sid);
      } catch {
        omitStructReason.set(sid, 'blob-missing'); // 结构文件缺失/不可读：如实标原因
      }
    }
    // DOM 骨架（票 #65）：raw 是 A 类暂存；B 类落点 evidence/dom/<snapId>/<frameRef>.json（+ index.json）。
    // 骨架本身已在 capture 期移除文本/脚本/输入值/URL 属性；此处再过同一 redactDoc pass 作 defense-in-depth。
    const dbNode = jsonDoc<EvidenceRow>(r, 'domBundle');
    if (dbNode) {
      if (dbNode.enabled !== true) {
        /* 通道未开启：不写 page-states 引用 */
      } else if (dbNode.skipped === true) {
        omitDomReason.set(sid, dbNode.reason === 'run-cap' ? 'run-cap' : 'capture-error');
      } else if (dbNode.error) {
        omitDomReason.set(sid, 'capture-error');
      } else {
        const indexRel = strOf(dbNode.index);
        const rawDirRel = strOf(dbNode.dir);
        if (!indexRel || !rawDirRel) {
          omitDomReason.set(sid, 'envelope-unrecognized');
        } else if (!domCopied.has(sid)) {
          try {
            const rawIndexAbs = path.join(runDir, 'raw', indexRel);
            const idx = JSON.parse(fs.readFileSync(rawIndexAbs, 'utf8')) as EvidenceRow;
            const frames = Array.isArray(idx.frames) ? (idx.frames as EvidenceRow[]) : [];
            const outFrames: EvidenceRow[] = [];
            let copiedBytes = 0;
            let copiedFrames = 0;
            for (const fr of frames) {
              const file = strOf(fr.file);
              const status = strOf(fr.status) ?? 'captured';
              if (status !== 'captured' || !file || file.includes('..') || path.isAbsolute(file)) {
                outFrames.push({ ...fr, file: null });
                continue;
              }
              const rawAbs = path.join(runDir, 'raw', rawDirRel, file);
              try {
                const doc = JSON.parse(fs.readFileSync(rawAbs, 'utf8')) as unknown;
                const rel = 'evidence/dom/' + sid + '/' + file;
                engine.redactDoc(doc, rel, {});
                pending.push({ rel, kind: 'json', doc });
                textFiles.push(rel);
                copiedBytes += fs.statSync(rawAbs).size;
                copiedFrames++;
                outFrames.push({ ...fr, file });
              } catch {
                outFrames.push({ ...fr, file: null, error: 'blob-missing' });
              }
            }
            const outIndex: EvidenceRow = { ...(idx as EvidenceRow), frames: outFrames };
            if (outIndex.truncated === true) domTruncated = true;
            const relIndex = 'evidence/dom/' + sid + '/index.json';
            engine.redactDoc(outIndex, relIndex, {});
            pending.push({ rel: relIndex, kind: 'json', doc: outIndex });
            textFiles.push(relIndex);
            domCopied.add(sid);
            domFramesCopied.set(sid, copiedFrames);
            domBytesCopied.set(sid, copiedBytes);
          } catch {
            omitDomReason.set(sid, 'blob-missing');
          }
        }
      }
    }
    const shotNode = jsonDoc<EvidenceRow>(r, 'shot');
    const shotRef = jsonDoc<{ file?: unknown }>(shotNode ?? {}, 'ref');
    if (shotNode == null) {
      /* 无 shot 字段 */
    } else if (!wantShot(seq, important)) {
      omitShotReason.set(sid, 'crop-policy');
    } else if (!shotRef || !strOf(shotRef.file)) {
      omitShotReason.set(sid, 'envelope-unrecognized');
    } else if (!shotCopied.has(path.basename(strOf(shotRef.file) as string))) {
      const rel = strOf(shotRef.file) as string;
      const base = path.basename(rel);
      try {
        const src = path.join(runDir, 'raw', rel);
        if (fs.statSync(src).isFile()) {
          pending.push({ rel: 'evidence/screenshots/' + base, kind: 'binary', srcPath: src });
          visualFiles.push('evidence/screenshots/' + base);
          shotCopied.add(base);
        } else {
          omitShotReason.set(sid, 'blob-missing');
        }
      } catch {
        omitShotReason.set(sid, 'blob-missing'); // 缺失/不可读：如实标原因
      }
    }
    // 长图（07 定案 longShot.chunks[]）：与视口图同一裁剪档；原因独立追踪（不得沿用视口图 map——
    // 「长图 chunk blob 缺失」与「视口图裁剪」是两回事，误标会重演 note1 那类错误原因）。
    const longShot = jsonDoc<{ chunks?: Array<{ index?: unknown; ref?: { file?: unknown } }> }>(r, 'longShot');
    for (const c of longShot?.chunks ?? []) {
      const rel = strOf(c.ref?.file);
      if (!rel) {
        if (!omitLongShotReason.has(sid)) omitLongShotReason.set(sid, 'envelope-unrecognized');
        continue;
      }
      if (!wantShot(seq, important)) {
        if (!omitLongShotReason.has(sid)) omitLongShotReason.set(sid, 'crop-policy');
        continue;
      }
      const base = path.basename(rel);
      try {
        const src = path.join(runDir, 'raw', rel);
        if (fs.statSync(src).isFile()) {
          pending.push({ rel: 'evidence/screenshots/' + base, kind: 'binary', srcPath: src });
          visualFiles.push('evidence/screenshots/' + base);
          shotCopied.add(base);
        } else {
          omitLongShotReason.set(sid, 'blob-missing');
        }
      } catch {
        omitLongShotReason.set(sid, 'blob-missing'); // 缺失/不可读：如实标原因
      }
    }
  }

  // page-states.ndjson：每 kept 快照一行（seq/snapshotId/why/important/page/stable + 引用）
  const pageStates: EvidenceRow[] = [];
  for (const r of snaps) {
    const seq = seqOf(r);
    if (seq == null) {
      rowsWithoutSeqRef++;
      continue;
    }
    const sid = snapshotIdOf(r, seq);
    const important = r.important === 1 || r.important === true;
    const row: EvidenceRow = { seq, ts: isFiniteNum(r.ts) ? r.ts : null, kind: 'snap.mark', snapshotId: sid, why: strOf(r.why) ?? null, important };
    const page: EvidenceRow = { url: pageUrlOf(r) };
    const title = pageTitleOf(r);
    if (title) page.title = title;
    row.page = page;
    const stable = jsonDoc<EvidenceRow>(r, 'stable');
    if (stable) {
      const s: EvidenceRow = {};
      pickRows(s, stable, ['waitMs', 'readyState']);
      if (Object.keys(s).length) row.stable = s;
    }
    pickRows(row, r, ['byActionSeq', 'valueFp']);
    if (jsonDoc<EvidenceRow>(r, 'shot')) {
      row.shot = shotCopied.has(sid + '-v.png')
        ? { ref: 'evidence/screenshots/' + sid + '-v.png' }
        : { omittedInBundle: true, policy: o.shots, reason: omitShotReason.get(sid) ?? 'crop-policy' };
    }
    const longShot = jsonDoc<{ chunkCount?: unknown; chunks?: Array<{ index?: unknown; ref?: { file?: unknown } }> }>(r, 'longShot');
    if (longShot) {
      const chunks = (longShot.chunks ?? [])
        .map((c) => ({ index: isFiniteNum(c.index) ? c.index : null, ref: strOf(c.ref?.file) ? 'evidence/screenshots/' + path.basename(strOf(c.ref?.file) as string) : null }))
        .filter((c) => c.ref && shotCopied.has(path.basename(c.ref)));
      row.longShot = chunks.length
        ? { chunkCount: isFiniteNum(longShot.chunkCount) ? longShot.chunkCount : chunks.length, chunks }
        : { omittedInBundle: true, policy: o.shots, reason: omitLongShotReason.get(sid) ?? 'crop-policy', chunkCount: isFiniteNum(longShot.chunkCount) ? longShot.chunkCount : null };
    }
    if (jsonDoc<EvidenceRow>(r, 'struct')) {
      row.struct = structCopied.has(sid)
        ? { ref: 'evidence/structs/' + sid + '.json' }
        : { omittedInBundle: true, policy: o.structs, reason: omitStructReason.get(sid) ?? 'crop-policy' };
    }
    const db = jsonDoc<EvidenceRow>(r, 'domBundle');
    if (db) {
      row.domBundle = domCopied.has(sid)
        ? {
            ref: 'evidence/dom/' + sid + '/index.json',
            frames: domFramesCopied.get(sid) ?? 0,
            bytes: domBytesCopied.get(sid) ?? 0,
            truncated: db.truncated === true,
          }
        : { omittedInBundle: true, reason: omitDomReason.get(sid) ?? 'capture-error' };
    }
    pageStates.push(row);
  }
  pending.push({ rel: 'evidence/page-states.ndjson', kind: 'ndjson', rows: pageStates });
  textFiles.push('evidence/page-states.ndjson');

  // ---- 7) 按需介质落盘（有内容才产出；无内容如实不产出）----
  if (bodyDigests.length) {
    // body 内容是 raw 网络 body 的副本 → 键名按 netBody 判定（KR11/KR12/KR13 为该介质专属规则；
    // 落 struct 兜底会使 body 内的 session/token/secret 键值明文穿透——独立审查后实证并修复）。
    pending.push({ rel: 'evidence/body-digests.ndjson', kind: 'ndjson', rows: bodyDigests, fallbackMedium: 'netBody' });
    textFiles.push('evidence/body-digests.ndjson');
  }
  if (wsRows.length) {
    // WS 帧载荷 = raw 网络内容副本 → 键名按 netBody 判定（帧 payload 常为 JSON，经 JSON 感知递归；
    // 落 struct 兜底会使会话/凭证键明文穿透——独立审查后实证并修复）。
    pending.push({ rel: 'evidence/net-ws.ndjson', kind: 'ndjson', rows: wsRows, fallbackMedium: 'netBody' });
    textFiles.push('evidence/net-ws.ndjson');
  }
  if (downloads.length) {
    // 下载 textHeadSample 截取自 raw 响应体（网络内容副本）→ 键名按 netBody 判定（同上）。
    pending.push({ rel: 'evidence/downloads.ndjson', kind: 'ndjson', rows: downloads, fallbackMedium: 'netBody' });
    textFiles.push('evidence/downloads.ndjson');
  }

  // ---- 8) 同一 redactDoc pass（七清单同一引擎、同一生效规则集）----
  //      ndjson 以 `{rows}` 包装整体过 pass（`redactDoc` 可能返回新数组，故 pass 后**回读** wrapper.rows
  //      ——直接读闭包里的旧数组引用会拿到未脱敏的原值，是实证过的陷阱）。
  //      where 指针约定（additive 扩展 redaction.ts 的 `<file>#<RFC6901 pointer>` 契约）：
  //      **ndjson 介质**的逻辑文档 = 其行数组，故指针形如 `<file>#/rows/<行下标>/<字段…>`
  //      （消费方可按「读第 i 行 → 按余下 pointer 下钻」程序化回查，见 organize-redaction.test.ts helper）。
  for (const f of pending) {
    if (f.kind === 'ndjson') {
      const wrapper: { rows: EvidenceRow[] } = { rows: f.rows ?? [] };
      engine.redactDoc(wrapper, f.rel, { userDataKeys: true, headerKeys: true, fallbackMedium: f.fallbackMedium });
      f.rows = wrapper.rows;
    } else if (f.kind === 'json') {
      engine.redactDoc(f.doc, f.rel, { userDataKeys: true, fallbackMedium: f.fallbackMedium });
    }
  }

  // ---- 9) 视频段引用（视觉介质：只登记存在与时间窗，不写 raw 路径、不复制字节）----
  const videoSegments: EvidencePackResult['videoSegments'] = [];
  for (const r of rows) {
    if (strOf(r.kind) !== 'video.seg') continue;
    videoSegments.push({
      seg: isFiniteNum(r.seg) ? r.seg : null,
      startMs: isFiniteNum(r.startMs) ? r.startMs : null,
      endMs: isFiniteNum(r.endMs) ? r.endMs : null,
      size: isFiniteNum(r.size) ? r.size : null,
    });
  }

  // ---- 10) 序列化 + 字节测量（先算媒体字节和，再把 size 写进 index.json——一次落盘）----
  const serialized = pending.map(serializePending);
  const mediaBytes = serialized.reduce((s, f) => s + f.bytes.length, 0);

  const kindsByFile: Record<string, { kinds: string[]; rows: number; min: number; max: number }> = {};
  for (const r of rows) {
    const seq = seqOf(r);
    if (seq == null) continue;
    const e = seqIndex.get(seq);
    if (!e) continue;
    const cur = kindsByFile[e.file] ?? { kinds: [], rows: 0, min: seq, max: seq };
    const kind = strOf(r.kind) ?? '';
    if (!cur.kinds.includes(kind)) cur.kinds.push(kind);
    cur.rows++;
    cur.min = Math.min(cur.min, seq);
    cur.max = Math.max(cur.max, seq);
    kindsByFile[e.file] = cur;
  }
  const seqIndexDoc: Record<string, { kinds: string[]; rows: number; seqRange: [number, number]; media: string }> = {};
  for (const [file, v] of Object.entries(kindsByFile)) {
    // 只声明**实际产出**的文件（按需介质无内容时不虚报）
    if (v.rows === 0) continue;
    const media = seqIndex.get(v.min)?.media ?? 'unknown';
    seqIndexDoc[path.basename(file)] = { kinds: [...v.kinds].sort(), rows: v.rows, seqRange: [v.min, v.max], media };
  }

  const session = rows.find((r) => strOf(r.kind) === 'meta.session');
  const sealRow = [...rows].reverse().find((r) => strOf(r.kind) === 'meta.seal');
  const examplePsSeq = pageStates.length ? (seqOf(pageStates[0]) as number) : null;

  const media: Record<string, EvidenceMediaEntry> = {
    'actions.ndjson': { rows: actions.length, required: '必选（回答「点击/输入/提交了什么」；含 action.submit.fields 与 action.note）', produced: true },
    'network.ndjson': { rows: network.length, required: '必选（回答「网络发生了什么」；url query 与 header 已过同一脱敏 pass）', produced: true },
    'page-states.ndjson': { rows: pageStates.length, required: '必选（页面状态锚点：每 kept 快照一行，截图/结构树引用的桥）', produced: true },
    'structs/': { files: structCopied.size, required: '必选（回答「页面有哪些组件」；struct-v0.1 文本已过脱敏；明细在页面状态行引用）', produced: structCopied.size > 0, note: 'policy=' + o.structs },
    'screenshots/': { files: shotCopied.size, required: '必选（回答「页面看起来怎样」；视觉介质不做自动脱敏，走 redaction/review-checklist.md 人工复核）', produced: shotCopied.size > 0, note: 'policy=' + o.shots + '（视口图 + 长图）' },
    'dom/': { files: domCopied.size, required: '按需（DOM 骨架 dom-skeleton/v1；默认关，仅 --also-dom-bundle 时产出；无文本/值/脚本/URL 凭据）', produced: domCopied.size > 0, note: '每快照一目录：index.json + <frameRef>.json' },
    'body-digests.ndjson': { rows: bodyDigests.length, required: '按需（网络 body 摘要：键结构 + 截断采样，已过 netBody 脱敏；raw 无 net.body 行时不产出）', produced: bodyDigests.length > 0 },
    'net-ws.ndjson': { rows: wsRows.length, required: '按需（WebSocket 帧介质；raw 无 net.ws.* 行时不产出）', produced: wsRows.length > 0 },
    'downloads.ndjson': { rows: downloads.length, required: '按需（下载记录元数据；文件内容不进包 contentIncluded=false；raw 无 download.record 行时不产出）', produced: downloads.length > 0 },
  };

  const withinCap = mediaBytes <= softCapBytes;
  const entryCount = seqIndex.size;
  const indexDoc: Record<string, unknown> = {
    v: 1,
    kind: 'b-archive.evidence.index',
    schema: 'docs/schema-v0.1.md CHANGELOG 票 16 追记（证据包落点与 evidence 双写语义；ADR-0003 兑现）',
    runId,
    generatedAt: rawCompletedAt,
    rawCompletedAt,
    selfContained: true,
    note:
      '本证据包是 A 类（raw/）的**已脱敏副本**：不依赖 raw/ 即可复核七清单的每条结论（两跳以内）。' +
      '视觉介质（截图/长图/视频）不做自动脱敏，外传前按 redaction/review-checklist.md 逐张人工过目。' +
      '包内不写任何 raw/ 路径字面量，也不写宿主绝对路径。按需介质无内容时如实不产出（见 media[].produced）。',
    session: session
      ? {
          targetUrl: strOf(session.targetUrl),
          startedAt: isFiniteNum(session.ts) ? session.ts : null,
          sealedAt: sealRow && isFiniteNum(sealRow.ts) ? sealRow.ts : null,
          timelineRows: rows.length,
        }
      : null,
    navigation: [
      '读档路径 A（两跳）：analysis/index.json → 七清单条目内嵌 evidencePack（如 ' +
        (examplePsSeq != null ? 'evidence/page-states.ndjson#' + examplePsSeq : 'evidence/page-states.ndjson#<seq>') +
        '）→ 打开该文件按 seq 定位。',
      '读档路径 B（两跳）：analysis/index.json → evidence/index.json（本文件：介质表 + seqIndex）→ 具体介质文件。',
      '不确定某 seq 属于哪个文件时：查本文件 seqIndex（每文件声明的 kinds 与 seqRange）。',
      'evidence=[seq] 是 A 类内网溯源锚（本包同时携带其副本，故同样可达）；evidencePack=["evidence/<file>#<seq>"] 是外发必达引用。',
    ],
    media,
    seqIndex: seqIndexDoc,
    notIncluded: NOT_INCLUDED,
    video: videoSegments.length
      ? {
          count: videoSegments.length,
          segments: videoSegments,
          note: '视频段为视觉介质（体量大、不做自动脱敏）：包内不复制字节、不写 raw 路径，只登记段与时间窗；外传前按 redaction/review-checklist.md 逐段人工复核（时间窗可定位）。',
        }
      : { count: 0, note: '本 run 无 video.seg 行（形态预留：有视频时登记段与时间窗，走人工复核）' },
    redaction: {
      // 【强制接缝 3】同源兑现：证据包与七清单走同一 redactDoc pass、同一生效规则集；
      // 本指纹 = 引擎指纹（与 redaction/rules.json.rulesFingerprint 同值，非复制副本）。
      rulesFile: 'redaction/rules.json',
      rulesFingerprint: engine.fingerprint,
      profile: loaded.ruleset.profile,
      reviewChecklist: 'redaction/review-checklist.md',
      captureEngineEquivalence: {
        relation: 'same-source-registered',
        ruleId: 'KR00',
        captureSecretKeyWordlist: SECRET_KEY_RE_SOURCE,
        note: '证据包文本介质与七清单同一 pass（同一引擎实例）；KR00 与 capture-time 引擎统一秘密键词表逐字同源（见 redaction/rules.json）。',
      },
      note: '证据包文本介质（actions/network/page-states/structs/body-digests/net-ws/downloads/dom）全部经 export-time redactDoc pass；网络行 headers 走 headerKey 靶层，submit.fields 走 pair-aware（name 决定 value 规则）。截图/长图/视频不做自动脱敏。DOM 骨架不含文本/值/脚本/URL 属性。',
    },
    size: {
      measuredBytes: mediaBytes,
      softCapBytes,
      // 冻结默认值恒如实上报（测试注入小阈值时 softCapBytes 为注入值，本字段仍为 50MB 拍板值）
      softCapDefaultBytes: EVIDENCE_SOFT_CAP_BYTES,
      withinCap,
      warning: withinCap
        ? null
        : `整包 ${mediaBytes} 字节超过软上限 ${softCapBytes} 字节：请切裁剪档（organize --evidence-shots reps --evidence-structs reps，或 --evidence-shots rep-important），本包未做任何静默截断。`,
    },
    stats: { timelineRows: rows.length, evidenceEntries: entryCount, rowsWithoutSeqRef, files: serialized.length + 1 },
  };
  engine.redactDoc(indexDoc, 'evidence/index.json', {});

  // ---- 11) 落盘（json / ndjson / 二进制副本）----
  fs.mkdirSync(evDir, { recursive: true });
  fs.mkdirSync(structDir, { recursive: true });
  fs.mkdirSync(shotsDir, { recursive: true });
  let totalBytes = 0;
  const seenRel = new Set<string>();
  for (const f of serialized) {
    if (seenRel.has(f.rel)) continue;
    seenRel.add(f.rel);
    const abs = path.join(analysisDir, f.rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.bytes);
    totalBytes += f.bytes.length;
  }
  const indexBytes = Buffer.from(JSON.stringify(indexDoc, null, 1) + '\n', 'utf8');
  fs.writeFileSync(path.join(evDir, 'index.json'), indexBytes);
  totalBytes += indexBytes.length;

  return {
    indexRel: 'evidence/index.json',
    seqIndex,
    media,
    textFiles,
    visualFiles: [...new Set(visualFiles)].sort(),
    videoSegments,
    totalBytes,
    softCapBytes,
    sizeWarning: withinCap ? null : (indexDoc.size as { warning: string }).warning,
    counts: {
      actions: actions.length,
      network: network.length,
      pageStates: pageStates.length,
      structs: structCopied.size,
      screenshots: shotCopied.size,
      dom: domCopied.size,
      bodyDigests: bodyDigests.length,
      netWs: wsRows.length,
      downloads: downloads.length,
      rowsWithoutSeqRef,
    },
    domTruncated,
    domFrames: [...domFramesCopied.values()].reduce((n, x) => n + x, 0),
    domBytes: [...domBytesCopied.values()].reduce((n, x) => n + x, 0),
    domFiles: domCopied.size + [...domFramesCopied.values()].reduce((n, x) => n + x, 0),
  };
}

// ------------------------------------------------------------------ evidence 双写（七清单）

export interface DoubleWriteTargets {
  pages?: EvidenceRow;
  flows?: EvidenceRow;
  endpoints?: EvidenceRow;
  correlation?: EvidenceRow;
  snapshots?: EvidenceRow;
  coverage?: EvidenceRow;
}

/**
 * `evidence` 字段**双写**（ADR-0003 第 2 条 / 14 Answer 4）：
 *  - 既有 `evidence:[seq]`（内网溯源）**原样保留**；
 *  - 新增 `evidencePack:["evidence/<file>#<seq>",…]`（外发必达，两跳以内）；
 *  - 长数组附 `evidencePackTotal` / `evidencePackCapped`（上限内取首 4 + 尾 4，其余 seq 同文件可达）；
 *  - correlation 逐条 `actionPack` / `reqPack`（+ reverse 的 `respPack`/`snapPack`，additive）。
 */
export function applyEvidenceDoubleWrite(targets: DoubleWriteTargets, seqIndex: Map<number, { file: string }>, packCap: number = EVIDENCE_PACK_CAP_DEFAULT): Record<string, number> {
  const report = { arrays: 0, refs: 0, packs: 0, capped: 0 };
  const seqArr = (v: unknown): number[] => (Array.isArray(v) ? v.filter(isFiniteNum) : []);
  const writeArray = (entry: EvidenceRow, key: string, cap: number): void => {
    const seqs = seqArr(entry[key]);
    if (!seqs.length) return;
    const { refs, total, capped } = packRefs(seqs, seqIndex, cap);
    entry.evidencePack = refs;
    entry.evidencePackTotal = total;
    if (capped) {
      entry.evidencePackCapped = true;
      report.capped++;
    }
    report.arrays++;
    report.refs += refs.length;
  };

  for (const pg of (targets.pages?.pages as EvidenceRow[] | undefined) ?? []) writeArray(pg, 'evidence', Infinity);
  for (const fl of (targets.flows?.flows as EvidenceRow[] | undefined) ?? []) {
    writeArray(fl, 'evidence', Infinity);
    for (const st of (fl.steps as EvidenceRow[] | undefined) ?? []) writeArray(st, 'evidence', Infinity);
  }
  for (const ep of (targets.endpoints?.endpoints as EvidenceRow[] | undefined) ?? []) writeArray(ep, 'evidence', packCap);
  for (const g of (targets.snapshots?.groups as EvidenceRow[] | undefined) ?? []) writeArray(g, 'evidence', Infinity);
  for (const d of (targets.coverage?.discovery as EvidenceRow[] | undefined) ?? []) writeArray(d, 'seenInSnaps', Infinity);

  const corr = targets.correlation;
  if (corr) {
    for (const listName of ['forward', 'reverse', 'chains']) {
      for (const c of (corr[listName] as EvidenceRow[] | undefined) ?? []) {
        writeArray(c, 'evidence', Infinity);
        const actionSeq = c.actionSeq;
        if (isFiniteNum(actionSeq)) {
          const r = evidenceRef(seqIndex, actionSeq);
          if (r) {
            c.actionPack = r;
            report.packs++;
          }
        }
        const reqSeq = c.reqSeq;
        if (isFiniteNum(reqSeq)) {
          const r = evidenceRef(seqIndex, reqSeq);
          if (r) {
            c.reqPack = r;
            report.packs++;
          }
        }
        // chains 的另外两环（respSeq/snapSeq）不单独出 `<ring>Pack` 字段：它们已随 `evidence[]`
        // 整体双写进 `evidencePack`（定案 4 字面只要求 actionPack/reqPack），避免重复引用面。
      }
    }
  }
  return report;
}

/** 供测试/审计的只读辅助（非生产路径）。 */
export const __test = { readRawText, resolveCapBytes };
