/* 旧构建(39c9332) vs HEAD 对照：定位 69d1813 引入的行为变化（回归候选）。 */
'use strict';
const path = require('path');
const { execFileSync } = require('child_process');

const SBS = { OLD: 'D:/development/dynkey-review8-old', HEAD: 'D:/development/dynkey-review8' };
const SCRIPT = path.join(__dirname, '_one-case.js');
function run(tag) {
  const out = execFileSync(process.execPath, [SCRIPT], { env: { ...process.env, REV8_SB: SBS[tag] }, encoding: 'utf8' });
  return JSON.parse(out);
}
const a = run('OLD');
const b = run('HEAD');
const keys = Object.keys(a);
const pad = Math.max(...keys.map((k) => k.length));
console.log('case'.padEnd(pad), '| OLD'.padEnd(28), '| HEAD');
for (const k of keys) {
  const f = (r) => `${r.leak ? 'LEAK' : 'clean'} proxy=${r.proxy ? 'y' : 'n'} log=${r.logN}`;
  console.log(k.padEnd(pad), '|', f(a[k]).padEnd(26), '|', f(b[k]));
  if (a[k].leak !== b[k].leak) console.log('   >> DIFF  OLD out=', JSON.stringify(a[k].out), '\n   >>       HEAD out=', JSON.stringify(b[k].out));
}
