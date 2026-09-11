/**
 * repair.ts — 崩溃恢复（工单02 / spec §2.14 三道安全网之②③）
 *
 * 职责：
 *  - 检测并隔离「写入被打断的半截行（撕裂尾行）」：把 EOF 之后未完成的字节原样移入
 *    `raw/meta/torn-tail-<分片序号>.bin`（字节零丢失），原分片只保留完整区（逐字节未动）；
 *  - 撕裂尾行的事实**双落点**：① 时间线内追加 `meta.integrity` 留痕行（21 定案，只读 timeline
 *    的消费方也能看到「尾行被强杀截断」）；② `raw/meta/integrity.json` 机器可读摘要（organize 消费）；
 *  - 若时间线末行非 `meta.seal`（采集进程未正常收尾），补写
 *    `reason=seal-repaired-crash` 的 seal 行，并明确标注 `repaired:true / repairedBy / note`
 *    （「补写、非采集进程原笔」）；
 *  - 同步纠正 manifest 的 `capture.status`/`sealReason`（**仅当确实补写了 seal**），并追加 `degrade[]`
 *    （`session.seal-repaired` / `session.crash-recovered`），使补封口与降级标注不矛盾。
 *
 * 不变量：本模块只读取 raw 并写入 raw/meta 与 manifest；不删除任何完整行、不重写历史事件。
 * **已正常封口的 run 不碰 manifest**（不重写别人写的 capture.status/sealReason）。
 * 锁机制：活动采集进程持有 `raw/meta/.capture.lock`（含 pid）；扫描器只对「锁缺失 / 锁中 pid 已死」
 * 的 run 补封口，避免误伤正在写入的 live run。
 *
 * degrade 词表（spec §18 / schema CHANGELOG 工单18）：命名空间 `capture.degrade`，本票用到其中两码，
 * `code` 取值按冻结词表原样 = `session.seal-repaired` / `session.crash-recovered`。
 */
import fs from 'fs';
import path from 'path';
import { TimelineWriter, listTimelineShards, isRunSealed, readTimelineRows, readTimelineRowsWithBad } from './writer';
import { readManifest, updateManifest, Manifest } from '../manifest';

const LOCK_FILE = '.capture.lock';
const REPAIR_REASON = 'seal-repaired-crash';
/** degrade 码（`capture.degrade` 命名空间下的冻结词表取值；14 码集中化归工单18）。 */
const DEGRADE_SEAL_REPAIRED = 'session.seal-repaired';
const DEGRADE_CRASH_RECOVERED = 'session.crash-recovered';

export interface IntegrityReport {
  runId: string;
  schema: string;
  repairedAt: number;
  sealed: boolean;
  repairedSeal: boolean; // 是否由本模块补写了 seal-repaired-crash
  sealReason?: string;
  integritySeq?: number; // 时间线内 meta.integrity 留痕行的 seq（撕裂尾行隔离时写入）
  tornTail?: { fileRel: string; fileAbs: string; bytes: number; originalShard: string };
  badJsonRows: number; // 完整行中仍无法解析的行数（撕裂尾行已移出，此处应为 0）
  degradeCodes: string[];
  note: string;
}

function rawDirOf(runDir: string): string {
  return path.join(runDir, 'raw');
}

function lockPath(runDir: string): string {
  return path.join(rawDirOf(runDir), 'meta', LOCK_FILE);
}

/** 写锁（采集启动时调用）。 */
export function writeLock(runDir: string): void {
  const p = lockPath(runDir);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, String(process.pid), 'utf8');
}

/** 删锁（采集正常 finalize 时调用）。 */
export function removeLock(runDir: string): void {
  const p = lockPath(runDir);
  if (fs.existsSync(p)) {
    try {
      fs.unlinkSync(p);
    } catch {
      /* ignore */
    }
  }
}

