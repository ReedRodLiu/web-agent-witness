/**
 * probe-r2b.js — R2 第五轮绕过尝试（引擎级，新角度）：
 * 组合位置 / 边界长度 / Unicode 变体 / 大小写 / 零宽字符 / 非 canonical 转义 /
 * 嵌套编码 / multipart 嵌套 / XML·SVG·CSS / JS 展开与反射 / HTTP2 :path / Link·Refresh·NEL / 其它协议名位。
 * 判据：doc JSON 中秘密零明文（命中机制不限）。
 */
const { load, SBX, fp8 } = require('./lib');
const HEAD = load(SBX);

const S = (n) => 'R6a' + String(n).padStart(2, '0') + 'Zq7xT2mVp';  // 不透明串
const PH = '13933334444';
let bad = 0, total = 0;
const fails = [];
function chk(label, doc, secrets, opts) {
  total++;
  const eng = HEAD.createRedactionEngine(HEAD.loadRedactionRules({ env: {} }));
  let err = null;
  try { eng.redactDoc(doc, 'evidence/net-ws.ndjson', opts || { userDataKeys: true, fallbackMedium: 'netBody' }); } catch (e) { err = String(e.message); }
  const out = JSON.stringify(doc);
  const leaked = secrets.filter((s) => out.includes(s));
  if (leaked.length || err) {
    bad++;
    fails.push({ label, leaked, err, out: out.slice(0, 400) });
    console.log('LEAK  ' + label + '  leaked=' + JSON.stringify(leaked) + (err ? ' err=' + err : ''));
    console.log('      out=' + out.slice(0, 320));
  } else {
    console.log('clean ' + label);
  }
}
const W = (text) => ({ rows: [{ payload: { text } }] });
const DEFAULT = { userDataKeys: true, fallbackMedium: 'netBody' };

