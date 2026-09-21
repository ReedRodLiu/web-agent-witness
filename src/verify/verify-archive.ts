/**
 * verify-archive.ts — 档案完整性核验（工单01 最小版 verify:archive；票 02 加固；票 19 增强）
 *
 * 职责（spec §3 / acceptance-checklist §2 / 工单01 checklist ⑨；票02 补 ⑤⑥；票19 补 ⑦ref 可达 / ⑦资产完整性 / P1#3 负断言）：
 * 对一次 run 目录做机器事实检查——
 *   ① 目录结构（raw/timeline.ndjson 主文件 + 滚动分片（工单02 起；兼容遗留纯编号分片 / 单文件）
 *      + manifest.json + analysis/index.json 齐备）；
 *   ② 时间线首行为 meta.session（含 runId / targetUrl / startedAt / tool）；
 *   ③ seq 全局单调、自 1 连续无缺口；
 *   ④ manifest 必备字段（runId / startedAt / targetUrl / tool / capture.status）；
 *   ⑤【票02 加固】全行可解析：解析失败的完整行（badJsonRows）> 0 即 FAIL——撕裂尾行必须已被崩溃安全网
 *      隔离到 `raw/meta/torn-tail-*.bin`，**不许静默跳过**；
 *   ⑥【票02 加固】末行必须是 `meta.seal`：未封口 = 采集未正常收尾且启动扫描未补封口 → 档案不完整，判 FAIL；
 *   ⑦【票19 增强】ref 可达性（shot / struct / body / video）——枚举 raw 时间线里的 blob 引用，逐一核对文件存在；
 *   ⑧【票19 增强 · bullet ⑦ 资产完整性新轨道】manifest.params（参数集中化落盘，工单 20 定案）与
 *      manifest.degrade[]（降级码登记，工单 18 定案）必备字段断言；
 *   ⑨【票19 · P1#3 负断言】B 类产物 JSON 不得出现 capture-time 候选终局键 `settled`。
 *
 * 脚本只出事实、不下结论（spec §Testing Decisions）：每项错误回指工单，由人工判读。
 *
 * 用法：node dist/src/verify/verify-archive.js <runId|runDir> [--out <报告路径>]
 *   --out <path>：把机器事实汇总（JSON）写到该路径（覆盖式），便于 verify:v1 汇总与归档。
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

/**
 * ref 解析（兼容两种历史形态，避免「双 raw」误判）：
 *  - 当前代码产物：ref.file = `raw/blobs/shot/...`（含 raw/ 前缀）；
 *  - 早期/其它形态：ref.file = `blobs/shot/...`（不含 raw/）。
 * 任一候选路径存在即视为可达；全不存在 = 断链（事实 FAIL）。
 * 返回 null 表示 ref 字段为空/缺（不适用，不判）。
 */
function resolveRefPath(runDir: string, ref: string | undefined): string | null {
  if (typeof ref !== 'string' || !ref) return null;
  const candidates = new Set<string>();
  candidates.add(path.join(runDir, ref));
  candidates.add(path.join(runDir, 'raw', ref));
  if (ref.startsWith('raw/')) candidates.add(path.join(runDir, ref.slice(4)));
  for (const c of candidates) {
    try {
      if (fs.statSync(c)) return c;
    } catch {
      /* 不存在 */
    }
  }
  return null;
}