/** 锁中记录的进程是否还活着（跨平台：process.kill(pid,0) 抛 ESRCH=已死，其余=活着）。 */
export function isLockAlive(runDir: string): boolean {
  const p = lockPath(runDir);
  if (!fs.existsSync(p)) return false;
  let pid = -1;
  try {
    pid = parseInt(fs.readFileSync(p, 'utf8').trim(), 10);
  } catch {
    return false;
  }
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/**
 * 仅把最后一个分片 EOF 之后的不完整尾行（撕裂尾行）移到独立字节文件，返回其信息或 null。
 * 顺序刻意是「先把坏字节落盘，再把原分片截短」：中间任意时刻被强杀，最多多出一份尾部副本，
 * **绝不会丢掉完整行**。截短用 `truncateSync`（只改文件长度元数据）而非整文件重写，
 * 避免重写过程中再次崩溃把整片写坏。
 */
function isolateTornTail(rawDir: string): IntegrityReport['tornTail'] | null {
  const shards = listTimelineShards(rawDir);
  if (shards.length === 0) return null;
  const lastShard = shards[shards.length - 1];
  const buf = fs.readFileSync(lastShard);
  if (buf.length === 0) return null;
  // 找最后一个 '\n'：其之前都是完整行，之后是撕裂尾行（可能为空）。
  const lastNl = buf.lastIndexOf(0x0a);
  const cut = lastNl === -1 ? 0 : lastNl + 1; // 完整区 = [0, cut)
  const tail = buf.subarray(cut);
  if (tail.length === 0) return null;
  const shardIndex = shards.length;
  const relName = `meta/torn-tail-${String(shardIndex).padStart(6, '0')}.bin`;
  const absBin = path.join(rawDir, relName);
  fs.mkdirSync(path.dirname(absBin), { recursive: true });
  fs.writeFileSync(absBin, tail); // ① 原样字节先落盘（字节零丢失）
  fs.truncateSync(lastShard, cut); // ② 再把原分片截到完整区（元数据操作，不重写内容）
  return {
    fileRel: relName,
    fileAbs: absBin,
    bytes: tail.length,
    originalShard: path.basename(lastShard),
  };
}

function countBadJsonRows(rawDir: string): number {
  return readTimelineRowsWithBad(rawDir).badJsonRows;
}

/**
 * 补写 `meta.integrity`（撕裂尾行留痕）+ `seal-repaired-crash` 末行（若尚未封口）。返回写作结果。
 * 通过 TimelineWriter.reopen 续写，保证 seq 跨片连续、不重置。
 * 顺序：先 `meta.integrity`（如实标注撕裂尾行隔离）再 `meta.seal`（保证 seal = 末行契约）。
 * 已封口的 run 不再写入时间线（不破坏「seal = 末行」），只由 repairRun 落 integrity.json。
 */
function maybeWriteRepairSeal(
  runDir: string,
  now: number,
  tornTail: IntegrityReport['tornTail'] | null,
): { wrote: boolean; reason?: string; integritySeq?: number; sealSeq?: number } {
  const rawDir = rawDirOf(runDir);
  if (isRunSealed(rawDir)) {
    const rows = readTimelineRows(rawDir);
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i].kind === 'meta.seal') return { wrote: false, reason: String(rows[i].reason ?? '') };
      if (rows[i].kind) break;
    }
    return { wrote: false };
  }
  const writer = TimelineWriter.reopen(rawDir);
  let integritySeq: number | undefined;
  if (tornTail) {
    // 21 定案（schema §2.14）：撕裂尾行的事实以 `meta.integrity` 行留在时间线内 —— 只读 timeline 的
    // 消费方也能看到「尾行被强杀截断、坏字节已原样隔离」，而不是静默少一行。
    const row = writer.write({
      kind: 'meta.integrity',
      ts: now,
      page: { url: '' },
      issue: 'torn-tail-line',
      detail:
        '时间线最后一个分片的尾部是半截记录（采集进程被强杀时写入被打断）。坏掉的字节已原样保存在 isolation 文件，' +
        '本行之前的完整记录逐字节未改动。',
      tornBytes: tornTail.bytes,
      quarantine: tornTail.fileRel, // 相对 raw/ 的路径（不得携带宿主绝对路径）
      badJsonRows: 0, // 隔离后完整行全部可解析
      repairedAt: now,
    });
    integritySeq = typeof row?.seq === 'number' ? row.seq : undefined;
  }
  const sealRow = writer.seal(REPAIR_REASON, {
    repaired: true,
    repairedAt: now,
    repairedBy: 'crash-safety-net',
    note: '补写，非采集进程原笔（崩溃恢复）：采集进程未正常收尾，启动时由崩溃安全网补封口。',
  });
  return { wrote: true, reason: REPAIR_REASON, integritySeq, sealSeq: typeof sealRow?.seq === 'number' ? sealRow.seq : undefined };
}

/**
 * 同步纠正 manifest：**仅当确实补写了 seal** 才改 `capture.status`/`sealReason`（崩溃 run 原 status
 * 'running' 属过时），并追加 `degrade[]` 码，使「补封口」与「降级标注」不矛盾。
 * 已正常封口的 run（repairedSeal=false）不改 capture 段——否则会用补封口的 reason 覆盖原笔 seal reason。
 * 幂等：重复调用不会重复追加 degrade 条目。
 */
