/**
 * download-record.test.ts — 票 10 下载行为记录的**端到端证据**（接缝 = run 目录产物）
 *
 * 一次真实 run：真实 `capture-child` + 真实 headful Chromium + 本地靶场（`fixture/server.js` 的下载实验台：
 * CD 附件 CSV/JSON/XML/二进制、含身份标识的文件名、`?token=` 鉴权 URL、表单提交导出、页内 Blob、
 * 52MB 大文件、慢速大文件、沙箱 iframe 浏览器拦截）。
 * 断言只读 `<runDir>/raw/timeline.ndjson` + `<runDir>/raw/blobs/` + `<runDir>/manifest.json`，
 * **不 mock 任何内部模块、不断言私有实现**（票 01–05 已确立的接缝）。
 *
 * 四个 run（前两个是「策略/状态」正样本，后两个是**必须注入**才能驱动的失败分支）：
 *   ① main（冻结默认值）——四类 sourceType、三档保存策略、finished/canceled/interrupted/可疑；
 *   ② quota（注入小 `sessionQuotaBytes`）——会话聚合回落真相；
 *   ③ archival（注入 `archivalFailure`）——`failed(stage=archival)`；
 *   ④ browser（注入 `browserFailure`）——`failed(stage=browser)`。
 * 注入点与票 02/04 的 `AC_*_JSON` 同范式：**冻结默认值不变**，仅测试用小阈值/故障触发分支。
 *
 * 每个正向断言都配一条**真实可 FAIL 的反向 fixture**（对同一判据喂入缺陷产物或缺陷磁盘布局）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


const REPO_ROOT = path.resolve(__dirname, '..', '..');

/** 票 10 checklist② 的必记字段（每一生命周期行都必须带齐，未知名如实为 null）。 */
export const MANDATED_FIELDS = [
  'downloadId',
  'url',
  'suggestedFilename',
  'suggestedFilenameRedacted',
  'sourceType',
  'triggerSeq',
  'requestSeq',
  'size',
  'sha256',
  'magicBytes',
  'textHeadSample',
  'savedPath',
  'error',
  'stage',
] as const;
/** 票 10 checklist① 的 5 个生命周期状态（冻结）。 */
export const VALID_STATES = ['started', 'finished', 'canceled', 'failed', 'interrupted'] as const;
/** 票 10 checklist② 的 4 类来源（冻结）。 */
export const VALID_SOURCES = ['content-disposition', 'a-download-blob', 'form-submit', 'token-url'] as const;
/** 冻结阈值（spec §7）：测试只读断言，不注入。 */
export const FROZEN = { whitelistMaxBytes: 5 * 1024 * 1024, sessionQuotaBytes: 50 * 1024 * 1024, largeThresholdBytes: 50 * 1024 * 1024, sampleBytes: 1024 * 1024 };

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  recv: number;
  page: { url: string; title?: string };
  [k: string]: unknown;
}

interface RunArtifacts {
  exitCode: number;
  runDir: string;
  rows: Row[];
  manifest: Record<string, unknown>;
  blobs: Map<string, Buffer>;
}

// ============================================================ 判据（正向/反向共用同一实现）
/** 判据①②：必记字段齐备 + state/sourceType 取值合法 + 生命周期序（started 先于终态）。 */
export function lifecycleVerdict(rows: Row[]): { ok: boolean; why: string } {
  const dl = rows.filter((r) => r.kind === 'download.record');
  if (!dl.length) return { ok: false, why: '没有任何 download.record 行' };
  for (const r of dl) {
    for (const f of MANDATED_FIELDS) {
      if (!(f in r)) return { ok: false, why: 'seq=' + r.seq + ' 缺少必记字段 ' + f };
    }
    if (!(VALID_STATES as readonly string[]).includes(String(r.state))) return { ok: false, why: 'seq=' + r.seq + ' 非法 state=' + r.state };
    if (!(VALID_SOURCES as readonly string[]).includes(String(r.sourceType))) return { ok: false, why: 'seq=' + r.seq + ' 非法 sourceType=' + r.sourceType };
    if (r.state === 'finished') {
      if (typeof r.size !== 'number' || (r.size as number) <= 0) return { ok: false, why: 'finished 行 size 必须为正数：seq=' + r.seq };
      if (!/^[0-9a-f]{64}$/.test(String(r.sha256))) return { ok: false, why: 'finished 行 sha256 形态非法：seq=' + r.seq };
      if (!/^[0-9a-f]{2,32}$/.test(String(r.magicBytes))) return { ok: false, why: 'finished 行 magicBytes 形态非法：seq=' + r.seq };
    }
  }
  const groups = new Map<string, Row[]>();
  for (const r of dl) {
    const id = String(r.downloadId);
    const arr = groups.get(id) ?? [];
    arr.push(r);
    groups.set(id, arr);
  }
  for (const [id, arr] of groups) {
    arr.sort((a, b) => a.seq - b.seq);
    const started = arr.filter((r) => r.state === 'started');
    if (id.startsWith('dl-suspected-')) {
      if (started.length !== 0) return { ok: false, why: id + ' 可疑下载不应有 started 行' };
      if (!arr.some((r) => r.suspected === true && r.state === 'failed')) return { ok: false, why: id + ' 可疑下载必须如实记 failed(suspected)' };
      continue;
    }
    if (started.length !== 1) return { ok: false, why: id + ' 应恰有 1 条 started 行（实际 ' + started.length + '）' };
    if (arr[0].state !== 'started') return { ok: false, why: id + ' 的首行必须是 started' };
    const terminals = arr.filter((r) => r.state !== 'started');
    if (terminals.length !== 1) return { ok: false, why: id + ' 应恰有 1 条终态行（实际 ' + terminals.length + '）' };
  }
  return { ok: true, why: 'ok' };
}

