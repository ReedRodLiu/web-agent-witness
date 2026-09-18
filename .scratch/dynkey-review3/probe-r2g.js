/**
 * probe-r2g.js — R2 收尾：URL 字段形态矩阵（URL 型键走 redactUrlString）与重复参数名。
 */
const L = require('./lib.js');
const S = 'Zk9wNb3mQx7V';
const cases = [
  ['`&` 分隔（基线，整键）', 'https://f.local/x?' + S + '=1&b=2'],
  ['重复整键参数名（&）', 'https://f.local/x?' + S + '=1&' + S + '=2'],
  ['重复整键参数名（;）', 'https://f.local/x?' + S + '=1;' + S + '=2'],
  ['`;` 分隔（第二项名=秘密）', 'https://f.local/x?a=1;' + S + '=2'],
  ['`;` 前置编码', 'https://f.local/x?a=1%3B' + S + '=2'],
  ['`|` 分隔', 'https://f.local/x?a=1|' + S + '=2'],
  ['`~` 分隔', 'https://f.local/x?a=1~' + S + '=2'],
  ['`%20` 混入名字', 'https://f.local/x?' + S + '%20t=1'],
  ['名字含 `+`', 'https://f.local/x?' + S + '+t=1'],
  ['无 `=` 整项（& 连接）', 'https://f.local/x?' + S + '&b=2'],
  ['fragment 中的名字位', 'https://f.local/x#a=1&' + S + '=2'],
  ['path 段（非名字位，值形态通道）', 'https://f.local/' + S + '/x'],
  ['host 段', 'https://' + S.toLowerCase() + '.local/x'],
  ['query 值内 URL（双重编码）', 'https://f.local/x?next=' + encodeURIComponent('https://a.b/c?' + S + '=1')],
  ['query 值内 URL（原样）', 'https://f.local/x?next=https://a.b/c?' + S + '=1'],
];
for (const [name, url] of cases) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = { url };
  eng.redactDoc(doc, 'pages.json', {});
  const log = eng.log();
  const badWhere = log.filter((e) => e.where.split('#').length - 1 > 1).length;
  console.log((doc.url.includes(S) ? '[LEAK]  ' : '[clean] ') + name.padEnd(34) + ' 日志=' + log.length + (badWhere ? ' where畸形=' + badWhere : '') + (doc.url.includes(S) ? '  out=' + doc.url : ''));
}

console.log('\n=== 可解析性对照（redactUrlString 命中 vs 文本名位命中） ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { url: 'https://f.local/x?' + S + '=1' };
  eng.redactDoc(doc, 'pages.json', {});
  console.log('URL 命中 where = ' + JSON.stringify(eng.log().map((e) => e.where)));
}
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: 'a=1&' + S + '=2' } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('文本名位 where = ' + JSON.stringify(eng.log().map((e) => e.where)));
}
