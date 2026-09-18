/** 预探 v2（HEAD 构建）：为即将写入 T15 套件的最小 fixture 锁与消费者契约测试确定精确断言形态。 */
const { createRedactionEngine, loadRedactionRules, resolveRedactionWhere } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const crypto = require('crypto');
const fs = require('fs'); const os = require('os'); const path = require('path');

const SESS = 'Zq7xK2mVpR4t';
const KEY = 'Qw3nB8sLdY6u';
const fp = (v) => 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);

const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recov-p2-'));
const write = (rel, doc) => {
  fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), JSON.stringify(doc));
};

// ① pair 四态
const pair = { rows: [{ kind: 'action.submit', fields: [
  { name: 'jsessionid', value: SESS },
  { name: 'qty', value: '2' },
  { name: 'contact', value: '13800000000' },
  { name: 'idcard', value: '110101199001010011' },
] }] };
eng.redactDoc(pair, 'evidence/actions.ndjson', { userDataKeys: true });
write('evidence/actions.ndjson', pair);
console.log('pair:', JSON.stringify(pair.rows[0].fields));
console.log('  expected jsessionid =', fp(SESS), '| qty kept:', pair.rows[0].fields[1].value === '2');

// ② 串内完整 JSON
const full = { rows: [{ payload: { text: '{"jsessionid":"' + SESS + '","memo":"hello"}' } }] };
eng.redactDoc(full, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
write('evidence/net-ws.ndjson', full);
console.log('inline-full:', JSON.stringify(full.rows[0].payload.text));

// ③ 串内截断（值中途切断，无闭合引号）
const trunc = { rows: [{ payload: { text: '{"jsessionid":"' + SESS.slice(0, 6) } }] };
eng.redactDoc(trunc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
console.log('trunc-mid:', JSON.stringify(trunc.rows[0].payload.text), '| 原值前6字符仍在？', JSON.stringify(trunc.rows[0].payload.text).includes(SESS.slice(0, 6)));

// ③b 截断（值完整、结构未闭合）
const trunc2 = { rows: [{ payload: { text: '{"jsessionid":"' + SESS + '"' } }] };
eng.redactDoc(trunc2, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
console.log('trunc-struct:', JSON.stringify(trunc2.rows[0].payload.text));

// ④ 多层序列化
const multi = { rows: [{ payload: { text: JSON.stringify(JSON.stringify({ token: KEY })) } }] };
eng.redactDoc(multi, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
console.log('multi:', JSON.stringify(multi.rows[0].payload.text));

// ⑤ headers
const hdr = { rows: [{ headers: { 'x-app-key': KEY } }] };
eng.redactDoc(hdr, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
write('evidence/network.ndjson', hdr);
console.log('hdr:', JSON.stringify(hdr.rows[0].headers), '| expected', fp(KEY));

// 幂等：再跑一遍这些 doc，断言不变
const before = JSON.stringify([pair, full, hdr]);
eng.redactDoc(pair, 'evidence/actions.ndjson', { userDataKeys: true });
eng.redactDoc(full, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
eng.redactDoc(hdr, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
console.log('idempotent:', before === JSON.stringify([pair, full, hdr]));

// 日志 + where 回查
const log = eng.log();
console.log('log entries:', log.length);
for (const e of log) {
  const v = resolveRedactionWhere(dir, e.where);
  console.log('  ', e.rule, e.medium, e.action, e.where, '=>', typeof v === 'string' ? v.slice(0, 70) : JSON.stringify(v));
}
// 日志不含原值
const logText = JSON.stringify(log);
console.log('log contains probes?', logText.includes(SESS) || logText.includes(KEY));

// 值形态自适应：非命中文本（memo）逐字节保持
console.log('memo kept:', full.rows[0].payload.text.includes('"memo": "hello"') || full.rows[0].payload.text.includes('"memo":"hello"'));