/** 判据③：triggerSeq 回指最近的 action.*（到达序，非因果）；requestSeq 与 net.request 配对；blob 为 null。 */
export function pairingVerdict(rows: Row[]): { ok: boolean; why: string } {
  const bySeq = new Map(rows.map((r) => [r.seq, r]));
  for (const r of rows.filter((x) => x.kind === 'download.record')) {
    const suspected = r.suspected === true;
    if (!suspected) {
      if (typeof r.triggerSeq !== 'number') return { ok: false, why: 'triggerSeq 必须为 seq 数字（或对可疑下载）: seq=' + r.seq };
      const t = bySeq.get(r.triggerSeq as number);
      if (!t) return { ok: false, why: 'triggerSeq 指向不存在的行：' + r.triggerSeq };
      if (!String(t.kind).startsWith('action.')) return { ok: false, why: 'triggerSeq 必须回指 action.*（实际 ' + t.kind + '）' };
      if ((r.triggerSeq as number) >= r.seq) return { ok: false, why: 'triggerSeq 必须是**之前**到达的操作（到达序线索）' };
    }
    if (r.sourceType === 'a-download-blob') {
      if (r.requestSeq !== null) return { ok: false, why: 'blob 下载 requestSeq 必须为 null（无网络请求）：' + String(r.requestSeq) };
    } else if (r.state === 'finished' && typeof r.requestSeq !== 'number') {
      return { ok: false, why: 'finished 的非 blob 下载必须与 net.request 配对：seq=' + r.seq };
    }
    if (typeof r.requestSeq === 'number') {
      const req = bySeq.get(r.requestSeq as number);
      if (!req) return { ok: false, why: 'requestSeq 指向不存在的行：' + r.requestSeq };
      if (req.kind !== 'net.request') return { ok: false, why: 'requestSeq 必须指向 net.request（实际 ' + req.kind + '）' };
      if (req.url !== r.url) return { ok: false, why: 'requestSeq 对应请求 URL 与下载 URL 不一致：' + req.url + ' vs ' + r.url };
      if ((r.requestSeq as number) >= r.seq) return { ok: false, why: 'requestSeq 必须早于 download.record 行' };
    }
  }
  return { ok: true, why: 'ok' };
}

/** 判据④：manifest 如实声明「另存为」固有限制（不做「能抓到」的假声明）。 */
export function limitationsVerdict(manifest: Record<string, unknown>): { ok: boolean; why: string } {
  const cap = (manifest.capture ?? {}) as Record<string, unknown>;
  const dl = (cap.download ?? {}) as Record<string, unknown>;
  const lim = dl.limitations;
  if (!Array.isArray(lim) || lim.length === 0) return { ok: false, why: 'manifest.capture.download.limitations 缺失或为空' };
  if (!lim.some((s) => String(s).includes('另存为'))) return { ok: false, why: '未如实声明「另存为」对话框无法捕获这一固有限制' };
  return { ok: true, why: 'ok' };
}

/** 判据⑤：保存策略与冻结阈值一致（默认嗅探 / 白名单完整落盘 / ≥50MB 采样截断）。 */
export function savePolicyVerdict(row: Row, limits = FROZEN): { ok: boolean; why: string } {
  if (row.state !== 'finished') return { ok: false, why: '非 finished 行不适用保存策略判据' };
  const size = Number(row.size);
  const policy = String(row.savePolicy);
  if (size >= limits.largeThresholdBytes) {
    if (policy !== 'sample') return { ok: false, why: '≥50MB 必须走 sample（实际 ' + policy + '）' };
    if (row.truncated !== true) return { ok: false, why: '采样截断必须带 truncated:true' };
    if (Number(row.sampleBytes) > limits.sampleBytes) return { ok: false, why: '采样字节数超 1MB' };
    if (typeof row.savedPath !== 'string' || !String(row.savedPath).startsWith('blobs/')) return { ok: false, why: '采样兜底必须落盘且 savedPath 为 raw/ 下相对路径' };
    return { ok: true, why: 'ok' };
  }
  if (size > limits.whitelistMaxBytes) {
    if (policy !== 'none') return { ok: false, why: '超白名单单文件上限必须不落完整文件' };
    return { ok: true, why: 'ok' };
  }
  if (policy === 'full') {
    if (row.truncated === true) return { ok: false, why: '完整落盘不应带 truncated' };
    if (typeof row.savedPath !== 'string' || !String(row.savedPath).startsWith('blobs/')) return { ok: false, why: '完整落盘必须有 raw/ 下相对 savedPath' };
  }
  return { ok: true, why: 'ok' };
}

/** 判据⑧：下载请求「有 net.request + net.response、无 requestfinished」且**不误报为网络异常**。 */
export function downloadNetworkVerdict(rows: Row[]): { ok: boolean; why: string } {
  const urls = new Set(
    rows.filter((r) => r.kind === 'download.record' && r.url && !/^blob:/i.test(String(r.url))).map((r) => String(r.url)),
  );
  if (!urls.size) return { ok: false, why: '没有非 blob 的下载 URL 可供核验' };
  for (const url of urls) {
    const req = rows.find((r) => r.kind === 'net.request' && r.url === url);
    const resp = rows.find((r) => r.kind === 'net.response' && r.url === url);
    if (!req) return { ok: false, why: '下载请求缺 net.request：' + url };
    if (!resp) return { ok: false, why: '下载请求缺 net.response（应为 noRequestFinished 形态）：' + url };
    if (resp.noRequestFinished !== true) return { ok: false, why: '下载请求的 net.response 未带 noRequestFinished:true' };
    if (rows.some((r) => r.kind === 'net.requestfinished' && r.url === url)) return { ok: false, why: '下载请求不应有 requestfinished：' + url };
    const ordinary = rows.filter((r) => r.kind === 'net.failed' && r.url === url && r.expectedDownload !== true);
    if (ordinary.length) return { ok: false, why: '下载请求被当作普通网络失败：' + JSON.stringify(ordinary[0]).slice(0, 200) };
  }
  return { ok: true, why: 'ok' };
}

