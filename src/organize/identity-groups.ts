/**
 * organize/identity-groups.ts — 工单 09 M1：档案期跨时间快照身份分组（贪心代表制）+ 瘦身映射
 *
 * 与 06 的分工：06 = capture 期防快照风暴（相邻候选 + SIM_THRESHOLD 冻结 + min-interval 限流 +
 * important 旁路）；M1 = organize 期档案瘦身（跨时间全局分组，同身份快照 B 类只展开代表详情）。
 * 输入只剩 06 kept/bypass 后的 `snap.mark` 行——本模块**不丢弃任何数据**：被瘦身的成员保留
 * seq 证据与逐成员读数（simToRep / staleContent / structMissing），A 类 raw 原样不动（只读纪律）。
 *
 * 算法（工单 09 Answer ①，贪心代表制分组，确定性）：
 *   1. kept 快照按 seq 升序（= 时间序）；struct 缺失 / ref 为 null / 文件不可读的快照**自成一组**
 *      （无法比较，保守保留；不得整链失败）并如实标注 structMissing。
 *   2. 对每个快照，在已有组中找「代表指纹与它 sim ≥ IDENT_TH」的**最大者**归组；否则新组（自为代表）。
 *      相似度载体 = struct-v0.1 离线树（struct-similarity.ts，09 定案两处公式适配）。
 *   3. 三重保护：important 快照可归组但**永不 slim**（B 类详情独立展开）；`dialogOpen` 异态 sim=0
 *      （弹窗态独立身份）；**身份归属按 `snap.mark` 的 `page.url`（触发时刻）**——struct 内容 URL
 *      path 与触发 page.url path 不一致的成员带 `staleContent` 注记（06 S3 内容滞后口径）。
 *   4. 灰区：sim ∈ [IDENT_TH-0.02, IDENT_TH) 的跨时间相似对**拒归留痕**（greyZonePairs，观察数据；
 *      20 定案：降阈/改主键有害，本模块不降阈）。
 *
 * 确定性：输入按 seq 升序、组按创建序编号（pg-001…）、sim 三位小数舍入——同一 raw 反复整理
 * 逐字节一致；无 Date.now()、无随机、无文件系统枚举依赖。
 */
import { structFingerprint, similarity, type StructDocLike, type StructFingerprint } from './struct-similarity';

/** 时间线 `snap.mark` 行的只读形态（仅取用到的字段）。 */
export interface SnapRowLike {
  seq: number;
  ts: number;
  page?: { url?: string; title?: string } | null;
  snapshotId?: string;
  why?: string;
  /** capture 期 important 旁路标注（1/0；manual-save / submit-before 等价 important）。 */
  important?: number | boolean;
  /** 结构引用字段（票 06：`ref{file,sha256,size}`；失败时 `ref:null` + `error`）。 */
  struct?: { ref?: { file?: unknown } | null; [key: string]: unknown } | null;
  [key: string]: unknown;
}

/** 由 organize-cli 装载的 struct 文件读数（只读 raw 产物）。 */
export interface LoadedStruct {
  doc: StructDocLike | null;
  /** ok = 已解析；missing = 行内 ref 为 null / 缺失；unreadable = 指向的文件缺失或不可解析。 */
  status: 'ok' | 'missing' | 'unreadable';
}

export interface M1Member {
  seq: number;
  ts: number;
  why: string | null;
  important: boolean;
  /** 与组代表的相似度（三位小数）；代表为 null。 */
  simToRep: number | null;
  /** B 类瘦身标记：同身份非代表、非 important 成员不展开详情（seq 证据仍保留）。 */
  slimmed: boolean;
  /** 1 = struct 内容 URL path 与触发 page.url path 不一致（06 S3 内容滞后）；0 = 一致；null = 无 struct 不可判。 */
  staleContent: 0 | 1 | null;
  /** 1 = 该快照无可用 struct（ref null / 文件缺失 / 不可读）。 */
  structMissing?: 0 | 1;
}

export interface M1Group {
  id: string;
  /** 组代表（首个成员）快照行 seq。 */
  repSeq: number;
  /** 组代表 snapshotId（回查 blobs/struct/snap-<id>.json 的锚点）。 */
  repSnapshotId: string | null;
  /** 组代表触发时刻 page.url（09 定案的身份归属锚）。 */
  repUrl: string | null;
  /** 代表指纹 path（触发时刻 page.url 的 pathname）。 */
  path: string | null;
  title: string | null;
  dialogOpen: boolean;
  occurrences: number;
  firstTs: number | null;
  lastTs: number | null;
  /** 代表无可用 struct（保守自成组的形态）。 */
  structMissing?: boolean;
  /** 证据指针 = 全部成员的 timeline seq（顺序即时间序）。 */
  evidence: number[];
  members: M1Member[];
}

export interface GreyZonePair {
  /** a = 组代表 seq，b = 被拒归快照 seq。 */
  a: number;
  b: number;
  /** 三位小数相似度，∈ [IDENT_TH-0.02, IDENT_TH)。 */
  sim: number;
}

export interface M1Result {
  groups: M1Group[];
  /** snap.seq → 组下标（M2 消费）。 */
  groupOf: Map<number, number>;
  greyZonePairs: GreyZonePair[];
  summary: {
    snapshots: number;
    groups: number;
    slimmed: number;
    identTh: number;
    greyZonePairs: number;
    structMissingSnaps: number;
  };
}

