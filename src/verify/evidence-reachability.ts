/**
 * verify/evidence-reachability.ts — 票 16：证据包自包含断言（ADR-0003 三判据的可执行形态）
 *
 * 判据（ADR-0003）：**必须可访问 / 必须自洽 / 两跳以内可读到**。
 * 逐项检查 A–H（以原型 `prototypes/14-evidence-bundle/assert-evidence-reachable.js` 的实际检查项
 * 为准，票面措辞「A–H」按本实现落地）：
 *   A. 入口声明：`analysis/index.json` 有 `selfContained:true`、`entries.evidence`、`evidence.index`
 *      指向存在的 `evidence/index.json`；证据包 index 自身声明 `selfContained:true`。
 *   B. 双写可达：七清单每条 `evidencePack` / `actionPack` / `reqPack` / `respPack` / `snapPack`
 *      引用 `evidence/<file>#<seq>` → 文件存在且该 seq 行确实在该文件中（悬空 = 0）。
 *   B2. 数字 seq 引用可达：七清单 + 入口 + 证据包入口里**直接写着数字 seq** 的字段
 *      （`evidence[]` / `snaps[]` / `seenInSnaps[]` / `*Seq` / `seqs[]` / `interactionSeqs[]` 等）
 *      必须能在包内 ndjson 解析到（防「清单说有证据、包内无正文」的悬空复发）。
 *   B3. action.* 覆盖齐全：`flows.step.actions{}` 与 `coverage.interactions[]` 引用的动作种类
 *      必须在包内 `actions.ndjson` 有对应行（`change`/`submit`/`note` 不得缺）。
 *   C. 视觉锚点：`page-states.ndjson` 每行 `shot`/`struct`/`longShot.chunks[]` 引用在包内真实存在。
 *   D. 复核定位：`screenshots/` 内每个文件都能在 `redaction/review-checklist.md` 中被定位（10 定案衔接）；
 *      证据包登记的视频段按时间窗同样可在清单定位。
 *   E. 无 A 类依赖：全部文本文件中不得出现 `raw/(blobs|timeline|meta|logs)` 实指路径，也不得出现
 *      宿主绝对路径（盘符路径）。
 *   F. seq 索引自洽：`evidence/index.json.seqIndex` 声明的文件、行数、seq 区间与实际文件内容一致。
 *   G. 脱敏完整性抽查（七清单 + 证据包文本层）：JWT 三段式 / Bearer 凭证 / 会话参数明文原值三类形态零命中。
 *   H. raw→包 kind 覆盖（系统性守卫）：枚举 raw 全部 kind，对契约必发集（action.* / net.request|response|failed /
 *      net.body / net.ws.* / snap.mark / download.record）断言「raw 存在 ⇒ 包内存在且 seq 可解析」。
 *      需 `opts.rawTimeline` 提供 A 类时间线，未提供则该项 SKIP（不判 FAIL）。
 *
 * **断言必须配反向用例证明非真空**（票面第 9 条；见 `tests/organize-evidence.test.ts` 的反向用例组：
 * 删截图 / 坏 seq / raw 路径注入 / 丢 kind / 篡改 seqIndex / 清单缺行 / 数字 seq 悬空，逐条抓到）。
 *
 * 用法：
 *   node dist/src/verify/evidence-reachability.js <analysisDir> [--raw <runDir>/raw/timeline.ndjson]
 *   const r = assertEvidenceReachable(analysisDir, { rawTimeline });   // 供票 18/19 复用
 */
import fs from 'fs';
import path from 'path';
import { REQUIRED_KIND_FILE } from '../organize/evidence';

export interface EvidenceCheck {
  name: string;
  /** null = 未验证（如未提供 rawTimeline 的 H 项），不参与判定。 */
  pass: boolean | null;
  detail: string;
}

export interface EvidenceReachabilityResult {
  pass: boolean;
  analysisDir: string;
  checks: EvidenceCheck[];
  danglingRefs: Array<{ from: string; ref: string; reason: string }>;
  seqRefDangling: Array<{ from: string; seq: number; reason: string }>;
  actionKindMismatches: Array<{ from: string; kind: string; declared: number; bundleRows: number; reason: string }>;
  unanchoredShots: Array<{ seq: number | null; ref: string }>;
  unlistedScreenshots: string[];
  rawPointerHits: Array<{ file: string; hits: string[] }>;
  hostPathHits: Array<{ file: string; hits: string[] }>;
  seqIndexMismatches: Array<Record<string, unknown>>;
  secretShapedHits: Array<{ file: string; shape: string; samples: string[] }>;
  rawKindsEnumerated: number;
  rawKindMissing: Array<{ kind: string; file: string; rawCount: number; rawSeqs: number[] }>;
  rawKindMissingSeqs: Array<{ kind: string; file: string; missingCount: number; rawSeqs: number[] }>;
  /** 防真空计数（供断言/审查确认扫描确实发生）。 */
  seqRefs: { scanned: number };
  filesScanned: number;
}

