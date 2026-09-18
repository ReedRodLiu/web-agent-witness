/* 探针2：确认 DM 位置处的 `key`（父容器键）——它决定容器名豁免的正确写法 */
const { createRedactionEngine, loadRedactionRules } = require('../dist/src/organize/redaction.js');
const rules = loadRedactionRules({ env: {} });
const scopes = rules.declarativeBoundary.dynamicMapScopes.scopes;

console.log('=== DM scopes ===');
for (const s of scopes) console.log(' ', s.id, '| wholeSubtree=' + s.wholeSubtree, '|', s.path);

const d = rules.declarativeBoundary;
console.log('\n=== boundary keys ===', Object.keys(d));
console.log('structuralKeys:', d.structuralKeys.length, '|| dynamicMapScopes:', scopes.length);
console.log('fieldPolicies:', (d.fieldPolicies?.policies ?? d.fieldPolicies ?? []).length ?? 'n/a');
