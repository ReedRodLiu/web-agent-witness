/**
 * 一次性清理：删除 %TEMP% 下本项目测试泄漏的 `ac-*` 夹具目录。
 *
 * 归属证据（2026-09-26）：
 *   - 前缀分布全部为本项目测试夹具：m16/m17/m13/m15/m12/m4/dynk/crash/boot/run/verify/dl-quota/archive/audit/m16neg/m17m
 *   - 抽样 20 个（等距取样）逐个开箱：16 个含 run-xxx / raw 布局、1 个空、其余亦为本项目产物
 *   - 清单落盘：.scratch/t20-cleanup-ac-list.txt（65009 行）
 *
 * 安全边界：
 *   - 只匹配 `ac-` 前缀目录，且在运行开始时才重新枚举（不用旧清单）
 *   - 不触碰 %TEMP% 下任何其它条目（904 个非 ac-* 目录 / 全部文件）
 *   - 单个失败只记录不中断；不递归跟随符号链接（rmSync 默认不跟随 junction 目标）
 *   - 每 2000 个打印一次进度与速率，便于中断与观测
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const T = os.tmpdir();
const LOG = path.join(__dirname, 't20-cleanup-result.json');

const targets = fs
  .readdirSync(T, { withFileTypes: true })
  .filter((e) => e.isDirectory() && /^ac-/.test(e.name))
  .map((e) => e.name);

console.log(`TEMP = ${T}`);
console.log(`待清理 ac-* 目录 = ${targets.length}`);

const t0 = Date.now();
let done = 0;
const failed = [];

for (const name of targets) {
  const p = path.join(T, name);
  try {
    fs.rmSync(p, { recursive: true, force: true });
    done++;
  } catch (e) {
    failed.push({ name, code: e.code || String(e) });
  }
  if (done % 2000 === 0 && done > 0) {
    const sec = (Date.now() - t0) / 1000;
    console.log(`  进度 ${done}/${targets.length}  已用 ${sec.toFixed(0)}s  速率 ${(done / sec).toFixed(1)} dir/s`);
  }
}

const sec = (Date.now() - t0) / 1000;
const remain = fs
  .readdirSync(T, { withFileTypes: true })
  .filter((e) => e.isDirectory() && /^ac-/.test(e.name)).length;

console.log(`\n完成：删除 ${done} / 失败 ${failed.length} / 剩余 ac-* = ${remain}`);
console.log(`耗时 ${sec.toFixed(0)}s，速率 ${(done / sec).toFixed(1)} dir/s`);
if (failed.length) console.log('失败样例：', JSON.stringify(failed.slice(0, 10)));

fs.writeFileSync(
  LOG,
  JSON.stringify({ temp: T, targets: targets.length, deleted: done, failed: failed.slice(0, 200), remain, seconds: Number(sec.toFixed(1)) }, null, 2),
  'utf8',
);
console.log(`结果落盘 = ${LOG}`);