function syncManifest(runDir: string, opts: { now: number; repairedSeal: boolean; tornTail: boolean; sealSeq?: number }): string[] {
  const m = (readManifest(runDir) ?? {}) as Manifest;
  const existing: Array<Record<string, unknown>> = Array.isArray(m.degrade) ? (m.degrade as Array<Record<string, unknown>>) : [];
  const degrade: Array<Record<string, unknown>> = existing.slice();
  const codes: string[] = [];
  const has = (code: string) => degrade.some((d) => d.code === code);
  if (opts.repairedSeal && !has(DEGRADE_SEAL_REPAIRED)) {
    codes.push(DEGRADE_SEAL_REPAIRED);
    degrade.push({
      code: DEGRADE_SEAL_REPAIRED,
      atSeq: opts.sealSeq,
      reason: '采集进程被强杀，启动时由崩溃安全网补写 meta.seal（非采集进程原笔）',
      recoveredAt: opts.now,
      action: 'repaired-seal-written',
    });
  }
  if (opts.tornTail && !has(DEGRADE_CRASH_RECOVERED)) {
    codes.push(DEGRADE_CRASH_RECOVERED);
    degrade.push({
      code: DEGRADE_CRASH_RECOVERED,
      reason: '撕裂尾行已隔离至 raw/meta/torn-tail-*.bin（字节零丢失），未丢失任何完整行',
      recoveredAt: opts.now,
      action: 'torn-tail-isolated',
    });
  }

  const patch: Record<string, unknown> = {};
  if (degrade.length !== existing.length) patch.degrade = degrade;
  if (opts.repairedSeal) {
    // 补封口才纠偏 capture 段（原 status 为过时的 'running'）。
    // status 用 21 定案的 'crash-recovered' 而非 'sealed'：补写的封口不得与正常收尾混为一谈
    // （否则 degrade[] 说降级、capture.status 却说正常封存，自相矛盾）。
    patch.capture = {
      status: 'crash-recovered',
      sealReason: REPAIR_REASON,
      sealRepaired: true,
      repairedAt: opts.now,
    };
  }
  if (Object.keys(patch).length > 0) updateManifest(runDir, patch);
  return codes;
}

/**
 * 修复单个 run 目录：隔离撕裂尾行 + 写 integrity + 补封口 + 纠偏 manifest。
 * 幂等：已正常封口的 run 不会二次补封口（仅补写 integrity 反映现状）。
 */
export function repairRun(runDir: string, opts?: { now?: number }): IntegrityReport {
  const runId = path.basename(runDir);
  const rawDir = rawDirOf(runDir);
  const now = opts?.now ?? Date.now();
  const hasTimeline = listTimelineShards(rawDir).length > 0;

  if (!hasTimeline) {
    const report: IntegrityReport = {
      runId,
      schema: 'docs/schema-v0.1.md §2.14（崩溃恢复）',
      repairedAt: now,
      sealed: false,
      repairedSeal: false,
      badJsonRows: 0,
      degradeCodes: [],
      note: '无时间线文件，无可恢复内容。',
    };
    return report;
  }

  const tornTail = isolateTornTail(rawDir);
  const badJsonRows = countBadJsonRows(rawDir);
  const sealInfo = maybeWriteRepairSeal(runDir, now, tornTail);
  const sealSeq = sealInfo.sealSeq;

  const degradeCodes = syncManifest(runDir, { now, repairedSeal: sealInfo.wrote, tornTail: !!tornTail, sealSeq });

  const report: IntegrityReport = {
    runId,
    schema: 'docs/schema-v0.1.md §2.14（崩溃恢复）',
    repairedAt: now,
    sealed: true,
    repairedSeal: sealInfo.wrote,
    sealReason: sealInfo.reason,
    integritySeq: sealInfo.integritySeq,
    tornTail: tornTail ?? undefined,
    badJsonRows,
    degradeCodes,
    note: sealInfo.wrote
      ? '已补写 seal-repaired-crash（非采集进程原笔）；撕裂尾行已隔离（时间线内以 meta.integrity 行留痕）。'
      : '时间线已封口，未补写 seal；仅标注完整性现状。',
  };

  const metaDir = path.join(rawDir, 'meta');
  fs.mkdirSync(metaDir, { recursive: true });
  // 落盘版本不含宿主绝对路径（fileAbs 仅内存态/CLI 使用），撕裂尾行只记相对 raw/ 的路径。
  const onDisk: Record<string, unknown> = {
    runId: report.runId,
    schema: report.schema,
    repairedAt: report.repairedAt,
    sealed: report.sealed,
    repairedSeal: report.repairedSeal,
    sealReason: report.sealReason,
    integritySeq: report.integritySeq,
    badJsonRows: report.badJsonRows,
    degradeCodes: report.degradeCodes,
    note: report.note,
  };
  if (report.tornTail) {
    onDisk.tornTail = {
      fileRel: report.tornTail.fileRel,
      bytes: report.tornTail.bytes,
      originalShard: report.tornTail.originalShard,
    };
  }
  fs.writeFileSync(path.join(metaDir, 'integrity.json'), JSON.stringify(onDisk, null, 1) + '\n', 'utf8');
  return report;
}

