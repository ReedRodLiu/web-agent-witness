/**
 * tests/crash-drill-harness.test.ts — crash-drill Part C harness 隔离性的回归锁
 *
 * 存在理由（实测，2026-10-06 RC closure）：
 *   `scripts/crash-drill.js` 的 Part C 曾硬编码 `runDir = ROOT/boot-race`。
 *   `src/capture/capture-child.ts` 的 profile 目录按 `path.basename(runDir)` 派生
 *   ⇒ 固定 run 名导致每轮复用同一个 `profile/boot-race`，而 capture-child 启动第一步就是
 *   `fs.rmSync(profileDir, {recursive:true, force:true})`
 *   ⇒ 每轮都要递归删除一整个 Chromium profile，在 WorkBuddy 注入的 `node-brokered-fs-shim`
 *   下触发 `SAFE_DELETE_BULK_CONFIRM_REQUIRED` ⇒ 子进程在采集代码一行未跑之前退出
 *   （`rows:0, exitCode:1`）⇒ 被读成「产品启动期挂起」。
 *   **这是 harness 缺陷。** 历史「`STARTUP/PRE-SESSION HANG`」定性据此被推翻。
 *
 * 本文件锁的是**被测条件的隔离性**（不是产品行为）：
 *   ① 唯一 run 名：连续多次调用互不相同（同毫秒亦然）；
 *   ② 不存在任何固定 run 名（`boot-race` / `real-kill` / `synthetic-torn` 均已废弃）；
 *   ③ `profileDirFor` 与 `capture-child.ts` 的派生式**逐字一致**（防两处分叉）；
 *   ④ `crash-drill.js` 源码中不再出现硬编码的固定 run 名（静态锁，含 Part A/B）；
 *   ⑤ 非真空性：把命名退化回固定名的复制品**必须**被同一判据抓住。
 *
 * ⚠️ 反向用例（⑤）是关键：若 ① ② ④ 的判据写成恒真（例如「路径以 boot-race 开头」就算过），
 * 只有 ⑤ 会红。删掉 ⑤，整组回归锁退化为恒真断言。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

/** 仓库根（编译产物在 dist/tests/，上溯两级）。 */
const REPO_ROOT = path.resolve(__dirname, '..', '..');

interface PathsModule {
  ROOT: string;
  LEGACY_FIXED_RUN_NAMES: string[];
  utcCompact(now: Date): string;
  uniqueRunName(kind: string, opts?: { now?: Date; rand?: () => string }): string;
  partARunDir(opts?: { now?: Date; rand?: () => string }): string;
  partBRunDir(opts?: { now?: Date; rand?: () => string }): string;
  partCRunDir(opts?: { now?: Date; rand?: () => string }): string;
  profileDirFor(repoRoot: string, runDir: string): string;
  legacyFixedRunDir(kind: string): string;
  readDirEntryCount(dir: string): number;
  bestEffortRemove(dir: string): { dir: string; removed: boolean; failed: boolean };
}

// scripts/ 是纯JS 脚手架（不进 tsc），故用 require 而非 import。
// eslint-disable-next-line @typescript-eslint/no-var-requires
const paths = require(path.join(REPO_ROOT, 'scripts', 'crash-drill-paths.js')) as PathsModule;

/** 修复前的固定 run 名（本仓库已全部废弃，此处仅作为判据的对照常量）。 */
const LEGACY_FIXED_NAMES = paths.LEGACY_FIXED_RUN_NAMES;

/**
 * 剥掉 JS 注释，只留可执行代码。
 *
 * 为什么必须剥：缺陷说明、修复注释里**理应**出现 `'boot-race'` 这类字面量
 * （否则无法解释「为什么这是缺陷」）。静态锁若扫全文就会把这些说明文字误判为「仍硬编码」，
 * 逼着实现者把注释改写得含混 —— 那是**用判据压制诚实记录**，必须避免。
 * 剥注释后仍命中的才是真实代码里的硬编码。
 */
function stripJsComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
}

/** crash-drill.js **可执行代码**中用于拼 run 目录的固定名字面量（剥注释后匹配）。 */
const LEGACY_LITERAL_RE = new RegExp("'" + LEGACY_FIXED_NAMES.join('|') + "'");

