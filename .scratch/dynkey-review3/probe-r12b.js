/**
 * probe-r12b.js — 修正版：用引擎实际产出的串（含代理名）落盘，再验证 resolveRedactionWhere 三形态下钻。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('./lib.js');
const S1 = 'Zq7xK2mVpR4t';

const { eng, R } = L.newEngine(L.HEAD);
const inner = JSON.stringify({ sessionMap: { [S1]: { sid: 1 } } });
const doc = {
  rows: [
    { payload: { text: JSON.stringify(inner) } },                 // literal（带外层引号，双层序列化）
    { payload: { text: JSON.stringify(inner).slice(1, -1) } },    // bare（裸转义体）
    { payload: { text: encodeURIComponent(JSON.stringify({ sessionMap: { [S1]: {} } })) } }, // percent
  ],
};
eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
const log = eng.log();
console.log('日志条目（三形态命中）：');
log.forEach((e) => console.log('  ' + e.medium + ' ' + e.where));
console.log('\n脱敏后串（前 120）：');
doc.rows.forEach((r, i) => console.log('  [' + i + '] ' + String(r.payload.text).slice(0, 120)));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-where2-'));
fs.writeFileSync(path.join(tmp, 'evidence'), '');  // 占位不可用；需建目录
fs.rmSync(path.join(tmp, 'evidence'), { force: true });
fs.mkdirSync(path.join(tmp, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'evidence', 'net-ws.ndjson'), doc.rows.map((r) => JSON.stringify({ seq: 0, payload: r.payload })).join('\n') + '\n', 'utf8');

console.log('\n== resolveRedactionWhere 结果 ==');
for (const e of log) {
  const v = R.resolveRedactionWhere(tmp, e.where);
  console.log('  ' + (v !== undefined ? '[OK]   ' : '[FAIL] ') + e.where + '  → ' + JSON.stringify(v));
}
fs.rmSync(tmp, { recursive: true, force: true });
