/* 轮6 (20f4e66) vs HEAD (69d1813) 对照：digest 字段名排除的引入是否造成回退。 */
'use strict';
const path = require('path');
const { execFileSync } = require('child_process');
const SBS = { R6: 'D:/development/dynkey-review8-r6', HEAD: 'D:/development/dynkey-review8' };
function run(tag) {
  return JSON.parse(execFileSync(process.execPath, [path.join(__dirname, '_r6cases.js')], { env: { ...process.env, REV8_SB: SBS[tag] }, encoding: 'utf8' }));
}
const a = run('R6'), b = run('HEAD');
const keys = Object.keys(a);
const pad = Math.max(...keys.map((k) => k.length));
console.log('case'.padEnd(pad), '| R6 20f4e66'.padEnd(30), '| HEAD 69d1813');
let regressions = 0;
for (const k of keys) {
  const f = (r) => `${r.leak ? 'LEAK' : 'clean'} proxy=${r.proxy ? 'y' : 'n'} log=${r.logN}`;
  const tag = a[k].leak !== b[k].leak ? '  <<< DIFF' : '';
  if (a[k].leak !== b[k].leak) regressions++;
  console.log(k.padEnd(pad), '|', f(a[k]).padEnd(28), '|', f(b[k]), tag);
  if (tag) console.log('    R6  out=', a[k].out, '\n    HEAD out=', b[k].out);
}
console.log('\nDIFF count =', regressions);