function exists(p: string): boolean {
  try {
    fs.statSync(p);
    return true;
  } catch {
    return false;
  }
}

function readJson(p: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, unknown>;
}

/** G 项凭证/会话原值形态抽查（指纹/掩码形态不在命中范围）。 */
const SECRET_SHAPES = [
  { id: 'jwt', re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/ },
  { id: 'bearer', re: /Bearer\s+[A-Za-z0-9._-]{16,}/ },
  { id: 'session-param', re: /[?&](?:sugsid|jsessionid|phpsessid|sessionid)=[0-9][0-9,]{10,}/ },
];
/**
 * E 项宿主绝对路径形态（Windows 盘符路径，如 `D:\development\...`）：
 *  - 前置否定环视避免误伤 `http://127.0.0.1:3449/`（前导为字母）；
 *  - 分隔符后**必须至少一个路径字符**（`+` 而非 `*`）——07 冻结的 struct-v0.1 `legend` 里逐字写着
 *    文本块示例 `{t:\"…\"}`（文档说明，不是宿主路径），若允许零长路径体就会把它误判为盘符路径而
 *    对**每个**结构树副本恒报 FAIL（实证过的假阳性）。真实宿主路径（`D:\development\x`）恒有路径体，
 *    故本收紧不削弱拦截力；仅「恰好以 `X:\` 结尾且其后无字符」的极端形态不命中（已如实登记）。
 */
const HOST_PATH_RE = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|?*]+/g;
const RAW_POINTER_RE = /raw\/(?:blobs|timeline|meta|logs)[^\s"']*/g;
/**
 * 内容副本介质（remote payload bytes 的截断副本）：E 项**宿主路径字面扫描**对它们不适用。
 * 这些文件的正文来自响应体 / WS 帧 / 下载物头部，出现 `X:/…` 形态或二进制转义字节
 * （实测 `D:/VectorTile/fujian/14`、`t:\u0017…`）并不代表框架泄漏宿主路径。
 * `raw/…` 指针检测仍对它们生效——那才是框架自造的引用信号。
 * 出处：真实 run 上 `evidence/body-digests.ndjson` 造成 E 项假红（#51）。
 */
const CONTENT_COPY_MEDIA = new Set<string>([
  'evidence/body-digests.ndjson',
  'evidence/net-ws.ndjson',
  'evidence/downloads.ndjson',
]);

/** 清单文件（七清单 + 顶层入口 + 证据包入口）。 */
const LIST_FILES = ['pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'snapshots.json', 'coverage.json'];
const SEQ_SCAN_FILES = [...LIST_FILES, 'index.json', 'evidence/index.json'];

function collectNdjsonSeqKinds(file: string, seqKinds: Map<number, string>): void {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line) as { seq?: unknown; kind?: unknown };
      if (typeof j.seq === 'number') seqKinds.set(j.seq, typeof j.kind === 'string' ? j.kind : '');
    } catch {
      /* 坏行 = 不可解析（由 F 项/行数对账间接暴露） */
    }
  }
}

function collectNdjsonSeqs(file: string): Set<number> {
  const seqs = new Set<number>();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line) as { seq?: unknown };
      if (typeof j.seq === 'number') seqs.add(j.seq);
    } catch {
      /* 坏行 */
    }
  }
  return seqs;
}

function ndjsonFilesOf(analysisDir: string): string[] {
  const ev = path.join(analysisDir, 'evidence');
  if (!exists(ev)) return [];
  return fs.readdirSync(ev).filter((f) => f.endsWith('.ndjson')).sort();
}

