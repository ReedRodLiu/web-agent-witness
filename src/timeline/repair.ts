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
 *  - 【票02 3c】不可恢复 run（写了锁 + manifest 但**未写出任何时间线行**）：无可封口内容，
 *    但必须清理残留活动锁并把 manifest 标回可审计状态，否则 `.capture.lock` 永久残留、每次启动被重扫。
 *
 * 不变量：本模块只读取 raw 并写入 raw/meta 与 manifest；不删除任何完整行、不重写历史事件。
 * **已正常封口的 run 不碰 manifest**（不重写别人写的 capture.status/sealReason）。
 * 锁机制：活动采集进程持有 `raw/meta/.capture.lock`（含 pid）；扫描器只对「锁缺失 / 锁中 pid 已死」
 * 的 run 补封口，避免误伤正在写入的 live run。
 *
 * degrade 词表（spec §18 / schema CHANGELOG 工单18）：命名空间 `capture.degrade`，本票用到其中两码，
 * `code` 取值按冻结词表原样 = `session.seal-repaired` / `session.crash-recovered`。
 *
 * 路径基准（票02 3d）：`quarantine` / `tornTail.fileRel` 一律**相对 run 目录下的 `raw/`**，
 * 字段旁显式声明 `quarantineBase: "raw"`（工单21 原型用的是相对 run 目录的写法，同名不同基准会误导消费方）。
 */
import fs from 'fs';
import path from 'path';
import { TimelineWriter, listTimelineShards, isRunSealed, readTimelineRows, readTimelineRowsWithBad } from './writer';
import { readManifest, updateManifest, Manifest } from '../manifest';

const LOCK_FILE = '.capture.lock';
const REPAIR_REASON = 'seal-repaired-crash';
const SCHEMA = 'docs/schema-v0.1.md §2.14（崩溃恢复）';
/** 隔离文件 / quarantine 路径的显式基准（票02 3d）。 */
const QUARANTINE_BASE = 'raw';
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
  /** 【票02 3c】不可恢复 run（无时间线行）清理了崩溃残留的活动锁。 */
  lockCleaned?: boolean;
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
      quarantineBase: QUARANTINE_BASE, // 显式声明基准，杜绝「同名不同基准」误读（票02 3d）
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
    // 无时间线分片 = 采集进程还没写出首行就退出了。**无可封口内容**（写不出 seal 也写不出 integrity），
    // 但这类 run（写了锁 + manifest、一个时间线行都没有）会留下永久残留的 `.capture.lock`，
    // 且每次启动扫描都会被命中（票02 3c 修）。
    const lockFile = lockPath(runDir);
    const hasLock = fs.existsSync(lockFile);
    if (hasLock && isLockAlive(runDir)) {
      // 锁中 pid 仍存活 = 采集正在进行（首行尚未落盘）→ 绝不碰（既不删锁也不改 manifest）。
      return {
        runId,
        schema: SCHEMA,
        repairedAt: now,
        sealed: false,
        repairedSeal: false,
        badJsonRows: 0,
        lockCleaned: false,
        degradeCodes: [],
        note: '无时间线文件；检测到活动采集锁（采集进行中），不处理。',
      };
    }

    const manifest = readManifest(runDir);
    const captureStatus = manifest ? ((manifest.capture as Record<string, unknown> | undefined)?.status as string | undefined) : undefined;
    // 「本工具监管过的 run」判据同 isSupervisedCapture：残留锁（正常 finalize 才删）或 capture.status==='running'。
    const supervised = hasLock || captureStatus === 'running';
    let lockCleaned = false;
    if (hasLock) {
      removeLock(runDir);
      lockCleaned = true;
    }
    if (supervised && manifest) {
      // 纠偏为 crash-recovered：该 run 已被本工具识别并处理（无可恢复内容），
      // 之后启动扫描不再重复命中（capture 段不再是过时的 'running'）。
      updateManifest(runDir, {
        capture: {
          status: 'crash-recovered',
          note: '启动扫描：该 run 在写出任何时间线行之前即退出（无 meta.session / 无 seal），无可恢复内容；已清理残留活动锁。',
        },
      });
    }
    return {
      runId,
      schema: SCHEMA,
      repairedAt: now,
      sealed: false,
      repairedSeal: false,
      badJsonRows: 0,
      lockCleaned,
      degradeCodes: [],
      note:
        '无时间线文件，无可恢复内容。' +
        (lockCleaned ? '已清理崩溃残留的活动锁（否则每次启动被重扫）。' : '') +
        (supervised ? 'manifest.capture.status 已纠偏为 crash-recovered。' : ''),
    };
  }

  const tornTail = isolateTornTail(rawDir);
  const badJsonRows = countBadJsonRows(rawDir);
  const sealInfo = maybeWriteRepairSeal(runDir, now, tornTail);
  const sealSeq = sealInfo.sealSeq;

  const degradeCodes = syncManifest(runDir, { now, repairedSeal: sealInfo.wrote, tornTail: !!tornTail, sealSeq });

  const report: IntegrityReport = {
    runId,
    schema: SCHEMA,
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
      // 显式声明基准：fileRel 相对 run 目录下的 raw/（票02 3d；与时间线内 meta.integrity.quarantine 同基准）
      quarantineBase: QUARANTINE_BASE,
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
 *
 * 返回值只包含**真正写入过**的 run（即补写了 seal 的）——编排进程据此打印
 * 「已为 N 个未封口 run 补写崩溃封口」，N 必须与事实相符（票02 3c 修：修复前把「什么都没写」的
 * 不可恢复 run 也计入，日志与磁盘事实不符）。这类 run 的锁清理/状态纠偏照常执行，只是不进返回值。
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
    const report = repairRun(runDir);
    if (report.repairedSeal) results.push(report); // 只统计真正补写了 seal 的 run
  }
  return results;
}