test('①唯一 run 名：连续 50 次调用互不相同（同毫秒内亦然）', () => {
  // 固定 now ⇒ 唯一性只能来自随机后缀；若实现退化为「只用时间戳」，此用例会红。
  const now = new Date('2026-10-06T08:15:30.123Z');
  const seen = new Set<string>();
  for (let i = 0; i < 50; i++) seen.add(paths.uniqueRunName('boot-race', { now }));
  assert.equal(seen.size, 50, `50 次调用必须给出 50 个不同 run 名（实测 ${seen.size} 个）`);
});

test('②三段各自用唯一目录，且不再是任何固定名', () => {
  const now = new Date('2026-10-06T08:15:30.123Z');
  const dirs = [paths.partARunDir({ now }), paths.partBRunDir({ now }), paths.partCRunDir({ now })];
  assert.equal(new Set(dirs).size, 3, 'A/B/C 三段不得共用同一目录');
  for (const d of dirs) {
    const base = path.basename(d);
    assert.equal(
      LEGACY_FIXED_NAMES.includes(base),
      false,
      `run 目录名不得是历史固定名（实测 ${base}）`,
    );
    assert.match(
      base,
      /-[0-9]{8}T[0-9]{6}-[0-9a-z]{4,8}$/,
      `run 名须为 <kind>-<UTC紧凑>-<随机后缀>（实测 ${base}）`,
    );
  }
});

test('③profileDirFor 与 capture-child.ts 的派生式逐字一致（防两处分叉）', () => {
  const src = fs.readFileSync(
    path.join(REPO_ROOT, 'src', 'capture', 'capture-child.ts'),
    'utf8',
  );
  // 产品侧派生式（非 edge-shared 分支）：path.join(repoRoot(), 'profile', path.basename(runDir))
  assert.match(
    src,
    /path\.join\(repoRoot\(\),\s*'profile',\s*path\.basename\(runDir\)\)/,
    'capture-child.ts 的 profile 派生式已变形 —— 必须同步更新 crash-drill-paths.js 并重审本测试',
  );
  // drill 侧派生式：path.join(repoRoot, 'profile', path.basename(runDir))
  assert.match(
    fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'crash-drill-paths.js'), 'utf8'),
    /path\.join\(repoRoot,\s*'profile',\s*path\.basename\(runDir\)\)/,
    'crash-drill-paths.js 的 profileDirFor 必须与产品侧同形',
  );
  // 行为一致性：同名 runDir 在两侧得到同一 profile 路径。
  const runDir = path.join(paths.ROOT, 'boot-race-20261006T081530-a1b2');
  assert.equal(
    paths.profileDirFor(REPO_ROOT, runDir),
    path.join(REPO_ROOT, 'profile', 'boot-race-20261006T081530-a1b2'),
  );
});

test('④静态锁：crash-drill.js 可执行代码中不再硬编码固定 run 名', () => {
  const raw = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'crash-drill.js'), 'utf8');
  const code = stripJsComments(raw);
  const hit = LEGACY_LITERAL_RE.exec(code);
  assert.equal(
    hit,
    null,
    `crash-drill.js 仍在可执行代码中硬编码固定 run 名 ${hit && hit[0]} —— 必须改用 crash-drill-paths.js 的一次性命名`,
  );
  // 反向确认：新接缝确实被接上了（否则 ④ 可能因「代码被删空」而假绿）。
  assert.match(raw, /require\('\.\/crash-drill-paths\.js'\)/, 'crash-drill.js 必须引入一次性命名接缝');
  assert.match(code, /partCRunDir\(\)/, 'Part C 必须使用一次性 run 目录');
  assert.match(code, /profileEntriesBefore/, 'Part C 必须记录 profile 前置项数（被测条件隔离自检）');
  // stripJsComments 自身不得过宽（否则 ④ 会因「什么都没扫到」而恒真）：
  // 注释里的字面量必须被剥掉，同文件里的真实代码必须被保留。
  const sample = "/** 说明 'boot-race' */\nconst x = require('boot-race');\n// 行注释 'real-kill'\nconst y = 1;\n";
  const stripped = stripJsComments(sample);
  assert.equal(LEGACY_LITERAL_RE.test(stripped), true, '剥注释后仍须保留真实代码里的字面量');
  assert.equal(
    /说明|行注释/.test(stripped),
    false,
    '剥注释必须真的剥掉注释（否则静态锁会误伤缺陷说明文字）',
  );
});

