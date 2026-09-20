/**
 * verify-sample.ts — 抽样清单导出（票 19 票面 bullet ⑤；验收清单 §3 verify:sample）
 *
 * 职责：按 §5 抽样阈值（T1–T5）导出**待人工判断**的清单——脚本只出事实清单与计数，
 * **不代替人做**目视 / 盲读 / 链路 / 覆盖四项判断（验收清单 §14 红线）。
 *
 * 导出四类待人工清单：
 *   T1 截图目视抽样（≥3 张）：analysis/evidence/screenshots/ 文件清单 + 起/重要态/末代表性挑选
 *   T2 struct 盲读抽样（3 张）：analysis/evidence/page-states.ndjson 的 struct.ref 清单（盲读用，不附截图）
 *   T3 关联链路抽验（≥3 条）：analysis/correlation.json chains[] 正向归因候选（含 basis / evidence seq）
 *   T5 覆盖抽验（≥3 项「发现未交互」）：analysis/coverage.json discovery[] status=discovered-only
 * 以及一项机器可读事实（供人工对照视频）：T4 视频分段连续性（间隔/覆盖%——只算事实，不判）。
 *
 * 产物：`<runId>/verification/samples/sample-manifest.json`（清单 + 计数 + 阈值提示）。
 *
 * 用法：
 *   node dist/src/verify/verify-sample.js <runId|runDir>
 *   const r = verifySample(runDir);   // 供 verify:v1 复用
 */
import fs from 'fs';
import path from 'path';
import { repoRoot } from '../paths';

export interface SampleList {
  /** 该清单对应的验收条目。 */
  item: string;
  /** 抽样阈值（定案值，仅提示，不判）。 */
  threshold: string;
  /** 实际可抽条目数（事实）。 */
  available: number;
  /** 抽出的代表条目（指向文件或 seq，供人工打开）。 */
  entries: Array<{ label: string; ref: string; note?: string }>;
}

export interface SampleManifest {
  runId: string;
  generatedAt: string;
  lists: SampleList[];
  /** T4 视频连续性事实（机器可读，不判）。 */
  videoFact: { segments: number; maxGapMs: number | null; coveragePct: number | null; note: string };
}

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

function readNdjsonLines(p: string): Array<Record<string, unknown>> {
  if (!fs.existsSync(p)) return [];
  const out: Array<Record<string, unknown>> = [];
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as Record<string, unknown>);
    } catch {
      /* 坏行跳过（由别处对账） */
    }
  }
  return out;
}

