'use strict';
/*
 * demo-path-hash.js — Q3 path 归一 {n}/{uuid}/{hash} 误吞风险演示（合成，可复算）
 *
 * 验证：09 的 IDENT（页面身份）用的是 raw path（similarity 在 path 不同时返回 0），
 * 因此 {n} 归一不会误吞不同业务页 → 身份安全。{n}/{hash} 归一只用于 09 Q4 的 endpoint 分组（不是身份）。
 * 同时演示：若有人「先归一 path 再算身份」会怎样（防御性证据），并确认归一规则对短业务 id 保守安全。
 */
const { similarity } = require('./struct-fingerprint');

function fp(path, title, nodes, textLen, tags) {
  return { path, title, nodes, textLen, dialogOpen: false, tags: tags || {} };
}
// 两个商品详情页：同布局、不同数据（不同业务 id）
const prodA = fp('/product/ABC123', '商品A', 120, 800, { div: 40, span: 30, button: 5 });
const prodB = fp('/product/XYZ789', '商品B', 120, 805, { div: 40, span: 30, button: 5 });
// 两个订单：id 极相似（业务上不同）
const ordA = fp('/order/8848', '订单8848', 60, 300, { div: 20, span: 10 });
const ordB = fp('/order/8849', '订单8849', 60, 302, { div: 20, span: 10 });

function normPath(p) {
  return (p || '')
    .replace(/\/\d+(?=\/|$)/g, '/{n}')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '{uuid}')
    .replace(/[0-9a-f]{16,}/gi, '{hash}');
}
// 09 实际身份机制：path 不同 → similarity 直接 0（不会合并）
const simRealIdent = similarity(prodA, prodB);

// 演示「若先归一」：构造忽略 path 的结构 sim
function simIgnorePath(a, b) {
  const x = Object.assign({}, a, { path: '' }); const y = Object.assign({}, b, { path: '' });
  return similarity(x, y);
}
const normA = normPath(prodA.path), normB = normPath(prodB.path);
const simIfNormalized = simIgnorePath(prodA, prodB);

const out = {
  identMechanism: '09 dedup similarity(): path 不同 → 返回 0，故不同业务页永不合组（FP=0）',
  productPages: { pathA: prodA.path, pathB: prodB.path, simRawPath: simRealIdent, verdict: simRealIdent === 0 ? '安全：不同商品页正确保持为不同身份' : '异常' },
  ifNormalizedFirst: {
    normA, normB, sameAfterNorm: normA === normB,
    simIfNormalizedFirst: Math.round(simIfNormalized * 1000) / 1000,
    risk: normA === normB && simIfNormalized >= 0.92 ? '若有人先归一 path 再算身份，会误吞不同商品页' : '归一后相同但阈值未达，风险可控'
  },
  shortBusinessId: {
    ordA: ordA.path, ordB: ordB.path,
    normalizedOrdA: normPath(ordA.path), normalizedOrdB: normPath(ordB.path),
    sameAfterNorm: normPath(ordA.path) === normPath(ordB.path),
    note: normPath(ordA.path) === normPath(ordB.path) ? '短数字 id 被 {n} 吞并 → 不同订单会被归一为同模板（仅影响 endpoint 分组，不影响身份）' : '保留'
  },
  conclusion: 'IDENT 身份使用 raw path（09 已实现），{n}/{hash} 归一只作用于 endpoint 分组（09 Q4），故身份层不会误吞业务 id；{hash} 分支在真实样本中无命中（降级：待真实含长 hash 的 URL 补样）。'
};
require('fs').writeFileSync(require('path').join(__dirname, '..', 'out', 'q3-path-hash.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
