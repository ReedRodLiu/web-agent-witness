/**
 * probe-r5c.js — R5 补充（修正）：用 **≥12 字符**（满足 isOpaqueKey）的真实 sha256-8 碰撞对，
 * 测各名字位是否 fail closed。
 */
const crypto = require('crypto');
const L = require('./lib.js');
const h = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);

// 生日攻击：s = 'K' + 11 位数字 → 长度 12、字母+数字、无空白/CJK（满足 isOpaqueKey）
let found = null; const seen = new Map();
for (let i = 0; i < 2000000 && !found; i++) {
  const s = 'K' + String(i).padStart(11, '0');
  const x = h(s);
  if (seen.has(x)) found = [seen.get(x), s, x]; else seen.set(x, s);
}
const [A, B] = found;
console.log('碰撞对 = ' + A + ' / ' + B + ' → sha256:' + found[2] + '   长度=' + A.length + '/' + B.length);
console.log('isOpaqueKey 形态检查：均含字母与数字、无空白 → 会进入改名路径（见下）');

console.log('\n=== ① 头名碰撞（同一对象两个头名） ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { headers: { [A]: 'v1', [B]: 'v2' } };
  let err = null; try { eng.redactDoc(doc, 'evidence/network.ndjson', { headerKeys: true }); } catch (e) { err = e; }
  console.log('threw=' + !!err + '  输出=' + JSON.stringify(doc));
  console.log('  代理数=' + (JSON.stringify(doc).match(/sha256:[0-9a-f]{8}/g) || []).length + '（原 2 个不同头名）） 台账=' + JSON.stringify(eng.log().map((e) => [e.where, e.valueFp])));
}

console.log('\n=== ② 头名植入碰撞（既有代理名 + 触发改名的原键） ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const X = 'Zk9wNb3mQx7V';
  const doc = { headers: { [X]: 'v1', [L.fp(X)]: 'v2' } };
  let err = null; try { eng.redactDoc(doc, 'evidence/network.ndjson', { headerKeys: true }); } catch (e) { err = e; }
  console.log('threw=' + !!err + '  输出=' + JSON.stringify(doc) + '（v1/v2 是否静默合并？）');
}

console.log('\n=== ③ 文本名位碰撞（同文本内两键） ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: 'a=1&' + A + '=2&' + B + '=3' } }] };
  let err = null; try { eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }); } catch (e) { err = e; }
  console.log('threw=' + !!err + '  输出=' + doc.rows[0].payload.text);
}

console.log('\n=== ④ URL 参数名碰撞 ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { url: 'https://f.local/x?' + A + '=1&' + B + '=2' };
  let err = null; try { eng.redactDoc(doc, 'pages.json', {}); } catch (e) { err = e; }
  console.log('threw=' + !!err + '  输出=' + doc.url);
}

console.log('\n=== ⑤ 对象路径对照（应 fail closed） ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { sessionMap: { [A]: 1, [B]: 2 } };
  let err = null; try { eng.redactUserDataKeys(doc, { file: 'e.json', pointer: '/rows/0/sample', medium: 'netBody' }); } catch (e) { err = e; }
  console.log('threw=' + !!err + ' 台账=' + eng.log().length);
}

console.log('\n=== ⑥ 声明式入口两对象（跨对象） ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { items: [{ [A]: 1 }, { [B]: 2 }] };
  let err = null; try { eng.redactUserDataKeys(doc, { file: 'e.json', pointer: '/rows/0/sample', medium: 'netBody' }); } catch (e) { err = e; }
  console.log('threw=' + !!err + ' 输出=' + JSON.stringify(doc) + '（跨对象同代理 → 登记边界）');
}