/** 独立入口：单个 run 补封口，或 `--scan` 扫描 out 根下所有未封口 run。 */
function repairCliMain(): void {
  const args = process.argv.slice(2);
  const outFlag = args.indexOf('--out');
  const outValue = outFlag >= 0 ? args[outFlag + 1] : undefined;
  if (args.includes('--scan')) {
    const outRoot = outValue || path.join(process.cwd(), 'out');
    const results = scanAndRepairAll(outRoot);
    console.log('[repair] 扫描 ' + outRoot + ' → 修复 ' + results.length + ' 个 run');
    for (const r of results) console.log('  ' + r.runId + ': sealed=' + r.sealed + ' repairedSeal=' + r.repairedSeal + ' badJsonRows=' + r.badJsonRows + (r.tornTail ? ' tornTail=' + r.tornTail.bytes + 'B' : ''));
    return;
  }
  // 位置参数 = runId|runDir；跳过 `--out` 及其取值，避免把 out 根目录当成 run。
  const arg = args.find((a, i) => !a.startsWith('--') && i !== outFlag + 1);
  if (!arg) {
    console.error('用法: node repair.js <runId|runDir>  或  node repair.js --scan [--out <root>]');
    process.exit(2);
  }
  let runDir = arg;
  if (!fs.existsSync(runDir) || !fs.statSync(runDir).isDirectory()) {
    runDir = path.join(process.cwd(), 'out', arg);
  }
  const report = repairRun(runDir);
  console.log('[repair] ' + report.runId + ' → ' + JSON.stringify({ sealed: report.sealed, repairedSeal: report.repairedSeal, badJsonRows: report.badJsonRows, tornTail: report.tornTail?.bytes ?? 0, degrade: report.degradeCodes }, null, 1));
  console.log('[repair] integrity → ' + path.join(rawDirOf(runDir), 'meta', 'integrity.json'));
}

if (require.main === module) {
  repairCliMain();
}

/**
 * 该 run 是否「由本工具监管、且正在采集」——用于把补封口限制在真正被中断的 run 上。
 * 判据（满足其一即可）：① `raw/meta/.capture.lock` 残留（本工具采集期必写、正常 finalize 才删）；
 * ② manifest 的 `capture.status === 'running'`（本工具采集启动即写，正常 finalize 才改 sealed）。
 * 只有两者皆不成立时，才认为它不是本工具中断的 run（例如原型期遗留目录），**不碰**——
 * 补封口会写 raw/meta 与 manifest，对未监管的历史档案属越权修改。
 */
function isSupervisedCapture(runDir: string): boolean {
  if (fs.existsSync(lockPath(runDir))) return true;
  const m = readManifest(runDir);
  const capture = m && (m.capture as Record<string, unknown> | undefined);
  return !!capture && capture.status === 'running';
}

/**
 * 扫描 out 根下所有 run，对「未封口 + 无活锁 + 确属本工具中断」的 run 补封口。
 * excludeRunDir 用于排除当前正在启动的 run（编排进程在创建新 run 之前调用本函数）。
 */
export function scanAndRepairAll(outRoot: string, excludeRunDir?: string): IntegrityReport[] {
  if (!fs.existsSync(outRoot)) return [];
  const results: IntegrityReport[] = [];
  for (const name of fs.readdirSync(outRoot)) {
    const runDir = path.join(outRoot, name);
    if (!fs.statSync(runDir).isDirectory()) continue;
    if (excludeRunDir && path.resolve(runDir) === path.resolve(excludeRunDir)) continue;
    const rawDir = rawDirOf(runDir);
    if (!fs.existsSync(rawDir)) continue;
    if (isRunSealed(rawDir)) continue; // 已封口，跳过
    // 仅在「未封口」时判断锁：live run 有活锁 → 跳过
    if (isLockAlive(runDir)) continue;
    const hasStartMarker = fs.existsSync(path.join(rawDir, 'timeline-000001.ndjson')) ||
      fs.existsSync(path.join(rawDir, 'timeline.ndjson')) ||
      (readManifest(runDir) && (readManifest(runDir) as Manifest).capture != null);
    if (!hasStartMarker) continue; // 未真正开始采集的空目录不碰
    if (!isSupervisedCapture(runDir)) continue; // 非本工具中断的 run（历史/遗留目录）不碰
    results.push(repairRun(runDir));
  }
  return results;
}
