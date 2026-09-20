// verify:archive 全量扫描 —— 判定哪些 run 目录是「合法 PASS」。
// 背景：out/ 下 173 个 run 多为历史 schema / 崩溃构造档，本就应 FAIL；
//       门禁有效值 = 合法完整 B 类档的 PASS 数（README 记为 PASS 6/6）。
// 用法: node .scratch/scan-verify-archive.cjs
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const outRoot = path.resolve('out');
const entries = fs
  .readdirSync(outRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => path.join(outRoot, d.name));

let pass = 0;
let fail = 0;
const passList = [];
const failList = [];

for (const dir of entries) {
  let ok = false;
  try {
    execFileSync(process.execPath, ['dist/src/verify/verify-archive.js', dir], {
      stdio: 'pipe',
      timeout: 60000,
      env: { ...process.env, PATH: process.env.PATH },
    });
    ok = true;
  } catch {
    ok = false;
  }
  if (ok) {
    pass++;
    passList.push(path.relative(outRoot, dir).replace(/\\/g, '/'));
  } else {
    fail++;
    failList.push(path.relative(outRoot, dir).replace(/\\/g, '/'));
  }
}

console.log(`PASS=${pass} FAIL=${fail} TOTAL=${entries.length}`);
console.log('--- PASS 清单 ---');
for (const p of passList.sort()) console.log('  ' + p);
console.log('--- FAIL 前 20 ---');
for (const f of failList.sort().slice(0, 20)) console.log('  ' + f);
