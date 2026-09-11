/**
 * verify-archive.ts — 档案完整性核验（工单01 最小版 verify:archive；票 02 加固）
 *
 * 职责（spec §3 / acceptance-checklist §2 / 工单01 checklist ⑨；票02 补 ⑤⑥）：对一次 run 目录做机器事实检查——
 *   ① 目录结构（raw/timeline.ndjson 主文件 + 滚动分片（工单02 起；兼容遗留纯编号分片 / 单文件）
 *      + manifest.json + analysis/index.json 齐备）；
 *   ② 时间线首行为 meta.session（含 runId / targetUrl / startedAt / tool）；
 *   ③ seq 全局单调、自 1 连续无缺口；
 *   ④ manifest 必备字段（runId / startedAt / targetUrl / tool / capture.status）；
 *   ⑤【票02 加固】全行可解析：解析失败的完整行（badJsonRows）> 0 即 FAIL——撕裂尾行必须已被崩溃安全网
 *      隔离到 `raw/meta/torn-tail-*.bin`，**不许静默跳过**（修复前这里 try/catch 吞掉坏行，导致
 *      「未修复的撕裂尾行 + 未封口」的 run 仍报 PASS/exit 0）；
 *   ⑥【票02 加固】末行必须是 `meta.seal`：未封口 = 采集未正常收尾且启动扫描未补封口 → 档案不完整，判 FAIL
 *      （取「FAIL」而非「如实标降级」：本核验器的职责是**事实检查**，档案不完整的结论就该是 FAIL；
 *      崩溃后经安全网补封口的 run 末行同样是 `meta.seal`（带 `repaired:true`），照常 PASS 并在 detail 里
 *      点名「由崩溃安全网补写」，降级事实由 manifest.degrade[] / integrity.json 承载，不靠这里放水）。
 *
 * 本票最小集取舍：ref 可达性 / degrade 声明完整性 / 零明文扫描 等归后续票（verify:archive 增强 + verify:sensitive）。
 * 脚本只出事实、不下结论（spec §Testing Decisions）：每项错误回指工单，由人工判读。
 *
 * 用法：node dist/src/verify/verify-archive.js <runId|runDir>
 */
import fs from 'fs';
import path from 'path';
import { repoRoot } from '../paths';
import { listTimelineShards, readTimelineRowsWithBad } from '../timeline/writer';

export interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

export interface VerifyResult {
  runDir: string;
  runId: string;
  pass: boolean;
  checks: CheckResult[];
}

function resolveRunDir(arg: string | undefined): string | null {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(repoRoot(), 'out', arg);
  return fs.existsSync(p) ? p : null;
}

