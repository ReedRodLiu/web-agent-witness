/**
 * 最小探针 4：钉死「声明层已闭合 / 执行层未接线」的归属
 *   ① resolvePolicy 对 S0-b 四形态全部返回 USER_DYNAMIC_MAP + proxy-key（声明层 OK）
 *   ② 但 redactUserDataKeys 的 declaredScope 门 = inDeclaredMapScope(pointer)（仅 DM 前缀）
 *      → 根级 pointer 落空 → declaredScope=false → 回落 isOpaqueKey → LEAK
 *   ③ 直接调声明式入口 renameDynamicKeysDeep 的 declaredScope=true 分支，验证「若接线则 clean」
 */
const { loadRedactionRules, createRedactionEngine, resolvePolicy } = require('../dist/src/organize/redaction');

const ruleset = loadRedactionRules({ env: {} }).ruleset;
const b = ruleset.declarativeBoundary;

console.log('=== ① 声明层判定（resolvePolicy，inUserDataScope=true） ===');
const forms = [
  ['纯字母>=12', 'abcdefghijklmnop'],
  ['16hex', 'a1b2c3d4e5f60718'],
  ['空格分隔', 'cfg abcdefghijklmnop'],
  ['CJK 紧邻', '配置abcdefghijklmnop'],
];
for (const [label, k] of forms) {
  const p = resolvePolicy(b, { key: k, pointer: '/rows/0/payload/text', medium: 'netBody', inUserDataScope: true });
  console.log(label.padEnd(14), 'role=' + String(p.role).padEnd(18), 'action=' + String(p.action).padEnd(12), p.role === 'USER_DYNAMIC_MAP' ? 'OK' : 'MISS');
}

console.log('\n=== ② 执行层：redactUserDataKeys（生产入口，pointer=根级空指针） ===');
for (const [label, k] of forms) {
  const e = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = JSON.parse('{"' + k.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '":{"a":1}}');
  // 生产路径：organize/evidence 传 pointer = /rows/<i>/digest/sample（DM01 内）
  e.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  const out = JSON.stringify(doc);
  console.log(label.padEnd(14), out.includes(k) ? 'LEAK' : 'clean', '->', out);
}

console.log('\n=== ③ 对照：同一入口但 pointer 落在 DM 作用域内（digest.sample 且键在子树内） ===');
{
  const e = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { deep: { nested: { abcdefghijklmnop: { a: 1 } } } };
  e.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  console.log('DM 子树内深层键 ->', JSON.stringify(doc));
  console.log('（此例 clean = 因为深度 ≥1 后 childDeclared 生效；根级首层不在 DM 前缀内）');
}

console.log('\n=== ④ inDeclaredMapScope 对根级 pointer 的行为 ===');
const scopes = b.dynamicMapScopes.scopes;
console.log('DM 声明面：');
for (const s of scopes) console.log('  ', s.id, s.path);
console.log('根级 pointer 形态 = evidence/body-digests.ndjson#/rows/0/digest/sample 的子层，');
console.log('而 payload text 的键位判定发生在「解析出的对象」这棵**新的子树**上，');
console.log('其 pointer 形如 …/payload/text（字符串值），非 DM 前缀 → declaredScope=false。');
