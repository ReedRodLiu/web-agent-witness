/** 验证：逐族规则与通用兜底的冗余关系（双禁 → LEAK 证明兜底确实承担该族）。 */
const fs = require('fs');
const F = 'D:/development/网页采集/dist/src/organize/redaction.js';
const orig = fs.readFileSync(F, 'utf8');

// ① 单禁兜底 → 应仍 clean（族规则在位）
let s1 = orig.replace("const scrubOn = medium === 'netBody' || PATH_LIKE_KEYS.has(key);", 'const scrubOn = false;');
console.log('scrub disabled:', s1 !== orig);
fs.writeFileSync(F, s1);
try {
  const { createRedactionEngine, loadRedactionRules } = require(F);
  const K1 = 'Wq5zNc7mLk3J';
  const doc = { rows: [{ payload: { text: "{'token':'" + K1 + "'}" } }] };
  createRedactionEngine(loadRedactionRules({ env: {} })).redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('① 仅禁兜底 →', JSON.stringify(doc).includes(K1) ? 'LEAK' : 'clean（族规则单扛）');
} finally { fs.writeFileSync(F, orig); }

// ② 双禁（兜底 + 单引号族）→ 应 LEAK（证明兜底确实承担了该族）
const sqOld = 'if (text.includes("\'")) {';
console.log('single-quote anchor present:', s1.includes(sqOld) || orig.includes(sqOld));
let s2 = orig.replace("const scrubOn = medium === 'netBody' || PATH_LIKE_KEYS.has(key);", 'const scrubOn = false;');
s2 = s2.split(sqOld).join('if (false) {');
console.log('both disabled, changed:', s2 !== orig);
fs.writeFileSync(F, s2);
try {
  const { createRedactionEngine, loadRedactionRules } = require(F);
  const K1 = 'Wq5zNc7mLk3J';
  const doc = { rows: [{ payload: { text: "{'token':'" + K1 + "'}" } }] };
  createRedactionEngine(loadRedactionRules({ env: {} })).redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('② 双禁后 →', JSON.stringify(doc).includes(K1) ? 'LEAK（兜底确实承担该族）' : 'clean');
} finally { fs.writeFileSync(F, orig); console.log('restored'); }