/** B 项：收集所有包引用字符串（`evidence/<file>#<seq>` 形态的字段）。 */
const REF_FIELDS = ['evidencePack', 'actionPack', 'reqPack', 'respPack', 'snapPack'];
function gatherPackRefs(analysisDir: string, refs: Array<{ from: string; ref: string }>): void {
  for (const file of LIST_FILES) {
    const p = path.join(analysisDir, file);
    if (!exists(p)) continue;
    const doc = readJson(p);
    const walk = (node: unknown, where: string): void => {
      if (node == null || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach((x, i) => walk(x, `${where}[${i}]`));
        return;
      }
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (REF_FIELDS.includes(k)) {
          if (typeof v === 'string') refs.push({ from: `${file}${where}.${k}`, ref: v });
          else if (Array.isArray(v)) v.forEach((x, i) => { if (typeof x === 'string') refs.push({ from: `${file}${where}.${k}[${i}]`, ref: x }); });
        } else if (v != null && typeof v === 'object') walk(v, `${where}.${k}`);
      }
    };
    walk(doc, '');
  }
}

/** B2 项：收集七清单/入口里**直接写着数字 seq** 的字段。 */
const NUM_SEQ_KEY = /^(seq|[A-Za-z]+Seq|timelineNode)$/;
const SEQ_ARRAY_KEY = /^(evidence|evidencePack|snaps|seenInSnaps|candidates|seqs|interactionSeqs|members|memberSeqs)$/;
/**
 * seq 有效域下界：schema F2 冻结「seq 全局唯一、append-only、自 1 连续」——**seq ≥ 1**。
 * 0/负数不是合法 seq 引用（上游有 `*Seq` 形态的**计数字段**如 `rowsWithoutSeqRef`，值 0 会与
 * 「以 Seq 结尾的键」启发式相撞；按有效域排除 0 既正确又避免误报）。
 */
const MIN_SEQ = 1;
function isSeqRefNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= MIN_SEQ;
}
function checkTimelineSeqRefs(analysisDir: string, seqKinds: Map<number, string>): { refs: Array<{ from: string; seq: number }>; dangling: Array<{ from: string; seq: number }> } {
  const refs: Array<{ from: string; seq: number }> = [];
  const walk = (node: unknown, file: string, where: string): void => {
    if (node == null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((x, i) => walk(x, file, `${where}[${i}]`));
      return;
    }
    const obj = node as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) {
      // `index.overview.integrity.timelineSeq` 指向 `meta.integrity` 行——meta.* 按设计不入证据包
      // （见 evidence.ts NOT_INCLUDED「会话元数据」条），不是证据包引用，不参与 B2 判定。
      if (k === 'integrity') continue;
      const at = `${file}${where}.${k}`;
      if (NUM_SEQ_KEY.test(k) && isSeqRefNumber(v)) {
        refs.push({ from: at, seq: v });
      } else if (SEQ_ARRAY_KEY.test(k) && Array.isArray(v)) {
        v.forEach((x, i) => {
          if (isSeqRefNumber(x)) refs.push({ from: `${at}[${i}]`, seq: x });
        });
      } else if (v != null && typeof v === 'object') {
        walk(v, file, `${where}.${k}`);
      }
    }
  };
  for (const f of SEQ_SCAN_FILES) {
    const p = path.join(analysisDir, f);
    if (!exists(p)) continue;
    walk(readJson(p), f, '');
  }
  return { refs, dangling: refs.filter((r) => !seqKinds.has(r.seq)) };
}

/** B3 项：flows.step.actions{} 声明的动作种类/计数、coverage.interactions[] 的 kind 必须在包内有行。 */
function checkActionKindCoverage(analysisDir: string, bundleSeqKinds: Map<number, string>): EvidenceReachabilityResult['actionKindMismatches'] {
  const AP = path.join(analysisDir, 'evidence/actions.ndjson');
  const actByKind = new Map<string, number>();
  if (exists(AP)) {
    for (const line of fs.readFileSync(AP, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const j = JSON.parse(line) as { kind?: unknown };
        if (typeof j.kind === 'string') actByKind.set(j.kind, (actByKind.get(j.kind) || 0) + 1);
      } catch {
        /* 坏行 */
      }
    }
  }
  const mismatches: EvidenceReachabilityResult['actionKindMismatches'] = [];
  const flowsPath = path.join(analysisDir, 'flows.json');
  if (exists(flowsPath)) {
    const doc = readJson(flowsPath) as { flows?: Array<{ segment?: unknown; steps?: Array<{ idx?: unknown; actions?: Record<string, number> }> }> };
    for (const fl of doc.flows ?? []) {
      for (const stp of fl.steps ?? []) {
        for (const [kind, n] of Object.entries(stp.actions ?? {})) {
          if (!n) continue;
          const full = kind.startsWith('action.') ? kind : 'action.' + kind;
          const have = actByKind.get(full) || 0;
          const from = `flows.segment${String(fl.segment)}.step${String(stp.idx)}.actions.${kind}`;
          if (have === 0) mismatches.push({ from, kind: full, declared: n, bundleRows: 0, reason: '包内无该 kind 的 action 行（悬空引用复发）' });
          else if (n > have) mismatches.push({ from, kind: full, declared: n, bundleRows: have, reason: '声明计数超过包内该 kind 行数' });
        }
      }
    }
  }
  const covPath = path.join(analysisDir, 'coverage.json');
  if (exists(covPath)) {
    const doc = readJson(covPath) as { discovery?: Array<{ path?: unknown; interactions?: Array<{ seq?: unknown; kind?: unknown }> }> };
    for (const d of doc.discovery ?? []) {
      for (const it of d.interactions ?? []) {
        if (typeof it.kind !== 'string') continue;
        const full = it.kind.startsWith('action.') ? it.kind : 'action.' + it.kind;
        if ((actByKind.get(full) || 0) === 0) {
          mismatches.push({ from: `coverage.discovery(${String(d.path)}).interactions.seq${String(it.seq)}`, kind: full, declared: 1, bundleRows: 0, reason: '覆盖报告引用的动作种类在包内无行' });
        }
      }
    }
  }
  void bundleSeqKinds;
  return mismatches;
}

