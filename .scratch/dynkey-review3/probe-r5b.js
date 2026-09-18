/**
 * probe-r5b.js — R5 补充：名字位（头名/文本名位/URL 名位）的碰撞行为——是否 fail closed？
 * 用真实 sha256-8 碰撞对 K58387/K183074（前一轮已复核的同一对，本脚本独立复算）。
 */
const crypto = require('crypto');
const L = require('./lib.js');

const h = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);
// 独立复算碰撞对
let found = null; const seen = new Map();
for (let i = 0; i < 3000000 && !found; i++) { const s = 'Q' + i; const x = h(s); if (seen.has(x)) found = [seen.get(x), s, x]; else seen.set(x, s); }
const [A, B] = found;
console.log('自算碰撞对 = ' + A + ' / ' + B + ' → ' + 'sha256:' + found[2]);

console.log('\n=== ① 对象路径（renameDynamicKeysOf）：已知 fail closed ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { sessionMap: { [A]: 1, [B]: 2 } };
  const before = JSON.stringify(doc);
  let err = null; try { eng.redactUserDataKeys(doc, { file: 'e.json', pointer: '/rows/0/sample', medium: 'netBody' }); } catch (e) { err = e; }
  console.log('threw=' + !!err + ' 对象不变=' + (JSON.stringify(doc) === before) + ' 台账=' + eng.log().length);
}

console.log('\n=== ② 头名（walk headerScope 分支）：碰撞是否 fail closed？ ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { headers: { [A]: 'v1', [B]: 'v2' } };
  let err = null; try { eng.redactDoc(doc, 'evidence/network.ndjson', { headerKeys: true }); } catch (e) { err = e; }
  console.log('threw=' + !!err + '  输出=' + JSON.stringify(doc) + '  台账=' + JSON.stringify(eng.log().map((e) => [e.where, e.valueFp])));
  console.log('  ⇒ 原位覆盖（后写覆盖前写）=' + (JSON.stringify(doc).match(/sha256:[0-9a-f]{8}/g) || []).length + ' 个代理，原始 2 个键');
}

console.log('\n=== ③ 文本名位（k=v）：碰撞 ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: 'a=1&' + A + '=2&' + B + '=3' } }] };
  let err = null; try { eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }); } catch (e) { err = e; }
  console.log('threw=' + !!err + '  输出=' + doc.rows[0].payload.text);
}

console.log('\n=== ④ URL 参数名：碰撞 ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { url: 'https://f.local/x?' + A + '=1&' + B + '=2' };
  let err = null; try { eng.redactDoc(doc, 'pages.json', {}); } catch (e) { err = e; }
  console.log('threw=' + !!err + '  输出=' + doc.url);
}

console.log('\n=== ⑤ 声明式入口深递归：碰撞（应 fail closed） ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { items: [{ [A]: 1 }, { [B]: 2 }] };
  let err = null; try { eng.redactUserDataKeys(doc, { file: 'e.json', pointer: '/rows/0/sample', medium: 'netBody' }); } catch (e) { err = e; }
  console.log('threw=' + !!err + '  输出=' + JSON.stringify(doc));
}
