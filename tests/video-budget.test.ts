/**
 * video-budget.test.ts — 票 07「视频与长图；体积预算与 degrade[]」的**端到端证据**
 *
 * 接缝 = **run 目录产物**（票 01–10 已确立）：真实 `capture-child` + 真实 headful Chromium + 本地靶场，
 * 断言只读 `<runDir>/manifest.json`、`<runDir>/raw/timeline.ndjson`、`<runDir>/raw/blobs/video/*.webm`、
 * `<runDir>/raw/blobs/shot/*-full*.jpg` —— **不 mock 任何内部模块**。
 *
 * 五类 run：
 *  ① **标准档**（`--profile standard`）：视频开 + 长图开，注入小阈值触发轮转（`video.seg-full`）、
 *     会话配额（`video.quota-exceeded`）与长图提醒阈值（`snap.long-oversize`）；
 *  ② **轻量档**（`--profile light`）：视频关 / 长图关 / body 50MB；
 *  ③ **编码器失败注入**（`AC_VIDEO_FAULT_JSON`）：`video.encoder-fail` 分支；
 *  ④ **普通长页面**（修复用例）：文档高 > 视口且 < 16384px 也必须补一张整页长图（不分块）；
 *  ⑤ **net 元数据配额**（`AC_NET_LIMITS_JSON` 小阈值）：`net.quota` 提醒不强制丢。
 *
 * 硬判据（票 07 checklist 11 条）逐条有断言；其中「每个 .webm 真实可播放且时长非零」用
 * **Playwright 自带 ffmpeg 实测探测**（不是「只看文件存在」）。
 *
 * 每条关键断言都配一条**真实可 FAIL 的构造用例**（对同一断言喂入缺陷产物，见文件末尾），
 * 证明断言非恒真、非 `N/A` 逃逸、非 `try/catch` 吞失败。
 *
 * ── 确定性与环境边界（BLOCK-2，如实登记）────────────────────────────────────────────
 *  - **节奏确定性**：`AC_VIDEO_LIMITS_JSON` 增 `bytesPerMsSeed` 种子注入位 → 轮转预算/节奏可预测
 *    （否则首段码率随页面活动度漂移，断言不稳定）；「配额越界后仍产出分段」等断言已收敛到
 *    **确实受保证的不变量**（`quota.action==='notify-only'` + 越界后仍存在后续分段 + run 正常封存）。
 *  - **run 目录唯一化（`RUN_TAG`）**：`capture-child` 启动时 `rmSync` 浏览器 profile 目录
 *    （`profile/<runDir basename>`）；若上一次执行的同名 run 的 Chromium 仍持有句柄，Windows 下会
 *    `EPERM: rmdir`（子进程 exit=1）或 `rmSync` 长时间阻塞（表现为子进程 300s 被杀、输出为空）。
 *    实测根因即此——run 目录名唯一化后 profile 不再跨次复用。
 *  - **环境级 flake（如实登记，不得当成缺陷、也不得当成「已消除」）**：本票测试含录屏、显著偏重；
 *    密集 headful 下子进程**偶发**非零退出/启动挂起（随机端口撞 Chromium 禁端口、Chromium fast-fail
 *    `exit=3221226505`、宿主负载高时浏览器启动变慢），属**环境级**、与本票代码无因果关系
 *    （实证：最轻的 `video.encoder-fail` 用例——不录屏、无 video.seg——也曾被同样机制打挂）。
 *    首次失败请先重跑确认；本文件的断言本身已尽量与录制节奏解耦。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';

// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});
import { repairRun, writeLock } from '../src/timeline/repair';

const REPO_ROOT = path.resolve(__dirname, '..', '..');

/**
 * 本次进程执行的唯一标记：拼进 run 目录名。
 *
 * 必要性（实测修复）：`capture-child` 启动时对 `profile/<runDir basename>` 做 `rmSync(recursive)`；
 * Windows 上若上一次执行的同名 run 的 Chromium 仍持有该 profile（句柄未释放），会 `EPERM: rmdir
 * component_crx_cache` 致子进程 `exit=1`（实测：同文件连续两次执行时命中）。run 目录名唯一化后，
 * profile 目录不再跨次复用，消除这一**测试脚手架级**不稳定（生产 runDir 由 runId 生成、天然唯一）。
 */
const RUN_TAG = process.pid.toString(36) + '-' + Date.now().toString(36);

/** 冻结的 14 码（独立事实源 = spec §2.12 / 18 定案；断言据此写死，不读实现常量）。 */
const FROZEN_DEGRADE_CODES = [
  'disk.low-water',
  'video.seg-full',
  'video.quota-exceeded',
  'video.encoder-fail',
  'body.cap-10mb',
  'body.evicted',
  'body.session-quota',
  'snap.long-oversize',
  'snap.viewport-oversize',
  'struct.budget-hit',
  'net.quota',
  'console.quota',
  'session.crash-recovered',
  'session.seal-repaired',
] as const;

/** 冻结档位（spec §7：1280×720 q80）。 */
const FROZEN_VIDEO_PRESET = { width: 1280, height: 720, quality: 80 };
/** 冻结长图分块阈值（spec §2.7：≥16384px 需分块）。 */
const FROZEN_CHUNK_PX = 16384;
/** 冻结单段/会话视频上限（spec §7：300MB / 2GiB）。 */
const FROZEN_VIDEO_SEG_BYTES = 300 * 1024 * 1024;
const FROZEN_VIDEO_SESSION_BYTES = 2 * 1024 * 1024 * 1024;
/** 冻结长图提醒阈值 10MB（18 定案）。 */
const FROZEN_LONG_REMINDER_BYTES = 10 * 1024 * 1024;
/**
 * **`video.seg.size` 上界余量（独立事实源，不读实现常量）**：单段体积必须 ≤ `segMaxBytes × 该余量`。
 *
 * 口径与理由（BLOCK-1 修复）：轮转预算基于**历史最大码率**外推、`stop()` 才物化，无法事前精确停在
 * `segMaxBytes`；轮转检查节拍（下限 50ms）+ screencast stop 时延叠加在预算上，叠加「码率跳升」，
 * 理论最坏 ≈ (1 + (tick+latency)/budget)·peak/seed ≈ 1.8–2.0；本机实测（seed=116.25）最坏 1.45×。
 * 取 2.5× 吸收跨 run 方差；仍能把审核实证的失控样本（8.8×–29×）判 FAIL。
 */
const SEG_UPPER_MARGIN = 2.5;
/** net 元数据提醒阈值测试注入值（冻结默认 50MB 不变；仅以小阈值触发同一代码路径）。 */
const NET_META_QUOTA_INJECT_BYTES = 4096;

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  recv: number;
  page: { url: string; title?: string };
  [k: string]: unknown;
}

interface RunView {
  dir: string;
  rows: Row[];
  manifest: Record<string, unknown>;
}

interface FixtureUrls {
  longLabUrl: string;
  longNormalUrl: string;
  netLabUrl: string;
  close: () => void;
}

function startFixture(): Promise<FixtureUrls> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as { startFixture: () => Promise<FixtureUrls> };
  return mod.startFixture();
}

interface CaptureRun {
  code: number;
  out: string;
}

function runCapture(runDir: string, url: string, driver: string, profile: string, env: Record<string, string>): Promise<CaptureRun> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [script, '--run-dir', runDir, '--url', url, '--demo', driver, '--demo-stop', 'float', '--profile', profile],
      { cwd: REPO_ROOT, stdio: ['pipe', 'pipe', 'pipe'], env: Object.assign({}, process.env, env) },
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
      if (process.env.AC_VIDEO_VERBOSE) console.log(out);
      resolve({ code: typeof code === 'number' ? code : 1, out });
    });
  });
}

/** 采集子进程必须正常退出——失败时把子进程输出尾段带进断言消息，便于定位（不静默吞失败）。 */
function assertCaptured(run: CaptureRun, label: string): void {
  assert.equal(run.code, 0, label + '：采集子进程应正常退出，实际 exit=' + run.code + '\n--- 子进程输出尾段 ---\n' + run.out.slice(-1200));
}

