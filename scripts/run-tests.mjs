#!/usr/bin/env node
/**
 * run-tests.mjs — T17 §3 **确定性测试编排**（取代「已知随机失败」）
 *
 * 背景：全量并行跑（默认并发 = CPU 核数 16）时 `float-ui.test.js` 会随机出现在
 * `node:internal/test_runner/runner` 内部反序列化失败：
 *     Unable to deserialize cloned data due to invalid or unsupported version.
 * 证据（已登记）：该文件单独跑 5/5 PASS；stack 全在 runner 的父进程侧；
 * 文件内无任何脱敏依赖（grep redaction = 0）；失败计数在 401–405 间随机漂移。
 * ⇒ 判为 **runner 层并发过载**，非产品缺陷。故**不改产品代码、不放宽断言、不 skip、
 *   不重试至绿、不吞错强制 exit 0**，而是改**测试执行拓扑**。
 *
 * 编排（两条独立车道，gate 要求两者同时 PASS）：
 *   ① unit 车道：除 headful 文件外的全部测试文件（不含 float-ui），`--test-concurrency=8`。
 *      文件数由 readdirSync 动态枚举（不写死，避免新增测试后汇总行与实际不符）。
 *      8 = 实测稳定值（默认 16 会过载；12 个文件会拉起真实 Chromium）。
 *   ② headful 车道：`float-ui.test.js` 单独跑，`--test-concurrency=1`。
 *      与任何其它 headful 任务**不并发**，从拓扑上消除 IPC 过载。
 *
 * 实现说明（为何用脚本而非 npm script 里的 glob）：
 *   实测 `node --test "a/*.js" "!a/b.js"` 的**否定 glob 不被 node 忽略**——
 *   它被当作字面量模式接受但**不生效**（float-ui 仍被执行）。
 *   故此处用 `readdirSync` 显式枚举文件，排除逻辑**在代码里可断言**，不依赖 glob 语义。
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const TESTS_DIR = path.join('dist', 'tests');
const HEADFUL_FILE = 'float-ui.test.js';
const UNIT_CONCURRENCY = '8';
const HEADFUL_CONCURRENCY = '1';

if (!existsSync(TESTS_DIR)) {
  console.error(`[测试编排] 未找到 ${TESTS_DIR} —— 请先 npm run build`);
  process.exit(1);
}

const all = readdirSync(TESTS_DIR).filter((f) => f.endsWith('.test.js')).sort();
const headful = all.filter((f) => f === HEADFUL_FILE);
const unit = all.filter((f) => f !== HEADFUL_FILE);

// === 防「假绿」闸门（P1 · 票 18 登记 → 票 19 修复）===
// 背景：tsc 不会删除「已删源的旧编译产物」，若测试源被删但 dist/tests/*.test.js 不清，
// 过期产物仍会被 readdirSync 枚举执行 → 报绿实为跑旧代码（假绿）。
// 修复：每个 dist 测试必须存在对应源 tests/<name>.test.ts；孤儿 = 过期产物 → 直接 FAIL 闸门，
// 强制开发者 `npm run build`（或清理 dist）后再测，绝不吞掉过期产物蒙混过关。
const SRC_TESTS_DIR = 'tests';
const stale = all.filter((f) => !existsSync(path.join(SRC_TESTS_DIR, f.replace(/\.test\.js$/, '.test.ts'))));
if (stale.length > 0) {
  console.error('[测试编排] 发现过期编译产物（测试源已删除但 dist 残留，假绿风险）：');
  for (const f of stale) console.error('  - ' + path.join(TESTS_DIR, f) + '  （无对应 ' + path.join(SRC_TESTS_DIR, f.replace(/\.test\.js$/, '.test.ts')) + '）');
  console.error('请先执行 `npm run build` 重新编译（tsc 不删除已删源的旧输出；必要时 rm -rf dist 后重建）。');
  process.exit(1);
}

if (headful.length !== 1) {
  console.error(`[测试编排] headful 车道须恰好 1 个文件，实测 ${headful.length}：${headful.join(', ')}`);
  process.exit(1);
}
if (unit.length === 0) {
  console.error('[测试编排] unit 车道为空 —— 编排失效（否则「两条车道都 PASS」是真空的）');
  process.exit(1);
}

/** 断言两车道互不重叠（防止编排退化后静默重复/漏跑）。 */
const overlap = unit.filter((f) => headful.includes(f));
if (overlap.length > 0) {
  console.error(`[测试编排] 两车道重叠：${overlap.join(', ')}`);
  process.exit(1);
}

function runLane(name, files, concurrency) {
  const args = ['--test', `--test-concurrency=${concurrency}`, ...files.map((f) => path.join(TESTS_DIR, f))];
  console.log(`\n=== [${name}] ${files.length} 个文件，concurrency=${concurrency} ===`);
  const r = spawnSync(process.execPath, args, { stdio: 'inherit' });
  return r.status === 0;
}

const unitOk = runLane('unit 车道', unit, UNIT_CONCURRENCY);
const headfulOk = runLane('headful 串行车道', headful, HEADFUL_CONCURRENCY);

console.log('\n========== T17 测试门禁 ==========');
console.log(`unit 车道（${unit.length} 文件 / concurrency=${UNIT_CONCURRENCY}）: ${unitOk ? 'PASS' : 'FAIL'}`);
console.log(`headful 串行车道（float-ui / concurrency=${HEADFUL_CONCURRENCY}）: ${headfulOk ? 'PASS' : 'FAIL'}`);
console.log(`总计: ${unitOk && headfulOk ? 'PASS' : 'FAIL'}`);
console.log('==================================');

process.exit(unitOk && headfulOk ? 0 : 1);