/** 判据⑨：已配对下载的 ERR_ABORTED 必须带 expectedDownload 语义标注。 */
export function expectedDownloadVerdict(rows: Row[]): { ok: boolean; why: string } {
  const urls = new Set(
    rows.filter((r) => r.kind === 'download.record' && r.url && !/^blob:/i.test(String(r.url))).map((r) => String(r.url)),
  );
  const aborted = rows.filter((r) => r.kind === 'net.failed' && /ERR_ABORTED/.test(String(r.errorText)));
  if (!aborted.length) return { ok: false, why: '未观测到 ERR_ABORTED（下载请求的失败形态）' };
  for (const r of aborted) {
    if (!urls.has(String(r.url))) continue; // 非下载请求的 ERR_ABORTED 不在本判据范围
    if (r.expectedDownload !== true) return { ok: false, why: '已配对下载的 ERR_ABORTED 缺 expectedDownload 标注：seq=' + r.seq };
  }
  const paired = aborted.filter((r) => urls.has(String(r.url)));
  if (!paired.length) return { ok: false, why: '没有「已配对下载」的 ERR_ABORTED 样本' };
  return { ok: true, why: 'ok' };
}

/** 判据⑩：失败/中断态如实记录不吞（canceled / interrupted / failed(stage=browser|archival) / 浏览器拦截无事件）。 */
export function failureStatesVerdict(rows: Row[], opts?: { requireArchival?: boolean }): { ok: boolean; why: string } {
  const dl = rows.filter((r) => r.kind === 'download.record');
  const states = new Set(dl.map((r) => String(r.state)));
  for (const want of ['started', 'finished', 'canceled', 'interrupted']) {
    if (!states.has(want)) return { ok: false, why: '缺少状态 ' + want + '（实际 ' + [...states].join(',') + '）' };
  }
  const failed = dl.filter((r) => r.state === 'failed');
  if (!failed.length) return { ok: false, why: '缺少 failed 行' };
  const stages = new Set(failed.map((r) => String(r.stage)));
  if (!stages.has('browser')) return { ok: false, why: 'failed 缺 stage=browser' };
  if (opts && opts.requireArchival && !stages.has('archival')) return { ok: false, why: 'failed 缺 stage=archival' };
  for (const r of failed) {
    if (!r.error) return { ok: false, why: 'failed 行必须写明 error（不吞）：seq=' + r.seq };
  }
  return { ok: true, why: 'ok' };
}

/** 判据⑥：目录全量字节扫给定秘密原值，命中数（零明文断言载体）。 */
export function plaintextScan(dir: string, secrets: string[]): { hits: number; where: string[] } {
  const where: string[] = [];
  for (const f of walkFiles(dir)) {
    const s = fs.readFileSync(f).toString('latin1');
    for (const sec of secrets) if (sec && s.includes(sec)) where.push(path.relative(dir, f) + ' ← ' + sec);
  }
  return { hits: where.length, where };
}

/** 判据⑦：下载内容不得出现在 `raw/` 之外（`analysis/`、manifest、外发包目录……）。 */
export function contentOutsideRawScan(runDir: string, marker: string): { hits: number; where: string[] } {
  const where: string[] = [];
  for (const f of walkFiles(runDir)) {
    const rel = path.relative(runDir, f);
    if (rel.split(path.sep)[0].toLowerCase() === 'raw') continue;
    const s = fs.readFileSync(f).toString('latin1');
    if (marker && s.includes(marker)) where.push(rel);
  }
  return { hits: where.length, where };
}

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const x of fs.readdirSync(dir)) {
    const p = path.join(dir, x);
    const st = fs.statSync(p);
    if (st.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

// ============================================================ 运行脚手架
function readRows(runDir: string): Row[] {
  return fs
    .readFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
}

function readBlobs(runDir: string): Map<string, Buffer> {
  const dir = path.join(runDir, 'raw', 'blobs');
  const out = new Map<string, Buffer>();
  if (!fs.existsSync(dir)) return out;
  for (const f of walkFiles(dir)) {
    out.set(path.relative(path.join(runDir, 'raw'), f).split(path.sep).join('/'), fs.readFileSync(f));
  }
  return out;
}

function startFixture(): Promise<{ dlLabUrl: string; close: () => void }> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as {
    startFixture: () => Promise<{ dlLabUrl: string; close: () => void }>;
  };
  return mod.startFixture();
}

function runCapture(runDir: string, url: string, driver: string, env: Record<string, string>): Promise<number> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [script, '--run-dir', runDir, '--url', url, '--demo', driver, '--demo-stop', 'float'],
      { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, env) },
    );
    let out = '';
    child.stdout.on('data', (b: Buffer) => (out += b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => (out += b.toString('utf8')));
    const killer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }, 300000);
    child.on('error', (e) => {
      clearTimeout(killer);
      reject(e);
    });
    child.on('exit', (code) => {
      clearTimeout(killer);
      if (process.env.AC_E2E_VERBOSE) console.log(out);
      resolve(typeof code === 'number' ? code : 1);
    });
  });
}

const RUN_CACHE = new Map<string, Promise<RunArtifacts>>();
/**
 * 跑一个真实 run（按名字 memo，避免重复起浏览器）。
 *  env 仅通过 `AC_DOWNLOAD_LIMITS_JSON` / `AC_DOWNLOAD_FAULT_JSON` 注入——**冻结默认值不变**。
 */
