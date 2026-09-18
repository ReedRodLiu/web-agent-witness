/**
 * probe-y6.js — 判定 y6 变异（声明式深递归 pointer 用原键）的语义后果 + 现有套件是否覆盖。
 */
const fs = require('fs');
const L = require('./lib.js');
const RED = 'D:/development/dynkey-review3/dist/src/organize/redaction.js';
const S1 = 'Zq7xK2mVpR4t', S2 = 'Hm3pLd9wXc2Q';

function probe(label) {
  const { eng, R } = L.newEngine(L.HEAD);
  const doc = { sessionMap: { [S1]: { nested: { [S2]: { sid: 1 } } } } };
  eng.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const log = eng.log();
  const leak = JSON.stringify(log).includes(S1) || JSON.stringify(log).includes(S2);
  console.log('--- ' + label + ' ---');
  console.log('  输出 = ' + JSON.stringify(doc));
  log.forEach((e) => console.log('   where=' + e.where + ' valueFp=' + e.valueFp + ' (含原键=' + (e.where.includes(S1) || e.where.includes(S2)) + ')'));
  console.log('  台账含原键 = ' + leak);
  return leak;
}

probe('HEAD（未变异）');
const orig = fs.readFileSync(RED, 'utf8');
const anchor = "renameDynamicKeysDeep(v, medium, childScope, file, pointer + '/' + k.replace";
const next = orig.replace(anchor, "renameDynamicKeysDeep(v, medium, childScope, file, pointer + '/' + origKey.replace");
if (next === orig) { console.log('anchor not found'); process.exit(3); }
fs.writeFileSync(RED, next);
try { probe('y6 变异：pointer 用原键'); } finally {
  fs.writeFileSync(RED, orig);
  console.log('复原 = ' + (fs.readFileSync(RED, 'utf8') === orig));
}
