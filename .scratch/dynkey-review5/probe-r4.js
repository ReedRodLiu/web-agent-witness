/** probe-r4.js — R4 过度改写量化（口径复算）：键总数 vs 被改名键数，结构域 vs user-data 域。 */
const {load,SBX,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const biz = {
  code: 0, message: 'ok', traceId: '9bf1a2c3d4e5f607', data: {
    userId: 'u-10024', orderId: 'A20260917001', uuid: '3f2b7c9d-1a2b-4c3d-8e9f-0a1b2c3d4e5f',
    createdAt: '2026-09-17T10:00:00Z', updatedAt: '2026-09-17T10:01:00Z', rows_2026_09_17: [1],
    deviceMap: { 'device-8f3a1b': { v: 1 }, 'device-9c2d4e': { v: 2 } },
    regionsMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } },
    tokenMap: { 'tok-xyz789': { t: 1 } }, sessionMap: { 'sess-abc123': { s: 1 } },
    profile: { nickname: '张三丰', age: 30 }, phone: '13800000000', email: 'z@example.com', name: '张三丰',
    items: [{ sku: 'X1', qty: 2 }], status: 'paid', mobile: '13911112222', total: 100, pageNum: 1, pageSize: 20,
    secret_channel_alpha: { a: 1 }, abcDEF123456: { z: 1 },
  },
};
function count(o, acc = { n: 0 }, prefix = '') {
  if (o && typeof o === 'object' && !Array.isArray(o)) { for (const [k, v] of Object.entries(o)) { acc.n++; count(v, acc, prefix + k + '.'); } }
  else if (Array.isArray(o)) for (const x of o) count(x, acc, prefix);
  return acc.n;
}
const N = count(biz);
// 结构作用域
{const e=HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));const d=JSON.parse(JSON.stringify(biz));e.redactDoc(d,'coverage.json');
 console.log('[结构域] 键数='+N+' 改名='+e.log().length+' ('+(100*e.log().length/N).toFixed(1)+'%)');}
// user-data 域（同一对象过声明式入口 = 内容副本语义）
{const e=HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));const d=JSON.parse(JSON.stringify(biz));
 e.redactUserDataKeys(d,{file:'evidence/body-digests.ndjson',pointer:'/rows/0/digest/sample',medium:'netBody'});
 const log=e.log();
 console.log('[user-data 域] 键数='+N+' 改名='+log.length+' ('+(100*log.length/N).toFixed(1)+'%)');
 const renamed=[...new Set(log.map(x=>x.where.split('/').pop()))];
 console.log('  被改名键（代理名）数='+renamed.length+' ; 原键名不可恢复（仅指纹）——抽样代理: '+renamed.slice(0,9).join(','));
 console.log('  日志条目 rule 分布 = '+JSON.stringify(log.reduce((a,x)=>{a[x.rule]=(a[x.rule]||0)+1;return a;},{}))); }
// 文档口径复算：同为「67 键 / 9 改名」的样本（第四轮口径）——本样本总数 N 见上
console.log('参考：文档登记 67 键改名 9 = 13.4%');
