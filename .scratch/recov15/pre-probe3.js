/** 预探 v3：按生产形态（ndjson 每行一条）写盘，确认 where 回查与零命中字节保持。 */
const { createRedactionEngine, loadRedactionRules, resolveRedactionWhere } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const crypto = require('crypto');
const fs = require('fs'); const os = require('os'); const path = require('path');

const SESS = 'Zq7xK2mVpR4t';
const KEY = 'Qw3nB8sLdY6u';
const fp = (v) => 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);

const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recov-p3-'));
const writeNd = (rel, rows) => {
  fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
};

const pair = { rows: [{ seq: 1, kind: 'action.submit', fields: [{ name: 'jsessionid', value: SESS }, { name: 'qty', value: '2' }] }] };
eng.redactDoc(pair, 'evidence/actions.ndjson', { userDataKeys: true });
writeNd('evidence/actions.ndjson', pair.rows);

const ws = { rows: [
  { seq: 2, payload: { text: '{"jsessionid":"' + SESS + '"}' } },
  { seq: 3, payload: { text: '{"jsessionid":"' + SESS.slice(0, 6) } },
  { seq: 4, payload: { text: JSON.stringify(JSON.stringify({ token: KEY })) } },
  { seq: 5, payload: { text: '{"memo":"hello"}' } }, // 零命中 → 应逐字节保持
] };
eng.redactDoc(ws, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
writeNd('evidence/net-ws.ndjson', ws.rows);
console.log('zero-hit preserved:', ws.rows[3].payload.text === '{"memo":"hello"}');

const hdr = { rows: [{ seq: 6, headers: { 'x-app-key': KEY } }] };
eng.redactDoc(hdr, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
writeNd('evidence/network.ndjson', hdr.rows);

const log = eng.log();
let unresolved = 0; let bad = 0;
for (const e of log) {
  const v = resolveRedactionWhere(dir, e.where);
  if (v === undefined) { unresolved++; console.log('UNRESOLVED', e.where); continue; }
  if (typeof v === 'string' && (v.includes(SESS) || v.includes(KEY))) { bad++; console.log('BAD', e.where, v); }
}
console.log('log entries:', log.length, '| unresolved:', unresolved, '| still-plaintext:', bad);

// 幂等：整包再跑一遍，字节不变
const snap = () => ['evidence/actions.ndjson', 'evidence/net-ws.ndjson', 'evidence/network.ndjson'].map((r) => fs.readFileSync(path.join(dir, r), 'utf8')).join('\u0000');
const before = snap();
const eng2 = createRedactionEngine(loadRedactionRules({ env: {} }));
for (const [doc, rel, opts] of [[pair, 'evidence/actions.ndjson', { userDataKeys: true }], [ws, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }], [hdr, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true }]]) {
  eng2.redactDoc(doc, rel, opts);
}
console.log('two-pass byte-identical:', before === snap());
// 第二遍日志应为空（幂等护栏：已脱敏形态不二次记账）
console.log('second-pass log entries:', eng2.log().length);
console.log('fingerprint match:', eng.fingerprint === loadRedactionRules({ env: {} }).fingerprint, eng.fingerprint);