export function verifySample(runDir: string): SampleManifest {
  const analysisDir = path.join(runDir, 'analysis');
  const runId = path.basename(runDir);
  const lists: SampleList[] = [];

  // ---- T1 截图目视抽样 ----
  const shotsDir = path.join(analysisDir, 'evidence', 'screenshots');
  const shotFiles = fs.existsSync(shotsDir) ? fs.readdirSync(shotsDir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort() : [];
  // 尝试从 page-states.ndjson 标注 起/重要态/末
  const psLines = readNdjsonLines(path.join(analysisDir, 'evidence', 'page-states.ndjson'));
  const importantSeqs = new Set<number>();
  for (const row of psLines) {
    if (row.struct && typeof row.struct === 'object') {
      /* 仅取 shot/struct ref；important 标记在 raw snap.mark，这里无法可靠取得，留空 */
    }
  }
  void importantSeqs;
  const t1Entries: Array<{ label: string; ref: string; note?: string }> = [];
  if (shotFiles.length) {
    const pickIdx = new Set<number>([0, Math.floor((shotFiles.length - 1) / 2), shotFiles.length - 1]);
    shotFiles.forEach((f, i) => {
      if (pickIdx.has(i)) t1Entries.push({ label: 'shot#' + (i + 1), ref: 'analysis/evidence/screenshots/' + f, note: i === 0 ? '起始页候选' : i === shotFiles.length - 1 ? '结束前末屏候选' : '中间态候选' });
    });
  }
  lists.push({ item: 'T1 截图目视抽样', threshold: '≥3 张（必含起始页 / 一个重要态 / 结束前末屏）', available: shotFiles.length, entries: t1Entries });

  // ---- T2 struct 盲读抽样 ----
  const structRefs: Array<{ label: string; ref: string }> = [];
  for (const row of psLines) {
    const st = (row as { struct?: { ref?: unknown } }).struct;
    if (st && typeof st.ref === 'string') structRefs.push({ label: 'seq' + String(row.seq ?? '?'), ref: st.ref });
  }
  lists.push({
    item: 'T2 struct 盲读抽样',
    threshold: '3 张（建议含 1 表格页 + 1 弹窗/菜单态；无表格放宽）',
    available: structRefs.length,
    entries: structRefs.slice(0, 3).map((s) => ({ label: s.label, ref: s.ref, note: '盲读用：只读 struct，不附截图' })),
  });

  // ---- T3 关联链路抽验 ----
  const corr = readJsonSafe(path.join(analysisDir, 'correlation.json'));
  const chains = (corr?.chains as Array<Record<string, unknown>> | undefined) ?? [];
  const t3Entries: Array<{ label: string; ref: string; note?: string }> = [];
  chains.slice(0, 8).forEach((c, i) => {
    const basis = (c.basis as unknown) ?? (c.causality as unknown) ?? 'n/a';
    const ev = Array.isArray(c.evidence) ? (c.evidence as unknown[]).join(',') : '';
    t3Entries.push({ label: 'chain#' + (i + 1), ref: 'analysis/correlation.json#chains[' + i + ']', note: 'basis=' + String(basis) + (ev ? ' evidence=[' + ev + ']' : '') });
  });
  lists.push({ item: 'T3 关联链路抽验', threshold: '≥3 条真实链路（每条带 basis / evidence seq 可回 raw）', available: chains.length, entries: t3Entries.slice(0, Math.max(3, t3Entries.length)) });

  // ---- T5 覆盖抽验（发现未交互） ----
  const cov = readJsonSafe(path.join(analysisDir, 'coverage.json'));
  const discovery = (cov?.discovery as Array<Record<string, unknown>> | undefined) ?? [];
  const discoveredOnly = discovery.filter((d) => d.status === 'discovered-only');
  const t5Entries: Array<{ label: string; ref: string; note?: string }> = [];
  discoveredOnly.slice(0, 8).forEach((d, i) => {
    const name = (d.name as unknown) ?? (d.kind as unknown) ?? '?';
    const pathv = (d.path as unknown) ?? (d.normPath as unknown) ?? '';
    t5Entries.push({ label: 'discovered#' + (i + 1), ref: 'analysis/coverage.json#discovery[' + i + ']', note: 'name=' + String(name) + (pathv ? ' path=' + String(pathv) : '') });
  });
  lists.push({ item: 'T5 覆盖抽验', threshold: '≥3 项「发现未交互」', available: discoveredOnly.length, entries: t5Entries.slice(0, Math.max(3, t5Entries.length)) });

  // ---- T4 视频连续性事实（机器可读，不判） ----
  const videoFact = computeVideoFact(runDir);

  return { runId, generatedAt: new Date().toISOString(), lists, videoFact };
}

function computeVideoFact(runDir: string): SampleManifest['videoFact'] {
  const rawDir = path.join(runDir, 'raw');
  const shards = (() => {
    // 复用 timeline writer 的枚举过于重，这里直接列 raw 下 ndjson 分片
    if (!fs.existsSync(rawDir)) return [] as string[];
    const out: string[] = [];
    const main = path.join(rawDir, 'timeline.ndjson');
    if (fs.existsSync(main)) out.push(main);
    for (const f of fs.readdirSync(rawDir)) {
      if (/^timeline-\d+\.ndjson$/.test(f)) out.push(path.join(rawDir, f));
    }
    return out;
  })();
  const segs: Array<{ start: number; end: number }> = [];
  let videoSegCount = 0;
  for (const shard of shards) {
    for (const line of fs.readFileSync(shard, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const j = JSON.parse(line) as { kind?: unknown; startMs?: unknown; endMs?: unknown };
        if (j.kind === 'video.seg' && typeof j.startMs === 'number' && typeof j.endMs === 'number') {
          segs.push({ start: j.startMs, end: j.endMs });
          videoSegCount++;
        }
      } catch {
        /* 坏行 */
      }
    }
  }
  if (videoSegCount === 0) {
    return { segments: 0, maxGapMs: null, coveragePct: null, note: 'raw 无 video.seg（视频通道未启用/降级）' };
  }
  segs.sort((a, b) => a.start - b.start);
  let maxGap = 0;
  for (let i = 1; i < segs.length; i++) {
    const gap = segs[i].start - segs[i - 1].end;
    if (gap > maxGap) maxGap = gap;
  }
  const span = segs[segs.length - 1].end - segs[0].start;
  const covered = segs.reduce((s, x) => s + (x.end - x.start), 0);
  const coveragePct = span > 0 ? Math.round((covered / span) * 1000) / 10 : null;
  return { segments: videoSegCount, maxGapMs: maxGap, coveragePct, note: '相邻段最大间隔=' + maxGap + 'ms；覆盖会话时长=' + (coveragePct ?? '?') + '%' };
}

function main(): void {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const runDir = resolveRunDir(arg);
  if (!runDir) {
    console.error('[verify:sample] 找不到 run：' + (arg ?? '(未提供)'));
    process.exit(2);
  }
  const m = verifySample(runDir);
  const outDir = path.join(runDir, 'verification', 'samples');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'sample-manifest.json');
  fs.writeFileSync(outPath, JSON.stringify(m, null, 1) + '\n', 'utf8');
  console.log('[verify:sample] run=' + m.runId);
  for (const l of m.lists) {
    console.log('  ' + l.item + '：可抽=' + l.available + '（阈值 ' + l.threshold + '）；已导出 ' + l.entries.length + ' 条代表');
    for (const e of l.entries) console.log('    - ' + e.ref + (e.note ? '  （' + e.note + '）' : ''));
  }
  console.log('  T4 视频：' + m.videoFact.note);
  console.log('[verify:sample] 抽样清单已写：' + outPath + '（脚本只出清单与计数，四项判断由人做）');
  process.exit(0);
}

if (require.main === module) {
  main();
}