/** H 项：枚举 raw kind，对契约必发集断言「raw 存在 ⇒ 包内存在且 seq 可解析」。
 *
 * 未提供 `rawTimelinePath`（undefined/null）→ `provided:false` = 合法 SKIP（票 18/19 未传参时）；
 * **显式提供了路径但不存在/不可读** → `unreadable` 非空，调用方判 FAIL——不留「传了却静默 PASS」的逃逸口。 */
export function checkRawKindCoverage(
  rawTimelinePath: string | undefined | null,
  bundleSeqKinds: Map<number, string>,
): {
  provided: boolean;
  /** 非空 = 显式提供了路径但不可读（原因）；H 项此时必须 FAIL 而非 SKIP。 */
  unreadable: string | null;
  rawKinds: Map<string, number[]>;
  missingKinds: EvidenceReachabilityResult['rawKindMissing'];
  missingSeqs: EvidenceReachabilityResult['rawKindMissingSeqs'];
} {
  const empty = (unreadable: string | null) => ({
    provided: false,
    unreadable,
    rawKinds: new Map<string, number[]>(),
    missingKinds: [] as EvidenceReachabilityResult['rawKindMissing'],
    missingSeqs: [] as EvidenceReachabilityResult['rawKindMissingSeqs'],
  });
  if (!rawTimelinePath) return empty(null);
  if (!exists(rawTimelinePath)) return empty(`路径不存在：${rawTimelinePath}`);
  let text: string;
  try {
    text = fs.readFileSync(rawTimelinePath, 'utf8');
  } catch (e) {
    return empty(`读取失败：${String((e as Error)?.message ?? e)}`);
  }
  const rawKinds = new Map<string, number[]>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let j: { kind?: unknown; seq?: unknown };
    try {
      j = JSON.parse(line) as { kind?: unknown; seq?: unknown };
    } catch {
      continue;
    }
    if (typeof j.kind !== 'string') continue;
    if (!rawKinds.has(j.kind)) rawKinds.set(j.kind, []);
    if (typeof j.seq === 'number') (rawKinds.get(j.kind) as number[]).push(j.seq);
  }
  const bundleCount = new Map<string, number>();
  for (const k of bundleSeqKinds.values()) bundleCount.set(k, (bundleCount.get(k) || 0) + 1);
  const missingKinds: EvidenceReachabilityResult['rawKindMissing'] = [];
  const missingSeqs: EvidenceReachabilityResult['rawKindMissingSeqs'] = [];
  for (const [kind, seqs] of rawKinds) {
    const file = REQUIRED_KIND_FILE.get(kind);
    if (!file) continue; // 非契约必发 kind（meta.* / console.* / storage.* / video.seg）不在此项断言
    if ((bundleCount.get(kind) || 0) === 0) {
      missingKinds.push({ kind, file, rawCount: seqs.length, rawSeqs: seqs.slice(0, 10) });
      continue;
    }
    const miss = seqs.filter((s) => !bundleSeqKinds.has(s));
    if (miss.length) missingSeqs.push({ kind, file, missingCount: miss.length, rawSeqs: miss.slice(0, 10) });
  }
  return { provided: true, unreadable: null, rawKinds, missingKinds, missingSeqs };
}

