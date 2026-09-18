/* pinpoint the residual leak in the unified prior-vector raw */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const OPEN = 'Rk11Zq7xT2mVp';
const d = L.readJson(path.join(__dirname, 'r1-prior.txt'));
console.log('HEAD leaking files:', d.headLeak);
const runDir = process.argv[2];
const p = path.join(runDir, 'analysis/evidence/net-ws.ndjson');
const lines = fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim());
lines.forEach((l, i) => {
  if (l.includes(OPEN)) console.log('\nLINE ' + i + ':\n' + l.slice(0, 600));
});
