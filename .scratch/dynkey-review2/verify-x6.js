// verify-x6.js — 验证 x6 变异确实改变行为（日志 where 用原键）而现有断言未捕获。
const fs = require('fs');
const crypto = require('crypto');
const RED = 'D:/development/dynkey-review2/dist/src/organize/redaction.js';
const orig = fs.readFileSync(RED, 'utf8');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const before = sha(orig);
console.log('orig sha = ' + before.slice(0, 12));

const needle = "pointer + '/' + k.replace(/~/g, '~0').replace(/\\//g, '~1'), evidence);";
const repl = "pointer + '/' + origKey.replace(/~/g, '~0').replace(/\\//g, '~1'), evidence);";
if (!orig.includes(needle)) { console.log('ANCHOR MISS: ' + needle); process.exit(1); }
const mut = orig.replace(needle, repl);
fs.writeFileSync(RED, mut);
let result = {};
try {
  const R = require(RED);
  const eng = R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
  const o = { data: { sessionMap: { Zq7xK2mVpR4t: { sid: 1 } } } };
  eng.redactUserDataKeys(o, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const log = eng.log();
  result = { obj: JSON.stringify(o), log: JSON.stringify(log), logHasOrig: JSON.stringify(log).includes('Zq7xK2mVpR4t') };
  console.log('obj = ' + result.obj);
  console.log('log = ' + result.log);
  console.log('LOG_CONTAINS_ORIG_KEY = ' + result.logHasOrig);
  // where 可解析性
  const fsx = require('fs'); const path = require('path');
  const tmp = fsx.mkdtempSync(path.join(require('os').tmpdir(), 'x6-'));
  // 构造最小证据包文件以测试 where 回查（用 resolveRedactionWhere 的语义：把对象写盘）
  fsx.mkdirSync(path.join(tmp, 'evidence'), { recursive: true });
  fsx.writeFileSync(path.join(tmp, 'evidence/body-digests.ndjson'), JSON.stringify({ rows: [{ digest: { sample: o } }] }) + '\n');
  for (const e of log) {
    const v = R.resolveRedactionWhere(tmp, e.where);
    console.log('  resolve ' + e.where + ' → ' + (v === undefined ? 'UNRESOLVED' : JSON.stringify(v)));
  }
} finally {
  fs.writeFileSync(RED, orig);
  console.log('restored = ' + (sha(fs.readFileSync(RED, 'utf8')) === before));
}