function artifacts(name: string, driver: string, env: Record<string, string> = {}): Promise<RunArtifacts> {
  const cached = RUN_CACHE.get(name);
  if (cached) return cached;
  const p = (async () => {
    const fixture = await startFixture();
    // 工单 24§2.3：夹具目录改由统一接缝创建并登记，文件级 after 钩子集中清理。
    // 前缀保留 name 段（`ac-dl-<name>-…`）以维持各run 变体的可区分性，语义不变。
    const runDir = createTempDir(`ac-dl-${name}-`);
    try {
      const exitCode = await runCapture(runDir, fixture.dlLabUrl, driver, env);
      return {
        exitCode,
        runDir,
        rows: readRows(runDir),
        manifest: JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')) as Record<string, unknown>,
        blobs: readBlobs(runDir),
      };
    } finally {
      try {
        fixture.close();
      } catch {
        /* ignore */
      }
    }
  })();
  RUN_CACHE.set(name, p);
  return p;
}

/** 主 run（冻结默认值）：四类来源 + 三档策略 + finished/canceled/interrupted/可疑。 */
const main = (): Promise<RunArtifacts> => artifacts('main', 'fixture/demo-driver-download.js');
/** 配额 run：注入极小会话聚合上限 → 第二个文本白名单文件回落「不落完整文件」。 */
const quota = (): Promise<RunArtifacts> =>
  artifacts('quota', 'fixture/demo-driver-download-short.js', {
    AC_DOWNLOAD_LIMITS_JSON: JSON.stringify({ sessionQuotaBytes: 400 }),
  });
/** 归档失败 run（注入；生产默认关闭）。 */
const archival = (): Promise<RunArtifacts> =>
  artifacts('archival', 'fixture/demo-driver-download-short.js', {
    AC_DOWNLOAD_FAULT_JSON: JSON.stringify({ archivalFailure: true }),
  });
/** 浏览器失败 run（注入；生产默认关闭）。 */
const browserFail = (): Promise<RunArtifacts> =>
  artifacts('browser', 'fixture/demo-driver-download-short.js', {
    AC_DOWNLOAD_FAULT_JSON: JSON.stringify({ browserFailure: 'net::ERR_FAILED' }),
  });

// ============================================================ 判据① ② kind / state / 必记字段
test('票10 判据①②：download.record 行齐备必记字段，state 承载 5 态生命周期', async () => {
  const a = await main();
  assert.equal(a.exitCode, 0, '采集子进程应正常退出');
  const v = lifecycleVerdict(a.rows);
  assert.ok(v.ok, v.why);
  const dl = a.rows.filter((r) => r.kind === 'download.record');
  assert.ok(dl.length >= 20, '应有足量 download.record 行：' + dl.length);
  const states = new Set(dl.map((r) => r.state));
  for (const s of ['started', 'finished', 'canceled', 'interrupted', 'failed']) {
    assert.ok(states.has(s), '主 run 必须覆盖状态 ' + s + '：' + JSON.stringify([...states]));
  }
  const sources = new Set(dl.map((r) => r.sourceType));
  assert.deepEqual(
    [...sources].sort(),
    [...VALID_SOURCES].sort(),
    '四类 sourceType 必须全部出现：' + JSON.stringify([...sources]),
  );
  console.log('[download.record 样例（started/finished）] ' + JSON.stringify(dl.slice(0, 2)));
  console.log('[download.record 样例（终态）] ' + JSON.stringify(dl.filter((r) => r.state !== 'started').slice(-3)));
});

test('票10 反向 fixture①②：抽掉必记字段 / 非法 state 后同一判据必须 FAIL', async () => {
  const a = await main();
  assert.ok(lifecycleVerdict(a.rows).ok, '前提：真实产物通过');
  const good = a.rows.filter((r) => r.kind === 'download.record');
  const dropField = good.map((r, i) => (i === 0 ? Object.assign({}, r, { magicBytes: undefined }) : r)) as Row[];
  delete (dropField[0] as Record<string, unknown>).magicBytes;
  assert.equal(lifecycleVerdict(dropField).ok, false, '缺 magicBytes 必须判 FAIL');
  const badState = good.map((r, i) => (i === 0 ? Object.assign({}, r, { state: 'blocked' }) : r)) as Row[];
  assert.equal(lifecycleVerdict(badState).ok, false, '非法 state（码表外的 blocked）必须判 FAIL');
  const noStart = good.filter((r) => !(r.downloadId === good[0].downloadId && r.state === 'started'));
  assert.equal(lifecycleVerdict(noStart as Row[]).ok, false, '缺 started 行必须判 FAIL');
});

// ============================================================ 判据③ triggerSeq / requestSeq 配对
test('票10 判据③：triggerSeq 回指最近 action.*（到达序非因果）；requestSeq 与 net.request 配对；blob 为 null', async () => {
  const a = await main();
  const v = pairingVerdict(a.rows);
  assert.ok(v.ok, v.why);
  const dl = a.rows.filter((r) => r.kind === 'download.record');
  const blob = dl.find((r) => r.sourceType === 'a-download-blob');
  assert.ok(blob, '必须存在 blob 下载样本');
  assert.equal(blob.requestSeq, null, 'blob 下载无网络请求 → requestSeq=null');
  assert.ok(/^blob:/i.test(String(blob.url)), 'blob 下载 url 应为 blob: 方案');
  assert.equal(a.rows.some((r) => r.kind === 'net.request' && r.url === blob.url), false, 'blob 下载不应有 net.request 行');
  const paired = dl.filter((r) => typeof r.requestSeq === 'number');
  assert.ok(paired.length >= 8, '应有足量已配对下载：' + paired.length);
  console.log('[配对样例] ' + JSON.stringify(paired.map((r) => ({ id: r.downloadId, state: r.state, url: r.url, triggerSeq: r.triggerSeq, requestSeq: r.requestSeq })).slice(0, 4)));
  console.log('[blob 下载样例] ' + JSON.stringify(blob));
  // triggerSeq 是**到达序「最近操作」标注**（非因果）：显式声明 + 断言指向的是操作行
  const bySeq = new Map(a.rows.map((r) => [r.seq, r]));
  for (const r of paired) {
    assert.ok(String(bySeq.get(r.triggerSeq as number)?.kind).startsWith('action.'), 'triggerSeq 必须是操作行');
  }
});

