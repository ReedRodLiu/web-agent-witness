/* 三构建矩阵：39c9332（票15原）/ 20f4e66（轮6）/ 69d1813（HEAD 轮7）。 */
'use strict';
const path = require('path');
const { execFileSync } = require('child_process');
const SBS = {
  '39c9332 原': 'D:/development/dynkey-review8-old',
  '20f4e66 轮6': 'D:/development/dynkey-review8-r6',
  '69d1813 轮7/HEAD': 'D:/development/dynkey-review8',
};
const res = {};
for (const [tag, sb] of Object.entries(SBS)) {
  res[tag] = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, '_matrix.js')], { env: { ...process.env, REV8_SB: sb }, encoding: 'utf8' }));
}
const tags = Object.keys(SBS);
const keys = Object.keys(res[tags[0]]);
const pad = Math.max(...keys.map((k) => k.length));
console.log('case'.padEnd(pad), '|', tags.map((t) => t.padEnd(18)).join('|'));
for (const k of keys) {
  const cells = tags.map((t) => {
    const r = res[t][k];
    return ((r.leak ? 'LEAK' : 'clean') + ' p' + (r.proxy ? 'y' : 'n') + ' l' + r.logN + (r.threw ? ' T' : '')).padEnd(18);
  });
  console.log(k.padEnd(pad), '|', cells.join('|'));
}