/** 读一个 run 目录的产物视图（断言只吃这个视图；反向用例喂同一形状）。 */
function view(runDir: string): RunView {
  const manifestPath = path.join(runDir, 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'run 目录应有 manifest.json：' + manifestPath);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
  const timeline = path.join(runDir, 'raw', 'timeline.ndjson');
  assert.ok(fs.existsSync(timeline), 'run 目录应有 raw/timeline.ndjson');
  const rows = fs
    .readFileSync(timeline, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
  return { dir: runDir, rows, manifest };
}

function captureOf(v: RunView): Record<string, unknown> {
  const c = v.manifest.capture;
  assert.ok(c && typeof c === 'object', 'manifest.capture 必须存在');
  return c as Record<string, unknown>;
}

function degradeOf(v: RunView): Array<Record<string, unknown>> {
  const d = v.manifest.degrade;
  assert.ok(Array.isArray(d), 'manifest.degrade[] 必须存在（18 定案）');
  return d as Array<Record<string, unknown>>;
}

function degradeHas(v: RunView, code: string): Record<string, unknown> | null {
  return degradeOf(v).find((e) => e.code === code) ?? null;
}

function videoSegRows(v: RunView): Row[] {
  return v.rows.filter((r) => r.kind === 'video.seg');
}

function runRoot(suffix: string): string {
  // 工单 24§2.3：夹具目录改由统一接缝创建并登记，文件级 after 钩子集中清理。
  // 保留「共享根 + suffix 子目录」形态（suffix 参与多处断言路径拼接，语义不变）。
  const base = createTempDir('ac-video-budget-');
  const root = path.join(base, suffix);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  return root;
}

// ---------------------------------------------------------------- ffmpeg 时长探测
/** 定位 Playwright 自带 ffmpeg（不依赖 PATH 上的 ffmpeg）。 */
export function findFfmpeg(): string {
  const roots = [process.env.LOCALAPPDATA, process.env.HOME, process.env.HOME && (process.env.HOME + '/Library/Caches'), '/Users/liuyuxuan/Library/Caches'].filter(Boolean) as string[];
  const candidates =
    process.platform === 'win32'
      ? ['ffmpeg-1011/ffmpeg-win64.exe', 'ffmpeg-1010/ffmpeg-win64.exe']
      : process.platform === 'darwin'
        ? ['ffmpeg-1011/ffmpeg-mac', 'ffmpeg-1010/ffmpeg-mac']
        : ['ffmpeg-1011/ffmpeg-linux', 'ffmpeg-1010/ffmpeg-linux'];
  for (const r of roots) {
    for (const c of candidates) {
      const p = path.join(r, 'ms-playwright', c);
      if (fs.existsSync(p)) return p;
    }
  }
  throw new Error('未找到 Playwright 自带 ffmpeg（判据③要求真实探测 .webm 时长，不得只断文件存在）');
}

export interface WebmProbe {
  ok: boolean;
  durationSec: number;
  width: number;
  height: number;
  codec: string;
  raw: string;
}

/**
 * 真实解码探测：`ffmpeg -i <file> -f null -`，从输出解析 Duration / 分辨率 / 编码器。
 * 坏文件（0 字节 / 非 WebM）会得到 `ok:false` 或 duration 0 —— 判据因此可 FAIL。
 */
export function probeWebm(ffmpeg: string, file: string): WebmProbe {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' });
  const raw = String(r.stderr || '');
  const dm = /Duration:\s*(\d+):(\d+):(\d+)\.(\d+)/.exec(raw);
  const sm = /Video:\s*([a-z0-9_]+)[^\n]*?(\d{2,5})x(\d{2,5})/i.exec(raw);
  const durationSec = dm ? Number(dm[1]) * 3600 + Number(dm[2]) * 60 + Number(dm[3]) + Number('0.' + dm[4]) : 0;
  return {
    ok: durationSec > 0,
    durationSec,
    width: sm ? Number(sm[2]) : 0,
    height: sm ? Number(sm[3]) : 0,
    codec: sm ? sm[1].toLowerCase() : '',
    raw,
  };
}

// ---------------------------------------------------------------- 断言族（正反两用）
/** 判据①：视频主通道 `page.screencast`，冻结档位 1280×720 / q80。 */
export function assertVideoChannel(v: RunView): void {
  const c = captureOf(v);
  const channels = c.channels as Record<string, unknown> | undefined;
  assert.equal(channels?.video, true, 'manifest.capture.channels.video 必须为 true（标准档视频开）');
  const video = c.video as Record<string, unknown> | undefined;
  assert.ok(video, 'manifest.capture.video 统计块必须存在');
  assert.deepEqual(video?.preset, FROZEN_VIDEO_PRESET, '视频档位必须为冻结值 1280×720 / quality 80（spec §7）');
  assert.ok(
    (videoSegRows(v).length ?? 0) > 0,
    '标准档必须产出 video.seg 注册行（否则判据①「主通道 page.screencast」无证据）',
  );
}

/** 判据②：`video.seg` 注册行字段齐备，`.webm` 外置 `blobs/video/` 且真实存在、大小自洽。 */
export function assertVideoSegRows(v: RunView): void {
  const segs = videoSegRows(v);
  assert.ok(segs.length >= 2, '标准档应产出 ≥2 段视频（轮转阈值被注入调小），实际 ' + segs.length);
  let prevSeg = -1;
  for (const r of segs) {
    assert.equal(typeof r.seg, 'number', 'video.seg.seg 必须是数字：' + JSON.stringify(r));
    assert.ok((r.seg as number) > prevSeg, 'video.seg.seg 必须递增');
    prevSeg = r.seg as number;
    const p = String(r.path ?? '');
    assert.match(p, /^blobs\/video\/seg-\d{5}\.webm$/, 'video.seg.path 必须是相对 raw/ 的 blobs/video/seg-000NN.webm，实际：' + p);
    assert.ok(!path.isAbsolute(p) && !/^[a-zA-Z]:/.test(p), 'video.seg.path 不得是宿主绝对路径：' + p);
    assert.equal(typeof r.startMs, 'number', 'video.seg.startMs 必须是数字');
    assert.equal(typeof r.endMs, 'number', 'video.seg.endMs 必须是数字');
    assert.ok((r.endMs as number) > (r.startMs as number), 'video.seg.endMs 必须晚于 startMs');
    assert.ok((r.size as number) > 0, 'video.seg.size 必须为正');
    const abs = path.join(v.dir, 'raw', p);
    assert.ok(fs.existsSync(abs), 'video.seg.path 指向的文件必须真实存在：' + abs);
    assert.equal(fs.statSync(abs).size, r.size, 'video.seg.size 必须与磁盘文件大小一致：' + p);
  }
}

/** 判据③（时间轴部分）：相邻分段间隔 ≤1s；覆盖会话主体 ≥90%。 */
export function assertVideoContinuity(v: RunView): { maxGapMs: number; coverage: number } {
  const segs = videoSegRows(v);
  assert.ok(segs.length >= 1, '无 video.seg 行，无法评估连续性');
  let maxGap = 0;
  for (let i = 1; i < segs.length; i++) {
    const gap = (segs[i].startMs as number) - (segs[i - 1].endMs as number);
    assert.ok(gap >= 0, '相邻分段不得重叠（startMs 早于上一段 endMs）');
    if (gap > maxGap) maxGap = gap;
  }
  assert.ok(maxGap <= 1000, '相邻分段间隔必须 ≤1000ms（T4 冻结判据），实际 ' + maxGap + 'ms');
  const first = v.rows[0];
  const seal = v.rows[v.rows.length - 1];
  assert.equal(v.rows[0].kind, 'meta.session', '时间线首行必须是 meta.session');
  assert.equal(seal.kind, 'meta.seal', '时间线末行必须是 meta.seal');
  const span = seal.ts - first.ts;
  assert.ok(span > 0, '会话跨度必须为正');
  // 覆盖口径 = 分段与「会话跨度 [meta.session.ts, meta.seal.ts]」的**交集**之和 / 会话跨度。
  // 视频先于导航开录（早于 meta.session 行），故不取交集会得到 >100% 的虚高值。
  const covered = segs.reduce((a, r) => {
    const lo = Math.max(r.startMs as number, first.ts);
    const hi = Math.min(r.endMs as number, seal.ts);
    return a + Math.max(0, hi - lo);
  }, 0);
  const coverage = covered / span;
  assert.ok(coverage >= 0.9, '视频覆盖会话主体必须 ≥90%，实际 ' + (coverage * 100).toFixed(2) + '%');
  return { maxGapMs: maxGap, coverage };
}

/** 判据③（可播放部分）：每个 `.webm` 真实可解码、时长非零、分辨率 = 冻结档位。 */
export function assertVideoPlayable(v: RunView): Array<{ file: string; durationSec: number }> {
  const ffmpeg = findFfmpeg();
  const out: Array<{ file: string; durationSec: number }> = [];
  const segs = videoSegRows(v);
  assert.ok(segs.length > 0, '无 video.seg 行，无法探测时长');
  for (const r of segs) {
    const abs = path.join(v.dir, 'raw', String(r.path));
    const p = probeWebm(ffmpeg, abs);
    assert.ok(
      p.ok,
      '.webm 必须真实可播放且时长非零（ffmpeg 实测），实际 ' + JSON.stringify({ file: r.path, duration: p.durationSec }),
    );
    assert.equal(p.width, FROZEN_VIDEO_PRESET.width, 'webm 宽度应为冻结 1280：' + r.path);
    assert.equal(p.height, FROZEN_VIDEO_PRESET.height, 'webm 高度应为冻结 720：' + r.path);
    assert.match(p.codec, /vp8/, '视频编码应为 VP8（WebM/VP8，03 定案）：' + r.path + ' 实际 ' + p.codec);
    out.push({ file: String(r.path), durationSec: p.durationSec });
  }
  return out;
}

/** 判据④：单段达上限轮转（`video.seg-full`，事后追认）；会话达软上限弹提醒但不强制停。 */
export function assertRotationAndQuota(v: RunView): void {
  const video = captureOf(v).video as Record<string, unknown>;
  const limits = video.limits as Record<string, number>;
  const segs = videoSegRows(v);
  const total = segs.reduce((a, r) => a + (r.size as number), 0);

  // 轮转：至少一段达到注入的单段上限（同一代码路径即冻结 300MB 路径）。
  const over = segs.filter((r) => (r.size as number) >= limits.segMaxBytes);
  assert.ok(over.length >= 1, '应至少有一段达到单段上限（轮转阈值），实际无');
  const segFull = degradeHas(v, 'video.seg-full');
  assert.ok(segFull, '达到单段上限必须登记降级码 video.seg-full（提醒 + 记码）');
  assert.equal(
    segFull?.action,
    'rotate-recorded',
    'video.seg-full 的动作口径应为 rotate-recorded（**事后追认**：段收尾后才发现超限，非事前主动轮转）',
  );

  // 会话软上限：提醒 + 记码，**不强制停**。
  assert.ok(total >= limits.sessionSoftLimitBytes, '本 run 会话累计应超过注入的会话软上限（否则该分支未被触发）');
  const quota = degradeHas(v, 'video.quota-exceeded');
  assert.ok(quota, '超过会话软上限必须登记 video.quota-exceeded');
  assert.equal(quota?.action, 'notify-only', 'video.quota-exceeded 必须是 notify-only（提醒不强制停）');
  assert.equal(video.quotaHit, true, 'manifest.capture.video.quotaHit 应为 true');

  // 「不强制停」的实证：配额越界之后仍有新分段产出（受保证的不变量；已用 bytesPerMs 种子使轮转节奏可预测）。
  let cum = 0;
  let crossIdx = -1;
  for (let i = 0; i < segs.length; i++) {
    cum += segs[i].size as number;
    if (cum >= limits.sessionSoftLimitBytes) {
      crossIdx = i;
      break;
    }
  }
  assert.ok(crossIdx >= 0, '应能定位配额越界点');
  assert.ok(
    segs.length > crossIdx + 1,
    '配额越界后必须继续产出分段（提醒不强制停），实际越界于第 ' + (crossIdx + 1) + ' 段、共 ' + segs.length + ' 段',
  );
}

/**
 * BLOCK-1 上界断言：单段体积**不得显著超过** `segMaxBytes`（余量口径见 `SEG_UPPER_MARGIN`）。
 *
 * 这条断言正是 BLOCK-1 审核指「测试从不断言」的那条：轮转预算失控（用上一段低码率外推）时，
 * 单段可达 `segMaxBytes` 的 8.8×–29×，本条会 FAIL。
 */
export function assertVideoSegUpperBound(v: RunView, margin: number = SEG_UPPER_MARGIN): void {
  const video = captureOf(v).video as Record<string, unknown>;
  const limits = video.limits as Record<string, number>;
  assert.ok(limits && typeof limits.segMaxBytes === 'number' && limits.segMaxBytes > 0, 'manifest.capture.video.limits.segMaxBytes 必须存在');
  const segs = videoSegRows(v);
  assert.ok(segs.length >= 1, '无 video.seg 行，无法评估单段体积上界');
  const cap = limits.segMaxBytes * margin;
  for (const r of segs) {
    const size = r.size as number;
    assert.ok(
      size <= cap,
      'video.seg.size 必须 ≤ segMaxBytes×' + margin + '（=' + cap + ' 字节），实际 ' + size +
        '（' + (size / limits.segMaxBytes).toFixed(2) + '×）；显著超限即轮转预算失控（BLOCK-1）',
    );
  }
}

/**
 * BLOCK-1 登记口径：`video.seg-full` **逐次轮转各登记一条**（`once:false`），故
 * `degrade[]` 中该码的条数必须与 `manifest.capture.video.segFull` 计数一致；
 * 每条 `action` 为 `rotate-recorded`；且除最后一次（收尾时轮转、无后续分段）外，
 * 每条都应在**下一段开始时**被标注 `recoveredAt`（逐次恢复，不被后续轮转覆写）。
 */
export function assertSegFullRegistration(v: RunView): void {
  const video = captureOf(v).video as Record<string, unknown>;
  const entries = degradeOf(v).filter((e) => e.code === 'video.seg-full');
  assert.ok(entries.length >= 1, 'video.seg-full 至少应有一条（本 run 确有轮转）；实际 0 条');
  const segFullCount = Number(video.segFull ?? -1);
  assert.ok(segFullCount >= 1, 'manifest.capture.video.segFull 应 ≥1，实际 ' + segFullCount);
  assert.equal(
    entries.length,
    segFullCount,
    'degrade[] 中 video.seg-full 条数必须 == manifest.capture.video.segFull（逐次登记，不得只记首次）：' +
      entries.length + ' vs ' + segFullCount,
  );
  let recovered = 0;
  for (const e of entries) {
    assert.equal(e.action, 'rotate-recorded', 'video.seg-full 条目 action 必须为 rotate-recorded：' + JSON.stringify(e));
    if (e.recoveredAt !== undefined) {
      assert.equal(typeof e.recoveredAt, 'number', 'recoveredAt 若出现必须是数字');
      recovered++;
    }
  }
  assert.ok(
    recovered >= entries.length - 1,
    '除最后一次（收尾轮转）外，每条 video.seg-full 都应带 recoveredAt（逐次恢复、不被覆写）：' +
      recovered + ' / ' + entries.length,
  );
}

/**
 * 长图触发面（修复后口径）：**普通页面（文档高度 > 视口高度且 < 16384px）也必须补一张整页长图**，
 * 且因 `<16384px` **不分块**（单文件 `-full.jpg`）。
 *
 * 修复前口径（`minPageHeightPx=16384`）下普通页面**永不补拍** —— 本条会 FAIL（反例见反向用例）。
 */
export function assertLongShotOnNormalPage(v: RunView): { shots: number; pageHeightPx: number } {
  const shots = v.rows.filter(
    (r) => r.kind === 'snap.mark' && r.longShot && ((r.longShot as { pageHeightPx?: number }).pageHeightPx ?? 0) < FROZEN_CHUNK_PX,
  );
  assert.ok(
    shots.length >= 1,
    '普通页面（文档高>视口、<16384px）也必须低频补一张 fullPage 长图（修复前永不补拍）；实际 0 张',
  );
  let pageHeightPx = 0;
  for (const r of shots) {
    const ls = r.longShot as {
      chunkCount: number;
      chunks: Array<{ index: number; y: number; heightPx: number; ref: { file: string; sha256: string; size: number } }>;
      pageHeightPx: number;
      chunkPx: number;
    };
    assert.equal(ls.chunkPx, FROZEN_CHUNK_PX, '分块阈值必须仍是冻结 16384px（16384 只决定「是否分块」）');
    assert.ok(ls.pageHeightPx > 0 && ls.pageHeightPx < FROZEN_CHUNK_PX, '本断言面向 <16384px 的普通页面，实际 ' + ls.pageHeightPx);
    assert.equal(ls.chunkCount, 1, '<16384px 页面不得分块，应单张整页长图（chunkCount=1）');
    assert.equal(ls.chunks.length, 1, 'chunks 数组长度应与 chunkCount 一致');
    const c = ls.chunks[0];
    assert.equal(c.heightPx, ls.pageHeightPx, '单块高度应等于页面高度');
    assert.ok(/snap-\d{5}-full\.jpg$/.test(c.ref.file), '普通页面单张长图命名应为 snap-<id>-full.jpg：' + c.ref.file);
    const abs = path.join(v.dir, 'raw', c.ref.file);
    assert.ok(fs.existsSync(abs), '长图文件必须真实存在：' + c.ref.file);
    const buf = fs.readFileSync(abs);
    assert.equal(buf.length, c.ref.size, '长图 ref.size 必须与磁盘一致：' + c.ref.file);
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), c.ref.sha256, '长图 ref.sha256 必须与磁盘一致');
    if (ls.pageHeightPx > pageHeightPx) pageHeightPx = ls.pageHeightPx;
  }
  return { shots: shots.length, pageHeightPx };
}