test('票10 反向 fixture③：把 requestSeq 指向非请求行 / 给 blob 填 requestSeq 后判据必须 FAIL', async () => {
  const a = await main();
  const dl = a.rows.filter((r) => r.kind === 'download.record');
  const finished = dl.find((r) => r.state === 'finished' && typeof r.requestSeq === 'number')!;
  const broken = a.rows.map((r) => (r.seq === finished.seq ? Object.assign({}, r, { requestSeq: 1 }) : r));
  assert.equal(pairingVerdict(broken as Row[]).ok, false, 'requestSeq 指向非 net.request 行必须判 FAIL');
  const blobIdx = dl.findIndex((r) => r.sourceType === 'a-download-blob');
  const blobRow = dl[blobIdx];
  const blobBroken = a.rows.map((r) => (r.seq === blobRow.seq ? Object.assign({}, r, { requestSeq: 1 }) : r));
  assert.equal(pairingVerdict(blobBroken as Row[]).ok, false, 'blob 下载 requestSeq 非 null 必须判 FAIL');
});

// ============================================================ 判据④ 可观测性 + 固有限制
test('票10 判据④：page/context 的 on(download) 双挂去重；「另存为」固有限制被如实记录', async () => {
  const a = await main();
  const v = limitationsVerdict(a.manifest);
  assert.ok(v.ok, v.why);
  const dl = a.rows.filter((r) => r.kind === 'download.record');
  // 双挂去重：每个真实下载事件只产出一组（1 started + 1 终态），无重复计数
  const ids = dl.filter((r) => r.state === 'started').map((r) => r.downloadId);
  assert.equal(new Set(ids).size, ids.length, '每个 download 事件只应产出 1 条 started（page+context 双挂已去重）');
  const summary = (a.manifest.capture as Record<string, unknown>).download as Record<string, unknown>;
  assert.equal(summary.started, ids.length, 'manifest 的 started 计数必须等于时间线 started 行数');
  // 挂载实证：page 级与 context 级**都**收到事件，且重复到达被去重（不重复落行）
  const listeners = summary.listeners as { page: number; context: number; duplicates: number };
  assert.ok(listeners.page >= 1, 'page 级 on(download) 必须收到事件：' + JSON.stringify(listeners));
  assert.ok(listeners.context >= 1, 'context 级 on(download) 必须收到事件：' + JSON.stringify(listeners));
  assert.equal(
    listeners.page + listeners.context - listeners.duplicates,
    ids.length,
    '到达数 − 去重数 必须等于真实 download 事件数（去重不漏不错）：' + JSON.stringify(listeners),
  );
  console.log('[固有限制声明] ' + JSON.stringify(summary.limitations));
  console.log('[监听挂载实证] ' + JSON.stringify(listeners));
});

test('票10 反向 fixture④：拿掉「另存为」限制声明后同一判据必须 FAIL', async () => {
  const a = await main();
  assert.ok(limitationsVerdict(a.manifest).ok, '前提：真实 manifest 通过');
  const stripped = JSON.parse(JSON.stringify(a.manifest)) as Record<string, unknown>;
  ((stripped.capture as Record<string, unknown>).download as Record<string, unknown>).limitations = [];
  assert.equal(limitationsVerdict(stripped).ok, false, '空 limitations 必须判 FAIL');
  const wrongText = JSON.parse(JSON.stringify(a.manifest)) as Record<string, unknown>;
  ((wrongText.capture as Record<string, unknown>).download as Record<string, unknown>).limitations = ['一切下载均可捕获'];
  assert.equal(limitationsVerdict(wrongText).ok, false, '不含「另存为」固有限制的声明必须判 FAIL');
});

// ============================================================ 判据⑤ 文件保存策略（三档）
test('票10 判据⑤：默认校验和+嗅探（不存完整文件）/ ≤5MB 白名单完整落盘 / ≥50MB 采样截断 ≤1MB', async () => {
  const a = await main();
  const dl = a.rows.filter((r) => r.kind === 'download.record');
  const finished = dl.filter((r) => r.state === 'finished');
  for (const r of finished) {
    const v = savePolicyVerdict(r);
    assert.ok(v.ok, v.why + ' ← ' + JSON.stringify(r).slice(0, 240));
  }
  // 策略 A：二进制（png）→ 不落完整文件，但仍有 sha256 + 16B 魔数
  const bin = finished.find((r) => r.ext === 'png')!;
  assert.equal(bin.savePolicy, 'none', '二进制非白名单 → 默认校验和+嗅探');
  assert.equal(bin.savedPath, null, '不存完整文件 → savedPath=null');
  assert.equal(bin.magicBytes, '89504e470d0a1a0a4141414141414141', 'PNG 前 16 字节魔数应如实取值');
  assert.equal(bin.textHeadSample, null, '二进制不产文本头采样');
  // 策略 B：csv/json/xml → 完整落盘，磁盘字节与 sha256 一致
  for (const ext of ['csv', 'json', 'xml']) {
    const row = finished.find((r) => r.ext === ext && r.savePolicy === 'full')!;
    assert.ok(row, '应有 ' + ext + ' 完整落盘样本');
    const buf = a.blobs.get(String(row.savedPath));
    assert.ok(buf, 'savedPath 必须真实存在：' + row.savedPath);
    assert.equal(buf!.length, row.size, '完整落盘字节数必须等于 size');
    assert.equal(crypto.createHash('sha256').update(buf!).digest('hex'), row.sha256, '完整落盘的 sha256 必须等于磁盘字节哈希');
    assert.ok(String(row.savedPath).startsWith('blobs/'), 'savedPath 必须是相对 raw/ 的路径');
  }
  // 策略 C：52MB → 采样截断 ≤1MB，且 sha256 是**整文件**哈希（与采样件不同）
  const big = finished.find((r) => Number(r.size) >= FROZEN.largeThresholdBytes)!;
  assert.ok(big, '应有 ≥50MB 的下载样本');
  assert.equal(big.savePolicy, 'sample');
  assert.equal(big.truncated, true);
  assert.equal(big.sampleBytes, FROZEN.sampleBytes, '采样字节数应为冻结值 1MB');
  const sampleBuf = a.blobs.get(String(big.savedPath))!;
  assert.equal(sampleBuf.length, FROZEN.sampleBytes);
  assert.notEqual(crypto.createHash('sha256').update(sampleBuf).digest('hex'), big.sha256, 'sha256 必须是整文件哈希（不是采样件哈希）');
  const csvFull = finished.find((r) => r.ext === 'csv' && r.savePolicy === 'full')!;
  console.log('[策略样例] ' + JSON.stringify([bin, csvFull, big].map((r) => ({ id: r.downloadId, ext: r.ext, size: r.size, policy: r.savePolicy, magicBytes: r.magicBytes, head: String(r.textHeadSample ?? '').slice(0, 24), savedPath: r.savedPath, truncated: r.truncated, sha256: String(r.sha256).slice(0, 16) + '…' }))));
});

