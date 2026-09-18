/** 存活变异的归属判定：是「冗余覆盖」还是「真缺口」。判据：同时禁用嫌疑机制后是否 LEAK。 */
const fs = require('fs');
const F = 'D:/development/网页采集/dist/src/organize/redaction.js';
const orig = fs.readFileSync(F, 'utf8');
const S = 'Rk11Zq7xT2mVp';

function check(label) {
  const { createRedactionEngine, loadRedactionRules } = require(F);
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const docs = {
    'q4/r4 dataset': { rows: [{ payload: { text: "el.dataset['" + S + "']=1" } }] },
    'q4/r4 XML带属性': { rows: [{ payload: { text: '<' + S + ' id="1">x</' + S + '>' } }] },
    's6 XML裸元素': { rows: [{ payload: { text: '<' + S + '>x</' + S + '>' } }] },
    's6 CSS条件': { rows: [{ payload: { text: '@media (' + S + ') { }' } }] },
  };
  const out = {};
  for (const [k, doc] of Object.entries(docs)) {
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    out[k] = JSON.stringify(doc).includes(S) ? 'LEAK' : 'clean';
  }
  console.log(label, JSON.stringify(out));
  return out;
}

check('baseline');
// 同时禁用：语法族（genericNameTokenRule 判据恒 null）+ 兜底
let s = orig
  .replace('const genericNameTokenRule = (k, medium) => {', 'const genericNameTokenRule = (k, medium) => { return null;')
  .replace("const scrubOn = medium === 'netBody' || PATH_LIKE_KEYS.has(key);", 'const scrubOn = false;');
console.log('both disabled:', s !== orig);
fs.writeFileSync(F, s);
check('族+兜底 双禁');
fs.writeFileSync(F, orig);
check('restored');
