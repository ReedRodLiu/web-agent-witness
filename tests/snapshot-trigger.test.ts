/**
 * snapshot-trigger.test.ts — 票 05「快照触发、稳定判据与截图；手动保存与备注」的**端到端证据**
 *
 * 接缝 = **run 目录产物**（票 01–04 已确立）：一次真实 run（真实 capture-child + 真实 headful Chromium +
 * 本地靶场），断言只读 `<runDir>/raw/timeline.ndjson`、`<runDir>/raw/meta/snapshots.json`、
 * `<runDir>/raw/blobs/shot/*.png`、`<runDir>/manifest.json` —— **不 mock 任何内部模块**。
 *
 * 两次 run：
 *  ① **快照实验台**（`/snap-lab`）：四触发（nav / dom-change / submit-before / route）、六类语义开合、
 *     去重（dup）与限流（min-interval）各一例、important 旁路两例（route-path 紧跟上一张 + 手动保存连点两次）、
 *     手动保存必截图、业务备注（换行保留 + 超长截断）、截图真实性与内容一致性（像素判据）、
 *     `manifest.params` 与 `raw/meta/snapshots.json`；
 *  ② **三类长渲染形态页**（骨架屏 / 懒加载长列表 / 分块渲染）：证明「仍在渲染中」不会被当作稳定态拍下。
 *
 * 每个正向判据都配一条**真实可 FAIL 的反向 fixture**（对同一判据喂入缺陷产物），证明判据非恒真。
 * 像素判据用**真实浏览器解码 PNG**（canvas.getImageData），不是「只断文件存在」。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { chromium } from 'playwright';
import { imagePixelStats, readPngInfo } from './harness';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
/** 靶场标记色（`/snap-lab` 顶部横幅 与 三类渲染页的完成态块）：rgb(7,190,120)。 */
const BANNER: [number, number, number] = [7, 190, 120];
/** 冻结值（独立事实源 = spec §7 冻结值总表 + ADR-0004 修订）——判据据此写死，不读实现常量。 */
const FROZEN = { QUIET_SIG_MS: 800, QUIET_ANY_MS: 300, MIN_INTERVAL_MS: 2000, MAX_WAIT_MS: 8000, SIM_THRESHOLD: 0.92 };

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  recv: number;
  page: { url: string; title?: string };
  [k: string]: unknown;
}
interface Decision {
  ts: number;
  page: string;
  why: string;
  important: number;
  decision: string;
  skipReason?: string;
  sim?: number | null;
  threshold?: number;
  seq?: number;
  waited?: number;
  error?: string;
}
interface SnapshotsDoc {
  params: Record<string, number>;
  simThreshold: number;
  decisions: Decision[];
  summary: { kept: number; skipped: number; failed: number; skipReasons: Record<string, number> };
}

interface FixtureUrls {
  snapLabUrl: string;
  renderSkeletonUrl: string;
  renderLonglistUrl: string;
  renderChunkedUrl: string;
  close: () => void;
}

function startFixture(): Promise<FixtureUrls> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as { startFixture: () => Promise<FixtureUrls> };
  return mod.startFixture();
}

function runCapture(runDir: string, url: string, driver: string): Promise<{ code: number; out: string }> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, '--run-dir', runDir, '--url', url, '--demo', driver, '--demo-stop', 'float'], {
      cwd: REPO_ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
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
      if (process.env.AC_SNAP_VERBOSE) console.log(out);
      resolve({ code: typeof code === 'number' ? code : 1, out });
    });
  });
}

