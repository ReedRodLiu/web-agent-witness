/* 探针：declaredScope 在 digest.sample 子树内的实际传播行为 */
const { createRedactionEngine, loadRedactionRules } = require('../dist/src/organize/redaction.js');

const eng = createRedactionEngine(loadRedactionRules({ env: {} }));

const S1 = 'Zq7xK2mVpR4t';
const S2 = 'Hm3pLd9wXc2Q';

// 直接构造 digest.sample 的内容形状（生产入口把 sample 从行里摘出来再调）
const sample = {
  page: { url: 'https://ignored.example/x', method: 'GET', steps: 3, evidence: 'e-1' },
  regionsMap: { beijing: { pop: 1 } },
  data: {
    sessionMap: { [S1]: { sid: 1 }, [S2]: { sid: 2 } },
    second: { sessionMap: { [S1]: { sid: 3 } } },
  },
};

console.log('IN :', JSON.stringify(sample));
try {
  eng.redactUserDataKeys(sample, {
    file: 'evidence/body-digests.ndjson',
    pointer: '/rows/0/digest/sample',
    medium: 'netBody',
  });
  console.log('OUT:', JSON.stringify(sample, null, 1));
  console.log('top-level keys :', Object.keys(sample));
  console.log('sample.page    :', JSON.stringify(sample.page));
  console.log('sample.regionsMap:', JSON.stringify(sample.regionsMap));
  console.log('sample.data    :', JSON.stringify(sample.data));
} catch (e) {
  console.log('THROW:', e.message);
}