/** 从可能的多种形态里抽取 ref 字符串（兼容 `shot.ref.file` / `shot.file` / `shot` 为字符串）。 */
function extractRef(node: unknown): string | undefined {
  if (node == null) return undefined;
  if (typeof node === 'string') return node;
  if (typeof node === 'object') {
    const o = node as Record<string, unknown>;
    if (typeof o.file === 'string') return o.file;
    if (o.ref != null) return extractRef(o.ref);
  }
  return undefined;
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

  // ⑦（票19 增强）ref 可达性（shot / struct / body / video）
  // 枚举 raw 时间线里的 blob 引用，逐一核对文件存在；任一缺失 = 档案不完整（事实 FAIL）。
  const missingRefs: Array<{ medium: string; ref: string }> = [];
  let refRowsScanned = 0;
  let anyRef = false;
  for (const row of rows) {
    const kind = (row as { kind?: unknown }).kind;
    if (kind === 'snap.mark') {
      refRowsScanned++;
      const sm = row as { shot?: unknown; struct?: unknown };
      for (const med of ['shot', 'struct'] as const) {
        const ref = extractRef(sm[med]);
        if (ref != null) {
          anyRef = true;
          if (!resolveRefPath(runDir, ref)) missingRefs.push({ medium: med, ref });
        }
      }
    } else if (kind === 'net.body') {
      const ref = extractRef((row as { ref?: unknown }).ref);
      if (ref != null) {
        anyRef = true;
        if (!resolveRefPath(runDir, ref)) missingRefs.push({ medium: 'body', ref });
      }
    } else if (kind === 'video.seg') {
      const p = (row as { path?: unknown }).path;
      if (typeof p === 'string' && p) {
        anyRef = true;
        if (!resolveRefPath(runDir, p)) missingRefs.push({ medium: 'video', ref: p });
      }
    }
  }
  if (!anyRef) {
    // 时间线无任何 blob 引用行（如仅含 meta.session+meta.seal 的最小合法档）——无 ref 可断链，
    // 视为不适用（中性 PASS）；空档案的完整性由首行/末行/seq 等检查另行把关，不留「整体删除也 PASS」逃逸口。
    push('ref 可达(shot/struct/body/video)', true, '时间线无 shot/struct/body/video ref 引用（不适用，中性 PASS）');
  } else {
    push(
      'ref 可达(shot/struct/body/video)',
      missingRefs.length === 0,
      missingRefs.length === 0
        ? '全部 ' + refRowsScanned + ' 处 blob 引用文件均存在（含 shot/struct/body/video）'
        : '有 ' + missingRefs.length + ' 处 ref 断链：' + missingRefs.slice(0, 5).map((m) => m.medium + ':' + m.ref).join(' / '),
    );
  }

  // ⑧（票19 增强 · bullet ⑦ 资产完整性新轨道）manifest.params 与 manifest.degrade[]
  let mFull: Record<string, unknown> = {};
  if (fs.existsSync(manifestFile)) {
    try {
      mFull = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    } catch {
      mFull = {};
    }
  }
  const paramsOk = !!(mFull.params) && typeof mFull.params === 'object' && mFull.params !== null;
  push(
    'manifest.params 存在',
    paramsOk,
    paramsOk
      ? 'manifest.params 存在（参数集中化落盘，工单 20 定案）'
      : 'manifest.params 缺失或非对象（回指 工单 20 Q4：config/params.json → manifest.params）',
  );
  const degradeOk = Array.isArray(mFull.degrade);
  push(
    'manifest.degrade[] 存在',
    degradeOk,
    degradeOk
      ? 'manifest.degrade 为数组（' + (mFull.degrade as unknown[]).length + ' 条登记，工单 18 定案 14 码）'
      : 'manifest.degrade 缺失或非数组（回指 工单 18 §2.12：降级码经 capture/degrade.ts 登记）',
  );

  // ⑨（票19 · P1#3）负断言：B 类产物 JSON 不得出现 capture-time 候选终局键 `settled`
  // `settled` 是采集期候选内存态（src/capture/snapshot.ts 的 cand.settled），不进任何外发产物；
  // 一旦泄露到 analysis/ 即视为「采集态混入产物」回归。扫描 analysis/ 全部 JSON/NDJSON 文本，命中即 FAIL。
  const settledHits: string[] = [];
  const analysisRoot = path.join(runDir, 'analysis');
  if (fs.existsSync(analysisRoot)) {
    const walkJson = (d: string): void => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walkJson(p);
        else if (/\.(json|ndjson)$/.test(e.name)) {
          const text = fs.readFileSync(p, 'utf8');
          // 仅匹配**键名** "settled"（避免误伤恰含该子串的值），严谨但不漏
          if (/(^|[\s,{])"settled"\s*:/.test(text)) settledHits.push(path.relative(analysisRoot, p).split(path.sep).join('/'));
        }
      }
    };
    try {
      walkJson(analysisRoot);
    } catch {
      /* 权限等异常不阻断其他检查 */
    }
  }
  push(
    'B 类产物无 settled 键',
    settledHits.length === 0,
    settledHits.length === 0
      ? 'analysis/ 全部 JSON 未发现 capture-time 候选终局键 "settled"（P1#3 负断言）'
      : 'analysis/ 出现 "settled" 键（采集态混入产物回归）：' + settledHits.slice(0, 5).join(' / '),
  );

  const pass = checks.every((c) => c.ok);
  return { runDir, runId: path.basename(runDir), pass, checks };
}

function resolveOutPath(argOut: string | undefined, runDir: string): string | null {
  if (!argOut) return null;
  // 若是目录则落 <dir>/verify-archive.json；若是文件路径则直接用
  if (fs.existsSync(argOut) && fs.statSync(argOut).isDirectory()) return path.join(argOut, 'verify-archive.json');
  return argOut;
}

function main(): void {
  const args = process.argv.slice(2);
  const arg = args.find((a) => !a.startsWith('--'));
  const outIdx = args.indexOf('--out');
  const outArg = outIdx >= 0 ? args[outIdx + 1] : undefined;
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
  // --out：把机器事实汇总写到指定路径（覆盖式），供 verify:v1 汇总与归档复用
  const outPath = resolveOutPath(outArg, runDir);
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(
      outPath,
      JSON.stringify({ runId: res.runId, pass: res.pass, checks: res.checks }, null, 1) + '\n',
      'utf8',
    );
    console.log('[verify:archive] 事实汇总已写：' + outPath);
  }
  process.exit(res.pass ? 0 : 1);
}

if (require.main === module) {
  main();
}