/** 判据⑤：长图（fullPage）分块低频补拍；≥16384px 需分块；单张达提醒阈值时提醒不丢、仍落盘。 */
export function assertLongShot(v: RunView): { shots: number; maxChunks: number } {
  const shots = v.rows.filter((r) => r.kind === 'snap.mark' && r.longShot);
  assert.ok(shots.length >= 1, '应至少有一次快照带长图（fullPage）补拍（snap.mark.longShot）');
  let maxChunks = 0;
  for (const r of shots) {
    const ls = r.longShot as {
      chunkCount: number;
      chunks: Array<{ index: number; y: number; heightPx: number; ref: { file: string; sha256: string; size: number } }>;
      pageHeightPx: number;
      chunkPx: number;
      reminderBytes: number;
      oversize: number;
    };
    assert.equal(ls.chunkPx, FROZEN_CHUNK_PX, '分块阈值必须是冻结值 16384px（spec §2.7）');
    assert.ok(ls.pageHeightPx >= FROZEN_CHUNK_PX, '本 run 的靶场页面高度应 ≥16384px，实际 ' + ls.pageHeightPx);
    const expect = Math.ceil(ls.pageHeightPx / ls.chunkPx);
    assert.equal(ls.chunkCount, expect, '≥16384px 页面必须分块，块数应为 ceil(h/16384)，实际 ' + ls.chunkCount + ' vs ' + expect);
    assert.ok(ls.chunkCount >= 2, '≥16384px 页面必须切成 ≥2 块（不得单张超限）');
    assert.equal(ls.chunks.length, ls.chunkCount, 'chunks 数组长度应与 chunkCount 一致');
    for (const c of ls.chunks) {
      assert.ok(c.heightPx > 0 && c.heightPx <= FROZEN_CHUNK_PX, '每块高度必须 >0 且 ≤16384px，实际 ' + c.heightPx);
      const abs = path.join(v.dir, 'raw', c.ref.file);
      assert.ok(fs.existsSync(abs), '长图分块文件必须真实存在：' + c.ref.file);
      const buf = fs.readFileSync(abs);
      assert.equal(buf.length, c.ref.size, '长图 ref.size 必须与磁盘一致：' + c.ref.file);
      assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), c.ref.sha256, '长图 ref.sha256 必须与磁盘一致');
      assert.ok(c.ref.file.startsWith('blobs/shot/'), '长图必须外置 blobs/shot/：' + c.ref.file);
    }
    if (ls.chunkCount > maxChunks) maxChunks = ls.chunkCount;
  }
  return { shots: shots.length, maxChunks };
}

