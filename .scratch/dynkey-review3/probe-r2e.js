/**
 * probe-r2e.js — R2 补充（修正版）：分段判据/连接符/伪 JSON 键形态；区分 整键代理（KEY-OPAQUE）
 * 与 分段代理，并区分 结构作用域（redactDoc 顶层）与 user-data 作用域（串内/声明式）。
 */
const L = require('./lib.js');
const S = 'Zk9wNb3mQx7V';

function report(label, out, keyCandidates) {
  const clean = !out.includes(S);
  const proxies = keyCandidates.map((k) => k + '→' + (out.includes(L.fp(k)) || out.includes(encodeURIComponent(L.fp(k))) ? 'Y' : 'N')).join(' ');
  console.log((clean ? '[clean] ' : '[LEAK]  ') + label.padEnd(50) + ' ' + proxies + (clean ? '' : '\n         out=' + out.slice(0, 200)));
}
const U = { userDataKeys: true, fallbackMedium: 'netBody' };

console.log('=== A. URL 参数名：连接符形态（整键 vs 分段） ===');
for (const [name, k] of [
  ['点分 data.sessionMap.<S>', 'data.sessionMap.' + S],
  ['下划线 sessionMap_<S>', 'sessionMap_' + S],
  ['连字符 sessionMap-<S>', 'sessionMap-' + S],
  ['括号 items[0][<S>]', 'items[0][' + S + ']'],
  ['括号首段 [<S>][a]', '[' + S + '][a]'],
  ['CJK 前缀 配置[<S>]', '配置[' + S + ']'],
  ['CJK + 点分 配置.<S>', '配置.' + S],
]) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = { url: 'https://f.local/x?' + encodeURIComponent(k) + '=1' };
  eng.redactDoc(doc, 'pages.json', {});
  report('URL 名 ' + name, JSON.stringify(doc), [S, k, k.replace(/\[/g, '[')]);
}

console.log('\n=== B. 文本路径伪 JSON 键形态（未转义无引号键 / 括号键） ===');
for (const [name, text] of [
  ['无引号数字起始 {sessionMap:{9<S>:{}}}', '{sessionMap:{9' + S + ':{}}}'],
  ['无引号括号首段 {<S>[a]:{}}', '{' + S + '[a]:{}}'],
  ['无引号括号尾段 {a[<S>]:{}}', '{a[' + S + ']:{}}'],
  ['引号括号首段 {"[<S>][a]":{}}', '{"[' + S + '][a]":{}}'],
  ['引号括号尾段 {"items[0][<S>]":{}}', '{"items[0][' + S + ']":{}}'],
  ['引号数字起始 {"9<S>":{}}', '{"9' + S + '":{}}'],
  ['引号内 CJK+括号 {"配置[<S>]":{}}', '{"配置[' + S + ']":{}}'],
  ['引号内点分 {"data.sessionMap.<S>":{}}', '{"data.sessionMap.' + S + '":{}}'],
  ['引号内下划线 {"sessionMap_<S>":{}}', '{"sessionMap_' + S + '":{}}'],
]) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', U);
  report('文本键 ' + name, doc.rows[0].payload.text, [S]);
}

console.log('\n=== C. 声明式入口（digest.sample）键位 ===');
for (const [name, make] of [
  ['121 字符键', () => ({ sessionMap: { ['x'.repeat(115) + S]: {} } })],
  ['无容器信号长键', () => ({ ['y'.repeat(110) + S]: { a: 1 } })],
  ['CJK 前缀根级键', () => ({ ['令牌' + S]: { a: 1 } })],
  ['数字起始根级键', () => ({ ['9' + S]: { a: 1 } })],
]) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = make();
  eng.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  report('声明式 ' + name, JSON.stringify(doc), [S]);
}

console.log('\n=== D. 数组元素内的 map 键（对象路径） ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: JSON.stringify({ items: [{ [S]: { sid: 1 } }] }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', U);
  report('串内数组内 map 键', doc.rows[0].payload.text, [S]);
}
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { items: [{ [S]: { sid: 1 } }] };
  eng.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  report('声明式数组内 map 键', JSON.stringify(doc), [S]);
}
