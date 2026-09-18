// verify-x6b.js — x6 变异的强判定：嵌套重命名时，子层台账 where 前缀是否含**原键**（口诀不得含原键）。
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const RED = 'D:/development/dynkey-review2/dist/src/organize/redaction.js';
const orig = fs.readFileSync(RED, 'utf8');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const before = sha(orig);
const needle = "pointer + '/' + k.replace(/~/g, '~0').replace(/\\//g, '~1'), evidence);";
const repl = "pointer + '/' + origKey.replace(/~/g, '~0').replace(/\\//g, '~1'), evidence);";

const S1 = 'Zq7xK2mVpR4t', S2 = 'Hm3pLd9wXc2Q';
function run(label) {
  const R = require(RED);
  const eng = R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
  const o = { data: { sessionMap: { [S1]: { [S2]: { sid: 1 } } } } };
  eng.redactUserDataKeys(o, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const log = eng.log();
  const logText = JSON.stringify(log);
  console.log(`[${label}] obj = ${JSON.stringify(o).slice(0, 140)}`);
  console.log(`[${label}] log = ${logText.slice(0, 400)}`);
  console.log(`[${label}] LOG_CONTAINS_ORIG_KEY(S1) = ${logText.includes(S1)} ; (S2) = ${logText.includes(S2)}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'x6-'));
  fs.mkdirSync(path.join(tmp, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'evidence/body-digests.ndjson'), JSON.stringify({ rows: [{ digest: { sample: o } }] }) + '\n');
  for (const e of log) console.log(`[${label}]   resolve ${e.where} → ${R.resolveRedactionWhere(tmp, e.where) === undefined ? 'UNRESOLVED' : 'ok'}`);
}
try {
  run('ORIG');
  fs.writeFileSync(RED, orig.replace(needle, repl));
  delete require.cache[RED];
  run('MUTATED-x6');
} finally {
  fs.writeFileSync(RED, orig);
  console.log('restored = ' + (sha(fs.readFileSync(RED, 'utf8')) === before));
}