/** 判据⑤（提醒不丢）：达提醒阈值的分块必须**仍然落盘**并被 ref 引用，同时登记 `snap.long-oversize`。 */
export function assertLongShotOversizeKept(v: RunView): number {
  const shots = v.rows.filter((r) => r.kind === 'snap.mark' && r.longShot);
  const oversizeChunks: Array<{ file: string; size: number }> = [];
  for (const r of shots) {
    const ls = r.longShot as {
      chunks: Array<{ ref: { file: string; size: number } }>;
      reminderBytes: number;
      oversize: number;
    };
    for (const c of ls.chunks) if (c.ref.size >= ls.reminderBytes) oversizeChunks.push({ file: c.ref.file, size: c.ref.size });
  }
  assert.ok(oversizeChunks.length >= 1, '本 run 应至少有一张长图分块达到提醒阈值（阈值被注入调小），实际 0');
  const deg = degradeHas(v, 'snap.long-oversize');
  assert.ok(deg, '达提醒阈值必须登记降级码 snap.long-oversize');
  assert.equal(deg?.action, 'notify-only', 'snap.long-oversize 必须是 notify-only（提醒不丢）');
  for (const c of oversizeChunks) {
    const abs = path.join(v.dir, 'raw', c.file);
    assert.ok(fs.existsSync(abs), '达提醒阈值的长图必须**仍然落盘**（提醒不丢，仍落盘）：' + c.file);
    assert.ok(fs.statSync(abs).size >= c.size, '落盘文件大小不得缩水：' + c.file);
  }
  return oversizeChunks.length;
}

/** 判据⑦：`manifest.degrade[]` 命名空间与结构 `{code, atSeq?, reason, recoveredAt?, action}`。 */
export function assertDegradeShape(v: RunView): void {
  const entries = degradeOf(v);
  assert.ok(entries.length > 0, '本 run 应至少登记一条降级（轮转/配额/长图提醒），degrade[] 不得为空');
  let recovered = 0;
  for (const e of entries) {
    assert.ok(
      (FROZEN_DEGRADE_CODES as readonly string[]).includes(String(e.code)),
      '降级码必须在 18 定案冻结的 14 码内：' + String(e.code),
    );
    assert.ok(typeof e.reason === 'string' && (e.reason as string).length > 0, '每条降级必须有非空 reason：' + JSON.stringify(e));
    assert.ok(typeof e.action === 'string' && (e.action as string).length > 0, '每条降级必须有非空 action：' + JSON.stringify(e));
    if (e.atSeq !== undefined) assert.equal(typeof e.atSeq, 'number', 'atSeq 若出现必须是数字');
    if (e.recoveredAt !== undefined) {
      assert.equal(typeof e.recoveredAt, 'number', 'recoveredAt 若出现必须是数字');
      recovered++;
    }
    assert.ok(!/N\/A/.test(String(e.reason)) && !/N\/A/.test(String(e.action)), '降级条目不得以 N/A 逃逸：' + JSON.stringify(e));
  }
  assert.ok(recovered >= 1, '本 run 应至少有一条降级带 recoveredAt（video.seg-full 轮转后在下一段开始时恢复）');
}

/** 判据⑧：降级动作一律「提醒 + 记码 + 人工决策」——不出现自动停 / 自动丢（console.quota 按 16 口径除外）。 */
export function assertNoAutoStopOrDrop(v: RunView): void {
  const autoStop = /(^|[^a-z])(auto-?(stop|drop|abort|kill|halt|discard))/i;
  for (const e of degradeOf(v)) {
    const action = String(e.action ?? '');
    if (e.code === 'console.quota') continue; // 16 定案：唯一允许「丢弃/降采样」的例外
    assert.ok(
      !autoStop.test(action),
      '降级动作不得是自动停 / 自动丢（应是提醒 + 记码 + 人工决策）：' + JSON.stringify(e),
    );
    assert.ok(
      !/auto/i.test(action) || /notify|rotate|record|manual|continue/i.test(action),
      '降级动作不得表达自动处置：' + JSON.stringify(e),
    );
  }
  // 「不自动丢」的正向实证：确有降级发生，而同一次 run 的视频分段未被截断到只剩 1 段。
  assert.ok(videoSegRows(v).length >= 3, '发生降级后视频必须继续录制（不自动停）：实际只有 ' + videoSegRows(v).length + ' 段');
}

