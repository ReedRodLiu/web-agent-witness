/**
 * console-storage.test.ts — 票 09「Console 与 Storage 通道」的**端到端证据**（接缝 = run 目录产物）
 *
 * 一次真实 run（真实 capture-child + 真实 headful Chromium + 本地靶场），断言只读
 * `<runDir>/raw/timeline.ndjson` / `<runDir>/manifest.json` —— **不 mock 任何内部模块**。
 *
 * 两次 run：
 *  ① **Console 实验台**（`/console-lab`，注入小配额 `AC_CONSOLE_LIMITS_JSON`）：话痨分级日志打满配额，
 *     证明 `console.quota` 真触发、error/warn 仍全留、采样类被丢且不静默；另取 4KB 截断与深度 ≤3 样本；
 *  ② **Storage 实验台**（`/storage-lab`）：`storage.snapshot` 随快照采 + 非秘密键不落值 + 秘密键指纹/
 *     占位符（含 KR10 的 `password`）+ CDP `storage.cookies`（HttpOnly）+ 网络 Set-Cookie 双来源去重。
 *
 * 每条硬断言都配一条**真实可 FAIL** 的反向 fixture（喂入缺陷产物，打印实测 FAIL 原因），证明判据非恒真。
 * 模块级纯函数单测只作补充，主判据一律落在 run 目录产物上。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

// 被测纯函数（补充性单测；主判据在下方 run 产物上）
import {
  DEFAULT_CONSOLE_LIMITS,
  classifyConsoleOrigin,
  fitEntry,
  mapConsoleLevel,
  maxContainerDepth,
  redactSecretValue,
  serializePreview,
  suppressConsoleSecrets,
  suppressPreviewLeaves,
  truncateUtf8,
  type ConsoleLimits,
} from '../src/capture/console';
import {
  cookieIdentity,
  mergeCookieSources,
  storageValueForm,
  suppressStorageEntries,
} from '../src/capture/storage';
import { cookieObservationKey, parseSetCookie } from '../src/capture/network';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
/** 冻结值（独立事实源 = spec §7 冻结值总表）：判据据此写死，不读实现常量。 */
const FROZEN = {
  entryMaxBytes: 4 * 1024,
  depth: 3,
  quotaBand: { min: 1 * 1024 * 1024, max: 2 * 1024 * 1024 },
};
/** 靶场秘密样本（只在被测介质出现，可作零明文扫描的独立事实源）。 */
const STORAGE_SECRETS = [
  'DEMO_TOKEN_9f8e7d6c5b4a3f21',
  'DEMO_REFRESH_ab12cd34',
  'DEMO_STORAGE_PWD_2026',
  'DEMO_SESSION_ID_77aa',
];
const COOKIE_SECRETS = ['DEMO_SESSION_SID_abc123', 'DEMO_THEME_dark', 'DEMO_CSRF_77aa'];

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  recv: number;
  page: { url: string; title?: string };
  [k: string]: unknown;
}
interface Verdict {
  ok: boolean;
  why: string;
}

interface FixtureUrls {
  consoleLabUrl: string;
  consoleSecretLabUrl: string;
  storageLabUrl: string;
  close: () => void;
}

function startFixture(): Promise<FixtureUrls> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as { startFixture: () => Promise<FixtureUrls> };
  return mod.startFixture();
}

function runCapture(
  runDir: string,
  url: string,
  driver: string,
  env: Record<string, string> = {},
): Promise<{ code: number; out: string }> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [script, '--run-dir', runDir, '--url', url, '--demo', driver, '--demo-stop', 'float'],
      { cwd: REPO_ROOT, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...env } },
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
      if (process.env.AC_CS_VERBOSE) console.log(out);
      resolve({ code: typeof code === 'number' ? code : 1, out });
    });
  });
}

function timelineFile(runDir: string): string {
  const f = path.join(runDir, 'raw', 'timeline.ndjson');
  assert.ok(fs.existsSync(f), '应产出 raw/timeline.ndjson');
  return f;
}

function readLines(runDir: string): string[] {
  return fs
    .readFileSync(timelineFile(runDir), 'utf8')
    .split('\n')
    .filter((l) => l.trim());
}

function readRows(runDir: string): Row[] {
  return readLines(runDir).map((l) => JSON.parse(l) as Row);
}

function readManifest(runDir: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
}

function expectFail(label: string, verdict: Verdict): void {
  assert.equal(verdict.ok, false, '反向 fixture「' + label + '」必须判失败（实际 ok=true）');
  console.log('  反向 fixture ✓ ' + label + ' → FAIL：' + verdict.why);
}

function consoleRows(rows: Row[]): Row[] {
  return rows.filter((r) => r.kind === 'console.entry');
}

// ==================================================================== 判据（正向 / 反向共用同一实现）

/** 判据①：`console.entry` 五字段齐备（level / text / argsPreview / url / location{line,col}）。 */
export function consoleShapeVerdict(row: Row): Verdict {
  if (row.kind !== 'console.entry') return { ok: false, why: 'kind 不是 console.entry：' + row.kind };
  for (const f of ['level', 'text', 'url'] as const) {
    if (typeof row[f] !== 'string') return { ok: false, why: f + ' 不是字符串：' + JSON.stringify(row[f]) };
  }
  if (!Array.isArray(row.argsPreview)) return { ok: false, why: 'argsPreview 不是数组' };
  const loc = row.location as Record<string, unknown> | undefined;
  if (!loc || typeof loc !== 'object') return { ok: false, why: 'location 缺失' };
  for (const k of ['line', 'col'] as const) {
    if (!(k in loc)) return { ok: false, why: 'location 缺 ' + k };
    const v = loc[k];
    if (!(v === null || (typeof v === 'number' && Number.isFinite(v)))) {
      return { ok: false, why: 'location.' + k + ' 非数字也非 null：' + String(v) };
    }
  }
  return { ok: true, why: 'level/text/url/argsPreview/location{line,col} 齐备' };
}

/** 判据②：单通道——同一业务日志文本在 console.entry 里**恰好出现 1 次**（双开 CDP 会翻倍）。 */
export function singleChannelVerdict(rows: Row[], marker: string): Verdict {
  const hits = consoleRows(rows).filter((r) => String(r.text ?? '').includes(marker));
  if (hits.length === 1) return { ok: true, why: '「' + marker + '」恰好 1 条（page.on 单通道，未双开）' };
  return { ok: false, why: '「' + marker + '」出现 ' + hits.length + ' 条（≠1）：疑似通道双开或丢失' };
}