test('票10 判据⑤（会话聚合）：注入小阈值后超限文件如实回落「不落完整文件」并写明原因', async () => {
  const a = await quota();
  assert.equal(a.exitCode, 0);
  const finished = a.rows.filter((r) => r.kind === 'download.record' && r.state === 'finished');
  const full = finished.filter((r) => r.savePolicy === 'full');
  const skipped = finished.filter((r) => r.savePolicy === 'none' && /会话已落盘/.test(String(r.saveReason)));
  assert.equal(full.length, 1, '仅第一个文件落进会话配额：' + full.length);
  assert.ok(skipped.length >= 1, '超会话聚合的文件必须回落不落完整文件并写明原因：' + JSON.stringify(finished.map((r) => r.saveReason)));
  for (const r of skipped) {
    assert.equal(r.savedPath, null, '回落策略不得落完整文件');
    assert.equal(savePolicyVerdict(r).ok, true, '回落策略仍须满足判据⑤');
  }
  const summary = (a.manifest.capture as Record<string, unknown>).download as Record<string, unknown>;
  assert.equal(summary.fullSaveSkippedByQuota, skipped.length, 'manifest 必须如实计数（不静默）');
  console.log('[会话聚合回落样例] ' + JSON.stringify(skipped.map((r) => ({ id: r.downloadId, size: r.size, policy: r.savePolicy, reason: r.saveReason }))));
});

test('票10 反向 fixture⑤：把采样件的 truncated 抹掉 / 把 ≥50MB 行标成 full 后判据必须 FAIL', async () => {
  const a = await main();
  const big = a.rows.find((r) => r.kind === 'download.record' && r.state === 'finished' && Number(r.size) >= FROZEN.largeThresholdBytes)!;
  assert.ok(savePolicyVerdict(big).ok, '前提：真实产物通过');
  assert.equal(savePolicyVerdict(Object.assign({}, big, { truncated: false }) as Row).ok, false, '采样件缺 truncated 必须判 FAIL');
  assert.equal(savePolicyVerdict(Object.assign({}, big, { savePolicy: 'full' }) as Row).ok, false, '≥50MB 标成完整落盘必须判 FAIL');
  assert.equal(savePolicyVerdict(Object.assign({}, big, { savedPath: 'C:\\tmp\\x.csv' }) as Row).ok, false, '宿主绝对路径 savedPath 必须判 FAIL');
});

// ============================================================ 判据⑥ 零明文
test('票10 判据⑥：下载 URL 鉴权参数经 capture-time 阻断，raw 全量字节零明文', async () => {
  const a = await main();
  const secrets = ['DEMO_DL_TOKEN_9f8e7d6c5b4a3f21', 'DEMO_DL_SIG_ab12cd34'];
  const scan = plaintextScan(a.runDir, secrets);
  assert.equal(scan.hits, 0, 'raw 全量字节不得出现鉴权参数原值：' + JSON.stringify(scan.where));
  const dl = a.rows.filter((r) => r.kind === 'download.record' && r.sourceType === 'token-url');
  assert.ok(dl.length >= 1, '应有 token-url 下载样本');
  for (const r of dl) {
    assert.ok(!String(r.url).includes(secrets[0]), 'download.record.url 不得含 token 原值');
    assert.ok(/sha256%3A[0-9a-f]{8}/.test(String(r.url)), 'download.record.url 应落指纹：' + r.url);
  }
  // 同值同指纹：URL 里的 token 与 signature 指纹形态一致（形态 ss）
  const m = /token=sha256%3A([0-9a-f]{8})/.exec(String(dl[0].url));
  assert.ok(m, 'token 指纹形态应为 sha256:前8');
  console.log('[鉴权参数阻断样例] ' + JSON.stringify({ url: dl[0].url, 指纹: m && ('sha256:' + m[1]) }));
  console.log('[零明文扫描] RUN_DIR=' + a.runDir + ' hits=' + scan.hits);
});

test('票10 反向 fixture⑥：把 token 原值写进归档后同一扫描必须命中（判据非恒真）', async () => {
  const a = await main();
  const secrets = ['DEMO_DL_TOKEN_9f8e7d6c5b4a3f21'];
  assert.equal(plaintextScan(a.runDir, secrets).hits, 0, '前提：真实产物零明文');
  const tmp = createTempDir('ac-dl-leak-');
  fs.mkdirSync(path.join(tmp, 'raw'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'raw', 'timeline.ndjson'), JSON.stringify({ kind: 'net.request', url: 'http://x/dl?token=' + secrets[0] }) + '\n');
  assert.ok(plaintextScan(tmp, secrets).hits > 0, '塞入原值后扫描必须命中 → 证明判据可 FAIL');
});

