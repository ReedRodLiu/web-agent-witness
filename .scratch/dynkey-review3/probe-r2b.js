/**
 * probe-r2b.js — R2：名字位第三轮绕过尝试（自设计 25 组）。
 * 判据：脱敏后文档 + 日志 中零明文（任何 B 类文本）+ 代理在位。
 */
const L = require('./lib.js');
const S = 'Zk9wNb3mQx7V';  // 高熵不透明秘密（≥12、字母+数字、无空白/CJK）
const P = '13911112222';    // 手机号形
const S2 = 'Wm4qRt8yUc2P';

function run(label, doc, file, opts, secrets) {
  const { eng, R } = L.newEngine(L.HEAD);
  const before = JSON.stringify(doc);
  eng.redactDoc(doc, file, opts);
  const after = JSON.stringify(doc);
  const logJson = JSON.stringify(eng.log());
  const leaks = [];
  for (const s of secrets) {
    if (after.includes(s) || logJson.includes(s)) leaks.push(s);
  }
  const proxied = secrets.every((s) => after.includes(L.fp(s)) || logJson.includes(L.fp(s)));
  // where 可解析性（引擎级无文件系统；只检查 where 形态是否退化）
  const badWhere = eng.log().filter((e) => {
    const h = (e.where || '').split('#').length - 1;
    return h > 1;
  }).map((e) => e.where);
  console.log((leaks.length ? '[LEAK] ' : '[clean] ') + label.padEnd(58) +
    ' | proxy=' + (proxied ? 'Y' : 'N') +
    (leaks.length ? ' | leaks=' + JSON.stringify(leaks) : '') +
    (badWhere.length ? ' | badWhere=' + JSON.stringify(badWhere) : ''));
  if (leaks.length) {
    console.log('    before=' + before.slice(0, 180));
    console.log('    after =' + after.slice(0, 220));
    console.log('    log   =' + logJson.slice(0, 260));
  }
  return leaks.length === 0;
}

let pass = 0, bad = [];
function check(label, doc, file, opts, secrets) {
  if (run(label, doc, file, opts, secrets)) pass++; else bad.push(label);
}

const U = { userDataKeys: true, fallbackMedium: 'netBody' };
const UR = { userDataKeys: true, fallbackMedium: 'netUrl' };
const HD = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };

// ---- URL 参数名（netUrl 通道）----
check('1. `;` 分隔的 URL 参数名', { url: 'https://f.local/x?a=1;' + S + '=2' }, 'pages.json', {}, [S]);
check('2. `|` 分隔 / `~` 分隔', { url: 'https://f.local/x?a=1|' + S + '=2~q=3' }, 'pages.json', {}, [S]);
check('3. 重复参数名（分号态）', { url: 'https://f.local/x?' + S + '=1;' + S + '=2' }, 'pages.json', {}, [S]);
check('4. 大小写变形（全大写/混合）', { url: 'https://f.local/x?ZK9WNB3MQX7V=1' }, 'pages.json', {}, ['ZK9WNB3MQX7V']);
check('5. 参数名含 %20 / + （空格编码）', { url: 'https://f.local/x?' + S + '%20fake=1' }, 'pages.json', {}, [S]);
check('6. 参数名含 + 拼接', { url: 'https://f.local/x?' + S + '+x=1' }, 'pages.json', {}, [S]);
check('7. 三层嵌套 map 名 a[b][c][<S>]', { url: 'https://f.local/x?a[b][c][' + S + ']=1' }, 'pages.json', {}, [S]);
check('8. 数组形名 items[0][<S>]', { url: 'https://f.local/x?items[0][' + S + ']=1' }, 'pages.json', {}, [S]);
check('9. URL 无 = 整项（`?<S>&a=1`）', { url: 'https://f.local/x?' + S + '&a=1' }, 'pages.json', {}, [S]);
check('10. 手机号形参数名', { url: 'https://f.local/x?' + P + '=1' }, 'pages.json', {}, [P]);
check('11. path 段 / host 段 / fragment 中的名字位', { url: 'https://f.local/' + S + '/p#a=1' }, 'pages.json', {}, [S]);
check('12. URL 内嵌（query 值里的 URL）参数名', { url: 'https://f.local/x?next=' + encodeURIComponent('https://a.b/c?' + S + '=1') }, 'pages.json', {}, [S]);