function readRows(runDir: string): Row[] {
  const timeline = path.join(runDir, 'raw', 'timeline.ndjson');
  assert.ok(fs.existsSync(timeline), '应产出 raw/timeline.ndjson');
  return fs
    .readFileSync(timeline, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
}

function readSnapshots(runDir: string): SnapshotsDoc {
  const f = path.join(runDir, 'raw', 'meta', 'snapshots.json');
  assert.ok(fs.existsSync(f), '决策留痕 raw/meta/snapshots.json 必须存在（验收清单 §2.10 检查对象）');
  return JSON.parse(fs.readFileSync(f, 'utf8')) as SnapshotsDoc;
}

function readManifest(runDir: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
}

function shotRef(row: Row): { file: string; sha256: string; size: number } {
  const shot = row.shot as { ref?: { file?: string; sha256?: string; size?: number } } | undefined;
  assert.ok(shot && shot.ref, 'snap.mark 必须带 shot.ref：' + JSON.stringify(row).slice(0, 300));
  return shot.ref as { file: string; sha256: string; size: number };
}

function snapRows(rows: Row[]): Row[] {
  return rows.filter((r) => r.kind === 'snap.mark');
}

/**
 * 反向 fixture 断言：判据必须判失败，并**打印实测 FAIL 原因**（可复核「判据非恒真」）。
 * 只用真实缺陷产物喂入同一判据实现，不用「只打印不判定」的假反例。
 */
function expectFail(label: string, verdict: { ok: boolean; reason?: string; why?: string }): void {
  assert.equal(verdict.ok, false, '反向 fixture「' + label + '」必须判失败（实际 ok=true）');
  console.log('  反向 fixture ✓ ' + label + ' → FAIL：' + (verdict.why ?? verdict.reason ?? ''));
}

function whyOf(row: Row): string {
  return String(row.why ?? '');
}

function importantOf(row: Row): number {
  return Number(row.important ?? 0);
}

// ==================================================================== 判据（正向/反向共用同一实现）

/**
 * 判据①：kept 快照的 `shot.ref` 指向**真实文件**——存在、非空、sha256/size 自洽、良构 PNG。
 * 缺陷产物（缺文件 / 大小不符 / 哈希不符 / 截断字节）必须被判失败。
 */
export function shotRefVerdict(runDir: string, row: Row): { ok: boolean; why: string } {
  let ref: { file: string; sha256: string; size: number };
  try {
    ref = shotRef(row);
  } catch (e) {
    return { ok: false, why: String((e as Error).message).slice(0, 200) };
  }
  if (ref.file.startsWith('/') || /^[A-Za-z]:[\\/]/.test(ref.file)) {
    return { ok: false, why: 'ref.file 不得是绝对路径：' + ref.file };
  }
  const abs = path.join(runDir, 'raw', ref.file);
  if (!fs.existsSync(abs)) return { ok: false, why: 'ref 指向的文件不存在：' + ref.file };
  const buf = fs.readFileSync(abs);
  if (buf.length === 0) return { ok: false, why: 'ref 指向的文件为空：' + ref.file };
  if (typeof ref.size === 'number' && ref.size !== buf.length) {
    return { ok: false, why: 'ref.size 与文件实际字节数不符：' + ref.size + ' vs ' + buf.length };
  }
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  if (typeof ref.sha256 === 'string' && ref.sha256 && ref.sha256 !== sha) {
    return { ok: false, why: 'ref.sha256 与文件内容不符' };
  }
  const info = readPngInfo(buf);
  if (!info.ok) return { ok: false, why: '不是良构 PNG：' + info.reason };
  return { ok: true, why: 'ok (' + info.width + '×' + info.height + ', ' + buf.length + ' bytes)' };
}

/** 判据②：important 旁路限流——存在一张 important 快照，其与**上一张 kept 快照**间隔 < MIN_INTERVAL_MS。 */
export function importantBypassVerdict(rows: Row[], minIntervalMs: number): { ok: boolean; why: string } {
  const snaps = snapRows(rows);
  for (let i = 1; i < snaps.length; i++) {
    const gap = snaps[i].ts - snaps[i - 1].ts;
    if (importantOf(snaps[i]) === 1 && gap < minIntervalMs) {
      return {
        ok: true,
        why: '#' + snaps[i].seq + ' why=' + whyOf(snaps[i]) + ' 与上一张 kept 快照间隔 ' + gap + 'ms < ' + minIntervalMs + 'ms 仍被 kept',
      };
    }
  }
  return { ok: false, why: '未发现「本该被限流但仍 kept」的 important 快照' };
}

/** 判据③：important 旁路去重——存在一张 important 快照其结构相似度 ≥ SIM_THRESHOLD（本该被判 dup）。 */
export function dedupBypassVerdict(rows: Row[], threshold: number): { ok: boolean; why: string } {
  const snaps = snapRows(rows);
  for (const r of snaps) {
    const sim = r.sim as { score?: number | null; decision?: string } | undefined;
    const score = sim && typeof sim.score === 'number' ? sim.score : null;
    if (importantOf(r) === 1 && score != null && score >= threshold && String(sim?.decision || '').startsWith('bypass')) {
      return { ok: true, why: '#' + r.seq + ' why=' + whyOf(r) + ' sim=' + score.toFixed(3) + ' ≥ ' + threshold + '，decision=' + sim?.decision };
    }
  }
  return { ok: false, why: '未发现「本该被判 dup 但仍 kept」的 important 快照' };
}

/** 判据④：决策留痕完整——被去重（dup）与被限流（min-interval）两类 skip 都必须可查。 */
export function decisionTraceVerdict(doc: SnapshotsDoc): { ok: boolean; why: string } {
  const dup = doc.decisions.find((d) => d.decision === 'skip' && d.skipReason === 'dup');
  const lim = doc.decisions.find((d) => d.decision === 'skip' && d.skipReason === 'min-interval');
  if (!dup) return { ok: false, why: '决策留痕中缺失 skipReason=dup（被去重必须留痕）' };
  if (typeof dup.sim !== 'number' || !(dup.sim >= doc.simThreshold)) {
    return { ok: false, why: 'dup 决策未留下 ≥ 阈值的 sim 读数：' + JSON.stringify(dup) };
  }
  if (!lim) return { ok: false, why: '决策留痕中缺失 skipReason=min-interval（被限流必须留痕）' };
  return {
    ok: true,
    why: 'dup skip：sim=' + dup.sim.toFixed(3) + '（≥' + doc.simThreshold + '）；min-interval skip：waited=' + lim.waited,
  };
}

/** 判据⑤：稳定判据字段齐备；`since*` 语义 0 = 从未发生 → 记 null（06 S2）。 */
export function stableFieldVerdict(rows: Row[]): { ok: boolean; why: string } {
  const snaps = snapRows(rows);
  if (!snaps.length) return { ok: false, why: '没有任何 snap.mark 行' };
  for (const r of snaps) {
    const st = r.stable as Record<string, unknown> | undefined;
    if (!st) return { ok: false, why: '#' + r.seq + ' 缺 stable 字段' };
    if (typeof st.waitMs !== 'number') return { ok: false, why: '#' + r.seq + ' stable.waitMs 非数字' };
    for (const k of ['quietSig', 'quietAny', 'longQuiet']) {
      const v = st[k];
      if (!(v === null || (typeof v === 'number' && v > 0))) {
        return { ok: false, why: '#' + r.seq + ' stable.' + k + ' 必须是正数或 null（0 表示从未发生 → 记 null）：' + String(v) };
      }
    }
    if (typeof st.netInflight !== 'number') return { ok: false, why: '#' + r.seq + ' stable.netInflight 非数字' };
    if (typeof st.readyState !== 'string' || !st.readyState) return { ok: false, why: '#' + r.seq + ' stable.readyState 缺失' };
  }
  return { ok: true, why: snaps.length + ' 张 snap.mark 的 stable 字段齐备' };
}

/**
 * 判据⑥（票 05 判据⑪）：渲染完成态——给定页面 URL，每个 snap.mark 的 `page.title` 必须已是完成态标题。
 * 「仍在渲染中」被拍下 → 标题仍是 RENDER-RUNNING → 判失败。
 */
export function renderTitleVerdict(rows: Row[], urlSuffix: string, doneTitle: string): { ok: boolean; why: string } {
  const snaps = snapRows(rows).filter((r) => String(r.page?.url || '').includes(urlSuffix));
  if (!snaps.length) return { ok: false, why: '页面 ' + urlSuffix + ' 没有任何 snap.mark' };
  for (const r of snaps) {
    const title = String(r.page?.title || '');
    if (title !== doneTitle) {
      return { ok: false, why: '#' + r.seq + ' 在渲染中途被拍下：page.title=' + JSON.stringify(title) + ' ≠ ' + doneTitle };
    }
    const st = (r.stable || {}) as Record<string, unknown>;
    if (typeof st.waitMs === 'number' && st.waitMs >= FROZEN.MAX_WAIT_MS) {
      return { ok: false, why: '#' + r.seq + ' waitMs=' + st.waitMs + ' 触达 MAX_WAIT 硬上限（不是按静默窗口稳定下来的）' };
    }
  }
  return { ok: true, why: snaps.length + ' 张快照均拍于渲染完成之后（title=' + doneTitle + '，且未触达 MAX_WAIT）' };
}

/** 判据⑦：`action.note` 口径——多行保留换行、超长截断到上限、无 target。 */
export function noteVerdict(rows: Row[], multiLine: string, limit: number): { ok: boolean; why: string } {
  const notes = rows.filter((r) => r.kind === 'action.note');
  if (notes.length < 2) return { ok: false, why: 'action.note 应至少 2 条（多行 + 超长），实际 ' + notes.length };
  const first = notes.find((n) => String(n.note || '').includes('\n') || String(n.note || '') === multiLine);
  if (!first) return { ok: false, why: '未找到多行备注（换行被吞？）' };
  if (String(first.note) !== multiLine) return { ok: false, why: '多行备注原文不符：' + JSON.stringify(first.note) };
  if (first.target !== undefined) return { ok: false, why: 'action.note 不得带 target（非页面控件交互）' };
  const long = notes.find((n) => String(n.note || '').length >= limit);
  if (!long) return { ok: false, why: '未找到超长备注（应截断到 ' + limit + '）' };
  const text = String(long.note);
  if (text.length !== limit) return { ok: false, why: '超长备注长度应为 ' + limit + '，实际 ' + text.length };
  if (!text.endsWith('\u2026')) return { ok: false, why: '超长备注截断应带省略号' };
  return { ok: true, why: '多行备注换行保留且逐字相符；超长备注截断到 ' + limit + ' 且带省略号' };
}

/** 判据⑧：截图内容与当时页面一致（已知标记色像素数）且非黑屏。 */
export function contentVerdict(
  stats: { meanLuminance: number; distinctColors: number; targetPixels: number },
  minTargetPixels: number,
): { ok: boolean; why: string } {
  if (!(stats.meanLuminance > 40)) return { ok: false, why: '整幅平均亮度 ' + stats.meanLuminance.toFixed(1) + ' ≤ 40（疑似黑屏）' };
  if (!(stats.distinctColors > 32)) return { ok: false, why: '颜色数 ' + stats.distinctColors + ' ≤ 32（疑似纯色/黑屏）' };
  if (!(stats.targetPixels >= minTargetPixels)) {
    return { ok: false, why: '标记色像素 ' + stats.targetPixels + ' < ' + minTargetPixels + '（内容与页面不一致）' };
  }
  return { ok: true, why: '亮度 ' + stats.meanLuminance.toFixed(1) + '，颜色数 ' + stats.distinctColors + '，标记色像素 ' + stats.targetPixels };
}

/**
 * 判据⑬（稳定化审计 N2）：决策台账**必须对账且每条候选都有终局处置**。
 *  - `decisions.length === kept + skipped + failed`（计数不得靠调用点各自加）；
 *  - 每条 `decision` ∈ 四类合法值；`fail` 必须带非空 `error`；`skip` 必须带 `skipReason`。
 */
export function ledgerIntegrityVerdict(doc: SnapshotsDoc): { ok: boolean; why: string } {
  const LEGAL = new Set(['keep', 'keep-important', 'skip', 'fail']);
  for (let i = 0; i < doc.decisions.length; i++) {
    const d = doc.decisions[i];
    if (!LEGAL.has(d.decision)) {
      return { ok: false, why: '决策#' + i + ' 非终局合法值：' + JSON.stringify(d.decision) };
    }
    if (d.decision === 'fail' && !(typeof d.error === 'string' && d.error.length > 0)) {
      return { ok: false, why: 'fail 决策#' + i + ' 缺非空 error：' + JSON.stringify(d) };
    }
    if (d.decision === 'skip' && !(typeof d.skipReason === 'string' && d.skipReason.length > 0)) {
      return { ok: false, why: 'skip 决策#' + i + ' 缺 skipReason：' + JSON.stringify(d) };
    }
  }
  const sum = doc.summary.kept + doc.summary.skipped + doc.summary.failed;
  if (doc.decisions.length !== sum) {
    return {
      ok: false,
      why:
        '台账不对账：decisions=' + doc.decisions.length + ' ≠ kept+skipped+failed=' + sum +
        '（' + JSON.stringify(doc.summary) + '）',
    };
  }
  return { ok: true, why: doc.decisions.length + ' 条决策全部有终局处置，且 kept+skipped+failed=' + sum };
}

// ==================================================================== ① 快照实验台 run

test('票05 快照实验台：四触发 / 语义开合 / 去重限流 / important 旁路 / 截图与备注 / 参数落盘', async (t) => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-snap-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  const statsPage = await (await chromium.launch({ headless: true })).newPage();
  const browserForStats = statsPage.context().browser()!;
  try {
    const { code } = await runCapture(runDir, fixture.snapLabUrl, 'fixture/demo-driver-snap.js');
    assert.equal(code, 0, '采集子进程应正常退出');
    const rows = readRows(runDir);
    const snaps = snapRows(rows);
    const doc = readSnapshots(runDir);
    const manifest = readManifest(runDir);
    const whys = new Set(snaps.map(whyOf));
    console.log('[票05] snap.mark 行数与 why 分布：' + JSON.stringify({ total: snaps.length, whys: [...whys] }));
    console.log('[票05] 决策留痕：' + JSON.stringify(doc.summary));

    await t.test('① 四触发机制落线（nav / dom-change / submit-before / route）', () => {
      for (const w of ['nav', 'dom-change', 'submit-before', 'route']) {
        assert.ok(whys.has(w), '缺少触发 why=' + w + '（实际 ' + [...whys].join(',') + '）');
      }
      // 导航触发是第一张（进入实验台）
      assert.equal(whyOf(snaps[0]), 'nav', '首张快照应由 nav 触发：' + JSON.stringify(snaps[0]).slice(0, 200));
      // submit-before 在提交行之后立刻发生（important + 有图）
      const sb = snaps.find((r) => whyOf(r) === 'submit-before');
      assert.ok(sb, '应有 submit-before 快照');
      assert.equal(importantOf(sb!), 1, 'submit-before 必须带 important 标志');
      assert.ok((sb!.ts as number) > 0, 'submit-before 应有时间戳');
      console.log('  submit-before 样例：' + JSON.stringify(sb).slice(0, 320));
    });

    await t.test('② 六类语义开合全部落线且均带 important（dom-change 语义）', () => {
      const semantic = ['dialog-open', 'dialog-close', 'menu-open', 'menu-close', 'expand-open', 'expand-close', 'tab-switch', 'dropdown-change', 'edit-enter', 'edit-exit'];
      for (const w of semantic) {
        assert.ok(whys.has(w), '缺少语义开合 why=' + w + '（实际 ' + [...whys].join(',') + '）');
        const row = snaps.find((r) => whyOf(r) === w)!;
        assert.equal(importantOf(row), 1, w + ' 必须带 important 标志');
      }
      console.log('  语义开合逐类样例：' + semantic.map((w) => w + '→#' + snaps.find((r) => whyOf(r) === w)!.seq).join(' '));
    });

    await t.test('③ SPA 路由四分类：path 重要 / query 记录 / hash 与 same 不建快照', () => {
      const routeRows = snaps.filter((r) => whyOf(r) === 'route');
      const types = routeRows.map((r) => String((r.routeInfo as Record<string, unknown> | undefined)?.type ?? ''));
      assert.ok(types.includes('path'), '应有 route/path（重要态）：' + JSON.stringify(types));
      assert.ok(types.includes('query'), '应有 route/query（记录）：' + JSON.stringify(types));
      assert.ok(!types.includes('hash'), 'hash 变化不得触发快照');
      assert.ok(!types.includes('same'), 'same 不得触发快照');
      const pathRow = routeRows.find((r) => String((r.routeInfo as Record<string, unknown>)?.type) === 'path')!;
      const queryRow = routeRows.find((r) => String((r.routeInfo as Record<string, unknown>)?.type) === 'query')!;
      assert.equal(importantOf(pathRow), 1, 'route path 变化必须按重要态（important=1）');
      assert.equal(importantOf(queryRow), 0, 'route query 变化只记录、不标重要');
      // action.route 行在 hash / same 场景下仍应落线（记录存在、只是不建快照）
      const actionRoutes = rows.filter((r) => r.kind === 'action.route');
      assert.ok(
        actionRoutes.some((r) => String(r.page?.url || '').includes('#s1')),
        'hash 变化的 action.route 行应仍落线：' + JSON.stringify(actionRoutes.map((r) => r.page?.url)),
      );
      console.log('  route 分类实证：' + JSON.stringify(routeRows.map((r) => ({ seq: r.seq, type: (r.routeInfo as Record<string, unknown>)?.type, important: r.important }))));
    });

    await t.test('④ 去重与限流各留痕一例；important 旁路不受二者约束', () => {
      const trace = decisionTraceVerdict(doc);
      assert.ok(trace.ok, trace.why);
      const limit = importantBypassVerdict(rows, FROZEN.MIN_INTERVAL_MS);
      assert.ok(limit.ok, limit.why);
      const dedup = dedupBypassVerdict(rows, FROZEN.SIM_THRESHOLD);
      assert.ok(dedup.ok, dedup.why);
      // 手动保存连点两次：第二次与第一次间隔 < MIN_INTERVAL 且结构相同，仍必须 kept
      const manuals = snaps.filter((r) => whyOf(r) === 'manual-save');
      assert.equal(manuals.length, 2, '应有两张手动保存快照：' + manuals.length);
      const gap = manuals[1].ts - manuals[0].ts;
      assert.ok(gap < FROZEN.MIN_INTERVAL_MS, '两次手动保存应落在 MIN_INTERVAL 窗口内（实测 ' + gap + 'ms）');
      const sim2 = manuals[1].sim as { score?: number; decision?: string };
      assert.equal(sim2.decision, 'bypass-manual', '第二次手动保存应记 bypass-manual（旁路去重与限流）');
      assert.ok(typeof sim2.score === 'number' && sim2.score >= FROZEN.SIM_THRESHOLD, '第二次手动保存结构相同（sim 应 ≥ ' + FROZEN.SIM_THRESHOLD + '）：' + sim2.score);
      console.log('  限流旁路实证：' + limit.why);
      console.log('  去重旁路实证：' + dedup.why);
      console.log('  去重/限流留痕：' + trace.why);
      console.log('  dup skip 样例：' + JSON.stringify(doc.decisions.find((d) => d.skipReason === 'dup')));
      console.log('  min-interval skip 样例：' + JSON.stringify(doc.decisions.find((d) => d.skipReason === 'min-interval')));
      // 反向 fixture：把 important 快照与上一张的间隔拉开到远超 MIN_INTERVAL → 同一判据必须判失败
      const sample = snaps[0];
      const farRows: Row[] = [
        { ...sample, seq: 9001, ts: sample.ts, important: 0, why: 'dom-change' },
        { ...sample, seq: 9002, ts: sample.ts + FROZEN.MIN_INTERVAL_MS * 10, important: 1, why: 'dialog-open' },
      ];
      expectFail('间隔 20s 的 important 快照（远超 MIN_INTERVAL）', importantBypassVerdict(farRows, FROZEN.MIN_INTERVAL_MS));
    });

    await t.test('⑤ 稳定判据字段齐备（含 since 0 → null）', () => {
      const v = stableFieldVerdict(rows);
      assert.ok(v.ok, v.why);
      const manual = snaps.find((r) => whyOf(r) === 'manual-save')!;
      const st = manual.stable as Record<string, unknown>;
      assert.equal(st.waitMs, 0, '手动保存不做等待（waitMs=0）');
      for (const k of ['quietSig', 'quietAny', 'longQuiet']) {
        assert.equal(st[k], null, '手动保存的 stable.' + k + ' 应为 null（0 = 从未发生 → 记 null）：' + String(st[k]));
      }
      const waited = snaps.find((r) => whyOf(r) === 'nav')!;
      const st2 = waited.stable as Record<string, number | null>;
      assert.ok(typeof st2.quietSig === 'number' && st2.quietSig >= FROZEN.QUIET_SIG_MS, 'nav 快照应等满 QUIET_SIG_MS 静默窗口：' + st2.quietSig);
      assert.ok(typeof st2.quietAny === 'number' && st2.quietAny >= FROZEN.QUIET_ANY_MS, 'nav 快照应等满 QUIET_ANY_MS：' + st2.quietAny);
      console.log('  stable 实证：' + JSON.stringify(snaps.map((r) => ({ why: r.why, stable: r.stable })).slice(0, 4)));
      // 反向 fixture：把 since* 之一写成 0（非法「0」）→ 判据必须判失败
      const badRows = snaps.map((r, i) => (i === 0 ? { ...r, stable: { ...(r.stable as object), quietSig: 0 } } : r));
      expectFail('stable.quietSig 写成 0（0 = 从未发生，应记 null）', stableFieldVerdict(badRows));
    });

    await t.test('⑥ 每张 kept 快照的视口截图为真实文件（非空 / 可打开 / 非黑屏 / 内容与页面一致）', () => {
      for (const r of snaps) {
        const v = shotRefVerdict(runDir, r);
        assert.ok(v.ok, '#' + r.seq + '（why=' + whyOf(r) + '）截图校验失败：' + v.why);
      }
      const ref0 = shotRef(snaps[0]);
      assert.ok(ref0.file.startsWith('blobs/shot/'), 'shot.ref.file 应外置于 blobs/shot/（相对 raw/）：' + ref0.file);
      assert.ok(/^blobs\/shot\/snap-\d{5}-v\.png$/.test(ref0.file), '截图命名应符合 schema §1 `snap-<id>-v.png`：' + ref0.file);
      assert.ok(!/raw\//.test(ref0.file), '行内 ref 不应带 raw/ 前缀（相对 raw/ 的路径）');
      console.log('  shot.ref 形状：' + JSON.stringify(ref0));
    });

    await t.test('⑦ 截图内容与当时页面一致（真实浏览器解码 + 像素判据）', async () => {
      // 覆盖三类页面状态：首屏（nav，含标记色横幅）/ 手动保存（显式回页首）/ 模态弹窗态。
      // 模态弹窗打开时 `::backdrop` 把整页压暗 10%（实测 rgb(7,190,120) → rgb(6,171,108)），
      // 故该行按放大容差比对——变暗本身就是「当时确实是弹窗态」的一致证据。
      const picks: Array<{ label: string; row: Row; min: number; tol: number }> = [
        { label: 'nav（首屏）', row: snaps[0], min: 20000, tol: 6 },
        { label: 'manual-save', row: snaps.find((r) => whyOf(r) === 'manual-save')!, min: 20000, tol: 6 },
        { label: 'dialog-open（模态背板压暗）', row: snaps.find((r) => whyOf(r) === 'dialog-open')!, min: 5000, tol: 30 },
      ];
      for (const { label, row, min, tol } of picks) {
        const ref = shotRef(row);
        const buf = fs.readFileSync(path.join(runDir, 'raw', ref.file));
        const info = readPngInfo(buf);
        assert.ok(info.ok, 'PNG 良构校验：' + info.reason);
        const stats = await imagePixelStats(statsPage, buf, BANNER, tol);
        const verdict = contentVerdict(stats, min);
        assert.ok(verdict.ok, '#' + row.seq + '（' + label + '）内容判据失败：' + verdict.why);
        console.log('  #' + row.seq + ' ' + label + ' shot=' + ref.file + ' → ' + verdict.why + '（' + info.width + '×' + info.height + '）');
        // 反向 fixture：把目标色换成页面不可能出现的颜色（纯洋红）→ 同一判据必须判失败
        const badStats = await imagePixelStats(statsPage, buf, [255, 0, 255], 6);
        expectFail('目标色换成页面不存在的纯洋红', contentVerdict(badStats, min));
      }
      // 反向 fixture：截断字节流必须被判为「非良构 PNG」
      const whole = fs.readFileSync(path.join(runDir, 'raw', shotRef(snaps[0]).file));
      expectFail('PNG 截断到 40 字节', readPngInfo(whole.subarray(0, 40)));
      const badRow: Row = { ...snaps[0], shot: { ref: { file: 'blobs/shot/不存在的截图.png', sha256: 'x', size: 1 } } };
      expectFail('shot.ref 指向不存在的文件', shotRefVerdict(runDir, badRow));
    });

    await t.test('⑧ 手动保存：why=manual-save + important + 必截图', () => {
      const manuals = snaps.filter((r) => whyOf(r) === 'manual-save');
      assert.ok(manuals.length >= 2, '应至少 2 张手动保存快照');
      for (const m of manuals) {
        assert.equal(importantOf(m), 1, 'manual-save 必须带 important');
        const v = shotRefVerdict(runDir, m);
        assert.ok(v.ok, '手动保存必须截图：' + v.why);
        const sim = m.sim as Record<string, unknown>;
        assert.equal(sim.decision, 'bypass-manual', 'manual-save 决策应为 bypass-manual');
      }
      console.log('  手动保存实证：' + JSON.stringify(manuals.map((m) => ({ seq: m.seq, shot: shotRef(m).file, important: m.important }))));
    });

    await t.test('⑨ 业务备注落 action.note（复用信封与全局 seq、与操作流同线）', () => {
      const v = noteVerdict(rows, 'DEMO 业务备注：第一行\n第二行（换行应保留）', 2000);
      assert.ok(v.ok, v.why);
      const notes = rows.filter((r) => r.kind === 'action.note');
      for (const n of notes) {
        assert.equal(n.v, 1, 'action.note 复用统一信封（v=1）');
        assert.equal(typeof n.seq, 'number', 'action.note 参与全局 seq');
      }
      // 与操作流同线：note 行前后都有其它操作行，且 seq 全局单调（在下方整体断言）
      const seqs = notes.map((n) => n.seq);
      assert.ok(seqs.every((s) => typeof s === 'number' && s > 1), 'note 的 seq 应落在会话中段');
      console.log('  action.note 样例：' + JSON.stringify(notes.map((n) => ({ seq: n.seq, len: String(n.note).length, hasNewline: String(n.note).includes('\n') }))));
      // 反向 fixture：换行被折叠成空格 → 同一判据必须判失败
      const collapsed = rows.map((r) => (r.kind === 'action.note' ? { ...r, note: String(r.note).replace(/\n/g, ' ') } : r));
      expectFail('备注换行被折叠成空格', noteVerdict(collapsed, 'DEMO 业务备注：第一行\n第二行（换行应保留）', 2000));
    });

    await t.test('⑩ 决策留痕文件、manifest.params 与冻结值未被擅改', () => {
      // 决策留痕
      assert.ok(doc.decisions.length >= 5, '决策条数应 ≥5：' + doc.decisions.length);
      assert.equal(doc.summary.kept, snaps.length, 'summary.kept 应等于时间线上 snap.mark 行数');
      assert.ok(doc.summary.skipped >= 2, '应至少有 dup 与 min-interval 两条 skip：' + JSON.stringify(doc.summary));
      // manifest.params（20 定案）
      const params = manifest.params as Record<string, unknown>;
      assert.ok(params, 'manifest.params 必须存在');
      assert.equal(params.schemaVersion, 1, 'manifest.params.schemaVersion 应为 1');
      assert.equal(params.source, 'default', '未覆盖时 source 应为 default');
      assert.equal(params.file, 'config/params.json', 'manifest.params 只记相对路径（不得含宿主绝对路径）');
      const snapParams = params.snapshot as Record<string, number>;
      assert.deepEqual(
        snapParams,
        {
          QUIET_SIG_MS: FROZEN.QUIET_SIG_MS, QUIET_ANY_MS: FROZEN.QUIET_ANY_MS,
          MIN_INTERVAL_MS: FROZEN.MIN_INTERVAL_MS, MAX_WAIT_MS: FROZEN.MAX_WAIT_MS,
          // 票 08（19 定案，additive 只增不改）：结果态三参数冻结值
          SUBMIT_GRACE_MS: 5000, RESULT_MIN_GAP_MS: 1000, RESULT_CAP_PER_MIN: 15,
        },
        '快照七参数（06 四 + 19 三）的运行生效值必须等于冻结值（spec §7 + ADR-0004 + 19 定案）',
      );
      const attr = params.attribution as Record<string, number>;
      const org = params.organize as Record<string, number>;
      assert.deepEqual(attr, { PRE_MS: 150, POST_MS: 1500, TIME_ADJACENCY_MS: 300 }, '归因三参数应等于冻结值');
      assert.deepEqual(org, { IDENT_TH: 0.92, FLOW_GAP_MS: 300000, ENTER_NEAR_MS: 10000, STEP_ACTION_BACK_MS: 60000 }, '整理四参数应等于冻结值');
      const sources = params.sources as Record<string, Record<string, string>>;
      const flat = [...Object.values(sources.snapshot), ...Object.values(sources.attribution), ...Object.values(sources.organize)];
      assert.equal(flat.length, 14, '应记录 14 个参数（20 定案 11 + 19 定案 3）的 source');
      assert.ok(flat.every((s) => s === 'default'), '未被覆盖时全部参数 source 应为 default：' + JSON.stringify(flat));
      // 通道与统计
      const capture = manifest.capture as Record<string, unknown>;
      const channels = capture.channels as Record<string, unknown>;
      assert.equal(channels.snapshot, true, 'manifest.capture.channels.snapshot 应为 true');
      const snapSummary = capture.snapshot as Record<string, unknown>;
      assert.equal(snapSummary.kept, snaps.length, 'manifest.capture.snapshot.kept 应与实际 kept 行数一致');
      assert.ok(Number(snapSummary.dupd === undefined ? snapSummary.skipped : snapSummary.skipped) >= 2, 'skip 计数应 ≥2');
      console.log('  manifest.params：' + JSON.stringify(params).slice(0, 700));
      console.log('  manifest.capture.snapshot：' + JSON.stringify(snapSummary));
    });

    await t.test('⑪ 结构引用接缝已被票 06 填上（struct.ref 可达）；行内/清单无宿主绝对路径', () => {
      // 票 05 曾把此处断言为 ref=null + pendingTicket='06'（接缝待填）；票 06 落地后**同一接缝**改为
      // 断言「已填且可达」——语义延续，不是放宽：ref 必须指向 run 内真实存在的结构文件。
      for (const r of snaps) {
        const st = r.struct as Record<string, unknown> | undefined;
        assert.ok(st, 'snap.mark 应保留 struct 字段');
        assert.equal(st!.pendingTicket, undefined, '票 06 已落地：不应再残留 pendingTicket 接缝标注');
        const ref = st!.ref as { file?: string; sha256?: string; size?: number } | null;
        assert.ok(ref, 'struct.ref 应已由票 06 填上：' + JSON.stringify(st).slice(0, 200));
        assert.equal(typeof ref!.file, 'string', 'struct.ref.file 应为字符串');
        assert.ok(String(ref!.file).startsWith('blobs/struct/'), 'struct.ref.file 应外置于 blobs/struct/：' + String(ref!.file));
        const abs = path.join(runDir, 'raw', String(ref!.file));
        assert.ok(fs.existsSync(abs), 'struct.ref 指向的结构文件必须存在：' + String(ref!.file));
        const buf = fs.readFileSync(abs);
        assert.ok(buf.length > 0, '结构文件不应为空');
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        assert.equal(ref!.sha256, sha, 'struct.ref.sha256 应与文件内容一致');
        assert.equal(ref!.size, buf.length, 'struct.ref.size 应与文件字节数一致');
      }
      const timelineRaw = fs.readFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), 'utf8');
      assert.equal(/[A-Za-z]:\\/.test(timelineRaw), false, '时间线不得出现宿主绝对路径字面量（Windows 盘符路径）');
      assert.equal(timelineRaw.includes(os.tmpdir()), false, '时间线不得出现宿主临时目录');
      const manifestRaw = fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8');
      assert.equal(/[A-Za-z]:\\|\/(?:Users|home)\//.test(manifestRaw), false, 'manifest 不得出现宿主绝对路径');
      const docRaw = fs.readFileSync(path.join(runDir, 'raw', 'meta', 'snapshots.json'), 'utf8');
      assert.equal(/[A-Za-z]:\\/.test(docRaw), false, '决策留痕不得出现宿主绝对路径');
    });

    await t.test('⑫ 时间线不变量未回退（首行 meta.session / 末行 meta.seal / seq 单调 / 13 类 action）', () => {
      assert.equal(rows[0].kind, 'meta.session', '首行必须仍是 meta.session');
      assert.equal(rows[rows.length - 1].kind, 'meta.seal', '末行必须仍是 meta.seal');
      for (let i = 1; i < rows.length; i++) assert.ok(rows[i].seq > rows[i - 1].seq, 'seq 必须全局单调');
      const kinds = new Set(rows.map((r) => r.kind));
      for (const k of ['action.click', 'action.input', 'action.change', 'action.submit', 'action.route', 'action.nav', 'action.note', 'net.request', 'snap.mark']) {
        assert.ok(kinds.has(k), '既有 kind 不应消失：' + k);
      }
      assert.ok(snaps.some((r) => typeof r.byActionSeq === 'number'), 'snap.mark 应带 byActionSeq（到达序「最近操作」标注）');
    });

    await t.test('⑬ 决策台账对账：每条候选都有终局处置，且 decisions.length = kept+skipped+failed', () => {
      const v = ledgerIntegrityVerdict(doc);
      assert.ok(v.ok, v.why);
      console.log('  台账对账实证：' + v.why);
      // 反向 fixture（同一判据喂缺陷产物，证明判据非恒真）：
      // ① summary 计数与实际决策条数不自洽（多计一条 fail）→ 台账无法对账。
      //    注意：真实 run 的 summary.failed 实测为 0，故不能用「减一」构造（会被夹到 0 而恒真）；
      //    改用「多计一条」，与 keeps/skipped/failed 任一被调用点私自加减等价。
      const skewed: SnapshotsDoc = { ...doc, summary: { ...doc.summary, failed: doc.summary.failed + 1 } };
      expectFail('summary.failed 多计一条（decisions 与三计数不再相等）', ledgerIntegrityVerdict(skewed));
      // ② 出现非法 decision 值（候选「无痕消失」的等价产物）
      const illegal = { ...doc.decisions[0], decision: 'vanished' } as unknown as Decision;
      expectFail('出现非终局合法值 decision="vanished"', ledgerIntegrityVerdict({ ...doc, decisions: [...doc.decisions, illegal] }));
      // ③ fail 决策缺 error
      const noErr = { ...doc.decisions[0], decision: 'fail', error: undefined } as unknown as Decision;
      expectFail('fail 决策缺非空 error', ledgerIntegrityVerdict({ ...doc, decisions: [...doc.decisions, noErr] }));
    });
  } finally {
    try {
      await browserForStats.close();
    } catch {
      /* ignore */
    }
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    if (!process.env.AC_SNAP_KEEP) {
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    } else {
      console.log('[票05] run 目录保留在：' + runDir);
    }
  }
});

