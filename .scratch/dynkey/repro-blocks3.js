/** 主会话亲手复现第三轮复审 BLOCK（A–E）。 */
const { createRedactionEngine, loadRedactionRules, resolveRedactionWhere } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const crypto = require('crypto');
const fs = require('fs'); const os = require('os'); const path = require('path');
const S = 'Rk11Zq7xT2mVp';
const fp = (v) => 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);

console.log('===== BLOCK-A：头名命中的 log/where 含原键 =====');
{
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ headers: { [S]: 'v' } }] };
  eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  const log = eng.log();
  console.log('  doc =', JSON.stringify(doc.rows[0].headers));
  console.log('  log =', JSON.stringify(log));
  console.log('  log 含原键?', JSON.stringify(log).includes(S), '| where 形态 =', log[0]?.where);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blkA-'));
  fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'evidence/network.ndjson'), JSON.stringify(doc.rows[0]) + '\n');
  console.log('  where 可解析?', log[0] ? resolveRedactionWhere(dir, log[0].where) !== undefined : 'n/a');
}

console.log('===== BLOCK-B：URL query 名分隔符 =====');
for (const sep of [';', '|', '~', '%20']) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ url: 'https://f.local/api?a=1' + sep + S + '=2' }] };
  eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true });
  console.log(`  [${sep}] ${JSON.stringify(doc.rows[0].url).includes(S) ? 'LEAK' : 'clean'} :: ${doc.rows[0].url}`);
}

console.log('===== BLOCK-C：对象路径 CJK/空格前缀分段 =====');
for (const key of ['配置[' + S + ']', 'user map[' + S + ']', '配置.map.' + S]) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text: JSON.stringify({ container: { [key]: { a: 1 } } }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  console.log(`  [${key}] ${out.includes(S) ? 'LEAK' : 'clean'} :: ${out.slice(0, 150)}`);
}

console.log('===== BLOCK-D：内联名字位语法面（分诊用）=====');
for (const [label, text] of [
  ['数字开头无引号键', '{sessionMap:{9' + S + ':{}}}'],
  ['括号键', '{' + S + '[a]:{}}'],
  ['JS dataset', "el.dataset['" + S + "']=1"],
  ['计算属性', "{['" + S + "']:1}"],
  ['GraphQL 变量名', 'query($' + S + ':String){x}'],
  ['Content-ID', 'Content-ID: <<' + S + '>>'],
]) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  console.log(`  [${label}] ${out.includes(S) ? 'LEAK' : 'clean'} :: ${doc.rows[0].payload.text}`);
}

console.log('===== BLOCK-E：头名代理碰撞静默合并 =====');
{
  // 真实 sha256-8 碰撞对（复审给出）
  const a = 'K00000061514', b = 'K00000064653';
  const ca = fp(a), cb = fp(b);
  console.log('  碰撞对校验:', ca, cb, ca === cb ? '（同代理）' : '（非碰撞——复审声称可能不成立）');
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ headers: { [a]: 'vA', [b]: 'vB' } }] };
  try {
    eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
    console.log('  未抛错（静默合并）：', JSON.stringify(doc.rows[0].headers));
  } catch (e) { console.log('  fail closed:', e.message.slice(0, 60)); }
}

console.log('===== NOTE-1：文本/URL 名字位 where 形态 =====');
{
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text: '{' + S + '=1}' } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('  log =', JSON.stringify(eng.log().map((e) => e.where)));
}