/** 判据⑨（本票侧）：`session.*` 两码经崩溃安全网落 `degrade[]`，且正常 run 的 status/sealReason 不被改写。 */
export function assertSessionCodesAndStatusIntegrity(): void {
  // ① 构造一个「已写锁 + 无 seal」的未正常结束 run，跑真实 repairRun。
  const dir = path.join(runRoot('session-repair'), 'run-synthetic-crash-' + RUN_TAG);
  fs.mkdirSync(path.join(dir, 'raw'), { recursive: true });
  writeLock(dir);
  const fs2 = fs;
  fs2.writeFileSync(
    path.join(dir, 'raw', 'timeline.ndjson'),
    JSON.stringify({ v: 1, seq: 1, kind: 'meta.session', ts: 1788416000000, recv: 1788416000000, page: { url: 'http://x/' }, runId: 'run-synthetic-crash' }) + '\n',
    'utf8',
  );
  fs2.writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify({ v: 1, kind: 'session-manifest', runId: 'run-synthetic-crash', capture: { status: 'running' } }, null, 1),
    'utf8',
  );
  const report = repairRun(dir, { now: 1788417000000 });
  assert.ok(report.repairedSeal || report.degradeCodes.length > 0, 'repairRun 应确实补封口并登记降级码');
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
  const codes = (m.degrade as Array<Record<string, unknown>>).map((d) => d.code);
  assert.ok(
    codes.includes('session.seal-repaired') || codes.includes('session.crash-recovered'),
    'session.* 两码必须记录 21 事件于 degrade[]，实际 ' + JSON.stringify(codes),
  );
  const cap = m.capture as Record<string, unknown>;
  assert.equal(cap.sealReason, 'seal-repaired-crash', '补封口的 sealReason 必须如实标注（不得伪装成正常收尾）');
}

/** 正常 run 的 status/sealReason 不因 degrade 登记而被改写（判据⑨「不重写」的正面证据）。 */
export function assertStatusNotRewritten(v: RunView): void {
  const cap = captureOf(v);
  assert.equal(cap.status, 'sealed', '正常封存的 run：capture.status 必须是 sealed（降级登记不改写它）');
  assert.equal(typeof cap.sealReason, 'string', 'capture.sealReason 必须存在');
  assert.equal(cap.sealReason, 'float-stop', 'sealReason 必须是真实收尾入口（float-stop），不得被降级码顶替');
  assert.ok(degradeOf(v).length > 0, '本 run 应确有降级登记（否则本条断言真空）');
}

/** 判据⑩：磁盘水位不做自动分级降级（无 disk.* 降级码、无自动分级字段）。 */
export function assertNoDiskWaterAutoGrade(v: RunView): void {
  for (const e of degradeOf(v)) {
    assert.ok(!String(e.code).startsWith('disk.'), '磁盘水位不做自动分级降级：不得出现 disk.* 降级码，实际 ' + JSON.stringify(e));
  }
  const cap = captureOf(v);
  for (const k of Object.keys(cap)) {
    assert.ok(!/disk(level|water|grade|pressure)/i.test(k), 'manifest.capture 不得有磁盘水位自动分级字段：' + k);
  }
  assert.ok(cap.diskWaterLevel === undefined && cap.diskLevel === undefined, '不得落磁盘水位分级字段');
}

/** 判据⑪：未启用某通道时必须核 manifest 降级声明；不得以 N/A 逃逸。 */
export function assertChannelDeclarations(v: RunView): void {
  const cap = captureOf(v);
  const decls = cap.degradeDeclarations as Array<Record<string, unknown>> | undefined;
  assert.ok(Array.isArray(decls) && decls.length > 0, 'manifest.capture.degradeDeclarations 必须存在且非空（堵 N/A 逃逸口）');
  const byChannel = new Map<string, Record<string, unknown>>();
  for (const d of decls as Array<Record<string, unknown>>) {
    assert.ok(typeof d.channel === 'string' && d.channel, '声明必须有 channel');
    assert.equal(typeof d.enabled, 'boolean', '声明必须有布尔 enabled：' + JSON.stringify(d));
    assert.ok(typeof d.reason === 'string' && (d.reason as string).length > 0, '声明必须有非空 reason：' + JSON.stringify(d));
    assert.ok(!/N\/A/.test(String(d.reason)) && !/N\/A/.test(String(d.status ?? '')), '声明不得以 N/A 逃逸：' + JSON.stringify(d));
    assert.ok(
      ['enabled-with-evidence', 'enabled-no-evidence', 'disabled-by-profile'].includes(String(d.status)),
      '声明的 status 必须是三态之一：' + JSON.stringify(d),
    );
    assert.ok(d.evidence && typeof d.evidence === 'object', '声明必须带 evidence（计数/路径，供核验方判「有证据」还是「被关闭」）');
    byChannel.set(String(d.channel), d);
  }
  for (const ch of ['video', 'longShot']) {
    const d = byChannel.get(ch);
    assert.ok(d, '可选通道 ' + ch + ' 必须有降级声明（不得沉默缺失）');
    const channels = cap.channels as Record<string, unknown>;
    assert.equal(d?.enabled, channels[ch] === true, '声明的 enabled 必须与 capture.channels.' + ch + ' 一致');
    if (d?.enabled === false) {
      assert.equal(d?.status, 'disabled-by-profile', '未启用通道必须声明为按档位关闭（而不是 N/A）：' + ch);
    } else {
      const ev = d?.evidence as Record<string, unknown>;
      const n = Number(ev?.segments ?? ev?.shots ?? 0);
      assert.equal(d?.status, n > 0 ? 'enabled-with-evidence' : 'enabled-no-evidence', '启用通道的声明状态必须与证据一致：' + ch);
    }
  }
}

// ---------------------------------------------------------------- 构造用例工具
function writeSyntheticRun(
  dir: string,
  rows: Array<Record<string, unknown>>,
  manifest: Record<string, unknown>,
  blobs: Array<{ rel: string; data: Buffer }> = [],
): string {
  fs.mkdirSync(path.join(dir, 'raw'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'raw', 'timeline.ndjson'),
    rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
    'utf8',
  );
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1), 'utf8');
  for (const b of blobs) {
    const abs = path.join(dir, 'raw', b.rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, b.data);
  }
  return dir;
}

function expectFail(label: string, fn: () => void): void {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  assert.ok(threw, '构造用例「' + label + '」必须使断言 FAIL（否则该断言恒真）');
}

