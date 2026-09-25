/**
 * verify-sample.ts — 抽样清单导出（票 19 票面 bullet ⑤ / 验收清单 §3 verify:sample / 阈值 T1–T5）
 *
 * 职责：按 §5 抽样阈值把「待人工判断」的对象导出成清单，落到 `<runId>/verification/samples/`，
 * 供验收人做四项判断（截图目视 / struct 盲读 / 关联链路抽验 / 覆盖抽验）。
 *   - T1 截图目视：抽 ≥3 张（起始页 / 一个重要态 / 结束前最后一屏），列 shot.ref；
 *   - T2 struct 盲读：抽 3 张 struct.ref（不给截图，盲读用）；
 *   - T3 关联链路：抽 ≥3 条**正向**链路候选（含 basis 标注与 evidence seq）；
 *     阈值单位是「真实链路」（清单 §2.8 / §5 T3），样本口径取自**正向候选** `forward`；
 *     反向信号源分类（`reverse` 的 `src` 四类）单列于 T3b，**不计入 T3 条数**（仅作交叉核对，信息不丢）；
 *   - T4 视频连续性：机器可测的事实（相邻段间隔 ≤1s 且覆盖 ≥90%），仅出事实、不判结论；
 *   - T5 覆盖抽验：抽 ≥3 项「发现未交互」条目（discovery[].status='discovered-only'）。
 *
 * 硬纪律（spec §9）：脚本只导出清单与计数，**不替人做**目视 / 盲读 / 链路 / 覆盖四项判断。
 * 健壮性：缺某文件 → 对应清单为空数组（如实反映，不崩溃、不伪造）；不校验 ref 是否真落盘
 * （可达性由 verify:archive / verify:evidence 负责）。
 *
 * 用法：node dist/src/verify/verify-sample.js <runId|runDir>
 *   buildSampleManifest(runDir) 返回采样清单对象并落盘，供 verify:report / verify:v1 复用。
 */
import fs from 'fs';
import path from 'path';
import { repoRoot } from '../paths';
import { listTimelineShards, readTimelineRowsWithBad } from '../timeline/writer';

/** 一条关联候选的抽样形态。
 *  `locator` 显式声明 `seq` 取自哪个字段（正向候选生产形态用 `reqSeq`、反向信号源用 `snapSeq`、
 *  历史/合成形态用裸 `seq`），避免复核人把定位 seq 误读成 `evidence` 的 seq。 */
export interface CorrelationCandidate {
  locator: 'seq' | 'reqSeq' | 'snapSeq';
  seq: number;
  basis?: string;
  src?: string;
  evidenceSeqs: number[];
}

export interface SampleManifest {
  runId: string;
  thresholds: { T1: number; T2: number; T3: number; T4: { maxGapMs: number; minCoverage: number }; T5: number };
  screenshots: Array<{ seq: number; ref: string; role: 'start' | 'important' | 'last' | 'other' }>;
  structs: Array<{ seq: number; ref: string }>;
  /** **仅正向候选**（T3 计数单位；标题「实际 N 条」= 本数组长度）。 */
  correlationLinks: CorrelationCandidate[];
  /** 反向信号源分类（`src`），**不计入 T3 条数**，单列供交叉核对。 */
  reverseSignals: CorrelationCandidate[];
  discoveredNotInteracted: Array<{ kind: string; name: string; pagePath: string }>;
  videoSegments: Array<{ seg: number; startMs: number; endMs: number; file: string }>;
  videoContinuity: { segmentCount: number; adjacentGapMaxMs: number; coverageRatio: number; meetsT4: boolean } | null;
  sampleDir: string;
}

const IMPORTANT_WHY = new Set([
  'dialog-open', 'menu-open', 'expand-open', 'tab-switch', 'dropdown-change', 'edit-enter', 'submit-before', 'manual-save',
]);

function resolveRunDir(arg: string | undefined): string | null {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(repoRoot(), 'out', arg);
  return fs.existsSync(p) ? p : null;
}

