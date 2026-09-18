/**
 * probe-r2d.js — R2 补充：分段判据形态面（`.` / `_` / `-` 连接）、数组下标名、以及值形态/不透明
 * 判据在名字位的边界（含数值前缀、CJK 拼接、前缀/后缀变形）。
 */
const L = require('./lib.js');
const S = 'Zk9wNb3mQx7V';

function one(label, doc, file, opts) {
  const { eng } = L.newEngine(L.HEAD);
  eng.redactDoc(doc, file, opts);
  const out = JSON.stringify(doc);
  const clean = !out.includes(S);
  const proxy = out.includes(L.fp(S)) || out.includes(encodeURIComponent(L.fp(S)));
  console.log((clean ? '[clean] ' : '[LEAK]  ') + label.padEnd(56) + ' proxy=' + (proxy ? 'Y' : 'N') + (clean ? '' : '  out=' + out.slice(0, 150)));
}
const U = { userDataKeys: true, fallbackMedium: 'netBody' };

console.log('=== 分段判据：连接符形态（URL 参数名） ===');
one('1. 点分 data.sessionMap.<S>', { url: 'https://f.local/x?data.sessionMap.' + S + '=1' }, 'pages.json', {});
one('2. 下划线分 sessionMap_' + '<S>', { url: 'https://f.local/x?sessionMap_' + S + '=1' }, 'pages.json', {});
one('3. 连字符分 sessionMap-<S>', { url: 'https://f.local/x?sessionMap-' + S + '=1' }, 'pages.json', {});
one('4. 点分编码态', { url: 'https://f.local/x?' + encodeURIComponent('data.sessionMap.' + S) + '=1' }, 'pages.json', {});
one('5. 下划线编码态', { url: 'https://f.local/x?' + encodeURIComponent('sessionMap_' + S) + '=1' }, 'pages.json', {});
one('6. 数组下标 items[0][<S>]', { url: 'https://f.local/x?items[0][' + S + ']=1' }, 'pages.json', {});
one('7. 数值前缀 9abc[S]（无引号键正则起始限制）', { payload: { text: '{sessionMap:{9' + S + ':{}}}' } }, 'evidence/net-ws.ndjson', U);
one('8. CJK 前缀 + 秘密：令牌<S>', { payload: { text: '{"sessionMap":{"令牌' + S + '":{}}}' } }, 'evidence/net-ws.ndjson', U);
one('9. 秘密 + CJK 后缀：<S>令牌', { payload: { text: '{"sessionMap":{"' + S + '令牌":{}}}' } }, 'evidence/net-ws.ndjson', U);
one('10. 秘密在括号第一段：[<S>][a]', { payload: { text: '{' + S + '[a]:{}}' } }, 'evidence/net-ws.ndjson', U);
one('11. 121 字符键（对象路径）', { sessionMap: { ['x'.repeat(115) + S]: {} } }, 'evidence/body-digests.ndjson', U);
console.log('  注 11 为对象路径（声明式）——走动态键判据，不受文本量词限制');

console.log('\n=== 文本路径量词边界（截断文本内 121+ 字符键名） ===');
{
  const longKey = 'x'.repeat(110) + S;
  one('12. 文本内 121 字符键位（双引号）', { payload: { text: '{"' + longKey + '":{}}' } }, 'evidence/net-ws.ndjson', U);
}
console.log('\n=== 数值/特殊前缀名（值形态判据边界） ===');
one('13. 手机号前后缀：a13911112222b', { url: 'https://f.local/x?a13911112222b=1' }, 'pages.json', {});
one('14. 手机号 + 数字前缀（9 位数字+手机号）', { url: 'https://f.local/x?9' + '13911112222' + '=1' }, 'pages.json', {});