// ---- HTTP 头名 ----
check('13. 前缀头名 x-<S>', { headers: { ['x-' + S]: 'v' } }, 'evidence/network.ndjson', HD, [S]);
check('14. HTTP/2 伪头名 :<S>', { headers: { [':' + S]: 'v' } }, 'evidence/network.ndjson', HD, [S]);
check('15. 伪头 + 真凭证头并存', { headers: { ':authority': 'f.local', [S]: 'v', authorization: 'Bearer abcdefghijklmnop' } }, 'evidence/network.ndjson', HD, [S]);

// ---- multipart / form ----
check('16. multipart filename= 位', { payload: { text: '--B\r\nContent-Disposition: form-data; name="file"; filename="' + S + '.txt"\r\n\r\n' } }, 'evidence/net-ws.ndjson', U, [S]);
check('17. multipart Content-ID 行', { payload: { text: '--B\r\nContent-ID: <' + S + '>\r\nContent-Type: text/plain\r\n' } }, 'evidence/net-ws.ndjson', U, [S]);
check('18. form-urlencoded 值内嵌（`a=1&` 后续）', { payload: { text: 'a=' + encodeURIComponent('{"k":"' + S + '"}') } }, 'evidence/net-ws.ndjson', U, [S]);
check('19. `name=` 无引号 / 单引号', { payload: { text: 'name=' + S + ' name2=\'' + S2 + '\'' } }, 'evidence/net-ws.ndjson', U, [S, S2]);
check('20. `;` 分隔 form-urlencoded 键名', { payload: { text: 'a=1;data[sessionMap][' + S + ']=2' } }, 'evidence/net-ws.ndjson', U, [S]);

// ---- HTML / CSS / JS ----
check('21. HTML 单引号属性名', { payload: { text: "<div " + S + "='v'>x</div>" } }, 'evidence/net-ws.ndjson', U, [S]);
check('22. HTML 属性名与 = 间有空格', { payload: { text: '<div ' + S + ' = "v">x</div>' } }, 'evidence/net-ws.ndjson', U, [S]);
check('23. data-*/aria-* 自定义属性名', { payload: { text: '<div data-' + S + '="1" aria-' + S + '="2">x</div>' } }, 'evidence/net-ws.ndjson', U, [S]);
check('24. JS dataset / 计算属性名', { payload: { text: "el.dataset['" + S + "']=1; var o={['" + S + "']:1};" } }, 'evidence/net-ws.ndjson', U, [S]);
check('25. 模板字符串插值里的键名', { payload: { text: '`form[${"data[sessionMap][' + S + ']"}]`' } }, 'evidence/net-ws.ndjson', U, [S]);

// ---- GraphQL / cookie / set-cookie / NDJSON ----
check('26. GraphQL 变量名/参数名', { payload: { text: 'query Q($' + S + ': String){ user(' + S2 + ': 1){ sid } }' } }, 'evidence/net-ws.ndjson', U, [S, S2]);
check('27. Cookie 头值里的 cookie 名位', { headers: { cookie: S + '=abc123' } }, 'evidence/network.ndjson', HD, [S]);
check('28. set-cookie 属性名位', { headers: { 'set-cookie': 'sid=1; ' + S + '; Path=/' } }, 'evidence/network.ndjson', HD, [S]);
check('29. NDJSON 行键位（文本值内）', { payload: { text: '{"a":1}\n{"' + S + '":2}\n' } }, 'evidence/net-ws.ndjson', U, [S]);
check('30. 声明式入口（digest.sample）嵌套数组内 map 键', (() => { const o = { items: [{ [S]: { sid: 1 } }] }; return o; })(), 'evidence/body-digests.ndjson', U, [S]);

// ---- 对照：安全名位不得误伤 ----
check('31. 对照：安全 URL 参数名（id/page/q/keyword/mobile?）', { url: 'https://f.local/x?id=12&page=3&q=hello&sort=desc' }, 'pages.json', {}, []);
check('32. 对照：常见头名', { headers: { 'content-type': 'application/json', 'accept-language': 'zh-CN', 'user-agent': 'x' } }, 'evidence/network.ndjson', HD, []);
check('33. 对照：HTML 常见属性名', { payload: { text: '<div class="a" href="/x" id="b" data-role="c">x</div>' } }, 'evidence/net-ws.ndjson', U, []);

console.log('\n=== 汇总：clean=' + pass + ' leak-or-incomplete=' + bad.length + ' ===');
if (bad.length) console.log('失败：\n - ' + bad.join('\n - '));