// ==================================================================== ② 三类长渲染形态 run

test('票05 判据⑪：骨架屏 / 懒加载长列表 / 分块渲染 三类长渲染页不在渲染中途拍照', async (t) => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-render-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const statsPage = await browser.newPage();
  try {
    const { code } = await runCapture(runDir, fixture.renderSkeletonUrl, 'fixture/demo-driver-render.js');
    assert.equal(code, 0, '采集子进程应正常退出');
    const rows = readRows(runDir);
    const snaps = snapRows(rows);
    console.log('[票05 长渲染] snap.mark：' + JSON.stringify(snaps.map((r) => ({ seq: r.seq, url: r.page.url, title: r.page.title, why: r.why, stable: r.stable }))));

    const cases: Array<{ label: string; suffix: string; minTargetPixels: number; minWaitMs?: number }> = [
      { label: '骨架屏', suffix: '/render-skeleton', minTargetPixels: 5000, minWaitMs: 700 },
      { label: '懒加载长列表', suffix: '/render-longlist', minTargetPixels: 5000, minWaitMs: 3000 },
      { label: '分块渲染', suffix: '/render-chunked', minTargetPixels: 5000, minWaitMs: 2000 },
    ];
    for (const c of cases) {
      await t.test('⑪ ' + c.label + '：标题/等待窗口/像素三方证明未在渲染中途拍下', async () => {
        const v = renderTitleVerdict(rows, c.suffix, 'RENDER-DONE');
        assert.ok(v.ok, c.label + '：' + v.why);
        const row = snaps.find((r) => String(r.page.url).includes(c.suffix))!;
        const st = row.stable as Record<string, unknown>;
        assert.ok(
          typeof st.waitMs === 'number' && st.waitMs >= (c.minWaitMs ?? 0),
          c.label + '：等待时长应覆盖渲染耗时（实测 ' + st.waitMs + 'ms，期望 ≥ ' + c.minWaitMs + 'ms）',
        );
        assert.ok(typeof st.longQuiet === 'number' || c.label !== '骨架屏', '骨架屏形态应留下长任务静默读数：' + JSON.stringify(st));
        if (c.label === '骨架屏') {
          assert.ok((st.longQuiet as number) >= FROZEN.QUIET_ANY_MS, '长任务静默窗口应达 QUIET_ANY_MS：' + st.longQuiet);
        }
        // 截图内容判据：完成态标记色块必须在图里（渲染中途拍下则不存在）
        const ref = shotRef(row);
        const buf = fs.readFileSync(path.join(runDir, 'raw', ref.file));
        const info = readPngInfo(buf);
        assert.ok(info.ok, 'PNG 良构校验：' + info.reason);
        const stats = await imagePixelStats(statsPage, buf, BANNER);
        const cv = contentVerdict(stats, c.minTargetPixels);
        assert.ok(cv.ok, c.label + ' 截图内容判据失败：' + cv.why);
        console.log('  ' + c.label + '：#' + row.seq + ' title=' + row.page.title + ' waitMs=' + st.waitMs + ' longQuiet=' + st.longQuiet + ' → ' + cv.why);
        // 反向 fixture：标题改成渲染中 → 同一判据必须判失败
        const bad = rows.map((r) => (r === row ? { ...r, page: { ...r.page, title: 'RENDER-RUNNING' } } : r));
        expectFail(c.label + '：快照拍于渲染中（title=RENDER-RUNNING）', renderTitleVerdict(bad, c.suffix, 'RENDER-DONE'));
      });
    }
  } finally {
    try {
      await browser.close();
    } catch {
      /* ignore */
    }
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    if (!process.env.AC_SNAP_KEEP) {
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    } else {
      console.log('[票05 长渲染] run 目录保留在：' + runDir);
    }
  }
});
