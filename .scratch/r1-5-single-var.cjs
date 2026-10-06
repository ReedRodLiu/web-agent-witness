// 严格单变量对照（shell 版，避开 spawnSync EBUSY）
// 把 dist 产物的 roots 从 ['.scratch', tmpdir] 改为 ['out']，跑测试，落盘输出，字节级复原
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist', 'tests', 'policy-completeness.test.js');
const BAK = DIST + '.bak-r1probe';
const OUT = path.join(ROOT, '.scratch', 'r1-5-single-var.tap');

fs.copyFileSync(DIST, BAK);
let code = fs.readFileSync(DIST, 'utf8');
const before = "const roots = ['.scratch', os_1.default.tmpdir()];";
const after = "const roots = ['out'];";
if (!code.includes(before)) {
  console.error('[probe] 未找到 roots 行');
  process.exit(2);
}
fs.writeFileSync(DIST, code.replace(before, after));
console.log('[probe] roots 已改为 ["out"]，请在另一命令运行 node --test');
console.log('[probe] 产物备份: ' + BAK);
console.log('[probe] TAP 输出将写入: ' + OUT);
console.log('[probe] 复原本命令: node .scratch/r1-5-single-var.cjs restore');
