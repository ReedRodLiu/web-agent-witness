// 声明面清单核实（只读）—— 报告 §2 的 policy 计数与 P4 三字段落点证据。
const fs = require('fs');
const r = JSON.parse(fs.readFileSync('config/default-rules.json', 'utf8'));
const db = r.declarativeBoundary;

const fps = db.fieldPolicies.policies || db.fieldPolicies;
const sk = db.structuralKeys.keys || db.structuralKeys;

console.log('版式版本 v =', r.v);
console.log('fieldPolicies 条数 =', fps.length);
console.log('  id 列表 =', fps.map((p) => p.id).join(','));
console.log('structuralKeys 条数 =', sk.length);

const show = (id) => {
  const p = fps.find((x) => x.id === id);
  console.log(`  ${id} =`, p ? JSON.stringify(p) : '(缺失)');
};

console.log('--- P4 三字段落点 ---');
show('FP14');
show('FP15');

console.log('--- 本轮新关闭的 F1 缺口 FP16–FP20 ---');
for (const id of ['FP16', 'FP17', 'FP18', 'FP19', 'FP20']) show(id);

console.log('--- seal.note 是否由 structuralKeys 覆盖 ---');
console.log('  structuralKeys 含 "note" =', sk.includes('note'));

console.log('--- 六角色使用分布 ---');
const byRole = {};
for (const p of fps) byRole[p.role] = (byRole[p.role] || 0) + 1;
console.log(' ', JSON.stringify(byRole));

console.log('--- 动作分布 ---');
const byAction = {};
for (const p of fps) byAction[p.action] = (byAction[p.action] || 0) + 1;
console.log(' ', JSON.stringify(byAction));

console.log('--- 是否存在重复 id ---');
const ids = fps.map((p) => p.id);
const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
console.log('  重复 id =', dup.length ? dup.join(',') : '无');

console.log('--- 是否存在空 role / 非法 role ---');
const SIX = ['STRUCTURAL', 'USER_SAFE', 'USER_SENSITIVE', 'USER_DYNAMIC_MAP', 'USER_TEXT', 'UNCLASSIFIED'];
const bad = fps.filter((p) => !p.role || !SIX.includes(p.role));
console.log('  非法 role 条数 =', bad.length, bad.map((b) => b.id).join(','));

console.log('--- failClosed 语义 ---');
console.log(' ', JSON.stringify(db.failClosed ?? r.failClosed ?? '(未在 declarativeBoundary 下)'));