export function verifyArchive(runDir: string): VerifyResult {
  const checks: CheckResult[] = [];
  const push = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

  const timelineShards = listTimelineShards(path.join(runDir, 'raw'));
  const manifestFile = path.join(runDir, 'manifest.json');
  const indexFile = path.join(runDir, 'analysis', 'index.json');

  // ① 目录结构
  const mainFile = path.join(runDir, 'raw', 'timeline.ndjson');
  const structOk = timelineShards.length > 0 && fs.existsSync(manifestFile) && fs.existsSync(indexFile);
  push(
    '目录结构',
    structOk,
    structOk
      ? (fs.existsSync(mainFile) ? 'raw/timeline.ndjson（主文件' + (timelineShards.length > 1 ? ' + 滚动分片' : '') + '）' : 'raw/timeline-*.ndjson（遗留纯编号分片）') +
          ' + manifest.json + analysis/index.json 齐备'
      : '缺失：' +
          [timelineShards.length === 0 && 'raw/timeline.ndjson', !fs.existsSync(manifestFile) && 'manifest.json', !fs.existsSync(indexFile) && 'analysis/index.json']
            .filter(Boolean)
            .join(' / '),
  );

  // 读取时间线（全部分片，按序拼接；**不静默跳过**无法解析的行——badJsonRows 参与判定）
  const { rows, badJsonRows } = readTimelineRowsWithBad(path.join(runDir, 'raw'));

  // ② 首行 meta.session
  const first = rows[0];
  const firstOk = !!first && first.kind === 'meta.session';

  let firstDetail = firstOk ? '首行 = meta.session' : '首行不是 meta.session（实际=' + (first ? String(first.kind) : '空') + '）';
  if (firstOk) {
    const need = ['runId', 'targetUrl', 'startedAt', 'tool'] as const;
    const miss = need.filter((k) => !(k in first));
    if (miss.length) {
      firstDetail = 'meta.session 缺字段：' + miss.join(',') + '（缺项回指 工单04 Q3 / F2）';
    } else {
      firstDetail = 'meta.session 含 runId/targetUrl/startedAt/tool';
    }
  }
  push('首行 meta.session', firstOk && firstDetail.includes('含'), firstDetail);

  // ③ seq 全局单调、自 1 连续
  let seqOk = rows.length > 0;
  let seqDetail = '无时间线行';
  if (rows.length > 0) {
    seqOk = true;
    for (let i = 0; i < rows.length; i++) {
      const seq = rows[i].seq;
      if (typeof seq !== 'number' || seq !== i + 1) {
        seqOk = false;
        seqDetail = '第 ' + (i + 1) + ' 行 seq 应为 ' + (i + 1) + '，实际=' + String(seq) + '（seq 非全局单调连续，回指 工单04 F2）';
        break;
      }
    }
    if (seqOk) seqDetail = 'seq 自 1 连续至 ' + rows.length + '，无缺口';
  }
  push('seq 全局单调连续', seqOk, seqDetail);

  // ⑤ 全行可解析（撕裂尾行必须已被隔离到 raw/meta/torn-tail-*.bin；禁止静默跳过坏行）
  push(
    '全行可解析',
    badJsonRows === 0,
    badJsonRows === 0
      ? '时间线全部分片的完整行均可解析（badJsonRows=0）'
      : '有 ' + badJsonRows + ' 行无法解析（撕裂尾行未被崩溃安全网隔离？回指 票02 §2.14 / 工单21 三道安全网）',
  );

  // ⑥ 末行 meta.seal（未封口 = 档案不完整 → FAIL；崩溃补封口的 run 同样 PASS 并在 detail 点名）
  const last = rows[rows.length - 1];
  const lastOk = !!last && last.kind === 'meta.seal';
  push(
    '末行 meta.seal',
    lastOk,
    lastOk
      ? '末行 = meta.seal（reason=' + String(last.reason ?? '') + (last.repaired === true ? '，由崩溃安全网补写（非采集进程原笔）' : '') + '）'
      : '末行不是 meta.seal（实际=' + (last ? String(last.kind) : '空') + '）：采集未正常收尾且崩溃安全网未补封口，档案不完整（回指 票02 §2.14）',
  );

  // ④ manifest 必备字段
  let manifestOk = false;
  let manifestDetail = 'manifest.json 不可读';
  if (fs.existsSync(manifestFile)) {
    let m: Record<string, unknown> = {};
    try {
      m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    } catch {
      m = {};
    }
    const need = ['runId', 'startedAt', 'targetUrl', 'tool'] as const;
    const miss = need.filter((k) => !(k in m));
    const capture = m.capture as Record<string, unknown> | undefined;
    const hasCaptureStatus = !!(capture && capture.status);
    if (miss.length || !hasCaptureStatus) {
      manifestOk = false;
      manifestDetail = '缺：' + [...miss, !hasCaptureStatus && 'capture.status'].filter(Boolean).join(',') + '（回指 工单04 Q1 / manifest.ts）';
    } else {
      manifestOk = true;
      manifestDetail = 'runId/startedAt/targetUrl/tool/capture.status 齐备';
    }
  }
  push('manifest 必备字段', manifestOk, manifestDetail);

  const pass = checks.every((c) => c.ok);
  return { runDir, runId: path.basename(runDir), pass, checks };
}

function main(): void {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const runDir = resolveRunDir(arg);
  if (!runDir) {
    console.error('[verify:archive] 找不到 run：' + (arg ?? '(未提供)'));
    process.exit(2);
  }
  const res = verifyArchive(runDir);
  console.log('[verify:archive] run=' + res.runId);
  for (const c of res.checks) {
    console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.name + ' — ' + c.detail);
  }
  console.log('[verify:archive] 结论：' + (res.pass ? 'PASS' : 'FAIL'));
  process.exit(res.pass ? 0 : 1);
}

if (require.main === module) {
  main();
}
