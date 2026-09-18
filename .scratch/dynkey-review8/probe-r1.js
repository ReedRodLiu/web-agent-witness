/*
 * R1：七轮 BLOCK 向量是否真修复 —— 旧构建 39c9332（票 15 原实现）vs HEAD 69d1813。
 * 每个向量独立引擎实例（避免 fail-closed 抛错遮蔽其它向量），判据 = 秘密零明文 + 代理在位。
 * 用法：REV8_SB=<sb> node probe-r1.js [OLD|HEAD]
 */
'use strict';
const { mkEngine, fp } = require('./lib.js');

const S = 'Rk11Zq7xT2mVp';       // 混合大小写不透明（补丁判据的主力形态）
const PH = '13911112222';
const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const HYPH = 'Zq02xK2m-VpR4tYw8';
const HEX24 = 'f3a7b1c9d2e40586a1b2c3d4';
const F = 'Rk11Zq7xT2mVp';

// 每项：{id, label, doc, file, opts, secrets[]}
const V = [];
const push = (id, label, doc, file, opts, secrets) => V.push({ id, label, doc, file, opts, secrets });
const wrapText = (t) => ({ rows: [{ payload: { text: t } }] });
const NETWS = 'evidence/net-ws.ndjson';
const W = { userDataKeys: true, fallbackMedium: 'netBody' };
const WST = { userDataKeys: true, fallbackMedium: 'struct' };