// ============================================================ 判据⑦ 内容不进包
test('票10 判据⑦：下载文件内容只落 raw/blobs/，不进 analysis/ 或 run 根（外发只留元数据的前提）', async () => {
  const a = await main();
  const marker = 'DEMO0100001';
  const scan = contentOutsideRawScan(a.runDir, marker);
  assert.equal(scan.hits, 0, '下载内容不得出现在 raw/ 之外：' + JSON.stringify(scan.where));
  assert.equal(fs.existsSync(path.join(a.runDir, 'analysis')), false, 'capture 阶段不应产出 analysis/（整理归后续阶段）');
  // 内容确实在 raw/blobs/ 内（前提成立：受控采样）
  const markerInRaw = walkFiles(path.join(a.runDir, 'raw')).some((f) => fs.readFileSync(f).toString('latin1').includes(marker));
  assert.equal(markerInRaw, true, '受控采样内容应在 raw/ 内（否则「内容不进包」是空话）');
  console.log('[内容落点] run 根文件=' + JSON.stringify(fs.readdirSync(a.runDir)) + '；raw/blobs 内命中 marker=' + markerInRaw);
});

test('票10 反向 fixture⑦：把下载内容塞到 raw/ 之外后同一判据必须 FAIL', async () => {
  const tmp = createTempDir('ac-dl-outer-');
  fs.mkdirSync(path.join(tmp, 'raw', 'blobs'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'raw', 'blobs', 'download-x.csv'), 'DEMO0100001,ok\n');
  assert.equal(contentOutsideRawScan(tmp, 'DEMO0100001').hits, 0, '前提：只落 raw/ 内时判通过');
  fs.mkdirSync(path.join(tmp, 'analysis', 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'analysis', 'evidence', 'leak.csv'), 'DEMO0100001,ok\n');
  const scan = contentOutsideRawScan(tmp, 'DEMO0100001');
  assert.ok(scan.hits > 0, '内容被塞到 analysis/ 后必须判 FAIL');
  console.log('[反向命中] ' + JSON.stringify(scan.where));
});