function readJsonSafe(p: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 从 correlation.json 收集关联候选，按**正向 / 反向**分开返回。
 *  键名兼容：生产形态为 `forward`（正向归因，08 Q1）/ `reverse`（反向信号源，08 Q2）；
 *  另兼容 `links` / `entries` / `correlations`（历史与合成 fixture 形态，视作正向）。
 *  定位 seq：正向优先取 `reqSeq`（其次裸 `seq`），反向优先取 `snapSeq`（其次裸 `seq`）。 */
function collectCorrelationCandidates(doc: Record<string, unknown> | null): {
  forward: CorrelationCandidate[];
  reverse: CorrelationCandidate[];
} {
  if (!doc) return { forward: [], reverse: [] };
  const forwardRaw: unknown[] = [];
  const reverseRaw: unknown[] = [];
  for (const key of ['forward', 'links', 'entries', 'correlations']) {
    if (Array.isArray(doc[key])) forwardRaw.push(...(doc[key] as unknown[]));
  }
  if (Array.isArray(doc['reverse'])) reverseRaw.push(...(doc['reverse'] as unknown[]));
  // 兼容顶层裸数组形态（历史/合成）；无明确语义，视作正向。
  if (forwardRaw.length === 0 && reverseRaw.length === 0 && Array.isArray(doc)) forwardRaw.push(...(doc as unknown[]));

  const toCandidate = (item: unknown, order: ReadonlyArray<'seq' | 'reqSeq' | 'snapSeq'>): CorrelationCandidate | null => {
    if (!item || typeof item !== 'object') return null;
    const o = item as Record<string, unknown>;
    const ev = o.evidence;
    const evidenceSeqs: number[] = [];
    if (Array.isArray(ev)) {
      for (const e of ev) {
        if (typeof e === 'number') evidenceSeqs.push(e);
        else if (e && typeof e === 'object' && typeof (e as { seq?: unknown }).seq === 'number') evidenceSeqs.push((e as { seq: number }).seq);
      }
    }
    let locator: CorrelationCandidate['locator'] = 'seq';
    let seq = -1;
    for (const k of order) {
      if (typeof o[k] === 'number') {
        locator = k;
        seq = o[k] as number;
        break;
      }
    }
    if (evidenceSeqs.length === 0 && seq < 0) return null;
    return {
      locator,
      seq,
      basis: typeof o.basis === 'string' ? o.basis : undefined,
      // 反向条目以 `cls`（single / multi:N / ws / other）表达信号源分类（08 Q2）——如实单列，不冒充 basis。
      src: typeof o.cls === 'string' ? o.cls : undefined,
      evidenceSeqs,
    };
  };

  const forward: CorrelationCandidate[] = [];
  for (const item of forwardRaw) {
    const c = toCandidate(item, ['reqSeq', 'seq', 'snapSeq']);
    if (c) forward.push(c);
  }
  const reverse: CorrelationCandidate[] = [];
  for (const item of reverseRaw) {
    const c = toCandidate(item, ['snapSeq', 'seq', 'reqSeq']);
    if (c) reverse.push(c);
  }
  return { forward, reverse };
}

export function buildSampleManifest(runDir: string): SampleManifest {
  const sampleDir = path.join(runDir, 'verification', 'samples');
  fs.mkdirSync(sampleDir, { recursive: true });
  const runId = path.basename(runDir);

  // ---- 时间线：snap.mark（shot/struct ref）、video.seg ----
  const { rows } = readTimelineRowsWithBad(path.join(runDir, 'raw'));
  const snapMarks = rows.filter((r) => (r as { kind?: unknown }).kind === 'snap.mark') as Array<Record<string, unknown>>;
  const videoSegs: SampleManifest['videoSegments'] = [];
  for (const r of rows) {
    if ((r as { kind?: unknown }).kind === 'video.seg') {
      const v = r as { seg?: unknown; startMs?: unknown; endMs?: unknown; path?: unknown };
      videoSegs.push({
        seg: typeof v.seg === 'number' ? v.seg : videoSegs.length + 1,
        startMs: typeof v.startMs === 'number' ? v.startMs : 0,
        endMs: typeof v.endMs === 'number' ? v.endMs : 0,
        file: typeof v.path === 'string' ? v.path : '',
      });
    }
  }

  // T1 / T2：选代表快照（兼容 shot.file / shot.ref.file / shot.ref 字符串，与 verify:archive 同形态）
  const shotRef = (o: Record<string, unknown>): string | undefined => {
    const shot = o.shot as { file?: unknown; ref?: unknown } | string | undefined;
    if (typeof shot === 'string') return shot;
    if (!shot || typeof shot !== 'object') return undefined;
    if (typeof shot.file === 'string') return shot.file;
    if (shot.ref && typeof shot.ref === 'object') {
      const r = shot.ref as { file?: unknown };
      if (typeof r.file === 'string') return r.file;
    }
    if (typeof shot.ref === 'string') return shot.ref;
    return undefined;
  };
  const structRef = (o: Record<string, unknown>): string | undefined => {
    const st = o.struct as { file?: unknown; ref?: unknown } | string | undefined;
    if (typeof st === 'string') return st;
    if (!st || typeof st !== 'object') return undefined;
    if (typeof st.file === 'string') return st.file;
    if (st.ref && typeof st.ref === 'object') {
      const r = st.ref as { file?: unknown };
      if (typeof r.file === 'string') return r.file;
    }
    if (typeof st.ref === 'string') return st.ref;
    return undefined;
  };
  const screenshots: SampleManifest['screenshots'] = [];
  const structs: SampleManifest['structs'] = [];
  if (snapMarks.length) {
    const first = snapMarks[0];
    const last = snapMarks[snapMarks.length - 1];
    let important: Record<string, unknown> | null = null;
    for (const m of snapMarks) {
      const why = m.why as unknown;
      const imp = m.important === true || (typeof why === 'string' && IMPORTANT_WHY.has(why));
      if (imp && !important) important = m;
    }
    const pick = (m: Record<string, unknown>, role: 'start' | 'important' | 'last' | 'other') => {
      const sr = shotRef(m);
      if (sr) screenshots.push({ seq: typeof m.seq === 'number' ? m.seq : -1, ref: sr, role });
      const str = structRef(m);
      if (str) structs.push({ seq: typeof m.seq === 'number' ? m.seq : -1, ref: str });
    };
    pick(first, 'start');
    if (important && important !== first && important !== last) pick(important, 'important');
    if (last !== first) pick(last, 'last');
    // 若不足 3 张，补其余 snap.mark
    for (const m of snapMarks) {
      if (screenshots.length >= 3) break;
      const sr = shotRef(m);
      if (sr && !screenshots.some((s) => s.ref === sr)) screenshots.push({ seq: typeof m.seq === 'number' ? m.seq : -1, ref: sr, role: 'other' });
    }
  }

  // T3：关联链路（正向候选，计数单位）与反向信号源分类（T3b，不计入 T3）
  const correlation = readJsonSafe(path.join(runDir, 'analysis', 'correlation.json'));
  const { forward: correlationLinks, reverse: reverseSignals } = collectCorrelationCandidates(correlation);

  // T5：覆盖「发现未交互」
  const discoveredNotInteracted: SampleManifest['discoveredNotInteracted'] = [];
  const coverage = readJsonSafe(path.join(runDir, 'analysis', 'coverage.json'));
  if (coverage) {
    const disc = (Array.isArray(coverage.discovery) ? coverage.discovery : []) as Array<Record<string, unknown>>;
    for (const d of disc) {
      if (d.status === 'discovered-only') {
        // 生产形态：`name`（字符串）；兼容历史/合成形态 `names`（数组）。
        const nm =
          typeof d.name === 'string'
            ? d.name
            : Array.isArray(d.names)
              ? (d.names as unknown[]).map(String).join('/')
              : '';
        discoveredNotInteracted.push({
          kind: typeof d.kind === 'string' ? d.kind : '',
          name: nm,
          pagePath: typeof d.pagePath === 'string' ? d.pagePath : '',
        });
      }
    }
  }

  // T4：视频连续性（机器可测事实，仅出事实）
  let videoContinuity: SampleManifest['videoContinuity'] = null;
  if (videoSegs.length > 0) {
    const sorted = [...videoSegs].sort((a, b) => a.startMs - b.startMs);
    let maxGap = 0;
    for (let i = 1; i < sorted.length; i++) maxGap = Math.max(maxGap, sorted[i].startMs - sorted[i - 1].endMs);
    const total = sorted[sorted.length - 1].endMs - sorted[0].startMs;
    const covered = sorted.reduce((s, v) => s + Math.max(0, v.endMs - v.startMs), 0);
    const coverageRatio = total > 0 ? covered / total : 0;
    videoContinuity = {
      segmentCount: sorted.length,
      adjacentGapMaxMs: maxGap,
      coverageRatio,
      meetsT4: maxGap <= 1000 && coverageRatio >= 0.9,
    };
  }

  const manifest: SampleManifest = {
    runId,
    thresholds: { T1: 3, T2: 3, T3: 3, T4: { maxGapMs: 1000, minCoverage: 0.9 }, T5: 3 },
    screenshots,
    structs,
    correlationLinks,
    reverseSignals,
    discoveredNotInteracted,
    videoSegments: videoSegs,
    videoContinuity,
    sampleDir,
  };

  // 落盘：各清单 + 索引。correlation 拆成「正向候选 / 反向信号源」两键，两类信息都不丢。
  fs.writeFileSync(path.join(sampleDir, 'screenshots.sample.json'), JSON.stringify(screenshots, null, 1) + '\n', 'utf8');
  fs.writeFileSync(path.join(sampleDir, 'structs.sample.json'), JSON.stringify(structs, null, 1) + '\n', 'utf8');
  fs.writeFileSync(
    path.join(sampleDir, 'correlation.sample.json'),
    JSON.stringify({ forwardLinks: correlationLinks, reverseSignals }, null, 1) + '\n',
    'utf8',
  );
  fs.writeFileSync(path.join(sampleDir, 'coverage.sample.json'), JSON.stringify(discoveredNotInteracted, null, 1) + '\n', 'utf8');
  fs.writeFileSync(path.join(sampleDir, 'video.sample.json'), JSON.stringify({ segments: videoSegs, continuity: videoContinuity }, null, 1) + '\n', 'utf8');
  const renderCandidate = (c: CorrelationCandidate): string =>
    `- ${c.locator}=${c.seq} basis=${c.basis ?? '—'}${c.src ? ' src=' + c.src : ''} evidence=${JSON.stringify(c.evidenceSeqs)}`;
  const indexMd = [
    '# 抽样清单索引（verify:sample 产出，供人工判断）',
    '',
    `runId: ${runId}`,
    '',
    `## T1 截图目视抽样（阈值 ≥${manifest.thresholds.T1} 张）— 实际 ${screenshots.length} 张`,
    ...screenshots.map((s) => `- [seq ${s.seq}] (${s.role}) ${s.ref}`),
    '',
    `## T2 struct 盲读抽样（阈值 ${manifest.thresholds.T2} 张）— 实际 ${structs.length} 张`,
    ...structs.map((s) => `- [seq ${s.seq}] ${s.ref}`),
    '',
    `## T3 关联链路抽验（正向链路；阈值 ≥${manifest.thresholds.T3} 条真实链路，仅正向计）— 实际 ${correlationLinks.length} 条`,
    ...correlationLinks.map(renderCandidate),
    '',
    `## T3b 反向信号源分类（src，供交叉核对，不计入 T3 条数）— 实际 ${reverseSignals.length} 条`,
    ...reverseSignals.map(renderCandidate),
    '',
    `## T4 视频连续性（机器事实，非结论）— ${videoContinuity ? `段数=${videoContinuity.segmentCount}, 最大相邻间隔=${videoContinuity.adjacentGapMaxMs}ms, 覆盖率=${(videoContinuity.coverageRatio * 100).toFixed(1)}%, 阈值内=${videoContinuity.meetsT4}` : '无视频分段'}`,
    '',
    `## T5 覆盖抽验：发现未交互（阈值 ≥${manifest.thresholds.T5} 项）— 实际 ${discoveredNotInteracted.length} 项`,
    ...discoveredNotInteracted.map((d) => `- [${d.kind}] ${d.name} @ ${d.pagePath}`),
    '',
    '> 脚本只导出清单与计数，不代替人做目视 / 盲读 / 链路 / 覆盖四项判断。',
  ].join('\n');
  fs.writeFileSync(path.join(sampleDir, 'index.md'), indexMd + '\n', 'utf8');

  return manifest;
}

// ------------------------------------------------------------------ CLI

function main(): void {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const runDir = resolveRunDir(arg);
  if (!runDir) {
    console.error('[verify:sample] 找不到 run：' + (arg ?? '(未提供)'));
    process.exit(2);
  }
  const m = buildSampleManifest(runDir);
  console.log('[verify:sample] run=' + m.runId);
  console.log('  T1 截图抽样=' + m.screenshots.length + '（阈值≥' + m.thresholds.T1 + '）');
  console.log('  T2 struct 抽样=' + m.structs.length + '（阈值 ' + m.thresholds.T2 + '）');
  console.log('  T3 关联链路（正向，阈值≥' + m.thresholds.T3 + '）=' + m.correlationLinks.length);
  console.log('  T3b 反向信号源（不计入 T3）=' + m.reverseSignals.length);
  console.log('  T4 视频连续性=' + (m.videoContinuity ? JSON.stringify(m.videoContinuity) : '无视频'));
  console.log('  T5 发现未交互=' + m.discoveredNotInteracted.length + '（阈值≥' + m.thresholds.T5 + '）');
  console.log('[verify:sample] 清单已落：' + m.sampleDir);
  process.exit(0);
}

if (require.main === module) {
  main();
}
