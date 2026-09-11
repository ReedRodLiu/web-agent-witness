/**
 * verify-archive.ts — 档案完整性核验（工单01 最小版 verify:archive）
 *
 * 职责（spec §3 / acceptance-checklist §2 / 工单01 checklist ⑨）：对一次 run 目录做机器事实检查——
 *   ① 目录结构（raw/timeline-*.ndjson 分片（工单02 起；兼容遗留单文件 timeline.ndjson）+ manifest.json
 *      + analysis/index.json 齐备）；
 *   ② 时间线首行为 meta.session（含 runId / targetUrl / startedAt / tool）；
 *   ③ seq 全局单调、自 1 连续无缺口；
 *   ④ manifest 必备字段（runId / startedAt / targetUrl / tool / capture.status）。
 *
 * 本票最小集取舍：ref 可达性 / degrade 声明完整性 / 零明文扫描 等归后续票（verify:archive 增强 + verify:sensitive）。
 * 脚本只出事实、不下结论（spec §Testing Decisions）：每项错误回指工单，由人工判读。
 *
 * 用法：node dist/src/verify/verify-archive.js <runId|runDir>
 */
import fs from 'fs';
import path from 'path';
import { repoRoot } from '../paths';
import { listTimelineShards } from '../timeline/writer';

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
  const structOk = timelineShards.length > 0 && fs.existsSync(manifestFile) && fs.existsSync(indexFile);
  push(
    '目录结构',
    structOk,
    structOk
      ? 'raw/timeline-*.ndjson 分片 + manifest.json + analysis/index.json 齐备'
      : '缺失：' +
          [timelineShards.length === 0 && 'raw/timeline-*.ndjson', !fs.existsSync(manifestFile) && 'manifest.json', !fs.existsSync(indexFile) && 'analysis/index.json']
            .filter(Boolean)
            .join(' / '),
  );

  // 读取时间线（全部分片，按序拼接）
  let rows: Record<string, unknown>[] = [];
  for (const shard of timelineShards) {
    const text = fs.readFileSync(shard, 'utf8');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line));
      } catch {
        /* 坏行不阻断结构判断，seq 检查会体现 */
      }
    }
  }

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
