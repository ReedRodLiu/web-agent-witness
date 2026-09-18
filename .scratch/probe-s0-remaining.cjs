/**
 * 最小探针 5：S0-a / S0-c 剩余两项的机制归属
 */
const { loadRedactionRules, createRedactionEngine, resolvePolicy } = require('../dist/src/organize/redaction');
const b = loadRedactionRules({ env: {} }).ruleset.declarativeBoundary;

console.log('=== S0-c：FP03 声明存在，但 walk 是否消费 resolvePolicy？ ===');
{
  const e = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { correlation: { forward: [{ actionName: 'abcdefghijklmnopqrstuvwx' }] } };
  e.redactDoc(doc, 'correlation.json');
  console.log('声明层:', JSON.stringify(resolvePolicy(b, { key: 'actionName', pointer: '/correlation/forward/0/actionName', medium: 'struct', inUserDataScope: false })));
  console.log('执行结果:', JSON.stringify(doc));
  console.log('→ 若执行结果含明文，则说明 walk **未**在对象键位消费 resolvePolicy（只靠 secondary scanner）');
}

console.log('\n=== S0-c：pages[].title 声明面 ===');
console.log('resolvePolicy(title):', JSON.stringify(resolvePolicy(b, { key: 'title', pointer: '/pages/0/title', medium: 'struct', inUserDataScope: false })));
console.log('resolvePolicy(note):', JSON.stringify(resolvePolicy(b, { key: 'note', pointer: '/overview/note', medium: 'struct', inUserDataScope: false })));

console.log('\n=== S0-a：值位分隔符的规则面 ===');
const ruleset = loadRedactionRules({ env: {} }).ruleset;
const vr = ruleset.rules.valueRules || [];
console.log('valueRules 共', vr.length, '条；与 key=value / 分隔符相关的：');
for (const r of vr) {
  const s = JSON.stringify(r);
  if (/key|value|=|sep/i.test(s) && /key|value/i.test(String(r.id))) {
    console.log('  ', r.id, '|', r.action, '|', typeof r.pattern === 'string' ? r.pattern.slice(0, 110) : r.pattern);
  }
}
console.log('\nVR08（自由文本内嵌 key=value）全文：');
const v8 = vr.find((r) => String(r.id).includes('08') || String(r.id).includes('VR8'));
console.log(JSON.stringify(v8, null, 2));
