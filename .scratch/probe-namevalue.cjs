/* 探针4：redactNameValue 语义（名位）对 'B' 与不透明串的行为 */
const R = require('../dist/src/organize/redaction.js');

function t(label, doc, opts) {
  const e = R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
  e.redactDoc(doc, opts?.file ?? 'coverage.json', opts?.o);
  console.log(label, '=>', JSON.stringify(doc));
}

// 七清单名位（不带 userDataKeys 门，走 NAME_BEARING_KEYS 白名单）
t('良性别名 B :', { correlation: { forward: [{ action: 'click[B]', actionKind: 'click', actionName: 'B' }] } });
t('不透明名   :', { correlation: { forward: [{ actionName: 'Rk11Zq7xT2mVp' }] } });
t('手机号名   :', { correlation: { forward: [{ actionName: '13911112222' }] } });
t('中文安全名 :', { correlation: { forward: [{ actionName: '登录' }] } });
t('action 值位:', { endpoints: [{ triggeredBy: [{ action: 'click[B]', actionKind: 'click', actionName: 'B' }] }] });
