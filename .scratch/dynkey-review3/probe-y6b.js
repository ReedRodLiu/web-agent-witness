/**
 * probe-y6b.js — y6 严格流程：先校验 dist 净（无 origKey.replace 残留）→ 记录 SHA → probe → 变异 → 跑套件 → 变异语义取证 → 复原（写回原字节）→ 校验 SHA。
 */
const fs = require('fs');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const L = require('./lib.js');
const RED = 'D:/development/dynkey-review3/dist/src/organize/redaction.js';
const S1 = 'Zq7xK2mVpR4t', S2 = 'Hm3pLd9wXc2Q';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function semantics(label) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = { sessionMap: { [S1]: { nested: { [S2]: { sid: 1 } } } } };
  eng.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const log = eng.log();
  const leak = JSON.stringify(log).includes(S1) || JSON.stringify(log).includes(S2);
  console.log('--- ' + label + ' ---');
  console.log('  输出 = ' + JSON.stringify(doc));
  log.forEach((e) => console.log('   where=' + e.where + ' 含原键=' + (e.where.includes(S1) || e.where.includes(S2))));
  console.log('  台账含原键 = ' + leak);
  return leak;
}

const orig = fs.readFileSync(RED, 'utf8');
console.log('净检查：dist 含 origKey.replace ? ' + orig.includes('origKey.replace'));
const origSha = sha(orig);
semantics('HEAD（净）');

const anchor = "renameDynamicKeysDeep(v, medium, childScope, file, pointer + '/' + k.replace";
const next = orig.replace(anchor, "renameDynamicKeysDeep(v, medium, childScope, file, pointer + '/' + origKey.replace");
if (next === orig) { console.log('anchor not found'); process.exit(3); }
fs.writeFileSync(RED, next);
const mutLeak = semantics('y6 变异');
const r = spawnSync(process.execPath, ['--test', 'dist/tests/redaction-dynamic-key.test.js'], { cwd: 'D:/development/dynkey-review3', encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const out = (r.stdout || '') + (r.stderr || '');
const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
console.log('y6 跑 12 用例套件：pass=' + (m ? m[1] : '?') + ' fail=' + (m ? m[2] : '?') + ' → ' + (m && Number(m[2]) > 0 ? 'KILLED' : 'SURVIVED (BAD)'));
// 4 文件套件
const r2 = spawnSync(process.execPath, ['--test', 'dist/tests/redaction-dynamic-key.test.js', 'dist/tests/organize-redaction.test.js', 'dist/tests/redaction-consumer-contract.test.js', 'dist/tests/organize-evidence.test.js'], { cwd: 'D:/development/dynkey-review3', encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const out2 = (r2.stdout || '') + (r2.stderr || '');
const m2 = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out2.replace(/ℹ/g, '#'));
console.log('y6 跑 4 文件套件：pass=' + (m2 ? m2[1] : '?') + ' fail=' + (m2 ? m2[2] : '?'));

fs.writeFileSync(RED, orig);
console.log('复原字节一致 = ' + (sha(fs.readFileSync(RED, 'utf8')) === origSha));
console.log('变异确实产生台账明文 = ' + mutLeak);
