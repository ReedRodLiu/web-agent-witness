/* 探针3：在 DM01 位置的键位判定中打印 (k, v, context) —— 确认容器豁免判据 */
const R = require('../dist/src/organize/redaction.js');

// 用 patch 的方式窥探不可行（闭包）。改为：分别喂两个形状，观察哪些键被改。
const eng = R.createRedactionEngine(R.loadRedactionRules({ env: {} }));

const S1 = 'Zq7xK2mVpR4t';
const S2 = 'Hm3pLd9wXc2Q';

function run(label, sample) {
  const e = R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
  e.redactUserDataKeys(sample, {
    file: 'evidence/body-digests.ndjson',
    pointer: '/rows/0/digest/sample',
    medium: 'netBody',
  });
  console.log('--- ' + label + ' ---');
  console.log(JSON.stringify(sample));
  console.log('top:', Object.keys(sample).join(', '));
  console.log();
}

// A. 纯被动容器：应「容器保留 + 键代理」
run('A: {page, regionsMap, data.sessionMap}', {
  page: { url: 'u', method: 'GET', steps: 3, evidence: 'e-1' },
  regionsMap: { beijing: { pop: 1 } },
  data: { sessionMap: { [S1]: { sid: 1 }, [S2]: { sid: 2 } } },
});

// B. 不透明容器名：应「容器代理 + 键代理」= 代理的代理（预期 FAIL 向量）
run('B: {<opaque>: {<S1>: {...}}}', {
  ['Zq7xK2mVpR4t9W']: { [S1]: { sid: 1 } },
});

// C. 纯字母词容器 + 对象值：应代理
run('C: {sessionMap: {alpha: {...}}}', {
  sessionMap: { alpha: { sid: 1 } },
});

// D. 纯字母词容器 + 标量值：应保留
run('D: {page: {...}}', { page: { url: 'u' } });
