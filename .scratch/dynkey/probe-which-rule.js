/** 查明「双禁后仍 clean」由哪条路径承担（log rule 为准）。 */
const fs = require('fs');
const F = 'D:/development/网页采集/dist/src/organize/redaction.js';
const orig = fs.readFileSync(F, 'utf8');
const K1 = 'Wq5zNc7mLk3J';

function probe(label) {
  const { createRedactionEngine, loadRedactionRules } = require(F);
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text: "{'token':'" + K1 + "'}" } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log(label, '→', JSON.stringify(doc.rows[0].payload.text), '| log:', JSON.stringify(eng.log().map((e) => e.rule + '/' + e.medium + '/' + e.action)));
}

probe('baseline');
const s1 = orig.replace("const scrubOn = medium === 'netBody' || PATH_LIKE_KEYS.has(key);", 'const scrubOn = false;');
fs.writeFileSync(F, s1); probe('scrub off');
const s2 = s1.split('if (text.includes("\'")) {').join('if (false) {');
console.log('sq replaced:', s2.length - s1.length);
fs.writeFileSync(F, s2); probe('scrub off + sq off');
fs.writeFileSync(F, orig); probe('restored');
