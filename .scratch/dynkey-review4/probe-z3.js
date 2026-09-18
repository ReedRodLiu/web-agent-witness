const fs = require('fs'), path = require('path'), crypto = require('crypto');
const HEAD = 'D:/development/dynkey-review4';
const RED = path.join(HEAD, 'dist/src/organize/redaction.js');
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const norm = (s) => s.replace(/\\/g, '/');
const clear = () => { const n = norm(HEAD); for (const k of Object.keys(require.cache)) if (norm(k).startsWith(n + '/dist')) delete require.cache[k]; };
const eng = () => { clear(); const R = require(path.join(HEAD, 'dist/src/organize/redaction.js')); return R.createRedactionEngine(R.loadRedactionRules({ env: {} })); };
const KEYS = ['配置缓存管理面板2026', '用户列表分页配置2026', '统计面板abc123456'];
const run = () => {
  const e = eng();
  const doc = { rows: [{ payload: { text: JSON.stringify({ a: Object.fromEntries(KEYS.map((k) => [k, { v: 1 }])) }) } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  return Object.keys(JSON.parse(doc.rows[0].payload.text).a);
};
console.log('baseline keys:', run());
const orig = fs.readFileSync(RED, 'utf8'); const s0 = sha(RED);
// 锚点（编译产物原文）：!/[\s\u4e00-\u9fff]/.test(k)
const anchor = '!/[' + '\\s' + '\\u4e00-\\u9fff]/.test(k)';
if (!orig.includes(anchor)) { console.log('ANCHOR NOT FOUND'); process.exit(2); }
fs.writeFileSync(RED, orig.replace(anchor, '!/' + '\\s' + '/.test(k)'));
try { console.log('mutated  keys:', run()); } finally { fs.writeFileSync(RED, orig); }
console.log('restore ok:', sha(RED) === s0);
