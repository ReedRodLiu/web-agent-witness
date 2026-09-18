/**
 * T16 RESUMPTION — determinism re-check (fix: compare analysis tree BEFORE vs AFTER a fresh organize run).
 * Reuses the probe run dir already produced by probe-e2e.js.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const SANDBOX = 'D:/development/rev16-resume';
const { runOrganize } = require(SANDBOX + '/dist/src/organize/organize-cli.js');

const runDir = process.argv[2];
if (!runDir) { console.error('usage: node probe-determinism.js <runDir>'); process.exit(2); }
const analysisDir = path.join(runDir, 'analysis');
const rawDir = path.join(runDir, 'raw');

function sha(b) { return crypto.createHash('sha256').update(b).digest('hex'); }
function tree(dir) {
  const out = {};
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(p, r);
      else out[r] = sha(fs.readFileSync(p));
    }
  };
  walk(dir, '');
  return out;
}

const a1 = tree(analysisDir);
const r1 = tree(rawDir);
runOrganize(runDir);
console.log('ORGANIZE_3_DONE');
const a2 = tree(analysisDir);
const r2 = tree(rawDir);

const names = new Set([...Object.keys(a1), ...Object.keys(a2)]);
const diff = [...names].filter((n) => a1[n] !== a2[n]);
console.log('ANALYSIS_FILES=' + names.size);
console.log('ANALYSIS_BYTE_DIFF=' + JSON.stringify(diff));
console.log('RAW_BEFORE_AFTER_EQUAL=' + (JSON.stringify(r1) === JSON.stringify(r2)) + ' rawFiles=' + Object.keys(r1).length);
const ok = diff.length === 0 && JSON.stringify(r1) === JSON.stringify(r2);
console.log('DETERMINISM_RECHECK=' + (ok ? 'PASS' : 'FAIL'));
process.exit(ok ? 0 : 1);
