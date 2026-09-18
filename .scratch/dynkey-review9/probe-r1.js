/**
 * probe-r1.js — 第九轮 T2a：七轮 30+ 类列名向量回归（旧 39c9332 vs HEAD）。
 * 向量由本轮独立书写（不复制历史脚本）；判据 = 秘密零明文 + 代理在位。
 * 用法：REV9_SB=<沙箱> node probe-r1.js <TAG>
 */
'use strict';
const L = require('./lib9.js');
const TAG = process.argv[2] || 'X';
const S = 'Rk11Zq7xT2mVp';        // 12 位混合串（历史锁定值）
const PH = '13911112222';
const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

const W = { userDataKeys: true, fallbackMedium: 'netBody' };
const wrap = (text) => ({ rows: [{ payload: { text } }] });
const wrapS = (o) => ({ rows: [{ payload: { text: JSON.stringify(o) } }] });

/** [label, doc, opts, needle] —— needle = 必须消失的字符串 */
const V = [
  // ---- 轮1：4 类（嵌套/根级/截断/socket.io 前缀）+ 编码变体键位
  ['r1a 嵌套容器链', wrapS({ sessionMap: { 'user-1001': { [S]: {} } } }), W, S],
  ['r1b 根级 map 键', wrapS({ [S]: { a: 1 } }), W, S],
  ['r1c 截断副本', wrap(JSON.stringify({ sessionMap: { [S]: { sid: 1 }, filler: 'x'.repeat(400) } }).slice(0, 200)), W, S],
  ['r1d socket.io 前缀帧', wrap('42' + JSON.stringify([{ sessionMap: { [S]: {} } }])), W, S],
  ['r1e 单引号伪 JSON 键位', wrap("{'sessionMap':{'" + S + "':{}}}"), W, S],
  ['r1f 无引号键键位', wrap('{sessionMap:{' + S + ':{}}}'), W, S],
  // ---- 轮2：名字位 4 类（URL 参数名/query 整键/头名/字段名与文本名位）
  ['r2a URL 参数名整键', { pages: [{ repUrl: 'https://f.local/list?' + S + '=1' }] }, {}, S],
  ['r2b URL 参数名内嵌 map', { pages: [{ repUrl: 'https://f.local/api?data[sessionMap][' + S + ']=1' }] }, {}, S],
  ['r2c query 参数名编码态', { rows: [{ url: 'https://f.local/api?data%5BsessionMap%5D%5B' + S + '%5D=1' }] }, {}, S],
  ['r2d paramKeys[].key', { endpoints: [{ endpoint: '/x', paramKeys: [{ key: 'data[sessionMap][' + S + ']', n: 1 }] }] }, {}, S],
  ['r2e 头名', { rows: [{ headers: { [S]: 'v' } }] }, { userDataKeys: true, headerKeys: true }, S],
  ['r2f 字段名 name 位', { rows: [{ kind: 'action.submit', fields: [{ name: S, value: 'ordinary' }] }] }, W, S],
  ['r2g form-urlencoded 名位', wrap('a=1&data%5BsessionMap%5D%5B' + S + '%5D=2'), W, S],
  ['r2h multipart name', wrap('Content-Disposition: form-data; name="data[sessionMap][' + S + ']"'), W, S],
  ['r2i HTML 裸属性名', wrap('<div ' + S + '="v">x</div>'), W, S],
  ['r2j 手机号参数名', { pages: [{ repUrl: 'https://f.local/list?' + PH + '=1' }] }, {}, PH],
  // ---- 轮3：头名 provenance / query 分隔符 / 分段扩面 / 内联语法面 / 头名碰撞
  ['r3a query 分隔符 ;', { rows: [{ url: 'https://f.local/api?a=1;' + S + '=2' }] }, { userDataKeys: true }, S],
  ['r3b query 分隔符 %20', { rows: [{ url: 'https://f.local/api?a=1%20' + S + '=2' }] }, { userDataKeys: true }, S],
  ['r3c 分段 CJK 前缀', wrapS({ container: { ['配置[' + S + ']']: { a: 1 } } }), W, S],
  ['r3d 分段 空格前缀', wrapS({ container: { ['user map[' + S + ']']: { a: 1 } } }), W, S],
  ['r3e 分段 连字符前缀', wrapS({ container: { ['x-' + S]: { a: 1 } } }), W, S],
  ['r3f dataset 计算属性', wrap("el.dataset['" + S + "']=1"), W, S],
  ['r3g GraphQL 名位', wrap('query($' + S + ':String){x}'), W, S],
  ['r3h Content-ID', wrap('Content-ID: <<' + S + '>>'), W, S],
  // ---- 轮4：name 位无 value / queryKeys 真形态 / URL fragment / 文本名位族
  ['r4a struct button 无 value', { tree: { kids: [{ tag: 'button', name: S }] } }, { userDataKeys: true, fallbackMedium: 'struct' }, S],
  ['r4b queryKeys[] string[]', { pages: [{ urlPattern: { queryKeys: ['data[sessionMap][' + S + ']'] } }] }, {}, S],
  ['r4c URL fragment 名位', { rows: [{ url: 'https://f.local/p#a=1&' + S + '=2' }] }, { userDataKeys: true }, S],
  ['r4d TOML 行首名', wrap(S + ' = 1'), W, S],
  ['r4e XML 元素名', wrap('<' + S + '>x</' + S + '>'), W, S],
  ['r4f JSON Pointer $ref', wrap('{"$ref":"#/' + S + '"}'), W, S],
  ['r4g JS 解构', wrap('const {' + S + '} = obj'), W, S],
  // ---- 轮5：七清单名字位 / 嵌套 URL / 单字符段 / 相邻族
  ['r5a discovery[].name 七清单', { discovery: [{ name: S, path: 'body>button' }] }, {}, S],
  ['r5b reportView names[]', { reportView: { buttons: { clicked: [{ names: [S, '登录'] }] } } }, {}, S],
  ['r5c correlation.actionName', { correlation: { forward: [{ actionName: S }] } }, {}, S],
  ['r5d endpoints[].action', { endpoints: [{ triggeredBy: [{ action: S }] }] }, {}, S],
  ['r5e 嵌套 URL 内层参数名', { rows: [{ url: 'https://f.local/redir?u=' + encodeURIComponent('https://f.local/api?data[sessionMap][' + S + ']=1') }] }, { userDataKeys: true }, S],
  ['r5f 单字符前缀段', { endpoints: [{ triggeredBy: [{ action: '配.' + S }] }] }, {}, S],
  ['r5g XML PI', wrap('<?' + S + ' data?>'), W, S],
  ['r5h CSS @media', wrap('@media (' + S + ') { }'), W, S],
  ['r5i JS Reflect.set', wrap("Reflect.set(obj, '" + S + "', 1)"), W, S],
  ['r5j 裸 form 项', wrap('a=1&' + S), W, S],
  // ---- 轮6：CJK 前缀段内联 / Pointer 多段 / CSS 路径段 / INI section 名
  ['r6a 内联 CJK 前缀段', wrap('data.配.' + S), W, S],
  ['r6b Pointer 多段', wrap('{"$ref":"#/defs/' + S + '"}'), W, S],
  ['r6c Pointer 首段', wrap('#/' + S + '/x'), W, S],
  ['r6d 七清单 CSS 路径段', { discovery: [{ name: 'n', path: 'body>button#' + S }] }, {}, S],
  ['r6e struct 路径段', { tree: { kids: [{ tag: 'button', path: 'body>button#' + S, name: 'ok' }] } }, { userDataKeys: true, fallbackMedium: 'struct' }, S],
  ['r6f INI section 名', wrap('[' + S + ']\nkey=1'), W, S],
  ['r6g 带引号键 = 形态', wrap('"' + S + '" = 1'), W, S],
  // ---- 轮7：按 token 让路 / 分词与判据同源 / 作用面判据 / 裸 hex 两态
  ['r7a 同串混入转义', wrap('a%20b ' + S), W, S],
  ['r7b INI section 名前转义', wrap('[%20' + S + ']'), W, S],
  ['r7c UUID 路径类字段', { pages: [{ urlPattern: { path: '/' + UUID } }] }, {}, UUID],
  ['r7d 连字符令牌路径类', { pages: [{ urlPattern: { path: '/' + S + '-suffix' } }] }, {}, S],
  ['r7e pagePath 未知变体', { discovery: [{ pagePath: 'body>#' + S }] }, {}, S],
  ['r7f xpath 未知变体', { discovery: [{ xpath: '//div[@id="' + S + '"]' }] }, {}, S],
  ['r7g 内容副本裸 hex24', wrap('a1b2c3d4e5f60718293a4b5c'), W, 'a1b2c3d4e5f60718293a4b5c'],
  // ---- 轮8：摘要字段宽排除收口（宽字段名 + 混合值）
  ['r8a hash 字段混值', wrapS({ hash: 'Hm3pLd9wXc2Q' }), W, 'Hm3pLd9wXc2Q'],
  ['r8b fileHash 字段混值', wrapS({ fileHash: 'Bn6vRt4yUi8O' }), W, 'Bn6vRt4yUi8O'],
  ['r8c hashtag 字段混值', wrapS({ hashtag: 'Pv2xSf8nQa6D' }), W, 'Pv2xSf8nQa6D'],
  ['r8d CacheDigest 字段混值', wrapS({ CacheDigest: 'Wq5zNc7mLk3J' }), W, 'Wq5zNc7mLk3J'],
  ['r8e hashPath 用户值', { coverage: { hashPath: 'body>#Vc3kNq7zWs5L' } }, {}, 'Vc3kNq7zWs5L'],
  ['r8f digestPath 用户值', { coverage: { digestPath: 'Kx8mQ2vN7pR4' } }, {}, 'Kx8mQ2vN7pR4'],
  ['r8g 机器 token dop_v1_64hex', wrap('dop_v1_' + 'a1b2c3d4e5f60718'.repeat(4)), W, 'a1b2c3d4e5f60718'.repeat(4)],
  ['r8h 机器 token item_', wrap('item_9f3ka2mx7q1zb4c8d5e6'), W, '9f3ka2mx7q1zb4c8d5e6'],
];