test('⑤非真空性：把命名退化回固定名，同一判据必须变红', () => {
  // 复制一份「缺陷原貌」的实现（这是修复前的真实写法）。
  const legacyRunDir = path.join(paths.ROOT, 'boot-race');
  const names = [legacyRunDir, legacyRunDir, legacyRunDir];

  // 判据 A（对应 ②）：固定名必须被抓住。
  assert.equal(
    LEGACY_FIXED_NAMES.includes(path.basename(legacyRunDir)),
    true,
    '判据未退化：固定名 boot-race 应被 ② 抓住',
  );
  // 判据 B（对应 ①）：三段同名 ⇒ 唯一性断言必须失败。
  assert.notEqual(new Set(names).size, 3, '判据未退化：三段同名应被 ① 抓住');
  // 判据 C（对应 ④）：源码里出现该字面量必须被抓到。
  const fakeSrc = "const runDir = path.join(ROOT, 'boot-race');";
  assert.ok(
    LEGACY_LITERAL_RE.test(fakeSrc),
    '判据未退化：含固定名字面量的源码应被 ④ 抓住',
  );
  // 判据 D（对应 ③）：产品侧派生式若变形，③ 的静态断言必须失败。
  const mutatedSrc = "path.join(repoRoot(), 'profile', runId)";
  assert.equal(
    /path\.join\(repoRoot\(\),\s*'profile',\s*path\.basename\(runDir\)\)/.test(mutatedSrc),
    false,
    '判据未退化：产品侧派生式变形应被 ③ 抓住',
  );
});

test('⑥辅助接缝：readDirEntryCount 如实报 0 / 实数 / -1（不抛）', () => {
  const missing = path.join(paths.ROOT, 'ac-definitely-absent-' + Date.now());
  assert.equal(paths.readDirEntryCount(missing), 0, '不存在的目录必须报 0（Part C 前置隔离自检依赖此值）');

  const tmpRoot = path.join(paths.ROOT, 'ac-harness-probe-' + Date.now());
  fs.mkdirSync(tmpRoot, { recursive: true });
  try {
    assert.equal(paths.readDirEntryCount(tmpRoot), 0, '空目录报 0');
    fs.writeFileSync(path.join(tmpRoot, 'a.txt'), 'x', 'utf8');
    assert.equal(paths.readDirEntryCount(tmpRoot), 1, '含 1 项时报 1');
  } finally {
    paths.bestEffortRemove(tmpRoot);
  }
});

test('⑦bestEffortRemove：成功才removed，幂等，失败不抛', () => {
  const d = path.join(paths.ROOT, 'ac-harness-remove-' + Date.now());
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'x.txt'), 'x', 'utf8');

  const first = paths.bestEffortRemove(d);
  assert.equal(first.removed, true, '正常路径必须报已删除');
  assert.equal(first.failed, false);
  assert.equal(fs.existsSync(d), false, '删除后目录必须不在磁盘上');

  // 幂等：对不存在的路径再删不得抛（force:true 语义）。
  assert.doesNotThrow(() => paths.bestEffortRemove(d), '重复删除不得抛异常');

  // 失败可观测：把目录设为进程 cwd 再删 ⇒ Windows 上必然 EBUSY。
  const held = path.join(paths.ROOT, 'ac-harness-held-' + Date.now());
  fs.mkdirSync(held, { recursive: true });
  const originalCwd = process.cwd();
  process.chdir(held);
  let result: { removed: boolean; failed: boolean };
  try {
    result = paths.bestEffortRemove(held);
  } finally {
    process.chdir(originalCwd);
  }
  assert.equal(result.failed, true, '删不掉的目录必须如实报 failed（不得静默谎报成功）');
  assert.equal(result.removed, false, '失败时不得报已删除');
  paths.bestEffortRemove(held);
});