// ============================================================ 判据⑧⑨ 下载请求的网络形态
test('票10 判据⑧：下载请求「有 net.request + net.response、无 requestfinished」且未被误报为网络异常', async () => {
  const a = await main();
  const v = downloadNetworkVerdict(a.rows);
  assert.ok(v.ok, v.why);
  const net = (a.manifest.capture as Record<string, unknown>).network as Record<string, unknown>;
  assert.ok(Number(net.noRequestFinished) >= 8, 'manifest 的 noRequestFinished 计数应覆盖下载请求：' + String(net.noRequestFinished));
  assert.ok(Number(net.expectedDownload) >= 8, 'manifest 应单列 expectedDownload 计数：' + String(net.expectedDownload));
  assert.equal(Number(net.failed), a.rows.filter((r) => r.kind === 'net.failed').length, 'net.failed 行数计数仍自洽（票 04 不变量）');
  const sample = a.rows.find((r) => r.kind === 'net.response' && r.noRequestFinished === true && /\/dl\//.test(String(r.url)))!;
  console.log('[下载请求形态样例] ' + JSON.stringify({ seq: sample.seq, kind: sample.kind, url: sample.url, status: sample.status, noRequestFinished: sample.noRequestFinished, expectedDownload: sample.expectedDownload }));
});

test('票10 判据⑨：已配对下载的 ERR_ABORTED 带 expectedDownload 语义标注，不再当普通失败', async () => {
  const a = await main();
  const v = expectedDownloadVerdict(a.rows);
  assert.ok(v.ok, v.why);
  const aborted = a.rows.filter((r) => r.kind === 'net.failed' && /ERR_ABORTED/.test(String(r.errorText)));
  assert.ok(aborted.length >= 8, '应有足量 ERR_ABORTED 样本（下载请求的真实形态）：' + aborted.length);
  for (const r of aborted) {
    assert.equal(r.expectedDownload, true, 'ERR_ABORTED 必须带 expectedDownload：seq=' + r.seq);
    assert.equal(r.hadResponse, true, '下载请求已拿到响应 → hadResponse 应如实为 true');
  }
  console.log('[ERR_ABORTED 样例] ' + JSON.stringify(aborted.slice(0, 2).map((r) => ({ seq: r.seq, url: r.url, errorText: r.errorText, expectedDownload: r.expectedDownload, hadResponse: r.hadResponse }))));
});

test('票10 反向 fixture⑧⑨：抹掉 expectedDownload 标注后两条判据都必须 FAIL', async () => {
  const a = await main();
  assert.ok(downloadNetworkVerdict(a.rows).ok && expectedDownloadVerdict(a.rows).ok, '前提：真实产物通过');
  const stripped = a.rows.map((r) => (r.kind === 'net.failed' ? Object.assign({}, r, { expectedDownload: undefined }) : r)) as Row[];
  for (const r of stripped) delete (r as Record<string, unknown>).expectedDownload;
  assert.equal(expectedDownloadVerdict(stripped).ok, false, '缺 expectedDownload 必须判 FAIL');
  assert.equal(downloadNetworkVerdict(stripped).ok, false, '下载失败被当作普通网络异常必须判 FAIL');
});

// ============================================================ 判据⑩ 失败态如实记录不吞
test('票10 判据⑩：canceled / interrupted / failed(stage=browser|archival) / 浏览器拦截无 download 事件均如实记录', async () => {
  const a = await main();
  const v = failureStatesVerdict(a.rows);
  assert.ok(v.ok, v.why);
  const dl = a.rows.filter((r) => r.kind === 'download.record');
  const canceled = dl.filter((r) => r.state === 'canceled');
  const interrupted = dl.filter((r) => r.state === 'interrupted');
  const suspected = dl.filter((r) => r.suspected === true);
  assert.ok(canceled.length >= 1, '用户取消必须记 canceled');
  assert.ok(interrupted.length >= 1, '会话结束仍未完成必须记 interrupted');
  assert.ok(suspected.length >= 1, '浏览器拦截（沙箱 iframe 内附件导航，无 download 事件）必须如实记可疑下载');
  for (const r of suspected) {
    assert.equal(r.state, 'failed');
    assert.equal(r.stage, 'browser');
    assert.equal(r.error, 'no-download-event');
    assert.ok(typeof r.requestSeq === 'number', '可疑下载应回指其请求（响应已到达）');
  }
  const summary = (a.manifest.capture as Record<string, unknown>).download as Record<string, unknown>;
  assert.equal(summary.canceled, canceled.length, 'manifest canceled 计数须与时间线一致');
  assert.equal(summary.interrupted, interrupted.length, 'manifest interrupted 计数须与时间线一致');
  assert.equal(summary.suspectedWithoutEvent, suspected.length, 'manifest 可疑下载计数须与时间线一致');
  console.log('[失败态样例] ' + JSON.stringify({ canceled: canceled[0], interrupted: interrupted[0], suspected: suspected[0] }));
});

test('票10 判据⑩（注入分支）：failed(stage=archival) 与 failed(stage=browser) 各自如实落 stage', async () => {
  const arch = await archival();
  const archFailed = arch.rows.filter((r) => r.kind === 'download.record' && r.state === 'failed');
  assert.ok(archFailed.length >= 1, '归档失败 run 必须产出 failed 行');
  for (const r of archFailed) {
    assert.equal(r.stage, 'archival', '归档步失败必须标 stage=archival');
    assert.ok(r.error, '必须写明 error');
    assert.equal(r.size, null, '归档失败时 size 不可得 → 如实 null（不伪造）');
  }
  const br = await browserFail();
  const brFailed = br.rows.filter((r) => r.kind === 'download.record' && r.state === 'failed');
  assert.ok(brFailed.length >= 1, '浏览器失败 run 必须产出 failed 行');
  for (const r of brFailed) {
    assert.equal(r.stage, 'browser', '浏览器侧失败必须标 stage=browser');
    assert.equal(r.error, 'net::ERR_FAILED');
  }
  // 失败 run 仍须满足生命周期与字段齐备（失败不吞、结构不破）
  assert.ok(lifecycleVerdict(arch.rows).ok, lifecycleVerdict(arch.rows).why);
  assert.ok(lifecycleVerdict(br.rows).ok, lifecycleVerdict(br.rows).why);
  console.log('[注入失败分支样例] archival=' + JSON.stringify(archFailed[0]) + '\nbrowser=' + JSON.stringify(brFailed[0]));
});

test('票10 反向 fixture⑩：把 canceled/interrupted/可疑全部抹平后同一判据必须 FAIL', async () => {
  const a = await main();
  assert.ok(failureStatesVerdict(a.rows).ok, '前提：真实产物通过');
  const allFinished = a.rows
    .filter((r) => !(r.kind === 'download.record' && r.state !== 'started'))
    .concat(
      a.rows
        .filter((r) => r.kind === 'download.record' && r.state !== 'started')
        .map((r) => Object.assign({}, r, { state: 'finished', size: 1, sha256: 'a'.repeat(64), magicBytes: '61', suspected: undefined })),
    ) as Row[];
  assert.equal(failureStatesVerdict(allFinished).ok, false, '把失败态抹成 finished 必须判 FAIL');
  const noStage = a.rows.map((r) => (r.kind === 'download.record' && r.state === 'failed' ? Object.assign({}, r, { stage: undefined }) : r)) as Row[];
  for (const r of noStage) if (r.state === 'failed') delete (r as Record<string, unknown>).stage;
  assert.equal(failureStatesVerdict(noStage).ok, false, 'failed 缺 stage 必须判 FAIL');
});

// ============================================================ 不变量回归（票 01–05）
test('票10 回归：首行 meta.session / 末行 meta.seal / seq 全局单调 / 信封齐备 不被破坏', async () => {
  const a = await main();
  assert.equal(a.rows[0].kind, 'meta.session', '首行仍必须是 meta.session');
  assert.equal(a.rows[a.rows.length - 1].kind, 'meta.seal', '末行仍必须是 meta.seal');
  for (let i = 1; i < a.rows.length; i++) {
    assert.ok(a.rows[i].seq > a.rows[i - 1].seq, 'seq 仍必须全局单调（第 ' + i + ' 行）');
  }
  for (const r of a.rows) {
    assert.equal(r.v, 1);
    assert.equal(typeof r.ts, 'number');
    assert.equal(typeof r.recv, 'number');
    assert.ok(r.page && typeof r.page.url === 'string');
  }
  const channels = (a.manifest.capture as Record<string, unknown>).channels as Record<string, unknown>;
  assert.equal(channels.download, true, 'manifest.capture.channels.download 必须为 true');
  assert.equal(channels.action, true);
  assert.equal(channels.network, true);
  assert.equal(channels.snapshot, true);
  // manifest / 时间线不得出现宿主绝对路径
  const manifestRaw = fs.readFileSync(path.join(a.runDir, 'manifest.json'), 'utf8');
  assert.equal(/[A-Za-z]:\\|\/(?:Users|home)\//.test(manifestRaw), false, 'manifest 不得含宿主绝对路径');
  const timelineRaw = fs.readFileSync(path.join(a.runDir, 'raw', 'timeline.ndjson'), 'utf8');
  assert.equal(/[A-Za-z]:\\|\/(?:Users|home)\//.test(timelineRaw), false, '时间线不得含宿主绝对路径');
});