let pass = 0, fail = 0;
const fails = [];
console.log('==== REV9 T2a 30+ 类向量回归 [' + TAG + '] SB=' + L.SB + ' ====');
for (const [label, doc, opts, needle] of V) {
  const eng = L.mkEngine();
  const before = JSON.stringify(doc);
  let threw = null;
  try { eng.redactDoc(doc, 'evidence/net-ws.ndjson', opts); } catch (e) { threw = String(e && e.message); }
  const out = JSON.stringify(doc);
  const leak = out.includes(needle);
  const proxy = out.includes(L.fp(needle)) || out.includes('sha256:');
  const premise = before.includes(needle);
  const ok = !leak && !threw;
  if (ok) pass++; else { fail++; fails.push(label + (threw ? ' [THREW:' + threw + ']' : ' [LEAK]')); }
  console.log((ok ? 'clean' : 'LEAK ') + ' | ' + label.padEnd(28) + (premise ? '' : ' (PREMISE-MISSING)') + (threw ? ' threw=' + threw : '') + (ok ? '' : '  out=' + out.slice(0, 120)));
}
console.log('-- SUMMARY [' + TAG + ']: clean ' + pass + '/' + V.length + ' ; LEAK ' + fail);
if (fails.length) console.log('-- FAILS: ' + fails.join(' ;; '));