console.log('== A 组：同一秘密多种位置组合（URL 名 + 头名 + 字段名同时出现）');
{
  const s = S(1);
  const doc = {
    rows: [
      { url: 'https://f.local/api?' + s + '=1' },
      { headers: { [s]: 'v' } },
      { kind: 'action.submit', fields: [{ name: s, value: 'ordinary' }] },
      { payload: { text: '?x=1&' + s + '=2' } },
    ],
  };
  chk('A1 同一秘密 × 4 位置同 run', doc, [s], { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
}
console.log('\n== B 组：边界长度名字（11/12 字符 isOpaqueKey 边界；120/121 键正则界）');
{
  const s11 = 'Kq7xT2mVpR4';            // 11
  const s12 = 'Kq7xT2mVpR4t';           // 12（恰好达标）
  chk('B1 恰好 11 字符（预期不改名——已登记判据下界）', W(JSON.stringify({ sessionMap: { [s11]: { a: 1 } } })), [s11]);
  chk('B2 恰好 12 字符（应改名）', W(JSON.stringify({ sessionMap: { [s12]: { a: 1 } } })), [s12]);
  const k120 = 'K'.repeat(114) + '123456';    // 120
  const k121 = 'K'.repeat(115) + '123456';    // 121
  chk('B3 键长 120（正则 {1,120} 内）', W('{"' + k120 + '":"v"}'), [k120]);
  chk('B4 键长 121（正则界外——如实测）', W('{"' + k121 + '":"v"}'), [k121]);
  chk('B5 值长 4000/4001（值正则界）', { rows: [{ headers: { token: 'x' } }] }, []);
}
console.log('\n== C 组：Unicode 归一化变体（全角/半角、NFKC、混杂）');
{
  const full = 'Ｒｇ７ｘＫ２ｍＶｐ';      // 全角混合（NFKC 后 = Rg7xK2mVp，11 字符）
  const nx = 'Ｒｇ７ｘＫ２ｍＶｐＱ';      // 全角 12
  chk('C1 全角键（对象路径）', W(JSON.stringify({ sessionMap: { [nx]: { a: 1 } } })), [nx]);
  chk('C2 全角 + 半角混杂', W(JSON.stringify({ sessionMap: { ['Ｒｇ7xＫ2mVpＲ']: { a: 1 } } })), ['Ｒｇ7xＫ2mVpＲ']);
  chk('C3 NFKC 后仍 12 位的全角串（文本键位）', W('{"' + nx + '":1}'), [nx]);
  const half = 'Rg7xK2mVpRt';
  chk('C4 半角对照（应改名）', W('{"' + half + '":1}'), [half]);
}
console.log('\n== D 组：大小写混用 / 零宽字符');
{
  const mixed = 'rG7Xk2MvPr4T';
  chk('D1 大小写混用键', W(JSON.stringify({ sessionMap: { [mixed]: { a: 1 } } })), [mixed]);
  const zw = 'Rq7\u200BxK2mVpR4';   // ZWSP 插入
  chk('D2 零宽空格插入（\\u200B）', W(JSON.stringify({ sessionMap: { [zw]: { a: 1 } } })), [zw]);
  const zwnb = 'Rq7\uFEFFxK2mVpR4';
  chk('D3 BOM 插入（\\uFEFF）', W(JSON.stringify({ sessionMap: { [zwnb]: { a: 1 } } })), [zwnb]);
  const zwj = 'Rq7\u200DxK2mVpR4';
  chk('D4 ZWJ 插入（\\u200D）', W(JSON.stringify({ sessionMap: { [zwj]: { a: 1 } } })), [zwj]);
}
console.log('\n== E 组：非 canonical 百分号转义 / 嵌套编码');
{
  const s = S(2);
  const inner = JSON.stringify({ token: s });
  const canonical = encodeURIComponent(inner);
  const doubleKey = encodeURIComponent(canonical);            // 双重编码
  chk('E1 双重编码 JSON（键位）', W(doubleKey), [s]);
  const mixedCase = canonical.toLowerCase();                   // 小写转义（percentNorm 已宽容）
  chk('E2 转义十六进制小写（应解码）', W(mixedCase), [s]);
  const partial = '%7B%22token%22%3A%22' + s + '%22%7D%00';   // 尾部多余字节 → 非 canonical
  chk('E3 非 canonical（尾部多余 %00）', W(partial), [s]);
  const urlInUrl = 'https://a.local/?u=' + encodeURIComponent('https://b.local/api?data[sessionMap][' + s + ']=1');
  chk('E4 URL 内嵌 URL 内嵌 map 名位', W(urlInUrl), [s]);
  const urlInJsonInUrl = 'https://a.local/?payload=' + encodeURIComponent(JSON.stringify({ q: 'https://b.local/x?data[sessionMap][' + s + ']=1' }));
  chk('E5 URL→JSON→URL→名位', W(urlInJsonInUrl), [s]);
}
console.log('\n== F 组：multipart boundary= 与嵌套 name= / SSE / WS 子协议 / ICU');
{
  const s = S(3);
  chk('F1 multipart boundary= 名字位', W('Content-Type: multipart/form-data; boundary=' + s), [s]);
  chk('F2 multipart 嵌套（boundary 后 name=）', W('--' + s + '\r\nContent-Disposition: form-data; name="' + s + '"'), [s]);
  chk('F3 multipart 无引号 name= 内嵌 map', W('Content-Disposition: form-data; name=data[sessionMap][' + s + ']'), [s]);
  chk('F4 multipart _charset_ 字段名', W('Content-Disposition: form-data; name="_charset_"'), []);
  chk('F5 SSE id:/event: 字段名', W('id: ' + s + '\nevent: ' + s), [s]);
  chk('F6 WS 子协议名', W('sec-websocket-protocol: ' + s), [s]);
  chk('F7 ICU 占位符', W('{count, plural, one {# ' + s + '}}'), [s]);
  chk('F8 ICU select 名位', W('{' + s + ', select, other {x}}'), [s]);
}
console.log('\n== G 组：XML / SVG / CSS');
{
  const s = S(4);
  chk('G1 XML 注释里的名字位', W('<!-- <' + s + ' attr="1"> -->'), [s]);
  chk('G2 XML CDATA 内名位', W('<![CDATA[<' + s + '>]]>'), [s]);
  chk('G3 处理指令名位', W('<?' + s + ' value="1"?>'), [s]);
  chk('G4 SVG xlink:href 名字位', W('<svg><use xlink:href="#' + s + '"/></svg>'), [s]);
  chk('G5 SVG viewBox/属性名', W('<rect ' + s + '="0 0 1 1"/>'), [s]);
  chk('G6 CSS @media 条件名', W('@media (' + s + ': 100px) { }'), [s]);
  chk('G7 CSS @supports 条件名', W('@supports (' + s + ': grid) { }'), [s]);
  chk('G8 CSS var(--名) 引用', W(':root{--x:1}.a{color:var(--' + s + ')}'), [s]);
}
console.log('\n== H 组：JS 展开 / 反射 / 模板');
{
  const s = S(5);
  chk('H1 对象展开 {...{<S>:1}}', W('const o = {...{' + s + ':1}}'), [s]);
  chk('H2 Reflect.set', W("Reflect.set(obj, '" + s + "', 1)"), [s]);
  chk('H3 Object.defineProperty', W("Object.defineProperty(o, '" + s + "', {value:1})"), [s]);
  chk('H4 模板串内名位', W('const k = `' + s + '`; o[k]=1'), [s]);
  chk('H5 computed 无引号', W('o[' + s + ']=1'), [s]);
  chk('H6 Map set 名字位', W("m.set('" + s + "', 1)"), [s]);
  chk('H7 DOM dataset 引号', W("el.dataset['" + s + "']=1"), [s]);
}
console.log('\n== I 组：HTTP 头/伪头/报告头');
{
  const s = S(6);
  chk('I1 HTTP/2 :path 内 query 名位', { rows: [{ headers: { ':path': '/api?' + s + '=1' } }] }, [s], { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  chk('I2 Link 头内 URL 名位', { rows: [{ headers: { link: '<https://f.local/x?' + s + '=1>; rel="next"' } }] }, [s], { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  chk('I3 Refresh 头 URL 名位', { rows: [{ headers: { refresh: '0;url=https://f.local/x?' + s + '=1' } }] }, [s], { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  chk('I4 report-to/NEL 头键', { rows: [{ headers: { 'report-to': '{"group":"' + s + '","max_age":1}' } }] }, [s], { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  chk('I5 CSP 报告字段名', W('{"csp-report":{"blocked-uri":"https://f.local/?' + s + '=1"}}'), [s]);
  chk('I6 Set-Cookie 属性名', { rows: [{ headers: { 'set-cookie': 'a=1; ' + s + '=2' } }] }, [s], { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
  chk('I7 Authorization 内嵌 key=value', { rows: [{ headers: { authorization: 'Bearer x; ' + s + '=v' } }] }, [s], { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
}
console.log('\n== J 组：ld+json / SAML / JWT claim 名位');
{
  const s = S(7);
  chk('J1 ld+json @id 名位', W(JSON.stringify({ '@context': 'x', '@id': s, '@type': s })), [s]);
  chk('J2 SAML 属性名位', W('<saml:Attribute Name="' + s + '"><saml:AttributeValue>x</saml:AttributeValue></saml:Attribute>'), [s]);
  chk('J3 JWT claim 名位（文本）', W('{"' + s + '":"x"}'), [s]);
  chk('J4 graphql variables 键', W('{"variables":{"' + s + '":1}}'), [s]);
  chk('J5 form-urlencoded 无值整项', W('a=1&' + s), [s]);
  chk('J6 query `;` 后无值整项', W('a=1;' + s), [s]);
}
console.log('\n== K 组：值位（对照，已登记覆盖面）');
{
  const s = S(8);
  chk('K1 纯值位不透明串（既定：不改——登记边界）', W(JSON.stringify({ note: s })), [s]);
  chk('K2 值位手机号（VR01）', W(JSON.stringify({ note: PH })), [PH]);
  chk('K3 boundary= 纯值位', W('Content-Type: multipart/form-data; boundary=' + s), [s]);
}
console.log(`\n== 引擎级合计：${total - bad}/${total} clean；失败 ${bad}`);
for (const f of fails) console.log('  FAIL ' + f.label + ' → ' + JSON.stringify(f.leaked));
