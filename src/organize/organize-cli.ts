/**
 * organize/organize-cli.ts — 整理子进程（工单01 最小版）
 *
 * 职责（工单 checklist）：
 *  - **只读 raw**、写 analysis：产出 B 类唯一入口 `analysis/index.json`
 *    （概览 / 统计 / entries 指针 / 词汇表 / 脱敏声明）；
 *  - 确定性：`generatedAt` 由原始时间线最大时间戳**确定性推导**，冻结键名保留并
 *    并列新增 `rawCompletedAt` 同值（schema CHANGELOG 工单21 追记）——同一份 raw
 *    反复整理产出字节一致（接线层补写行带 repairedAt 的不参与推导）；
 *  - 未正常封口的 raw 仍可整理，并在 index.json 如实标注降级（不假装链路完整）。
 *
 * 本票（工单01）不做：pages/flows/endpoints/correlation/snapshots/coverage 六清单、
 * 脱敏四档管线（工单15）、evidence 证据包（工单16）—— entries 指针如实标注「未生成」。
 *
 * 用法：node dist/src/organize/organize-cli.js <runId|runDir> [--out <outRoot>]
 * 单独重跑：npm run organize -- <runId>
 */
import fs from 'fs';
import path from 'path';
import { readManifest, updateManifest } from '../manifest';
import { resolveOutRoot } from '../paths';
import { readTimelineRowsWithBad, listTimelineShards } from '../timeline/writer';

export interface OrganizeResult {
  indexFile: string;
  rawCompletedAt: number;
  timelineRows: number;
  badJsonRows: number;
  degraded: boolean;
}

interface ParsedRow {
  kind: string;
  ts: number;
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

/** 读 raw 全部分片（只读），返回可解析行与坏行计数。 */
function readTimeline(runDir: string): { rows: ParsedRow[]; badJsonRows: number } {
  const { rows, badJsonRows } = readTimelineRowsWithBad(path.join(runDir, 'raw'));
  return { rows: rows as ParsedRow[], badJsonRows };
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
  pages: '未生成（工单12 接入：页面身份与归类）',
  flows: '未生成（工单13 接入：业务流程切片）',
  endpoints: '未生成（工单14 接入：接口表与归因）',
  correlation: '未生成（工单14 接入：候选因果关联）',
  snapshots: '未生成（工单12 接入：快照身份分组与瘦身）',
  coverage: '未生成（工单17 接入：覆盖报告）',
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
};

/**
 * 整理管线本体（对 raw 只读）。抛异常表示整理失败；CLI 壳负责 manifest 回写与退出码。
 */
export function runOrganize(runDir: string): OrganizeResult {
  const runId = path.basename(runDir);
  const manifest = readManifest(runDir);
  const rawDir = path.join(runDir, 'raw');
  const shards = listTimelineShards(rawDir);
  if (shards.length === 0) {
    throw new Error(`找不到时间线：${path.join(rawDir, 'timeline-*.ndjson')}（raw 未采集或 run 目录不完整）`);
  }

  const { rows, badJsonRows } = readTimeline(runDir);

  // ---- 确定性时钟（工单21 方案甲）----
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

  // ---- 概览 / 统计 ----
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
          ? '时间线由崩溃安全网补写封口（reason=seal-repaired-crash，非采集进程原笔）；原始完整性见 raw/meta/integrity.json'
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
    },
    entries: { ...ENTRIES_TEMPLATE },
    vocabulary: VOCABULARY,
    redaction: {
      profile: 'none（工单01 最小闭环：capture-time 秘密阻断未接入（工单11/ADR-0002），export-time 脱敏未接入（工单15））',
      rulesFile: null,
      log: null,
      mediaCoverage: { textAuto: [], manualReview: [] },
      stats: { processed: 0 },
      note:
        '本票为工程骨架最小闭环验证产物：最小事件集不记录输入值与网络载荷，无秘密落盘通道；' +
        '但在两条脱敏管线接入之前，本档案仅限内网工程验证，不得外发。',
    },
  };

  const analysisDir = path.join(runDir, 'analysis');
  fs.mkdirSync(analysisDir, { recursive: true });
  const indexFile = path.join(analysisDir, 'index.json');
  fs.writeFileSync(indexFile, JSON.stringify(index, null, 1) + '\n', 'utf8');

  return {
    indexFile,
    rawCompletedAt,
    timelineRows: rows.length,
    badJsonRows,
    degraded,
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
  if (!runDir) {
    console.error('[整理] 找不到 run：' + (runArg ?? '(未提供)'));
    console.error('用法: npm run organize -- <runId>   （runId 形如 run-2026-09-11T003045-abcd，run 目录位于 out/）');
    process.exit(2);
  }
  const runId = path.basename(runDir);
  const t0 = Date.now();
  try {
    const result = runOrganize(runDir);
    updateManifest(runDir, {
      organize: {
        status: 'ok',
        startedAt: t0,
        finishedAt: Date.now(), // 墙上时钟只出现在 manifest 过程段，不进 B 类产物
        durationMs: Date.now() - t0,
        outDir: 'analysis/',
        files: ['analysis/index.json'],
        degraded: result.degraded,
        determinism: {
          rawCompletedAt: result.rawCompletedAt,
          timelineRows: result.timelineRows,
          badJsonRows: result.badJsonRows,
          note: '同一份 raw 反复整理，analysis/index.json 字节一致。',
        },
      },
    });
    console.log(`[整理] 完成：${path.basename(result.indexFile)}（${result.timelineRows} 行时间线，降级=${result.degraded}），耗时 ${Date.now() - t0}ms`);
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