/** 造一份「基线正确」的合成 run（反向用例在其上做单点破坏）。 */
function baselineSynthetic(root: string, name: string): { dir: string; rows: Array<Record<string, unknown>>; manifest: Record<string, unknown> } {
  const dir = path.join(root, name);
  const t0 = 1789200000000;
  const webm = Buffer.alloc(2048, 7);
  const rows: Array<Record<string, unknown>> = [
    { v: 1, seq: 1, kind: 'meta.session', ts: t0, recv: t0, page: { url: 'http://x/' }, runId: name },
    { v: 1, seq: 2, kind: 'video.seg', ts: t0 + 1000, recv: t0 + 1000, page: { url: 'http://x/' }, seg: 1, path: 'blobs/video/seg-00001.webm', startMs: t0, endMs: t0 + 1000, size: 2048 },
    { v: 1, seq: 3, kind: 'video.seg', ts: t0 + 2000, recv: t0 + 2000, page: { url: 'http://x/' }, seg: 2, path: 'blobs/video/seg-00002.webm', startMs: t0 + 1000, endMs: t0 + 2000, size: 2048 },
    { v: 1, seq: 4, kind: 'video.seg', ts: t0 + 3000, recv: t0 + 3000, page: { url: 'http://x/' }, seg: 3, path: 'blobs/video/seg-00003.webm', startMs: t0 + 2000, endMs: t0 + 3000, size: 2048 },
    { v: 1, seq: 5, kind: 'meta.seal', ts: t0 + 3200, recv: t0 + 3200, page: { url: '' }, reason: 'float-stop', count: 5 },
  ];
  const manifest: Record<string, unknown> = {
    v: 1,
    runId: name,
    degrade: [
      { code: 'video.seg-full', reason: '分段达上限，事后追认登记（逐次）', action: 'rotate-recorded', atSeq: 2, recoveredAt: t0 + 1000 },
      { code: 'video.quota-exceeded', reason: '会话累计达软上限，提醒不强制停', action: 'notify-only', atSeq: 3 },
      { code: 'snap.long-oversize', reason: '长图分块达提醒阈值，仍落盘', action: 'notify-only', atSeq: 4 },
    ],
    capture: {
      status: 'sealed',
      sealReason: 'float-stop',
      channels: { video: true, longShot: true },
      video: { enabled: true, preset: FROZEN_VIDEO_PRESET, limits: { segMaxBytes: 1024, sessionSoftLimitBytes: 2048 }, segFull: 1, maxSegmentBytes: 2048 },
      degradeDeclarations: [
        { channel: 'video', enabled: true, status: 'enabled-with-evidence', reason: '视频开', evidence: { segments: 3 }, action: 'record-and-continue' },
        { channel: 'longShot', enabled: true, status: 'enabled-with-evidence', reason: '长图开', evidence: { shots: 1 }, action: 'record-and-continue' },
      ],
    },
  };
  // 长图：页面 40000px → 3 块（16384/16384/7232）
  const chunks = [
    { index: 0, y: 0, heightPx: 16384, ref: { file: 'blobs/shot/snap-00001-full-01.jpg', sha256: crypto.createHash('sha256').update(webm).digest('hex'), size: 2048 } },
    { index: 1, y: 16384, heightPx: 16384, ref: { file: 'blobs/shot/snap-00001-full-02.jpg', sha256: crypto.createHash('sha256').update(webm).digest('hex'), size: 2048 } },
    { index: 2, y: 32768, heightPx: 7232, ref: { file: 'blobs/shot/snap-00001-full-03.jpg', sha256: crypto.createHash('sha256').update(webm).digest('hex'), size: 2048 } },
  ];
  rows.splice(4, 0, {
    v: 1, seq: 6, kind: 'snap.mark', ts: t0 + 1500, recv: t0 + 1500, page: { url: 'http://x/' },
    snapshotId: 'snap-00001', why: 'nav', important: 1,
    longShot: { chunkCount: 3, chunks, pageHeightPx: 40000, pageWidthPx: 900, chunkPx: FROZEN_CHUNK_PX, reminderBytes: 1024, oversize: 3 },
  });
  const blobs: Array<{ rel: string; data: Buffer }> = [
    { rel: 'blobs/video/seg-00001.webm', data: webm },
    { rel: 'blobs/video/seg-00002.webm', data: webm },
    { rel: 'blobs/video/seg-00003.webm', data: webm },
    { rel: 'blobs/shot/snap-00001-full-01.jpg', data: webm },
    { rel: 'blobs/shot/snap-00001-full-02.jpg', data: webm },
    { rel: 'blobs/shot/snap-00001-full-03.jpg', data: webm },
  ];
  writeSyntheticRun(dir, rows, manifest, blobs);
  return { dir, rows, manifest };
}

// ================================================================= 正向 run
test('票 07 · 标准档：视频分段/连续/可播放 + 轮转配额 + 长图分块 + degrade[]（真实 run）', async () => {
  const fixture = await startFixture();
  const root = runRoot('standard');
  const runDir = path.join(root, 'run-standard-' + RUN_TAG);
  fs.mkdirSync(runDir, { recursive: true });
  try {
    const run = await runCapture(runDir, fixture.longLabUrl, 'fixture/demo-driver-av.js', 'standard', {
      // 冻结默认值不变；仅以小阈值触发轮转 / 会话配额 / 长图提醒阈值（同 AC_NET_LIMITS_JSON 范式）。
      // `bytesPerMsSeed`：码率种子注入位 —— 使轮转预算/节奏**可预测**（否则首段码率随页面活动度漂移，
      // 断言不稳定）。取冻结默认码率 930kbps = 116.25 B/ms；`minSegmentMs`/`tickMs` 调小以放开
      // 「轮转预算下限/检查节拍」对注入小 `segMaxBytes` 的托底干扰。
      AC_VIDEO_LIMITS_JSON: '{"segMaxBytes":15000,"sessionSoftLimitBytes":40000,"minSegmentMs":50,"tickMs":50,"bytesPerMsSeed":116.25}',
      AC_LONG_SHOT_LIMITS_JSON: '{"minIntervalMs":800,"reminderBytes":4096}',
    });
    assertCaptured(run, '标准档');

    const v = view(runDir);
    const cap = captureOf(v);
    assert.equal(cap.profile, 'standard', '标准档 run：manifest.capture.profile 应为 standard');

    // 判据①
    assertVideoChannel(v);
    // 判据②
    assertVideoSegRows(v);
    // 判据③（间隔 / 覆盖 / 可播放）
    const cont = assertVideoContinuity(v);
    const played = assertVideoPlayable(v);
    console.log(
      '[07] 标准档实测：段数=' + videoSegRows(v).length +
        ' 相邻最大间隔=' + cont.maxGapMs + 'ms 覆盖=' + (cont.coverage * 100).toFixed(2) +
        '% 各段时长=' + played.map((p) => p.file.replace('blobs/video/', '') + ':' + p.durationSec.toFixed(2) + 's').join(' '),
    );
    // 判据④
    assertRotationAndQuota(v);
    // BLOCK-1：单段体积上界（不得显著超过 segMaxBytes）+ video.seg-full 逐次登记一致性
    assertVideoSegUpperBound(v);
    assertSegFullRegistration(v);
    const videoSummary = captureOf(v).video as Record<string, unknown>;
    console.log(
      '[07] 轮转实测：segMaxBytes=' + (videoSummary.limits as Record<string, number>).segMaxBytes +
        ' 单段最大=' + videoSummary.maxSegmentBytes + '（' +
        (Number(videoSummary.maxSegmentBytes) / (videoSummary.limits as Record<string, number>).segMaxBytes).toFixed(2) +
        '×，上界余量 ' + SEG_UPPER_MARGIN + '×） 轮转次数=' + videoSummary.segFull +
        ' 实测码率=' + videoSummary.measuredBytesPerMs + 'B/ms',
    );
    // 判据⑤
    const ls = assertLongShot(v);
    const oversizeChunks = assertLongShotOversizeKept(v);
    console.log('[07] 标准档长图实测：补拍次数=' + ls.shots + ' 最大分块数=' + ls.maxChunks + ' 达阈值分块（仍落盘）=' + oversizeChunks);
    // 判据⑦ / ⑧ / ⑨ / ⑩ / ⑪
    assertDegradeShape(v);
    assertNoAutoStopOrDrop(v);
    assertStatusNotRewritten(v);
    assertNoDiskWaterAutoGrade(v);
    assertChannelDeclarations(v);
    // 判据⑥（标准档侧）
    const netLimits = (cap.network as Record<string, unknown>).limits as Record<string, unknown>;
    assert.equal(netLimits.sessionBodyQuotaBytes, 200 * 1024 * 1024, '标准档 body 会话配额应为 200MB（冻结）');
  } finally {
    fixture.close();
  }
});

test('票 07 · 轻量档：视频关 / 长图关 / body 50MB + 降级声明（真实 run）', async () => {
  const fixture = await startFixture();
  const root = runRoot('light');
  const runDir = path.join(root, 'run-light-' + RUN_TAG);
  fs.mkdirSync(runDir, { recursive: true });
  try {
    // 刻意**不**注入视频/长图限额：轻量档下这些通道不构造，manifest 应反映冻结默认值。
    const run = await runCapture(runDir, fixture.longLabUrl, 'fixture/demo-driver-av.js', 'light', {});
    assertCaptured(run, '轻量档');

    const v = view(runDir);
    const cap = captureOf(v);
    const channels = cap.channels as Record<string, unknown>;
    assert.equal(cap.profile, 'light', '轻量档 run：manifest.capture.profile 应为 light');
    assert.equal(channels.video, false, '轻量档：视频通道必须关闭');
    assert.equal(channels.longShot, false, '轻量档：长图通道必须关闭');
    assert.equal(videoSegRows(v).length, 0, '轻量档不得产出 video.seg 行');
    assert.ok(!fs.existsSync(path.join(runDir, 'raw', 'blobs', 'video')), '轻量档不得产出 blobs/video/');
    const netLimits = (cap.network as Record<string, unknown>).limits as Record<string, unknown>;
    assert.equal(netLimits.sessionBodyQuotaBytes, 50 * 1024 * 1024, '轻量档 body 会话配额应为 50MB（18 定案）');
    // 判据⑪：未启用通道必须有降级声明，不得 N/A 逃逸。
    assertChannelDeclarations(v);
    const decls = cap.degradeDeclarations as Array<Record<string, unknown>>;
    assert.equal(decls.find((d) => d.channel === 'video')?.status, 'disabled-by-profile');
    assert.equal(decls.find((d) => d.channel === 'longShot')?.status, 'disabled-by-profile');
    // 判据⑩ 同样适用于轻量档
    assertNoDiskWaterAutoGrade(v);
  } finally {
    fixture.close();
  }
});