// ---- 轮 1（对象键位四类）
push('r1a', '容器链 sessionMap.user-1001.<S>', wrapText(JSON.stringify({ sessionMap: { 'user-1001': { [S]: {} } } })), NETWS, W, [S]);
push('r1b', '根级 {<S>:…}', wrapText(JSON.stringify({ [S]: { a: 1 } })), NETWS, W, [S]);
push('r1c', '截断副本', wrapText((JSON.stringify({ sessionMap: { [S]: { sid: 1 }, filler: 'x'.repeat(400) } })).slice(0, 200)), NETWS, W, [S]);
push('r1d', 'socket.io 前缀帧', wrapText('42' + JSON.stringify([{ sessionMap: { [S]: {} } }])), NETWS, W, [S]);
// ---- 轮 2（名字位四类）
push('r2a', 'URL query 参数名 ?<S>=1', { pages: [{ repUrl: 'https://f.local/list?' + S + '=1' }] }, 'pages.json', {}, [S]);
push('r2b', 'URL 参数名 内嵌 map 编码态', { rows: [{ url: 'https://f.local/api?data%5BsessionMap%5D%5B' + S + '%5D=1' }] }, 'evidence/network.ndjson', { userDataKeys: true }, [S]);
push('r2c', 'paramKeys[].key', { endpoints: [{ paramKeys: [{ key: 'data[sessionMap][' + S + ']', n: 1 }] }] }, 'endpoints.json', {}, [S]);
push('r2d', 'HTTP 头名 = <S>', { rows: [{ headers: { [S]: 'v' } }] }, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true }, [S]);
push('r2e', 'submit.fields[].name = <S>', { rows: [{ kind: 'action.submit', fields: [{ name: S, value: 'x' }] }] }, 'evidence/actions.ndjson', { userDataKeys: true }, [S]);
push('r2f', 'form/multipart/HTML 属性名', wrapText('a=1&data%5BsessionMap%5D%5B' + S + '%5D=2 name="data[sessionMap][' + S + ']" <div ' + S + '="v">'), NETWS, W, [S]);
// ---- 轮 3（头名 provenance / 分隔符 / 分段 / 内联语法面）
push('r3a', 'query 分隔符 ;|~%20 参数名', { rows: [{ url: 'https://f.local/api?a=1;' + S + '=2' }] }, 'evidence/network.ndjson', { userDataKeys: true }, [S]);
push('r3b', '对象路径分段 配置[<S>]/x-<S>', wrapText(JSON.stringify({ c: { ['配置[' + S + ']']: { a: 1 }, ['x-' + S]: { b: 2 } } })), NETWS, W, [S]);
push('r3c', '内联语法面（数字起始/计算属性/dataset/GraphQL/Content-ID）', wrapText('{sessionMap:{9' + S + ':{}}} ' + "{['" + S + "']:1} el.dataset['" + S + "']=1 query($" + S + ':String) Content-ID: <<' + S + '>>'), NETWS, W, [S]);
// ---- 轮 4（name 位无 value / queryKeys 真形态 / fragment / 文本名字位语法族）
push('r4a', 'name 位无 value 兄弟', { tree: { kids: [{ tag: 'button', name: S }] } }, 'evidence/structs/s.json', WST, [S]);
push('r4b', 'urlPattern.queryKeys[] 真形态', { pages: [{ urlPattern: { queryKeys: ['data[sessionMap][' + S + ']'] } }] }, 'pages.json', {}, [S]);
push('r4c', 'URL fragment 名字位', { rows: [{ url: 'https://f.local/p#a=1&' + S + '=2' }] }, 'evidence/network.ndjson', { userDataKeys: true }, [S]);
push('r4d', '文本名字位语法族（multipart/YAML/XML/Pointer/JSONPath/JS/protobuf）', wrapText('name=' + S + ' ' + S + ' = 1 <' + S + '>x</' + S + '> {"$ref":"#/' + S + '"} $.data.' + S + ' const {' + S + '} = obj `x${' + S + '}y` string ' + S + ' = 1;'), NETWS, W, [S]);
// ---- 轮 5（七清单名字位 / 嵌套 URL / 单字符前缀段 / 相邻语法族）
push('r5a', '七清单名字位', { discovery: [{ name: S, path: 'body>button' }], correlation: { forward: [{ actionName: S }] }, endpoints: [{ triggeredBy: [{ action: S }] }] }, 'coverage.json', {}, [S]);
push('r5b', '嵌套 URL 内层参数名', { rows: [{ url: 'https://f.local/redir?u=' + encodeURIComponent('https://f.local/api?data[sessionMap][' + S + ']=1') }] }, 'evidence/network.ndjson', { userDataKeys: true }, [S]);
push('r5c', '单字符前缀段 配.<S>', wrapText(JSON.stringify({ map: { ['配.' + S]: { a: 1 } } })), NETWS, W, [S]);
push('r5d', 'XML 带属性/PI + CSS @media + JS 名位实参 + 裸 form 项', wrapText('<' + S + ' id="1">x Reflect.set(obj, \'' + S + '\', 1) @media (' + S + ') { } a=1&' + S), NETWS, W, [S]);
// ---- 轮 6（开放集四组）
push('r6a', '内联 CJK 前缀段 data.配.<S>', wrapText('data.配.' + S), NETWS, W, [S]);
push('r6b', 'JSON Pointer 多段 #/<S>/x', wrapText('{"$ref":"#/' + S + '/x"}'), NETWS, W, [S]);
push('r6c', 'CSS 路径段 body>button#<S>', { discovery: [{ name: 'n', path: 'body>button#' + S }] }, 'coverage.json', {}, [S]);
push('r6d', 'INI section 名 + 带引号键', wrapText('[' + S + ']\nkey=1\n"' + S + '" = 1'), NETWS, W, [S]);
// ---- 轮 7（三条收口向量）
push('r7a', '%XX 同串（按 token 让路）', wrapText('note=a%20b cfg ' + S), NETWS, W, [S]);
push('r7b', 'UUID 在路径类字段（整串判定）', { pages: [{ urlPattern: { path: '/' + UUID } }] }, 'pages.json', {}, [UUID]);
push('r7c', '连字符令牌在 CSS 路径（整体代理）', { discovery: [{ path: 'body>div#' + HYPH }] }, 'coverage.json', {}, [HYPH]);
push('r7d', '整叶裸 24-hex 内容副本', wrapText(HEX24), NETWS, W, [HEX24]);
push('r7e', '百分号编码 map key（内容副本面）', wrapText(encodeURIComponent(JSON.stringify({ sessionMap: { [S]: { a: 1 } } }))), NETWS, W, [S]);
push('r7f', '嵌套 URL 内层参数名（内容副本面）', { rows: [{ payload: { text: 'u=' + encodeURIComponent('https://f.local/api?data[sessionMap][' + S + ']=1') } }] }, NETWS, W, [S]);

const out = [];
for (const v of V) {
  const eng = mkEngine();
  let threw = null;
  try { eng.redactDoc(v.doc, v.file, v.opts); } catch (e) { threw = String(e && e.message || e).slice(0, 60); }
  const json = JSON.stringify(v.doc);
  const leaks = v.secrets.filter((s) => json.includes(s));
  const proxied = v.secrets.filter((s) => json.includes(fp(s)));
  out.push({ id: v.id, label: v.label, leak: leaks.length > 0, proxy: proxied.length > 0, logN: eng.log().length, threw, sample: json.slice(0, 110) });
}
let leakN = 0, proxyN = 0, missBoth = [];
for (const r of out) {
  if (r.leak) leakN++; else if (r.proxy) proxyN++;
  if (!r.leak && !r.proxy) missBoth.push(r.id);
  console.log(`${r.id.padEnd(6)} ${(r.leak ? 'LEAK ' : r.proxy ? 'clean' : 'CLEAN?')} log=${String(r.logN).padEnd(3)} ${r.threw ? 'THREW:' + r.threw : ''}  ${r.label}`);
}
console.log(`\nsummary: clean+proxy=${proxyN} LEAK=${leakN} neither=${missBoth.length} [${missBoth.join(',')}] total=${out.length}`);