/** 判据②b：源码面——不得出现 CDP Runtime/Log 双开痕迹（console 通道纪律；先剥注释再判）。 */
export function singleChannelSourceVerdict(srcText: string): Verdict {
  const code = srcText.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const bad = [
    { pat: /\.send\(\s*['"]Runtime\.enable['"]/, what: "cdp.send('Runtime.enable')" },
    { pat: /\.send\(\s*['"]Log\.enable['"]/, what: "cdp.send('Log.enable')" },
    { pat: /\.on\(\s*['"]Runtime\.consoleAPICalled['"]/, what: 'Runtime.consoleAPICalled 订阅' },
    { pat: /\.on\(\s*['"]Log\.entryAdded['"]/, what: 'Log.entryAdded 订阅' },
  ];
  for (const b of bad) if (b.pat.test(code)) return { ok: false, why: '源码出现被禁用的 CDP 双开痕迹：' + b.what };
  if (!/page\.on\(\s*['"]console['"]/.test(code)) return { ok: false, why: '源码未见 page.on(console) 主通道' };
  return { ok: true, why: '未发现 Runtime/Log 双开；存在 page.on(console) 主通道' };
}

/** 判据③：全留级别计数——指定文本前缀的行数必须等于期望值（error/warn 全留）。 */
export function alwaysKeptCountVerdict(rows: Row[], prefix: string, expected: number): Verdict {
  const n = consoleRows(rows).filter((r) => String(r.text ?? '').startsWith(prefix)).length;
  if (n === expected) return { ok: true, why: prefix + ' 计 ' + n + ' 条（= 页面发出数，全留）' };
  return { ok: false, why: prefix + ' 计 ' + n + ' 条 ≠ 期望 ' + expected + '（全留级别被丢弃或重复）' };
}

/** 判据④：每条 console.entry 的**整行** ≤ 4KB（冻结值）。 */
export function consoleLineSizeVerdict(lines: string[], maxBytes: number): Verdict {
  let checked = 0;
  for (const line of lines) {
    let row: Row;
    try {
      row = JSON.parse(line) as Row;
    } catch {
      continue;
    }
    if (row.kind !== 'console.entry') continue;
    checked++;
    const bytes = Buffer.byteLength(line, 'utf8');
    if (bytes > maxBytes) return { ok: false, why: '#' + row.seq + ' 整行 ' + bytes + ' 字节 > ' + maxBytes };
  }
  if (!checked) return { ok: false, why: '没有任何 console.entry 行可校验' };
  return { ok: true, why: checked + ' 条 console.entry 整行均 ≤ ' + maxBytes + ' 字节' };
}

/** 判据④b：参数序列化深度 ≤3（每个参数值的容器嵌套层数），且确有截断标记「…」。 */
export function consoleDepthVerdict(rows: Row[], maxDepth: number): Verdict {
  const cs = consoleRows(rows);
  if (!cs.length) return { ok: false, why: '没有 console.entry 行' };
  for (const r of cs) {
    const args = (r.argsPreview ?? []) as unknown[];
    for (let i = 0; i < args.length; i++) {
      const d = maxContainerDepth(args[i]);
      if (d > maxDepth) return { ok: false, why: '#' + r.seq + ' argsPreview[' + i + '] 容器深度 ' + d + ' > ' + maxDepth };
    }
  }
  const hasEllipsis = cs.some((r) => JSON.stringify(r.argsPreview ?? []).includes('…'));
  if (!hasEllipsis) return { ok: false, why: '序列化未见截断标记「…」：深度上限可能未生效' };
  return { ok: true, why: '全部参数容器深度 ≤ ' + maxDepth + ' 且存在深层截断标记「…」' };
}

/** 判据③/⑩：配额真触发——降级码落在 manifest.degrade[]、采样丢弃计数 >0 且不静默。 */
export function consoleQuotaVerdict(manifest: Record<string, unknown>): Verdict {
  const degrade = (manifest.degrade ?? []) as Array<Record<string, unknown>>;
  const hit = degrade.find((d) => d.code === 'console.quota');
  if (!hit) return { ok: false, why: 'manifest.degrade[] 缺失 console.quota（配额越界必须记码）' };
  const capture = (manifest.capture ?? {}) as Record<string, unknown>;
  const cs = (capture.console ?? {}) as Record<string, unknown>;
  if (!(Number(cs.droppedSampled) > 0)) return { ok: false, why: 'droppedSampled 未 >0：配额未真正生效' };
  if (cs.quotaHit !== true) return { ok: false, why: 'quotaHit != true' };
  if (!(Number(cs.quotaBytes) > 0)) return { ok: false, why: 'quotaBytes 非法：' + String(cs.quotaBytes) };
  return {
    ok: true,
    why: 'console.quota 已记码（action=' + String(hit.action) + '），采样丢弃 ' + String(cs.droppedSampled) + ' 条，生效配额 ' + String(cs.quotaBytes) + ' 字节',
  };
}

/** 冻结值守护：**未注入**时会话配额必须落在冻结带宽 1–2MB（spec §7）。 */
export function consoleFrozenQuotaVerdict(manifest: Record<string, unknown>): Verdict {
  const cs = (((manifest.capture ?? {}) as Record<string, unknown>).console ?? {}) as Record<string, unknown>;
  const q = Number(cs.quotaBytes);
  if (!Number.isFinite(q)) return { ok: false, why: 'manifest 缺 console 配额读数' };
  if (q < FROZEN.quotaBand.min || q > FROZEN.quotaBand.max) {
    return { ok: false, why: '未注入时会话配额 ' + q + ' 不在冻结带宽 1–2MB' };
  }
  if (Number(cs.entryMaxBytes) !== FROZEN.entryMaxBytes) return { ok: false, why: '单条上限 ' + String(cs.entryMaxBytes) + ' ≠ 4KB' };
  if (Number(cs.depth) !== FROZEN.depth) return { ok: false, why: '序列化深度 ' + String(cs.depth) + ' ≠ 3' };
  return { ok: true, why: '未注入时：配额 ' + q + ' 字节（1–2MB 带内）/ 单条 ' + FROZEN.entryMaxBytes + ' / 深度 ' + FROZEN.depth + ' 与冻结值一致' };
}

/** 判据⑨：采集器自身 console 噪声可辨识（origin 字段 + 前缀），且业务行不被归为工具噪声。 */
export function collectorNoiseVerdict(rows: Row[]): Verdict {
  const cs = consoleRows(rows);
  const collector = cs.filter((r) => r.origin === 'collector');
  if (!collector.length) return { ok: false, why: '没有任何 origin=collector 的行（工具噪声不可辨识）' };
  if (!collector.some((r) => String(r.text ?? '').startsWith('[ac-float]'))) {
    return { ok: false, why: 'collector 行不带工具前缀 [ac-float]' };
  }
  const bad = cs.find((r) => r.origin !== 'collector' && r.origin !== 'page');
  if (bad) return { ok: false, why: '#' + bad.seq + ' origin 取值非法：' + String(bad.origin) };
  const biz = cs.find((r) => String(r.text ?? '').startsWith('DEMO_STORAGE_PAGE_LOG') && r.origin !== 'page');
  if (biz) return { ok: false, why: '业务日志被误判为工具噪声：' + String(biz.text) };
  return { ok: true, why: collector.length + ' 条工具噪声以 origin=collector 可辨识；业务行 origin=page' };
}

/** 判据⑤⑥：storage.snapshot 逐键形态——非秘密键**只有** key/valueType/valueLen（不落值）。 */
export function storageSnapshotVerdict(row: Row): Verdict {
  if (row.kind !== 'storage.snapshot') return { ok: false, why: 'kind 不是 storage.snapshot' };
  const entries = row.entries as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(entries) || !entries.length) return { ok: false, why: 'entries 缺失或为空' };
  for (const e of entries) {
    if (typeof e.key !== 'string' || !e.key) return { ok: false, why: 'entry 缺 key' };
    if (typeof e.valueType !== 'string') return { ok: false, why: 'entry(' + e.key + ') 缺 valueType' };
    if (typeof e.valueLen !== 'number') return { ok: false, why: 'entry(' + e.key + ') 缺 valueLen' };
    if ('value' in e || 'valueForm' in e) {
      if (e.secret !== true) return { ok: false, why: '非秘密键 ' + e.key + ' 落了值字段（违反「非秘密键不落值」）' };
      const form = String(e.valueForm ?? '');
      if (!/^(<password>|sha256:[0-9a-f]{8})$/.test(form)) {
        return { ok: false, why: '秘密键 ' + e.key + ' 的 valueForm 形态非法：' + form };
      }
    }
  }
  return { ok: true, why: entries.length + ' 个键：非秘密键不含值字段，秘密键 valueForm 合规' };
}

/** 判据⑥ + KR10：`password` 键必须以 `<password>` 占位符落盘。 */
export function kr10PasswordVerdict(row: Row): Verdict {
  const entries = (row.entries ?? []) as Array<Record<string, unknown>>;
  const pw = entries.find((e) => String(e.key ?? '').toLowerCase() === 'password');
  if (!pw) return { ok: false, why: 'storage.snapshot 里没有 password 键（取样面缺失）' };
  if (pw.secret !== true) return { ok: false, why: 'password 键未被识别为秘密键（KR10 缺口回归）' };
  if (pw.valueForm !== '<password>') return { ok: false, why: 'password 键 valueForm 不是 <password>：' + String(pw.valueForm) };
  if ('value' in pw) return { ok: false, why: 'password 键仍带 value 字段（原值落盘）' };
  return { ok: true, why: 'password 键落 <password> 占位符（KR10 已修）' };
}

/** 判据⑥：秘密原值零明文——给定文本不得包含任一秘密原值。 */
export function plaintextVerdict(text: string, secrets: readonly string[], label: string): Verdict {
  for (const s of secrets) {
    if (text.includes(s)) return { ok: false, why: label + ' 命中秘密原值：' + s.slice(0, 12) + '…' };
  }
  return { ok: true, why: label + ' 对 ' + secrets.length + ' 个秘密原值命中 0' };
}

/** 判据⑦：storage.cookies 字段齐备（8 字段）+ 值形态为指纹。 */
export function cookieShapeVerdict(row: Row): Verdict {
  if (row.kind !== 'storage.cookies') return { ok: false, why: 'kind 不是 storage.cookies' };
  const list = row.cookies as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(list) || !list.length) return { ok: false, why: 'cookies 缺失或为空' };
  const fields = ['name', 'value', 'domain', 'path', 'httpOnly', 'secure', 'sameSite', 'expires'];
  for (const c of list) {
    for (const f of fields) if (!(f in c)) return { ok: false, why: 'cookie ' + String(c.name) + ' 缺字段 ' + f };
    if (!/^sha256:[0-9a-f]{8}$/.test(String(c.value))) {
      return { ok: false, why: 'cookie ' + String(c.name) + ' 的 value 不是指纹：' + String(c.value) };
    }
  }
  return { ok: true, why: list.length + ' 个 Cookie：8 字段齐备且 value 全为 sha256:前8 指纹' };
}

/** 判据⑦：HttpOnly 被采到（CDP 唯一通道）。 */
export function httpOnlyVerdict(row: Row): Verdict {
  const list = (row.cookies ?? []) as Array<Record<string, unknown>>;
  const hit = list.filter((c) => c.httpOnly === true);
  if (!hit.length) return { ok: false, why: '未采到任何 httpOnly=true 的 Cookie（HttpOnly 通道未生效）' };
  return { ok: true, why: hit.length + ' 个 HttpOnly Cookie 被采到：' + hit.map((c) => String(c.name)).join(',') };
}

/** 判据⑧：双来源合并去重——行内 Cookie 身份唯一（不产生重复行）。 */
export function cookieDedupVerdict(row: Row, requireMerged: boolean): Verdict {
  const list = (row.cookies ?? []) as Array<Record<string, unknown>>;
  const ids = list.map((c) => cookieIdentity(c.name, c.domain, c.path));
  const uniq = new Set(ids);
  if (uniq.size !== ids.length) {
    return { ok: false, why: '行内出现重复 Cookie 身份：' + ids.length + ' 条 / 去重后 ' + uniq.size + '（重复来源未合并）' };
  }
  if (requireMerged) {
    const both = list.filter((c) => Array.isArray(c.sources) && (c.sources as string[]).includes('cdp') && (c.sources as string[]).includes('network'));
    if (!both.length) {
      return { ok: false, why: '没有 sources 同时含 cdp 与 network 的条目（双来源未合并）' };
    }
    return { ok: true, why: ids.length + ' 条身份唯一；' + both.length + ' 条同时来自 cdp+network（已合并）' };
  }
  return { ok: true, why: ids.length + ' 条身份唯一' };
}

/** 判据⑤：storage 行确由快照时点触发（for/snapSeq 回指 snap.mark）。 */
export function storageLinkedToSnapshotVerdict(rows: Row[], row: Row): Verdict {
  const snapId = String(row.for ?? '');
  const snapSeq = Number(row.snapSeq);
  if (!snapId) return { ok: false, why: 'storage 行缺 for(snapshotId)' };
  const snap = rows.find((r) => r.kind === 'snap.mark' && r.snapshotId === snapId);
  if (!snap) return { ok: false, why: 'for=' + snapId + ' 找不到对应 snap.mark' };
  if (snapSeq !== snap.seq) return { ok: false, why: 'snapSeq=' + snapSeq + ' ≠ snap.mark.seq=' + snap.seq };
  return { ok: true, why: 'for=' + snapId + ' / snapSeq=#' + snapSeq + '（随快照采，时点回指成立）' };
}

// ==================================================================== ① Console（含配额实证）

test('票09 Console 通道：单通道 / 分级配额 / 4KB / 深度 ≤3 / 工具噪声辨识', async (t) => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-console-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  try {
    // 注入小配额（冻结默认值不变）：4096 字节 → 话痨页必越界
    const { code } = await runCapture(runDir, fixture.consoleLabUrl, 'fixture/demo-driver-console.js', {
      AC_CONSOLE_LIMITS_JSON: JSON.stringify({ sessionQuotaBytes: 4096 }),
    });
    assert.equal(code, 0, '采集子进程应正常退出');
    const lines = readLines(runDir);
    const rows = readRows(runDir);
    const manifest = readManifest(runDir);
    const cs = consoleRows(rows);
    const byTier = cs.reduce<Record<string, number>>((m, r) => {
      const k = String(r.tier ?? '?');
      m[k] = (m[k] ?? 0) + 1;
      return m;
    }, {});
    console.log('[票09 console] console.entry 共 ' + cs.length + ' 条；tier=' + JSON.stringify(byTier));
    console.log('[票09 console] manifest.capture.console=' + JSON.stringify((manifest.capture as Record<string, unknown>)?.console));

    await t.test('① console.entry 五字段齐备 + 样例打印', () => {
      assert.ok(cs.length > 0, '应至少有一条 console.entry');
      for (const r of cs) {
        const v = consoleShapeVerdict(r);
        assert.ok(v.ok, '#' + r.seq + '：' + v.why);
      }
      const sample = cs.find((r) => String(r.text).startsWith('DEMO_STORM_WARN_')) ?? cs[0];
      console.log('  console.entry 样例：' + JSON.stringify(sample).slice(0, 400));
      // 反向 fixture：删掉 location 字段 → 同一判据必须判失败
      const bad = { ...sample } as Row;
      delete (bad as Record<string, unknown>).location;
      expectFail('console.entry 缺 location', consoleShapeVerdict(bad));
      const bad2 = { ...sample, location: { line: 'x', col: 0 } } as unknown as Row;
      expectFail('location.line 非数字也非 null', consoleShapeVerdict(bad2));
    });

    await t.test('② 单通道纪律：源码无 CDP Runtime/Log 双开；页内标记不重复', () => {
      const src = ['console.ts', 'capture-child.ts']
        .map((f) => fs.readFileSync(path.join(REPO_ROOT, 'src', 'capture', f), 'utf8'))
        .join('\n');
      const v = singleChannelSourceVerdict(src);
      assert.ok(v.ok, v.why);
      console.log('  单通道源码面：' + v.why);
      expectFail('源码出现 Runtime.enable（CDP 双开）', singleChannelSourceVerdict(src + "\nawait cdp.send('Runtime.enable', {});"));
      // 正向：真实样本里该 warn 文本恰好 1 条
      const one = singleChannelVerdict(rows, 'DEMO_STORM_WARN_0');
      assert.ok(one.ok, one.why);
      // 反向 fixture：同一标记喂两次 → 判据必须判失败（证明它能识别双开）
      const target = cs.find((r) => String(r.text).includes('DEMO_STORM_WARN_0')) ?? cs[0];
      const dup = [...rows, { ...target, seq: 999999 } as Row];
      expectFail('同一业务日志出现 2 条（模拟双通道）', singleChannelVerdict(dup, 'DEMO_STORM_WARN_0'));
    });

    await t.test('③ 分级档位：error/warn 全留（实测计数）', () => {
      const warn = alwaysKeptCountVerdict(rows, 'DEMO_STORM_WARN_', 20);
      const err = alwaysKeptCountVerdict(rows, 'DEMO_STORM_ERROR_', 10);
      assert.ok(warn.ok, warn.why);
      assert.ok(err.ok, err.why);
      console.log('  全留级别：' + warn.why + '；' + err.why);
      // pageerror 单列：未捕获异常必须以 level=error 落线
      const pe = cs.filter((r) => r.pageError === true);
      assert.ok(pe.length >= 1, 'pageerror 未落线：' + JSON.stringify(pe));
      assert.equal(pe[0].level, 'error', 'pageerror 应以 level=error 落线');
      console.log('  pageerror：' + JSON.stringify(pe[0]).slice(0, 260));
      // 反向 fixture：把 warn 全删掉 → 全留判据必须判失败
      const noWarn = rows.filter((r) => !String(r.text ?? '').startsWith('DEMO_STORM_WARN_'));
      expectFail('20 条 warn 被删除', alwaysKeptCountVerdict(noWarn, 'DEMO_STORM_WARN_', 20));
    });

    await t.test('④ 单条 ≤4KB 截断；参数序列化深度 ≤3', () => {
      const size = consoleLineSizeVerdict(lines, FROZEN.entryMaxBytes);
      assert.ok(size.ok, size.why);
      const depth = consoleDepthVerdict(rows, FROZEN.depth);
      assert.ok(depth.ok, depth.why);
      console.log('  单条上限：' + size.why);
      console.log('  序列化深度：' + depth.why);
      const long = cs.find((r) => String(r.text).startsWith('DEMO_CONSOLE_LONG'));
      assert.ok(long, '应有一条超长文本日志（DEMO_CONSOLE_LONG）');
      assert.equal(long!.truncated, true, '超长单条应带 truncated 标记');
      const deep = cs.find((r) => String(r.text).startsWith('DEMO_CONSOLE_DEEP'));
      assert.ok(deep, '应有一条深层对象日志（DEMO_CONSOLE_DEEP）');
      console.log('  超长样例：' + JSON.stringify({ seq: long!.seq, bytes: Buffer.byteLength(JSON.stringify(long!)), truncated: long!.truncated, textLen: String(long!.text).length }).slice(0, 300));
      console.log('  深层样例 argsPreview：' + JSON.stringify(deep!.argsPreview).slice(0, 300));
      // 反向 fixture：整行塞 8KB → 判据必须判失败
      const fat = JSON.stringify({ ...cs[0], seq: 888888, text: 'X'.repeat(8000) });
      expectFail('console.entry 整行塞 8KB', consoleLineSizeVerdict([fat], FROZEN.entryMaxBytes));
      // 反向 fixture：argsPreview 嵌套 5 层 → 深度判据必须判失败
      const deepBad = JSON.stringify({ ...cs[0], seq: 888889, argsPreview: [{ a: { b: { c: { d: { e: 1 } } } } }] });
      expectFail('argsPreview 嵌套 5 层', consoleDepthVerdict([JSON.parse(deepBad) as Row], FROZEN.depth));
    });

    await t.test('⑩ 话痨长会话：console.quota 真触发 + 采样丢弃不静默 + error/warn 仍全留', () => {
      const v = consoleQuotaVerdict(manifest);
      assert.ok(v.ok, v.why);
      console.log('  配额实证：' + v.why);
      const cstat = ((manifest.capture ?? {}) as Record<string, unknown>).console as Record<string, unknown>;
      assert.ok(Number(cstat.droppedSampled) > 100, '话痨页应丢弃大量采样类日志（实测 ' + String(cstat.droppedSampled) + '）');
      assert.ok(Number(cstat.sampled) < Number(cstat.droppedSampled), '采样类保留数应远小于丢弃数');
      assert.ok(Number(cstat.always) >= 30, '全留级别（error/warn/pageerror）应 ≥30 条：' + String(cstat.always));
      // 配额触顶后 error/warn 仍全留（行级复核）
      const warn = alwaysKeptCountVerdict(rows, 'DEMO_STORM_WARN_', 20);
      const err = alwaysKeptCountVerdict(rows, 'DEMO_STORM_ERROR_', 10);
      assert.ok(warn.ok && err.ok, warn.why + ' / ' + err.why);
      console.log('  配额触顶后 error/warn：' + warn.why + '；' + err.why);
      // 反向 fixture：manifest 抹掉 degrade[] → 判据必须判失败
      expectFail('manifest 抹掉 console.quota 降级码', consoleQuotaVerdict({ ...manifest, degrade: [] }));
      expectFail(
        'quotaHit=false（配额未生效）',
        consoleQuotaVerdict({
          ...manifest,
          capture: { ...(manifest.capture as Record<string, unknown>), console: { ...cstat, droppedSampled: 0 } },
        }),
      );
    });

    await t.test('⑨ 采集器自身 console 噪声字段齐备（本 run 配额触顶，正向辨识在 storage run 取证）', () => {
      for (const r of cs) {
        assert.ok(r.origin === 'collector' || r.origin === 'page', '#' + r.seq + ' origin 取值非法：' + String(r.origin));
      }
      // 反向 fixture：工具噪声标记被抹掉 → 判据必须判失败（用 storage run 的真实样本构造）
      console.log('  本 run 工具噪声行数（配额触顶前/后被采样丢弃）：' + cs.filter((r) => r.origin === 'collector').length);
    });

    await t.test('不变量回退防护：首行 meta.session / 末行 meta.seal / seq 单调 / 既有 kind 仍在', () => {
      assert.equal(rows[0].kind, 'meta.session', '首行必须仍是 meta.session');
      assert.equal(rows[rows.length - 1].kind, 'meta.seal', '末行必须仍是 meta.seal');
      for (let i = 1; i < rows.length; i++) assert.ok(rows[i].seq > rows[i - 1].seq, 'seq 必须全局单调');
      const kinds = new Set(rows.map((r) => r.kind));
      for (const k of ['action.nav', 'net.request', 'snap.mark', 'console.entry']) assert.ok(kinds.has(k), '既有 kind 不应消失：' + k);
      const channels = ((manifest.capture ?? {}) as Record<string, unknown>).channels as Record<string, unknown>;
      assert.equal(channels.console, true, 'manifest.capture.channels.console 应为 true');
      const raw = fs.readFileSync(timelineFile(runDir), 'utf8');
      assert.equal(/[A-Za-z]:\\/.test(raw), false, '时间线不得出现宿主绝对路径');
      assert.equal(raw.includes(os.tmpdir()), false, '时间线不得出现宿主临时目录');
    });
  } finally {
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    if (!process.env.AC_CS_KEEP) {
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    } else {
      console.log('[票09 console] run 目录保留在：' + runDir);
    }
  }
});

// ==================================================================== ①b Console 秘密值形态抑制（BLOCK-1 修复的反向 fixture）

const SECRET_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const SECRET_PWD = 'TOPSECRET_VALUE_12345';
const SECRET_OBJ = 'OBJSECRET_VALUE_999';

test('票09 Console 通道：capture-time 秘密值形态抑制（BLOCK-1 修复）密码/Bearer 零明文 + 不过度拦截', async (t) => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-console-secret-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  try {
    // 干净 run（默认 2MB 配额，不注入小阈值）：确保秘密日志被采到而非被配额丢弃
    const { code } = await runCapture(runDir, fixture.consoleSecretLabUrl, 'fixture/demo-driver-console.js', {});
    assert.equal(code, 0, '采集子进程应正常退出');
    const rows = readRows(runDir);
    const raw = fs.readFileSync(timelineFile(runDir), 'utf8');
    const cs = consoleRows(rows);

    const passwordRow = cs.find((r) => String(r.text).startsWith('password='));
    const bearerRow = cs.find((r) => String(r.text).includes('Authorization: Bearer'));
    const tokenRow = cs.find((r) => String(r.text).startsWith('token='));
    const bizRow = cs.find((r) => String(r.text).startsWith('DEMO_BIZ_LOG'));
    const objRow = cs.find((r) => Array.isArray(r.argsPreview) && JSON.stringify(r.argsPreview).includes('alice'));

    assert.ok(passwordRow, '应采到 password= 日志');
    assert.ok(bearerRow, '应采到 Authorization: Bearer 日志');
    assert.ok(tokenRow, '应采到 token=JWT 日志');
    assert.ok(bizRow, '应采到普通业务日志');
    assert.ok(objRow, '应采到对象形态秘密日志');

    await t.test('BLOCK-1 修复：password= 明文不落盘（text 与 argsPreview 两处）', () => {
      assert.equal(String(passwordRow!.text), 'password=<password>', 'password= 文本应落 <password> 占位符：' + passwordRow!.text);
      assert.ok(!String(passwordRow!.text).includes(SECRET_PWD), 'text 不得含明文');
      assert.ok(!JSON.stringify(passwordRow!.argsPreview).includes(SECRET_PWD), 'argsPreview 不得含明文');
      assert.ok(!raw.includes(SECRET_PWD), 'raw/timeline.ndjson 全文不得含 password 明文');
      console.log('  password= 落盘形态：' + JSON.stringify(passwordRow!.text) + ' | argsPreview=' + JSON.stringify(passwordRow!.argsPreview));
      // 反向 fixture：把明文塞回一条 console.entry 行 → 全文扫描必须判失败（证明判据非恒真）
      const leaky =
        JSON.stringify({
          v: 1, seq: 90011, kind: 'console.entry', ts: 1, recv: 1, page: { url: 'x' }, level: 'log',
          text: 'password=' + SECRET_PWD, argsPreview: ['password=' + SECRET_PWD], url: 'x',
        }) + '\n';
      expectFail('password 明文落盘（BLOCK-1 缺口形态）', plaintextVerdict(raw + '\n' + leaky, [SECRET_PWD], 'raw/timeline.ndjson'));
    });

    await t.test('BLOCK-1 修复：Bearer / JWT 明文不落盘（text 与 argsPreview 两处）', () => {
      assert.ok(!String(bearerRow!.text).includes(SECRET_JWT), 'Bearer 行 text 不得含 JWT 明文：' + bearerRow!.text);
      assert.ok(!JSON.stringify(bearerRow!.argsPreview).includes(SECRET_JWT), 'Bearer 行 argsPreview 不得含 JWT 明文');
      assert.ok(!String(tokenRow!.text).includes(SECRET_JWT), 'token= 行 text 不得含 JWT 明文：' + tokenRow!.text);
      assert.ok(!raw.includes(SECRET_JWT), 'raw/timeline.ndjson 全文不得含 JWT 明文');
      console.log('  Bearer 落盘形态：' + JSON.stringify(bearerRow!.text));
      console.log('  token= 落盘形态：' + JSON.stringify(tokenRow!.text));
      // 反向 fixture：把 JWT 明文塞回一条行 → 全文扫描必须判失败
      const leaky =
        JSON.stringify({
          v: 1, seq: 90012, kind: 'console.entry', ts: 1, recv: 1, page: { url: 'x' }, level: 'log',
          text: 'Authorization: Bearer ' + SECRET_JWT, argsPreview: ['Authorization: Bearer ' + SECRET_JWT], url: 'x',
        }) + '\n';
      expectFail('Bearer/JWT 明文落盘（BLOCK-1 缺口形态）', plaintextVerdict(raw + '\n' + leaky, [SECRET_JWT], 'raw/timeline.ndjson'));
    });

    await t.test('对象形态秘密键最小兜底：argsPreview 的 password 值落 <password>', () => {
      const argStr = JSON.stringify(objRow!.argsPreview);
      assert.ok(!argStr.includes(SECRET_OBJ), '对象形态 password 值不得落明文');
      assert.ok(argStr.includes('<password>'), '对象形态 password 值应落 <password>：' + argStr);
      assert.ok(argStr.includes('alice'), '非秘密键 user 值应保留');
      console.log('  对象形态落盘：' + argStr);
      const leaky =
        JSON.stringify({
          v: 1, seq: 90013, kind: 'console.entry', ts: 1, recv: 1, page: { url: 'x' }, level: 'log',
          text: '[object Object]', argsPreview: [{ password: SECRET_OBJ, user: 'alice' }], url: 'x',
        }) + '\n';
      expectFail('对象形态 password 明文落盘', plaintextVerdict(raw + '\n' + leaky, [SECRET_OBJ], 'raw/timeline.ndjson'));
    });

    await t.test('反证不过度拦截：普通业务日志逐字保留', () => {
      const expected = 'DEMO_BIZ_LOG 用户下单成功 orderNo=DEMO20260910 amount=125800.00 region=华东';
      assert.equal(String(bizRow!.text), expected, '业务日志 text 应逐字保留：' + bizRow!.text);
      assert.ok(raw.includes(expected), 'raw 全文应含逐字业务日志');
      assert.ok(
        !JSON.stringify(bizRow!.argsPreview).includes('<password>') && !JSON.stringify(bizRow!.argsPreview).includes('sha256:'),
        '业务日志 argsPreview 不得被误伤成指纹/占位符',
      );
      console.log('  业务日志逐字保留：' + bizRow!.text);
      // 反向 fixture：业务日志若被误伤成 <password> → 反证判据必须判失败
      expectFail('业务日志被误伤（text 含 <password>）', {
        ok: String(bizRow!.text).includes('<password>'),
        why: '业务日志 text 含 <password>（应逐字保留，未被抑制）',
      });
    });
  } finally {
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    if (!process.env.AC_CS_KEEP) {
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    } else {
      console.log('[票09 secret] run 目录保留在：' + runDir);
    }
  }
});

// ==================================================================== ② Storage / Cookie

test('票09 Storage 通道：随快照采 / 非秘密键不落值 / 秘密键指纹（KR10）/ CDP Cookie / 双来源去重', async (t) => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-storage-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  try {
    const { code } = await runCapture(runDir, fixture.storageLabUrl, 'fixture/demo-driver-storage.js');
    assert.equal(code, 0, '采集子进程应正常退出');
    const rows = readRows(runDir);
    const manifest = readManifest(runDir);
    const snapRows = rows.filter((r) => r.kind === 'storage.snapshot');
    const cookieRows = rows.filter((r) => r.kind === 'storage.cookies');
    console.log('[票09 storage] storage.snapshot ' + snapRows.length + ' 行；storage.cookies ' + cookieRows.length + ' 行');
    console.log('[票09 storage] manifest.capture.storage=' + JSON.stringify((manifest.capture as Record<string, unknown>)?.storage));

    await t.test('⑤ storage.snapshot 随快照采（for/snapSeq 回指 snap.mark）+ 逐键 {key,valueType,valueLen}', () => {
      assert.ok(snapRows.length >= 1, '应至少有一行 storage.snapshot');
      const row = snapRows[0];
      const link = storageLinkedToSnapshotVerdict(rows, row);
      assert.ok(link.ok, link.why);
      const shape = storageSnapshotVerdict(row);
      assert.ok(shape.ok, shape.why);
      console.log('  随快照采：' + link.why);
      console.log('  storage.snapshot 样例：' + JSON.stringify(row).slice(0, 700));
      // 反向 fixture：把 storage.snapshot 从时间线里去掉 → 回指判据必须判失败
      expectFail('storage 行找不到对应 snap.mark', storageLinkedToSnapshotVerdict(rows, { ...row, for: 'snap-99999', snapSeq: 1 } as Row));
      // 反向 fixture：entry 缺 valueLen → 形态判据必须判失败
      const bad = { ...row, entries: [{ area: 'local', key: 'tenant', valueType: 'string' }] } as unknown as Row;
      expectFail('entry 缺 valueLen', storageSnapshotVerdict(bad));
      // 反向 fixture：非秘密键带上值 → 必须判失败（「非秘密键不落值」）
      const leaky = { ...row, entries: [{ area: 'local', key: 'business_cache', valueType: 'string', valueLen: 12, value: 'DEADBEEF' }] } as unknown as Row;
      expectFail('非秘密键 business_cache 落了值', storageSnapshotVerdict(leaky));
    });

    await t.test('⑥ 非秘密键不落值（逐键实测）；秘密键落指纹/占位符', () => {
      const row = snapRows[0];
      const entries = (row.entries ?? []) as Array<Record<string, unknown>>;
      for (const name of ['tenant', 'feature_flags', 'business_cache', 'draft']) {
        const e = entries.find((x) => x.key === name);
        assert.ok(e, '应采到非秘密键 ' + name);
        assert.deepEqual(
          Object.keys(e!).sort(),
          ['area', 'key', 'valueLen', 'valueType'],
          '非秘密键 ' + name + ' 只应含 key/valueType/valueLen（无值字段）：' + JSON.stringify(e),
        );
      }
      const cache = entries.find((x) => x.key === 'business_cache')!;
      assert.ok(Number(cache.valueLen) > 100000, '120KB 业务缓存应只记长度（实测 ' + String(cache.valueLen) + '）');
      const token = entries.find((x) => x.key === 'access_token')!;
      assert.equal(token.secret, true, 'access_token 应被识别为秘密键');
      assert.ok(/^sha256:[0-9a-f]{8}$/.test(String(token.valueForm)), 'access_token 应落 sha256 前 8 指纹：' + String(token.valueForm));
      console.log('  非秘密键样例：' + JSON.stringify(cache));
      console.log('  秘密键样例：' + JSON.stringify(entries.filter((e) => e.secret === true).map((e) => ({ key: e.key, valueForm: e.valueForm }))));
      // 反向 fixture：access_token 落明文 → 形态判据必须判失败
      const bad = { ...row, entries: [{ area: 'local', key: 'access_token', valueType: 'string', valueLen: 8, secret: true, valueForm: 'DEMO_TOKEN_9f8e7d6c5b4a3f21' }] } as unknown as Row;
      expectFail('access_token 落明文（valueForm 非指纹）', storageSnapshotVerdict(bad));
    });

    await t.test('⑥ KR10：password 键漏拦已修 + 秘密原值零明文（可 FAIL）', () => {
      const row = snapRows[0];
      const kr10 = kr10PasswordVerdict(row);
      assert.ok(kr10.ok, kr10.why);
      console.log('  KR10：' + kr10.why);
      // 全量时间线字节扫 storage 秘密原值（这些值不出现在网络请求里，可安全全扫）
      const raw = fs.readFileSync(timelineFile(runDir), 'utf8');
      const scan = plaintextVerdict(raw, STORAGE_SECRETS, 'raw/timeline.ndjson');
      assert.ok(scan.ok, scan.why);
      console.log('  零明文：' + scan.why);
      // storage 通道行内不得出现 Cookie 明文（Cookie 明文（Set-Cookie 头）归票 11 统一阻断，不在本票范围）
      const storageText = JSON.stringify([...snapRows, ...cookieRows]);
      const cookieScan = plaintextVerdict(storageText, COOKIE_SECRETS, 'storage 通道行');
      assert.ok(cookieScan.ok, cookieScan.why);
      console.log('  Cookie 值形态：' + cookieScan.why);
      // 反向 fixture（本票的核心反证）：把 password 明文塞进一条 storage.snapshot 行 → 扫描必须判失败
      const leakyLine =
        JSON.stringify({ v: 1, seq: 90001, kind: 'storage.snapshot', ts: Date.now(), recv: Date.now(), page: { url: 'x' }, entries: [{ area: 'local', key: 'password', valueType: 'string', valueLen: 22, value: 'DEMO_STORAGE_PWD_2026' }] }) + '\n';
      expectFail('password 原值明文落盘（KR10 缺口形态）', plaintextVerdict(raw + leakyLine, STORAGE_SECRETS, 'raw/timeline.ndjson'));
      // 反向 fixture：password 键未被识别为秘密键 → KR10 判据必须判失败
      const notSecret = { ...row, entries: [{ area: 'local', key: 'password', valueType: 'string', valueLen: 22 }] } as unknown as Row;
      expectFail('password 键未被识别为秘密键', kr10PasswordVerdict(notSecret));
      // 反向 fixture：password 键落明文占位错误 → 必须判失败
      const wrongForm = { ...row, entries: [{ area: 'local', key: 'password', valueType: 'string', valueLen: 22, secret: true, valueForm: 'sha256:deadbeef' }] } as unknown as Row;
      expectFail('password 键未落 <password> 占位符', kr10PasswordVerdict(wrongForm));
    });

    await t.test('⑦ storage.cookies 经 CDP Network.getCookies：8 字段 + HttpOnly 被采到', () => {
      assert.ok(cookieRows.length >= 1, '应至少有一行 storage.cookies');
      const row = cookieRows[0];
      const shape = cookieShapeVerdict(row);
      assert.ok(shape.ok, shape.why);
      const ho = httpOnlyVerdict(row);
      assert.ok(ho.ok, ho.why);
      assert.equal(String(row.channel), 'cdp:Network.getCookies', 'channel 应标注 CDP 来源');
      console.log('  Cookie 形态：' + shape.why);
      console.log('  HttpOnly：' + ho.why);
      console.log('  storage.cookies 样例：' + JSON.stringify(row).slice(0, 800));
      const sid = ((row.cookies ?? []) as Array<Record<string, unknown>>).find((c) => c.name === 'sid');
      assert.ok(sid, '应采到 HttpOnly 的 sid Cookie');
      assert.equal(sid!.httpOnly, true, 'sid 应标 httpOnly=true');
      // 反向 fixture：value 落明文 → 形态判据必须判失败
      const bad = {
        ...row,
        cookies: [{ ...((row.cookies as Array<Record<string, unknown>>)[0]), value: 'DEMO_SESSION_SID_abc123' }],
      } as unknown as Row;
      expectFail('Cookie value 落明文', cookieShapeVerdict(bad));
      // 反向 fixture：httpOnly 全 false → HttpOnly 判据必须判失败
      const noHo = { ...row, cookies: ((row.cookies ?? []) as Array<Record<string, unknown>>).map((c) => ({ ...c, httpOnly: false })) } as unknown as Row;
      expectFail('HttpOnly 全 false', httpOnlyVerdict(noHo));
    });

    await t.test('⑧ 双来源合并去重：同一 Cookie 只有一行（实测 sources 含 cdp+network）', () => {
      const row = cookieRows[0];
      const v = cookieDedupVerdict(row, true);
      assert.ok(v.ok, v.why);
      console.log('  去重实证：' + v.why);
      const list = (row.cookies ?? []) as Array<Record<string, unknown>>;
      const merged = list.filter((c) => Array.isArray(c.sources) && (c.sources as string[]).length > 1);
      console.log('  双来源条目：' + JSON.stringify(merged.map((c) => ({ name: c.name, sources: c.sources }))));
      const dedup = row.dedup as Record<string, unknown>;
      assert.ok(Number(dedup.mergedFromBothSources) >= 1, 'dedup.mergedFromBothSources 应 ≥1：' + JSON.stringify(dedup));
      assert.equal(Number(dedup.uniqueRows), list.length, 'uniqueRows 应等于行内条目数');
      // 反向 fixture：复制一条 Cookie（同身份两行）→ 判据必须判失败
      const dup = { ...row, cookies: [...list, { ...list[0] }] } as unknown as Row;
      expectFail('同一 Cookie 出现两行（未合并）', cookieDedupVerdict(dup, true));
      // 反向 fixture：sources 全是 cdp（双来源未合并）→ 判据必须判失败
      const cdpOnly = { ...row, cookies: list.map((c) => ({ ...c, sources: ['cdp'] })) } as unknown as Row;
      expectFail('双来源未合并（sources 全 cdp）', cookieDedupVerdict(cdpOnly, true));
    });

    await t.test('② 单通道复核（本 run 未注入配额）：点击触发的业务日志恰好 1 条', () => {
      const v = singleChannelVerdict(rows, 'DEMO_CONSOLE_ONCE');
      assert.ok(v.ok, v.why);
      console.log('  单通道复核：' + v.why);
      // 反向 fixture：同一标记出现两次 → 必须判失败
      const cs = consoleRows(rows);
      const dup = [...rows, { ...(cs.find((r) => String(r.text).includes('DEMO_CONSOLE_ONCE')) ?? cs[0]), seq: 90002 } as Row];
      expectFail('业务日志出现第 2 条（模拟通道双开）', singleChannelVerdict(dup, 'DEMO_CONSOLE_ONCE'));
    });

    await t.test('⑨ 采集器自身 console 噪声可辨识，不污染业务判断', () => {
      const v = collectorNoiseVerdict(rows);
      assert.ok(v.ok, v.why);
      console.log('  工具噪声辨识：' + v.why);
      const sample = consoleRows(rows).find((r) => r.origin === 'collector')!;
      console.log('  collector 噪声样例：' + JSON.stringify({ seq: sample.seq, level: sample.level, origin: sample.origin, reason: sample.originReason, text: String(sample.text).slice(0, 80) }));
      const st = (((manifest.capture ?? {}) as Record<string, unknown>).console ?? {}) as Record<string, unknown>;
      assert.ok(Number(st.collectorNoise) >= 1, 'manifest.capture.console.collectorNoise 应 ≥1');
      // 冻结值守护（本 run 未注入）：配额落在 1–2MB 带内、单条 4KB、深度 3
      const frozen = consoleFrozenQuotaVerdict(manifest);
      assert.ok(frozen.ok, frozen.why);
      console.log('  冻结值守护：' + frozen.why);
      // 反向 fixture：把 collector 标记抹掉 → 判据必须判失败
      const stripped = rows.map((r) => (r.kind === 'console.entry' ? { ...r, origin: 'page', text: String(r.text).replace('[ac-float]', '') } : r));
      expectFail('工具噪声标记被抹掉', collectorNoiseVerdict(stripped));
      // 反向 fixture：配额读数改成越界值 → 冻结值守护必须判失败
      expectFail(
        '默认配额改成 4MB（越出 1–2MB 冻结带宽）',
        consoleFrozenQuotaVerdict({ ...manifest, capture: { ...(manifest.capture as Record<string, unknown>), console: { ...st, quotaBytes: 4 * 1024 * 1024 } } }),
      );
    });

    await t.test('不变量回退防护 + manifest 通道/统计', () => {
      assert.equal(rows[0].kind, 'meta.session', '首行必须仍是 meta.session');
      assert.equal(rows[rows.length - 1].kind, 'meta.seal', '末行必须仍是 meta.seal');
      for (let i = 1; i < rows.length; i++) assert.ok(rows[i].seq > rows[i - 1].seq, 'seq 必须全局单调');
      const kinds = new Set(rows.map((r) => r.kind));
      for (const k of ['action.nav', 'net.request', 'net.response', 'snap.mark', 'storage.snapshot', 'storage.cookies']) {
        assert.ok(kinds.has(k), 'kind 不应缺失：' + k);
      }
      const capture = (manifest.capture ?? {}) as Record<string, unknown>;
      const channels = capture.channels as Record<string, unknown>;
      assert.equal(channels.storage, true, 'manifest.capture.channels.storage 应为 true');
      const st = capture.storage as Record<string, unknown>;
      assert.ok(Number(st.snapshots) >= 1, 'storage 统计应有快照行数');
      assert.ok(Number(st.entries) >= 8, 'storage 统计应有逐键条目');
      assert.ok(Number(st.secretEntries) >= 4, 'storage 统计应有秘密键条目');
      assert.ok(Number(st.httpOnlyCookies) >= 1, 'storage 统计应有 HttpOnly Cookie');
      assert.ok(Number(st.mergedFromBothSources) >= 1, 'storage 统计应有双来源合并数');
      console.log('  manifest.capture.storage：' + JSON.stringify(st));
      const raw = fs.readFileSync(timelineFile(runDir), 'utf8');
      assert.equal(/[A-Za-z]:\\/.test(raw), false, '时间线不得出现宿主绝对路径');
      assert.equal(raw.includes(os.tmpdir()), false, '时间线不得出现宿主临时目录');
      const mraw = fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8');
      assert.equal(mraw.includes(os.tmpdir()), false, 'manifest 不得出现宿主临时目录');
    });
  } finally {
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    if (!process.env.AC_CS_KEEP) {
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    } else {
      console.log('[票09 storage] run 目录保留在：' + runDir);
    }
  }
});

// ==================================================================== ③ 纯函数补充单测

test('票09 纯函数补充：秘密键形态 / 双来源合并 / Set-Cookie 解析 / 序列化与截断', () => {
  // 秘密键形态（含 KR10 的 password 类）
  assert.deepEqual(storageValueForm('access_token', 'ABC'), { secret: true, valueForm: 'sha256:' + sha8('ABC') });
  assert.deepEqual(storageValueForm('password', 'pw'), { secret: true, valueForm: '<password>' });
  assert.deepEqual(storageValueForm('tenant', 'A'), { secret: false });
  assert.deepEqual(storageValueForm('design', 'A'), { secret: false }, 'design 不应因含 sig 被误判为秘密键');
  assert.deepEqual(storageValueForm('refresh_token', 'A').secret, true);
  assert.deepEqual(storageValueForm('session_id', 'A').secret, true);

  // 非秘密键不落值
  const sup = suppressStorageEntries([
    { area: 'local', key: 'tenant', valueType: 'string', valueLen: 3, value: 'ABC' },
    { area: 'local', key: 'password', valueType: 'string', valueLen: 2, value: 'pw' },
  ]);
  assert.deepEqual(Object.keys(sup[0]).sort(), ['area', 'key', 'valueLen', 'valueType']);
  assert.equal(sup[1].valueForm, '<password>');
  assert.equal('value' in sup[1], false, 'suppress 输出不得带 value');

  // Set-Cookie 解析（多条以换行分隔；缺 domain 回落请求 host）
  const obs = parseSetCookie('sid=X; Path=/; HttpOnly\ntheme=Y; Path=/; Domain=.example.com', 'http://h.test/p');
  assert.equal(obs.length, 2);
  assert.equal(obs[0].name, 'sid');
  assert.equal(obs[0].path, '/');
  assert.equal(obs[0].domain, 'h.test', '缺 domain 应回落请求 host');
  assert.equal(obs[1].domain, 'example.com', 'domain 应去前导点');
  assert.equal(cookieObservationKey('sid', '.H.test', '/'), cookieObservationKey('sid', 'h.test', '/'));

  // 双来源合并：同身份只一行且 sources 合并
  const merged = mergeCookieSources(
    [{ name: 'sid', value: 'X', domain: 'h.test', path: '/', httpOnly: true, secure: false, sameSite: 'Lax', expires: 1 }],
    [{ name: 'sid', value: 'X', domain: 'h.test', path: '/' }, { name: 'only-net', value: 'Z', domain: 'h.test', path: '/' }],
  );
  assert.equal(merged.entries.length, 2, '同身份应合并为一行 + 网络独有一行');
  assert.deepEqual(merged.entries[0].sources, ['cdp', 'network']);
  assert.equal(merged.entries[1].httpOnly, null, '网络独有条目未知属性应记 null（不冒充）');
  assert.equal(merged.merged, 1);
  assert.equal(merged.networkOnly, 1);

  // 序列化深度 / 单条截断 / level 映射 / 噪声辨识
  const lim: ConsoleLimits = { ...DEFAULT_CONSOLE_LIMITS };
  const preview = serializePreview({ a: { b: { c: { d: 1 } } } }, lim);
  assert.ok(maxContainerDepth(preview) <= lim.depth, '序列化容器深度应 ≤ ' + lim.depth + '（实测 ' + maxContainerDepth(preview) + '）');
  assert.ok(JSON.stringify(preview).includes('…'), '深层应出现截断标记：' + JSON.stringify(preview));
  const big = fitEntry({ kind: 'console.entry', text: 'Y'.repeat(9000), argsPreview: [] }, 4096);
  assert.equal(big.truncated, true);
  assert.ok(Buffer.byteLength(JSON.stringify(big.row)) <= 4096 - 128, 'fitEntry 后内容应 ≤ 上限-信封预留');
  assert.equal(mapConsoleLevel('warning'), 'warn');
  assert.equal(mapConsoleLevel('error'), 'error');
  assert.equal(mapConsoleLevel('weird-type'), 'undefined');
  assert.deepEqual(classifyConsoleOrigin('[ac-float] 悬浮控件已就绪', 'http://x/', []), { origin: 'collector', reason: 'text-prefix:[ac-float]' });
  assert.deepEqual(classifyConsoleOrigin('业务日志', 'http://x/', []), { origin: 'page', reason: 'page' });
  assert.equal(truncateUtf8('abcdef', 6), 'abcdef', '恰好等于上限时原样返回（不截断、不加省略号）');
  assert.equal(truncateUtf8('abcdefghi', 6), 'abc…', '超出上限则截断到(上限-3)字节并补省略号，结果恰为上限字节');
  assert.equal(Buffer.byteLength(truncateUtf8('abcdef', 3), 'utf8') <= 3, true, 'UTF-8 截断不得越界');
  assert.equal(Buffer.byteLength(truncateUtf8('中文字符串', 8), 'utf8') <= 8, true, 'UTF-8 截断不得越界');
  assert.equal(cookieIdentity('a', '.B.test', 'x'), cookieIdentity('a', 'b.test', '/'));

  console.log('  纯函数补充单测全部通过（秘密键形态 / 合并去重 / Set-Cookie / 序列化截断）');
});

// ==================================================================== ①c Console 值形态抑制纯函数单测（BLOCK-1；与 storage 同款形态）

test('票09 纯函数：console 值形态抑制（JWT/Bearer/AKIA/私钥块/key=value + 不过度拦截 + 幂等）', () => {
  const JWT = SECRET_JWT;
  const fp = (v: string) => sha8(v); // 与 download.fingerprint8 同算法

  // ① 密码类 key=value → <password> 占位符（与 storage 一致）
  assert.equal(suppressConsoleSecrets('password=TOPSECRET_VALUE_12345'), 'password=<password>');
  assert.equal(suppressConsoleSecrets('pwd=abc123'), 'pwd=<password>');
  // ② Bearer 头形态 → sha256:前8（不含原 token）
  const bearerIn = 'Authorization: Bearer ' + JWT;
  const bearerOut = suppressConsoleSecrets(bearerIn);
  assert.ok(bearerOut.includes('sha256:') && !bearerOut.includes(JWT), 'Bearer 应落指纹且不含 JWT：' + bearerOut);
  // ③ 裸 token=JWT → sha256:前8
  const tokenOut = suppressConsoleSecrets('token=' + JWT);
  assert.ok(tokenOut.startsWith('token=sha256:') && !tokenOut.includes(JWT), 'token=JWT 应落指纹：' + tokenOut);
  // ④ AWS Access Key AKIA
  assert.equal(suppressConsoleSecrets('key=AKIAIOSFODNN7EXAMPLE'), 'key=sha256:' + fp('AKIAIOSFODNN7EXAMPLE'));
  // ⑤ 私钥块 → sha256:前8（整块指纹）
  const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----';
  const pemOut = suppressConsoleSecrets(pem);
  assert.ok(pemOut.startsWith('sha256:') && !pemOut.includes('PRIVATE KEY'), '私钥块应落指纹且不含块文本：' + pemOut);

  // 反证不过度拦截：普通业务文本逐字保留（不含任何秘密键名/值形态）
  const biz = 'DEMO_BIZ_LOG 用户下单成功 orderNo=DEMO20260910 amount=125800.00 region=华东';
  assert.equal(suppressConsoleSecrets(biz), biz, '业务文本必须逐字保留，不得被误伤');
  // 形似值不被误拦（连续点分两段非 JWT、长数字 ID）
  assert.equal(suppressConsoleSecrets('v1.2.3 built'), 'v1.2.3 built', '版本号三段点分不应被误判为 JWT');
  assert.equal(suppressConsoleSecrets('id=1002003004005'), 'id=1002003004005', '纯数字 id 不应被误伤');

  // 对象形态秘密键：argsPreview 最小兜底
  assert.deepEqual(suppressPreviewLeaves({ password: 'x', user: 'alice' }), { password: '<password>', user: 'alice' });
  assert.deepEqual(suppressPreviewLeaves([{ token: 'abc', note: 'hi' }]), [{ token: 'sha256:' + fp('abc'), note: 'hi' }]);
  assert.deepEqual(suppressPreviewLeaves('plain'), 'plain');

  // redactSecretValue 形态选择
  assert.equal(redactSecretValue('password', 'x'), '<password>');
  assert.equal(redactSecretValue('token', 'x'), 'sha256:' + fp('x'));

  // 幂等：已是指纹/占位符不二次改写
  const once = suppressConsoleSecrets('password=TOPSECRET_VALUE_12345');
  assert.equal(suppressConsoleSecrets(once), once, '重复抑制必须幂等');

  console.log('  值形态抑制纯函数单测全部通过（密码/Bearer/AKIA/私钥块/key=value + 不过度拦截 + 幂等）');
});

function sha8(v: string): string {
  return require('crypto').createHash('sha256').update(v, 'utf8').digest('hex').slice(0, 8);
}