export function assertEvidenceReachable(analysisDir: string, opts?: { rawTimeline?: string }): EvidenceReachabilityResult {
  const r: EvidenceReachabilityResult = {
    pass: false,
    analysisDir,
    checks: [],
    danglingRefs: [],
    seqRefDangling: [],
    actionKindMismatches: [],
    unanchoredShots: [],
    unlistedScreenshots: [],
    rawPointerHits: [],
    hostPathHits: [],
    seqIndexMismatches: [],
    secretShapedHits: [],
    rawKindsEnumerated: 0,
    rawKindMissing: [],
    rawKindMissingSeqs: [],
    seqRefs: { scanned: 0 },
    filesScanned: 0,
  };
  const chk = (name: string, pass: boolean | null, detail: string): void => {
    r.checks.push({ name, pass, detail });
  };
  const finalize = (): EvidenceReachabilityResult => {
    r.pass = r.checks.every((c) => c.pass === null || c.pass === true);
    return r;
  };

  // ---- A. 入口声明 ----
  const idxPath = path.join(analysisDir, 'index.json');
  if (!exists(idxPath)) {
    chk('A.index-exists', false, 'analysis/index.json 缺失');
    return finalize();
  }
  const idx = readJson(idxPath);
  chk('A.selfContained-true', idx.selfContained === true, `index.selfContained=${JSON.stringify(idx.selfContained)}`);
  const entries = (idx.entries ?? {}) as Record<string, unknown>;
  chk('A.entries-evidence', !!entries.evidence, `entries.evidence=${JSON.stringify(entries.evidence)}`);
  const evDecl = (idx.evidence ?? {}) as Record<string, unknown>;
  chk('A.evidence-decl', !!evDecl.index, `evidence.index=${JSON.stringify(evDecl.index)}`);
  const evIdxRel = typeof evDecl.index === 'string' && evDecl.index ? evDecl.index : 'evidence/index.json';
  const evIdxPath = path.join(analysisDir, evIdxRel);
  chk('A.evidence-index-exists', exists(evIdxPath), evIdxRel);
  const evIdx = exists(evIdxPath) ? readJson(evIdxPath) : null;
  chk('A.evidence-selfContained', evIdx ? evIdx.selfContained === true : false, evIdx ? `evidence/index.json.selfContained=${JSON.stringify(evIdx.selfContained)}` : '证据包入口缺失');

  // 收集包内 seq→kind
  const seqKinds = new Map<number, string>();
  const ndFiles = ndjsonFilesOf(analysisDir);
  for (const f of ndFiles) collectNdjsonSeqKinds(path.join(analysisDir, 'evidence', f), seqKinds);
  const seqCache = new Map<string, Set<number>>();
  const seqsOf = (rel: string): Set<number> | null => {
    const abs = path.join(analysisDir, rel);
    if (!exists(abs)) return null;
    if (!seqCache.has(rel)) seqCache.set(rel, collectNdjsonSeqs(abs));
    return seqCache.get(rel) as Set<number>;
  };

  // ---- B. 双写引用逐条可达 ----
  const refs: Array<{ from: string; ref: string }> = [];
  gatherPackRefs(analysisDir, refs);
  for (const { from, ref } of refs) {
    const m = /^evidence\/([^#]+)#(\d+)$/.exec(ref);
    if (!m) {
      r.danglingRefs.push({ from, ref, reason: '引用格式不符合 evidence/<file>#<seq>' });
      continue;
    }
    const rel = 'evidence/' + m[1];
    const seq = Number(m[2]);
    if (!exists(path.join(analysisDir, rel))) {
      r.danglingRefs.push({ from, ref, reason: '目标文件不存在' });
      continue;
    }
    const seqs = seqsOf(rel);
    if (seqs && !seqs.has(seq)) r.danglingRefs.push({ from, ref, reason: 'seq 不在目标文件中' });
  }
  // 防真空：不仅要求「悬空=0」，还要求「确实扫到了引用」——否则把双写整体删掉也会 PASS（审查 N1）。
  chk(
    'B.double-write-reachable',
    r.danglingRefs.length === 0 && refs.length > 0,
    `包引用总数=${refs.length}（防真空：应 > 0），悬空=${r.danglingRefs.length}`,
  );

  // ---- B2/B3. 数字 seq 引用 + 动作种类覆盖 ----
  const seqRes = checkTimelineSeqRefs(analysisDir, seqKinds);
  r.seqRefs.scanned = seqRes.refs.length;
  r.seqRefDangling = seqRes.dangling.map((d) => ({ ...d, reason: 'seq 在证据包任何 ndjson 中都不存在' }));
  r.actionKindMismatches = checkActionKindCoverage(analysisDir, seqKinds);
  chk(
    'B2.timeline-seq-refs-reachable',
    r.seqRefDangling.length === 0 && seqRes.refs.length > 0,
    `数字 seq 引用总数=${seqRes.refs.length}（防真空：应 > 0），解析不到=${r.seqRefDangling.length}`,
  );
  chk('B3.action-kinds-covered', r.actionKindMismatches.length === 0, `动作种类/计数不符=${r.actionKindMismatches.length}`);

  // ---- C. 视觉锚点 ----
  const psPath = path.join(analysisDir, 'evidence/page-states.ndjson');
  if (exists(psPath)) {
    r.filesScanned++;
    for (const line of fs.readFileSync(psPath, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let row: { seq?: unknown; shot?: { ref?: unknown }; struct?: { ref?: unknown }; longShot?: { chunks?: Array<{ ref?: unknown }> } };
      try {
        row = JSON.parse(line) as typeof row;
      } catch {
        continue;
      }
      const seq = typeof row.seq === 'number' ? row.seq : null;
      for (const key of ['shot', 'struct'] as const) {
        const ref = row[key]?.ref;
        if (typeof ref === 'string' && !exists(path.join(analysisDir, ref))) r.unanchoredShots.push({ seq, ref });
      }
      for (const c of row.longShot?.chunks ?? []) {
        if (typeof c.ref === 'string' && !exists(path.join(analysisDir, c.ref))) r.unanchoredShots.push({ seq, ref: c.ref });
      }
    }
  } else {
    r.unanchoredShots.push({ seq: null, ref: 'evidence/page-states.ndjson 缺失' });
  }
  chk('C.page-state-anchors', r.unanchoredShots.length === 0, `锚点缺失=${r.unanchoredShots.length}`);

  // ---- C2. DOM 骨架可达性（票 #65 / ADR-0008 §3.2）----
  const domProblems: string[] = [];
  let domIndexes = 0;
  let domFrames = 0;
  const domRoot = path.join(analysisDir, 'evidence/dom');
  if (exists(psPath)) {
    for (const line of fs.readFileSync(psPath, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let row: { seq?: unknown; domBundle?: { ref?: unknown; omittedInBundle?: unknown } };
      try {
        row = JSON.parse(line) as typeof row;
      } catch {
        continue;
      }
      const ref = row.domBundle?.ref;
      if (typeof ref === 'string' && !exists(path.join(analysisDir, ref))) {
        domProblems.push(`seq=${String(row.seq ?? '?')} → ${ref}（引用文件不存在）`);
      }
    }
  }
  if (exists(domRoot)) {
    for (const sid of fs.readdirSync(domRoot)) {
      const idxPath = path.join(domRoot, sid, 'index.json');
      if (!exists(idxPath)) {
        domProblems.push(`evidence/dom/${sid}/index.json 缺失`);
        continue;
      }
      domIndexes++;
      let idx: { frames?: Array<{ file?: unknown; status?: unknown }> } = {};
      try {
        idx = JSON.parse(fs.readFileSync(idxPath, 'utf8')) as typeof idx;
      } catch {
        domProblems.push(`evidence/dom/${sid}/index.json 不可解析`);
        continue;
      }
      for (const fr of idx.frames ?? []) {
        if (fr.status !== 'captured' || typeof fr.file !== 'string') continue;
        if (fr.file.includes('..') || path.isAbsolute(fr.file)) {
          domProblems.push(`evidence/dom/${sid}/${fr.file} 路径越界`);
          continue;
        }
        domFrames++;
        if (!exists(path.join(domRoot, sid, fr.file))) domProblems.push(`evidence/dom/${sid}/${fr.file} 缺失`);
      }
    }
  }
  chk('C2.dom-skeleton-anchors', domProblems.length === 0, `DOM index=${domIndexes}，frame 文件=${domFrames}，问题=${domProblems.length}${domProblems.length ? '；' + domProblems.slice(0, 3).join('；') : ''}`);

  // ---- D. screenshots 与复核清单互认（+ 视频时间窗） ----
  const shotsDir = path.join(analysisDir, 'evidence/screenshots');
  const clPath = path.join(analysisDir, 'redaction/review-checklist.md');
  if (exists(shotsDir) && exists(clPath)) {
    const cl = fs.readFileSync(clPath, 'utf8');
    const shotFiles = fs.readdirSync(shotsDir);
    for (const f of shotFiles) {
      if (!cl.includes('evidence/screenshots/' + f)) r.unlistedScreenshots.push(f);
    }
    chk('D.review-checklist-covers', r.unlistedScreenshots.length === 0, `screenshots/ 共 ${shotFiles.length} 个，清单未覆盖=${r.unlistedScreenshots.length}`);
  } else {
    chk('D.review-checklist-covers', false, `screenshots/ 存在=${exists(shotsDir)}，review-checklist.md 存在=${exists(clPath)}`);
  }
  const videoChecklistMisses: string[] = [];
  if (evIdx && exists(clPath)) {
    const video = (evIdx.video ?? {}) as { segments?: Array<{ seg?: unknown; startMs?: unknown; endMs?: unknown }> };
    const cl = fs.readFileSync(clPath, 'utf8');
    for (const v of video.segments ?? []) {
      if (typeof v.startMs === 'number' && typeof v.endMs === 'number' && !cl.includes(v.startMs + '–' + v.endMs)) {
        videoChecklistMisses.push(`seg${String(v.seg)}`);
      }
    }
  }
  chk('D2.video-checklist-covers', videoChecklistMisses.length === 0, `视频段清单未覆盖=${videoChecklistMisses.length}`);

  // ---- E. 无 A 类依赖 + G. 脱敏完整性抽查（同一轮文本扫描） ----
  const walkText = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'screenshots') walkText(p);
        continue;
      }
      if (!/\.(json|ndjson|md|txt)$/.test(e.name)) continue;
      r.filesScanned++;
      const text = fs.readFileSync(p, 'utf8');
      const relFile = path.relative(analysisDir, p).split(path.sep).join('/');
      const rawHits = text.match(RAW_POINTER_RE);
      if (rawHits) r.rawPointerHits.push({ file: relFile, hits: [...new Set(rawHits)].slice(0, 5) });
      // 内容副本介质不参与宿主路径判据（见 CONTENT_COPY_MEDIA）；raw 指针检测仍生效。
      if (!CONTENT_COPY_MEDIA.has(relFile)) {
        const hostHits = text.match(HOST_PATH_RE);
        if (hostHits) r.hostPathHits.push({ file: relFile, hits: [...new Set(hostHits)].slice(0, 5) });
      }
      for (const shape of SECRET_SHAPES) {
        const m = text.match(new RegExp(shape.re.source, 'g'));
        if (m) r.secretShapedHits.push({ file: path.relative(analysisDir, p).split(path.sep).join('/'), shape: shape.id, samples: [...new Set(m)].slice(0, 3).map((s) => s.slice(0, 60)) });
      }
    }
  };
  walkText(analysisDir);
  chk('E.no-raw-pointers', r.rawPointerHits.length === 0 && r.hostPathHits.length === 0, `实指 raw 路径命中=${r.rawPointerHits.length}，宿主绝对路径命中=${r.hostPathHits.length}`);
  chk('G.redaction-completeness', r.secretShapedHits.length === 0, `JWT/Bearer/会话参数原值形态命中=${r.secretShapedHits.length}`);

  // ---- F. seqIndex 与实际一致 ----
  const seqIndexDoc = (evIdx?.seqIndex ?? null) as Record<string, { kinds?: string[]; rows?: number; seqRange?: [number, number] }> | null;
  if (seqIndexDoc) {
    for (const [file, decl] of Object.entries(seqIndexDoc)) {
      const seqs = seqsOf('evidence/' + file);
      if (!seqs || seqs.size === 0) {
        r.seqIndexMismatches.push({ file, reason: '声明的文件不存在或为空' });
        continue;
      }
      const min = Math.min(...seqs);
      const max = Math.max(...seqs);
      if (!decl.seqRange || decl.seqRange[0] !== min || decl.seqRange[1] !== max) {
        r.seqIndexMismatches.push({ file, declared: decl.seqRange ?? null, actual: [min, max] });
      }
      if (decl.rows != null && decl.rows !== seqs.size) {
        r.seqIndexMismatches.push({ file, reason: 'rows 声明与实际行数不符', declared: decl.rows, actual: seqs.size });
      }
    }
    chk('F.seq-index-consistent', r.seqIndexMismatches.length === 0, `不一致=${r.seqIndexMismatches.length}`);
  } else {
    chk('F.seq-index-consistent', false, 'evidence/index.json.seqIndex 缺失');
  }

  // ---- H. raw→包 kind 覆盖 ----
  const rawRes = checkRawKindCoverage(opts?.rawTimeline, seqKinds);
  r.rawKindsEnumerated = rawRes.rawKinds.size;
  r.rawKindMissing = rawRes.missingKinds;
  r.rawKindMissingSeqs = rawRes.missingSeqs;
  if (rawRes.unreadable) {
    // 显式提供了 rawTimeline 却打不开：判 FAIL（不留「传了却静默 PASS」的 N/A 逃逸口，审查 N2）。
    chk('H.raw-kind-coverage', false, `已提供 rawTimeline 但不可读——${rawRes.unreadable}`);
  } else if (!rawRes.provided) {
    chk('H.raw-kind-coverage', null, '未提供 raw/timeline.ndjson（opts.rawTimeline）——本次未验证 raw→包 kind 覆盖（1 参数即启用）');
  } else {
    const bad = rawRes.missingKinds.length + rawRes.missingSeqs.length;
    chk(
      'H.raw-kind-coverage',
      bad === 0,
      `raw kind 数=${rawRes.rawKinds.size}，契约必发 kind 缺失/seq 缺失=${bad}` +
        (rawRes.missingKinds.length ? `；缺 kind=${rawRes.missingKinds.map((m) => m.kind).join(',')}` : '') +
        (rawRes.missingSeqs.length ? `；缺 seq kind=${rawRes.missingSeqs.map((m) => m.kind).join(',')}` : ''),
    );
  }

  return finalize();
}