test('票 07 · video.encoder-fail 注入分支：如实记码且不自动停其它通道（真实 run）', async () => {
  const fixture = await startFixture();
  const root = runRoot('encoder-fail');
  const runDir = path.join(root, 'run-encoder-fail-' + RUN_TAG);
  fs.mkdirSync(runDir, { recursive: true });
  try {
    // 视频编码器失败由注入点驱动（`AC_VIDEO_FAULT_JSON`）：真实环境难以确定性制造 screencast 启动失败。
    const run = await runCapture(runDir, fixture.longLabUrl, 'fixture/demo-driver-quick.js', 'standard', {
      AC_VIDEO_FAULT_JSON: '{"encoderFail":true}',
    });
    assertCaptured(run, '编码器故障注入');
    const v = view(runDir);
    const deg = degradeHas(v, 'video.encoder-fail');
    assert.ok(deg, '编码器失败必须登记降级码 video.encoder-fail');
    assert.equal(deg?.action, 'record-and-continue', '编码器失败的动作口径应为 record-and-continue（不自动停采集）');
    assert.equal(videoSegRows(v).length, 0, '编码器失败时不得伪造 video.seg 行');
    // 其它通道照常（不自动停）：网络/快照/结构通道仍为启用态，run 正常封存。
    const channels = captureOf(v).channels as Record<string, unknown>;
    assert.equal(channels.network, true, '编码器失败不得影响网络通道');
    assert.equal(channels.snapshot, true, '编码器失败不得影响快照通道');
    assert.equal(captureOf(v).status, 'sealed', '编码器失败不得阻碍正常封存');
    assertChannelDeclarations(v);
  } finally {
    fixture.close();
  }
});

test('票 07 · 长图触发面（修复）：普通页面（文档高>视口且 <16384px）也低频补一张 fullPage 长图', async () => {
  const fixture = await startFixture();
  const root = runRoot('long-normal');
  const runDir = path.join(root, 'run-long-normal-' + RUN_TAG);
  fs.mkdirSync(runDir, { recursive: true });
  try {
    // 视频不参与本用例（注入编码器失败，避免录屏开销与不确定性）；长图通道照标准档开启。
    // 靶场 `/long-normal` 文档高约 2400px：**> 视口高度**（可滚动）但 **< 16384px**。
    const run = await runCapture(runDir, fixture.longNormalUrl, 'fixture/demo-driver-longnormal.js', 'standard', {
      AC_VIDEO_FAULT_JSON: '{"encoderFail":true}',
      AC_LONG_SHOT_LIMITS_JSON: '{"minIntervalMs":800,"reminderBytes":4096}',
    });
    assertCaptured(run, '普通长页面');
    const v = view(runDir);
    const ls = assertLongShotOnNormalPage(v);
    console.log('[07] 普通页面长图实测：补拍次数=' + ls.shots + ' 页面高=' + ls.pageHeightPx + 'px（<16384 → 单张不分块）');
    // 判据⑤ 的 ≥16384px 分块路径仍由标准档（/long-lab 20000px）覆盖（assertLongShot）。
    // 通道声明一致（长图必须为「启用有证据」；视频因注入失败为「启用无证据」）。
    assertChannelDeclarations(v);
    const decls = captureOf(v).degradeDeclarations as Array<Record<string, unknown>>;
    assert.equal(decls.find((d) => d.channel === 'longShot')?.status, 'enabled-with-evidence', '长图通道应声明为「启用有证据」');
  } finally {
    fixture.close();
  }
});

test('票 07 · net.quota（spec §2.12「net 元数据提醒 50MB」）：小阈值走同一代码路径，提醒不强制丢', async () => {
  const fixture = await startFixture();
  const root = runRoot('net-quota');
  const runDir = path.join(root, 'run-net-quota-' + RUN_TAG);
  fs.mkdirSync(runDir, { recursive: true });
  try {
    // 轻量档（视频/长图关）以隔离本码；冻结默认阈值 50MB **不变**，仅注入小阈值触发同一路径。
    const run = await runCapture(runDir, fixture.netLabUrl, 'fixture/demo-driver-net.js', 'light', {
      AC_NET_LIMITS_JSON: '{"sessionMetaQuotaBytes":' + NET_META_QUOTA_INJECT_BYTES + '}',
    });
    assertCaptured(run, 'net 元数据配额');
    const v = view(runDir);
    const deg = degradeHas(v, 'net.quota');
    assert.ok(deg, 'net 元数据累计超软配额必须登记降级码 net.quota（票 04 落的是 body.session-quota，两者不同）');
    assert.equal(deg?.action, 'notify-only', 'net.quota 必须是 notify-only（提醒不强制丢：元数据继续如实采集）');
    assert.ok(!/auto/i.test(String(deg?.action)), 'net.quota 不得表达自动处置：' + JSON.stringify(deg));
    const net = captureOf(v).network as Record<string, unknown>;
    const metaBytes = Number(net.metaBytes ?? 0);
    assert.ok(metaBytes >= NET_META_QUOTA_INJECT_BYTES, 'manifest.capture.network.metaBytes 应 ≥ 注入阈值，实际 ' + metaBytes);
    assert.equal(net.metaQuotaHit, true, 'manifest.capture.network.metaQuotaHit 应为 true');
    // 「提醒不强制丢」的正向实证：配额提醒之后 net.request/net.response 元数据仍在产出。
    assert.ok(Number(net.request ?? 0) > 0, 'net.request 行应仍在产出（提醒不丢元数据）');
    assert.ok(Number(net.response ?? 0) > 0, 'net.response 行应仍在产出（提醒不丢元数据）');
    console.log('[07] net.quota 实测：metaBytes=' + metaBytes + ' 阈值(注入)=' + NET_META_QUOTA_INJECT_BYTES +
      ' request=' + net.request + ' response=' + net.response + ' action=' + deg?.action);
  } finally {
    fixture.close();
  }
});

test('票 07 · 判据⑨：session.* 两码经崩溃安全网落 degrade[]（真实 repairRun）', () => {
  assertSessionCodesAndStatusIntegrity();
});