const round3 = (x: number): number => Math.round(x * 1000) / 1000;

function pathOfUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    return new URL(u).pathname;
  } catch {
    return null;
  }
}

/** capture 期 important 语义（06 定案：manual-save / submit-before 等价 important 旁路）。 */
function isImportant(row: SnapRowLike): boolean {
  return !!(row.important || row.why === 'manual-save' || row.why === 'submit-before');
}

/** 逐快照只读读数：指纹 + 内容滞后判定 + struct 缺失标注（一次算好，分组循环只查表）。 */
interface SnapRead {
  fp: StructFingerprint | null;
  stale: 0 | 1 | null;
  structMissing: 0 | 1;
}

function readSnaps(snapRows: SnapRowLike[], structs: Map<number, LoadedStruct>): Map<number, SnapRead> {
  const reads = new Map<number, SnapRead>();
  for (const s of snapRows) {
    const loaded = structs.get(s.seq);
    const doc = loaded && loaded.status === 'ok' ? loaded.doc : null;
    if (!doc) {
      // 无可用 struct：无法比较相似度（保守自成组），staleContent 不可判 → null（如实，不冒充 0）
      reads.set(s.seq, { fp: null, stale: null, structMissing: 1 });
      continue;
    }
    const fp = structFingerprint(doc, s.page && s.page.url);
    // staleContent：struct 内容 URL path 与触发 page.url path 不一致（06 S3 内容滞后，仅双 path 均可解析时判定）
    const structPath = pathOfUrl(doc.url ?? null);
    const pagePath = pathOfUrl(s.page && s.page.url);
    reads.set(s.seq, {
      fp,
      stale: structPath && pagePath && structPath !== pagePath ? 1 : 0,
      structMissing: 0,
    });
  }
  return reads;
}

function mkMember(s: SnapRowLike, read: SnapRead, important: boolean, simToRep: number | null, slimmed: boolean): M1Member {
  return {
    seq: s.seq,
    ts: s.ts,
    why: typeof s.why === 'string' ? s.why : null,
    important,
    simToRep,
    slimmed,
    staleContent: read.stale,
    ...(read.structMissing ? { structMissing: read.structMissing } : {}),
  };
}

/**
 * M1 身份分组。`snapRows` 必须已按 seq 升序；`structs` 与其一一对应（organize-cli 装载）。
 * `identTh` 来自 config/params.json organize 组（冻结默认 0.92、非法值回落，参数纪律由装载方保证）。
 */
export function groupIdentities(snapRows: SnapRowLike[], structs: Map<number, LoadedStruct>, identTh: number): M1Result {
  const reads = readSnaps(snapRows, structs);
  const groups: Array<{ repSeq: number; repRow: SnapRowLike; repFp: StructFingerprint | null; members: M1Member[] }> = [];
  const greyZone: GreyZonePair[] = []; // sim ∈ [GREY_LO, IDENT_TH) 的跨时间相似对（观察数据）
  const GREY_LO = identTh - 0.02;
  const groupOf = new Map<number, number>(); // snap.seq → group index
  for (const s of snapRows) {
    const read = reads.get(s.seq)!;
    const fp = read.fp;
    let best = -1;
    let bestSim = -1;
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      if (!fp || !g.repFp) continue; // 任一侧无指纹不归组（保守自成组）
      const sim = similarity(g.repFp, fp);
      if (sim >= identTh && sim > bestSim) {
        best = gi;
        bestSim = sim;
      } else if (sim >= GREY_LO && sim < identTh && fp.path === g.repFp.path) {
        greyZone.push({ a: g.repSeq, b: s.seq, sim: round3(sim) });
      }
    }
    const important = isImportant(s);
    if (best >= 0) {
      groups[best].members.push(mkMember(s, read, important, round3(bestSim), !important));
      groupOf.set(s.seq, best);
    } else {
      groups.push({ repSeq: s.seq, repRow: s, repFp: fp, members: [mkMember(s, read, important, null, false)] });
      groupOf.set(s.seq, groups.length - 1);
    }
  }

  const out: M1Group[] = groups.map((g, gi) => {
    const fp = g.repFp;
    const repMissing = (reads.get(g.repSeq)?.structMissing ?? 1) === 1;
    return {
      id: 'pg-' + String(gi + 1).padStart(3, '0'),
      repSeq: g.repSeq,
      repSnapshotId: typeof g.repRow.snapshotId === 'string' ? g.repRow.snapshotId : null,
      repUrl: (g.repRow.page && g.repRow.page.url) || null,
      path: fp ? fp.path : null,
      title: fp ? fp.title || null : null,
      dialogOpen: !!fp && fp.dialogOpen,
      occurrences: g.members.length,
      firstTs: g.members[0].ts,
      lastTs: g.members[g.members.length - 1].ts,
      ...(repMissing ? { structMissing: true } : {}),
      evidence: g.members.map((m) => m.seq),
      members: g.members,
    };
  });
  const slimmedN = out.reduce((n, g) => n + g.members.filter((m) => m.slimmed).length, 0);
  const structMissingSnaps = snapRows.filter((s) => reads.get(s.seq)?.structMissing === 1).length;
  return {
    groups: out,
    groupOf,
    greyZonePairs: greyZone,
    summary: {
      snapshots: snapRows.length,
      groups: out.length,
      slimmed: slimmedN,
      identTh,
      greyZonePairs: greyZone.length,
      structMissingSnaps,
    },
  };
}