// ------------------------------------------------------------------ CLI

export function printEvidenceReport(r: EvidenceReachabilityResult): void {
  console.log('\n===== 证据包自包含断言（assertEvidenceReachable）=====');
  console.log('包目录: ' + r.analysisDir);
  for (const c of r.checks) console.log(`  [${c.pass === true ? 'PASS' : c.pass === null ? 'SKIP' : 'FAIL'}] ${c.name}  ${c.detail}`);
  if (r.danglingRefs.length) {
    console.log('  悬空引用明细（前 10）:');
    for (const d of r.danglingRefs.slice(0, 10)) console.log(`    - ${d.from} → ${d.ref}（${d.reason}）`);
  }
  if (r.seqRefDangling.length) {
    console.log('  数字 seq 悬空明细（前 10）:');
    for (const d of r.seqRefDangling.slice(0, 10)) console.log(`    - ${d.from} → seq=${d.seq}（${d.reason}）`);
  }
  if (r.actionKindMismatches.length) console.log('  动作种类/计数不符: ' + JSON.stringify(r.actionKindMismatches.slice(0, 5)));
  if (r.unanchoredShots.length) console.log('  视觉锚点缺失: ' + JSON.stringify(r.unanchoredShots.slice(0, 5)));
  if (r.unlistedScreenshots.length) console.log('  复核清单未覆盖: ' + r.unlistedScreenshots.slice(0, 5).join(', '));
  if (r.rawPointerHits.length) console.log('  raw 实指路径命中: ' + JSON.stringify(r.rawPointerHits.slice(0, 5)));
  if (r.hostPathHits.length) console.log('  宿主绝对路径命中: ' + JSON.stringify(r.hostPathHits.slice(0, 5)));
  if (r.seqIndexMismatches.length) console.log('  seqIndex 不一致: ' + JSON.stringify(r.seqIndexMismatches.slice(0, 5)));
  if (r.secretShapedHits.length) console.log('  凭证/会话原值形态命中: ' + JSON.stringify(r.secretShapedHits.slice(0, 5)));
  console.log(`  扫描文件数: ${r.filesScanned}；数字 seq 引用数: ${r.seqRefs.scanned}`);
  console.log('  结论: ' + (r.pass ? 'PASS（可访问、自洽、两跳引用零悬空）' : 'FAIL'));
}

function main(): void {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) {
    console.error('用法: node dist/src/verify/evidence-reachability.js <analysisDir> [--raw <runDir>/raw/timeline.ndjson]');
    process.exit(1);
  }
  const rawIdx = args.indexOf('--raw');
  const rawTimeline = rawIdx >= 0 ? args[rawIdx + 1] : undefined;
  const r = assertEvidenceReachable(dir, { rawTimeline });
  printEvidenceReport(r);
  process.exit(r.pass ? 0 : 1);
}

if (require.main === module) {
  main();
}