// ================================================================= 反向构造用例
test('票 07 · 反向用例：每条断言都必须能 FAIL（构造缺陷产物）', () => {
  const root = runRoot('reverse');

  // R1 视频自动停（quota 越界后不再录）→ 判据⑧ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r1-auto-stop');
    (b.manifest.degrade as Array<Record<string, unknown>>).push({
      code: 'video.quota-exceeded',
      reason: '会话超上限，已自动停止录制',
      action: 'auto-stop',
      atSeq: 3,
    });
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('降级动作 = auto-stop', () => assertNoAutoStopOrDrop(view(b.dir)));
  }

  // R2 未启用视频却无降级声明（N/A 逃逸口）→ 判据⑪ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r2-no-declaration');
    const cap = b.manifest.capture as Record<string, unknown>;
    cap.channels = { video: false, longShot: true };
    cap.degradeDeclarations = [
      { channel: 'longShot', enabled: true, status: 'enabled-with-evidence', reason: '长图开', evidence: { shots: 1 } },
    ];
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('缺 video 降级声明', () => assertChannelDeclarations(view(b.dir)));
  }

  // R3 声明以 N/A 逃逸 → 判据⑪ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r3-na-escape');
    const cap = b.manifest.capture as Record<string, unknown>;
    (cap.degradeDeclarations as Array<Record<string, unknown>>)[0].reason = 'N/A（未启用）';
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('声明 reason = N/A', () => assertChannelDeclarations(view(b.dir)));
  }

  // R4 相邻分段间隔 >1s（**覆盖率仍达标**，隔离「间隔 ≤1s」这一条断言）→ 判据③ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r4-gap');
    const t0 = 1789200000000;
    const segs = b.rows.filter((r) => r.kind === 'video.seg');
    segs[0].startMs = t0;
    segs[0].endMs = t0 + 40000; // 40s
    segs[1].startMs = t0 + 43000; // ← 3s 间隔
    segs[1].endMs = t0 + 44000;
    segs[2].startMs = t0 + 44000;
    segs[2].endMs = t0 + 45000;
    const seal = b.rows[b.rows.length - 1];
    seal.ts = t0 + 45100; // 覆盖 42/45.1 ≈ 93%（>90%，故只有「间隔」这一条会 FAIL）
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('相邻段间隔 3s（覆盖率达标）', () => assertVideoContinuity(view(b.dir)));
  }

  // R5 覆盖率不足（视频只覆盖会话前半段）→ 判据③ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r5-coverage');
    const seal = b.rows[b.rows.length - 1];
    seal.ts = 1789200000000 + 60000; // 会话 60s，视频只覆盖 3s
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('覆盖率 5%', () => assertVideoContinuity(view(b.dir)));
  }

  // R6 video.seg 指向不存在的文件 → 判据② 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r6-missing-file');
    fs.rmSync(path.join(b.dir, 'raw', 'blobs', 'video', 'seg-00002.webm')); // 故意制造「行有、文件无」
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('video.seg 指向缺失文件', () => assertVideoSegRows(view(b.dir)));
  }

  // R7 零字节 .webm（不可播放）→ 判据③ 可播放断言必须 FAIL
  {
    const b = baselineSynthetic(root, 'r7-empty-webm');
    writeSyntheticRun(b.dir, b.rows, b.manifest, [
      { rel: 'blobs/video/seg-00001.webm', data: Buffer.alloc(0) },
    ]);
    b.rows
      .filter((r) => r.kind === 'video.seg')
      .forEach((r) => {
        r.size = 0;
      });
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('零字节 webm', () => assertVideoPlayable(view(b.dir)));
  }

  // R8 长图未分块（40000px 页面只出一张）→ 判据⑤ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r8-no-chunk');
    const snap = b.rows.find((r) => r.kind === 'snap.mark') as Record<string, unknown>;
    const lsf = snap.longShot as Record<string, unknown>;
    const first = (lsf.chunks as Array<Record<string, unknown>>)[0];
    lsf.chunks = [first];
    lsf.chunkCount = 1;
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('≥16384px 未分块', () => assertLongShot(view(b.dir)));
  }

  // R9 达提醒阈值的长图被丢弃（提醒即丢）→ 判据⑤「提醒不丢」必须 FAIL
  {
    const b = baselineSynthetic(root, 'r9-oversize-dropped');
    // 降级码说「提醒不丢」，但达阈值的分块文件实际被删——判据⑤「仍落盘」必须 FAIL。
    const shotDir = path.join(b.dir, 'raw', 'blobs', 'shot');
    for (const f of fs.readdirSync(shotDir)) fs.rmSync(path.join(shotDir, f));
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('达阈值长图未落盘', () => assertLongShotOversizeKept(view(b.dir)));
  }

  // R10 磁盘水位自动分级降级 → 判据⑩ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r10-disk-auto');
    (b.manifest.degrade as Array<Record<string, unknown>>).push({
      code: 'disk.low-water',
      reason: '磁盘水位低，自动降级为仅元数据',
      action: 'auto-downgrade',
      atSeq: 4,
    });
    (b.manifest.capture as Record<string, unknown>).diskWaterLevel = 'low';
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('磁盘水位自动分级', () => assertNoDiskWaterAutoGrade(view(b.dir)));
  }

  // R11 降级码越出 18 定案 14 码 / 结构缺 action → 判据⑦ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r11-bad-degrade');
    (b.manifest.degrade as Array<Record<string, unknown>>).push({ code: 'video.invented-code', reason: '自造码', action: 'x' });
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('自造降级码', () => assertDegradeShape(view(b.dir)));
  }

  // R12 正常 run 的 sealReason 被降级码顶替 → 判据⑨「不重写」必须 FAIL
  {
    const b = baselineSynthetic(root, 'r12-status-rewritten');
    (b.manifest.capture as Record<string, unknown>).sealReason = 'video.quota-exceeded';
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('sealReason 被改写', () => assertStatusNotRewritten(view(b.dir)));
  }

  // R13 单段体积显著超过 segMaxBytes（10×，轮转预算失控）→ **新增的上界断言**必须 FAIL
  {
    const b = baselineSynthetic(root, 'r13-seg-oversize');
    const segs = b.rows.filter((r) => r.kind === 'video.seg');
    segs[1].size = 1024 * 10; // baseline limits.segMaxBytes = 1024 → 10×（远超余量 2.5×）
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('单段体积 10× segMaxBytes', () => assertVideoSegUpperBound(view(b.dir)));
  }

  // R14 manifest.capture.video.segFull 计数与 degrade[] 中 video.seg-full 条数不一致（只记首次）→ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r14-segfull-count-mismatch');
    (b.manifest.capture as Record<string, unknown>).video = {
      enabled: true,
      preset: FROZEN_VIDEO_PRESET,
      limits: { segMaxBytes: 1024, sessionSoftLimitBytes: 2048 },
      segFull: 5, // 声称 5 次轮转，却只有 1 条 degrade 记录（原 BLOCK-1 缺陷形态）
      maxSegmentBytes: 2048,
    };
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('segFull=5 但只 1 条 video.seg-full 降级', () => assertSegFullRegistration(view(b.dir)));
  }

  // R15 video.seg-full 动作措辞退回 'rotate'（暗示「事前主动轮转」，与「事后追认」事实不符）→ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r15-rotate-wording');
    const e = (b.manifest.degrade as Array<Record<string, unknown>>).find((d) => d.code === 'video.seg-full')!;
    e.action = 'rotate';
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('video.seg-full 动作措辞=rotate', () => assertSegFullRegistration(view(b.dir)));
  }

  // R16 普通页面（<16384px）未补长图（修复前口径：minPageHeightPx=16384 → 永不补拍）→ 必须 FAIL
  {
    const b = baselineSynthetic(root, 'r16-no-normal-longshot');
    // 修复前口径下普通页面**根本不补长图**：行内无 longShot 字段（本用例据此构造该缺陷形态）。
    const snap = b.rows.find((r) => r.kind === 'snap.mark') as Record<string, unknown>;
    delete snap.longShot;
    writeSyntheticRun(b.dir, b.rows, b.manifest, []);
    expectFail('普通页面未补长图（修复前口径：minPageHeightPx=16384）', () => assertLongShotOnNormalPage(view(b.dir)));
  }

  // 元测试（防真空）：基线合成 run 本身必须**通过**全部断言族——否则反向用例的 FAIL 可能来自无关缺陷。
  const base = baselineSynthetic(root, 'baseline-ok');
  assertVideoChannel(view(base.dir));
  assertVideoSegRows(view(base.dir));
  assertVideoContinuity(view(base.dir));
  assertLongShot(view(base.dir));
  assertLongShotOversizeKept(view(base.dir));
  assertDegradeShape(view(base.dir));
  assertNoAutoStopOrDrop(view(base.dir));
  assertStatusNotRewritten(view(base.dir));
  assertNoDiskWaterAutoGrade(view(base.dir));
  assertChannelDeclarations(view(base.dir));
  // BLOCK-1 新增断言族：基线必须通过（反向用例 R13–R15 的 FAIL 才可信）
  assertVideoSegUpperBound(view(base.dir));
  assertSegFullRegistration(view(base.dir));
  assert.ok(FROZEN_VIDEO_SEG_BYTES === 300 * 1024 * 1024 && FROZEN_VIDEO_SESSION_BYTES === 2 * 1024 * 1024 * 1024 && FROZEN_LONG_REMINDER_BYTES === 10 * 1024 * 1024, '冻结值自检');
});
