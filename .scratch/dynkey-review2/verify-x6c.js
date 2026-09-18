// verify-x6c.js — x6 变异复核（正确的 require 缓存失效：按 resolved filename 匹配）
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const RED = 'D:/development/dynkey-review2/dist/src/organize/redaction.js';
const resolved = require.resolve(RED);
const orig = fs.readFileSync(RED, 'utf8');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const before = sha(orig);
console.log('module resolved = ' + resolved);

const needle = "pointer + '/' + k.replace(/~/g, '~0').replace(/\\//g, '~1'), evidence);";
const repl = "pointer + '/' + origKey.replace(/~/g, '~0').replace(/\\//g, '~1'), evidence);";
console.log('occurrences = ' + orig.split(needle).length - 1);

const S1 = 'Zq7xK2mVpR4t', S2 = 'Hm3pLd9wXc2Q';
function run(label) {
  delete require.cache[resolved];
  const R = require(resolved);
  const eng = R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
  const o = { data: { sessionMap: { [S1]: { [S2]: { sid: 1 } } } } };
  eng.redactUserDataKeys(o, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const log = eng.log();
  const logText = JSON.stringify(log);
  console.log(`[${label}] obj = ${JSON.stringify(o).slice(0, 130)}`);
  console.log(`[${label}] LOG_CONTAINS_ORIG_KEY(S1=${S1}) = ${logText.includes(S1)} ; (S2=${S2}) = ${logText.includes(S2)}`);
  console.log(`[${label}] where[1] = ${log[1] ? log[1].where : '(none)'}`);
  // where 回查（正确 ndjson 行形态）
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'x6c-'));
  fs.mkdirSync(path.join(tmp, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'evidence/body-digests.ndjson'), JSON.stringify({ seq: 4, digest: { sample: o } }) + '\n');
  for (const e of log) console.log(`[${label}]   resolve → ${R.resolveRedactionWhere(tmp, e.where) === undefined ? 'UNRESOLVED' : 'ok'}`);
}
try {
  run('ORIG');
  fs.writeFileSync(RED, orig.replace(needle, repl));
  run('MUTATED-x6');
} finally {
  fs.writeFileSync(RED, orig);
  const ok = sha(fs.readFileSync(RED, 'utf8')) === before;
  console.log('restored = ' + ok + ' sha=' + before.slice(0, 12));
}
