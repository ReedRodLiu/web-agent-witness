/** 预探（主仓当前构建）：确认新测试断言的实测形态（where 指针 / 多层序列化 / headers / body 副本）。 */
const { createRedactionEngine, loadRedactionRules, resolveRedactionWhere } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const fs = require('fs'); const os = require('os'); const path = require('path');

const SESS = 'DEMO_SESS_9182xq';
const TOK = 'DEMO_TOKEN_abcdef123456';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recov-pre-'));
const eng = createRedactionEngine(loadRedactionRules({ env: {} }));

const docs = [
  { rel: 'evidence/actions.ndjson', rows: [
    { seq: 1, kind: 'action.submit', fields: [{ name: 'jsessionid', value: SESS }, { name: 'qty', value: '2' }] },
    { seq: 2, kind: 'action.click', target: { tag: 'button', name: '呼叫 13800000000' } },
  ]},
  { rel: 'evidence/net-ws.ndjson', rows: [
    { seq: 3, payload: { text: '{"jsessionid":"' + SESS + '"}' } },
    { seq: 4, payload: { text: '{"jsessionid":"' + SESS + '"' } },
    { seq: 5, payload: { text: JSON.stringify(JSON.stringify({ token: TOK })) } },
  ]},
  { rel: 'evidence/network.ndjson', rows: [
    { seq: 6, headers: { 'x-app-key': TOK, cookie: 'sid=' + SESS, authorization: 'Bearer ' + TOK } },
  ]},
  { rel: 'evidence/body-digests.ndjson', fallbackMedium: 'netBody', rows: [
    { seq: 7, digest: { sampleText: '{"token":"' + TOK + '","memo":"plain note"}' } },
  ]},
];
for (const d of docs) {
  const wrapper = { rows: d.rows };
  eng.redactDoc(wrapper, d.rel, { userDataKeys: true, headerKeys: true, fallbackMedium: d.fallbackMedium });
  fs.mkdirSync(path.join(dir, path.dirname(d.rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, d.rel), wrapper.rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log('---', d.rel, JSON.stringify(wrapper.rows).slice(0, 260));
}
const log = eng.log();
console.log('=== log entries:', log.length);
for (const e of log) {
  const v = resolveRedactionWhere(dir, e.where);
  console.log('  ', e.medium, e.rule, e.action, e.where, '=>', typeof v === 'string' ? v.slice(0, 60) : v);
}
console.log('=== plaintext leak:', JSON.stringify(docs.map((d) => d.rows)).includes(SESS), JSON.stringify(docs.map((d) => d.rows)).includes(TOK));
