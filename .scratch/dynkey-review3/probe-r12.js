/**
 * probe-r12.js — R12 文档一致性核验 + R10 残余（where 三形态下钻、T15/T16 现有断言面）。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const S = 'Zk9wNb3mQx7V';

console.log('=== ① resolveRedactionWhere 的 literal / bare / percent 三形态下钻（文档声称支持） ===');
{
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ac-where-'));
  // literal：多层序列化（外层带引号的 JSON 字符串）
  const inner = JSON.stringify({ sessionMap: { [S]: { sid: 1 } } });
  const literal = JSON.stringify(inner);
  // bare：裸转义体
  const bare = JSON.stringify(inner).slice(1, -1);
  // percent：canonical 百分号编码
  const pct = encodeURIComponent(JSON.stringify({ token: S }));
  fs.writeFileSync(path.join(tmp, 'a.json'), JSON.stringify({ rows: [{ payload: { text: literal } }, { payload: { text: bare } }, { payload: { text: pct } }] }), 'utf8');
  const R = L.redaction(L.HEAD);
  const cases = [
    ['literal 串内下钻', '/rows/0/payload/text/sessionMap/' + L.fp(S)],
    ['bare 串内下钻', '/rows/1/payload/text/sessionMap/' + L.fp(S)],
    ['percent 串内下钻', '/rows/2/payload/text/token'],
  ];
  for (const [name, ptr] of cases) {
    const v = R.resolveRedactionWhere(tmp, 'a.json#' + ptr);
    console.log('  ' + (v !== undefined ? '[OK]   ' : '[FAIL] ') + name.padEnd(22) + ' value=' + JSON.stringify(v));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('\n=== ② 名字位日志的 where 形态（对照文档「where 用脱敏后键段」） ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ url: 'https://f.local/x?' + S + '=1' }, { headers: { [S]: 'v' } }, { payload: { text: 'a=1&' + S + '=2' } }] };
  eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  for (const e of eng.log()) {
    const hashCount = e.where.split('#').length - 1;
    console.log('  [' + (hashCount === 1 && !e.where.includes(S) ? 'OK  ' : 'BAD ') + '] ' + e.medium + ' where=' + e.where);
  }
}

console.log('\n=== ③ 文档声称 vs 实现：对象路径是否共用 keyNameRule 的分段支 ===');
{
  const src = fs.readFileSync('D:/development/dynkey-review3/dist/src/organize/redaction.js', 'utf8');
  console.log("  实现中 dynamicKeyRule 含分段 split？ " + /dynamicKeyRule[\s\S]{0,900}?split\(\/\[/.test(src));
  console.log("  keyNameRule 含分段 split？ " + /keyNameRule[\s\S]{0,900}?split\(\/\[/.test(src));
  console.log("  测试文件头是否引用 §1.7（悬空引用）？ " + /§1\.7/.test(fs.readFileSync('D:/development/dynkey-review3/tests/redaction-dynamic-key.test.ts', 'utf8')));
}

console.log('\n=== ④ T15/T16 回归与证据包测试文件计数 ===');
const files = ['redaction-dynamic-key', 'organize-redaction', 'redaction-consumer-contract', 'organize-evidence'];
for (const f of files) {
  const out = require('child_process').execSync('node --test dist/tests/' + f + '.test.js 2>&1 | tail -8', { cwd: 'D:/development/dynkey-review3', encoding: 'utf8' });
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
  console.log('  ' + f.padEnd(30) + ' pass=' + (m ? m[1] : '?') + ' fail=' + (m ? m[2] : '?'));
}
