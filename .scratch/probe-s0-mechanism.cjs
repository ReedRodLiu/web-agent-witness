/**
 * 最小探针 3：逐项定位三项 S0 未覆盖的**机制归属**
 *   ① resolvePolicy 对这些位置返回什么？（UNCLASSIFIED 还是命中某 policy？）
 *   ② 若不命中，说明「声明面未登记该形态」而非「声明式判定失效」
 */
const { loadRedactionRules, resolvePolicy } = require('../dist/src/organize/redaction');

const b = loadRedactionRules({ env: {} }).ruleset.declarativeBoundary;
const show = (label, key, pointer, medium, inScope) => {
  const p = resolvePolicy(b, { key, pointer, medium, inUserDataScope: inScope });
  console.log(label.padEnd(34), 'role=' + String(p.role).padEnd(18), 'action=' + String(p.action).padEnd(12), 'policyId=' + p.policyId);
};

console.log('=== S0-a 值位分隔符（文本，非键） ===');
console.log('说明：分隔符形态出现在**字符串值内部**，不在 property key 位置 →');
console.log('      resolvePolicy 的入参是 key/pointer，不是文本内容 → 结构上不可能覆盖。');
console.log('      覆盖者应为 secondary scanner（VR08 key=value 族）。');
console.log();

console.log('=== S0-b 无容器信号 key（根级） ===');
show('根级纯字母>=12', 'abcdefghijklmnop', '/rows/0/payload/text', 'netBody', true);
show('根级 16hex', 'a1b2c3d4e5f60718', '/rows/0/payload/text', 'netBody', true);
show('根级空格分隔', 'cfg abcdefghijklmnop', '/rows/0/payload/text', 'netBody', true);
show('根级 CJK 紧邻', '配置abcdefghijklmnop', '/rows/0/payload/text', 'netBody', true);
console.log();

console.log('=== S0-c 非兜底结构上下文字段 ===');
show('pages[].title', 'title', '/pages/0/title', 'struct', false);
show('correlation.actionName', 'actionName', '/correlation/forward/0/actionName', 'struct', false);
show('endpoints[].action', 'action', '/endpoints/0/triggeredBy/0/action', 'struct', false);
show('index overview.note', 'note', '/overview/note', 'struct', false);
console.log();

console.log('=== 对照：已登记位置的 resolvePolicy ===');
show('password（已声明）', 'password', '/rows/0/password', 'netBody', false);
show('targetUrl（已声明）', 'targetUrl', '/overview/targetUrl', 'struct', false);
show('digest/sample 子树', 'anything', '/rows/0/digest/sample/anything', 'netBody', true);
console.log();

console.log('=== 声明面规模 ===');
console.log('roles        =', b.roles ? Object.keys(b.roles).length : 0);
console.log('fieldPolicies=', b.fieldPolicies.policies.length);
console.log('dynamicMap   =', b.dynamicMapScopes.scopes.length);
console.log('structuralKeys=', b.structuralKeys.keys.length);
console.log('digestPaths  =', (b.archiveGeneratedDigestPaths && b.archiveGeneratedDigestPaths.paths ? b.archiveGeneratedDigestPaths.paths.length : 'n/a'));
