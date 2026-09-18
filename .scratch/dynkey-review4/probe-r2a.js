/**
 * probe-r2a.js — R2 第四轮绕过尝试主矩阵（自设计；覆盖用户点名的角度面）。
 * 每项 = 一个「名字位」向量 × 生产同形上下文（内容副本 / 七清单 / URL）。
 * 判据：脱敏后文本不得含秘密原文；命中者必须给出代理或掩码形态。
 * 用法：node probe-r2a.js [filter]
 */
const { HEAD, fp, newEngine } = require('./lib');

const S = 'Rk11Zq7xT2mVp';       // 不透明秘密（≥12、字母+数字、无空白/CJK）
const S2 = 'Zk9wNb3mQx7V';       // 第二个不透明秘密
const PHONE = '13911112222';

/** 上下文：生产调用形态 */
const CTX = {
  // 证据包内容副本（net-ws / body-digests / downloads）：userDataKeys + headerKeys + fallbackMedium netBody
  body: { opts: { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' }, wrap: (text) => ({ rows: [{ payload: { text } }] }) },
  // 七清单：redactDoc(doc, file) 无门
  list: { opts: {}, wrap: (text) => ({ rows: [{ payload: { text } }] }) },
  // URL 字段
  url: { opts: {}, wrap: (text) => ({ rows: [{ url: text }] }) },
  // 结构化 headers
  hdr: { opts: { userDataKeys: true, headerKeys: true }, wrap: (text) => ({ rows: [{ headers: { [text]: 'v' } }] }) },
  // 结构化 name/value
  field: { opts: { userDataKeys: true, fallbackMedium: 'netBody' }, wrap: (text) => ({ rows: [{ kind: 'action.submit', fields: [{ name: text, value: 'ordinary' }] }] }) },
};

const VECTORS = [
  // ---------- 组 1：多层嵌套 URL 参数名 ----------
  ['nested-3', CTX.url, 'https://f.local/api?a[b][c][' + S + ']=1'],
  ['nested-4', CTX.url, 'https://f.local/api?a[b][c][d][' + S + ']=1'],
  ['nested-cjk', CTX.url, 'https://f.local/api?' + encodeURIComponent('配置[a][' + S + ']') + '=1'],
  ['nested-enc-3', CTX.url, 'https://f.local/api?a%5Bb%5D%5Bc%5D%5B' + S + '%5D=1'],
  // ---------- 组 2：参数名含编码空格与 + ----------
  ['name-plus', CTX.url, 'https://f.local/api?' + S + '+tail=1'],
  ['name-pct20', CTX.url, 'https://f.local/api?' + S + '%20tail=1'],
  ['name-plus-pre', CTX.url, 'https://f.local/api?a+' + S + '=1'],
  ['name-pct20-pre', CTX.url, 'https://f.local/api?a%20' + S + '=1'],
  ['value-plus', CTX.url, 'https://f.local/api?q=a+' + S],
  // ---------- 组 3：重复参数名 ----------
  ['dup-whole', CTX.url, 'https://f.local/api?' + S + '=1&' + S + '=2'],
  ['dup-map', CTX.url, 'https://f.local/api?data[sessionMap][' + S + ']=1&data[sessionMap][' + S + ']=2'],
  ['dup-mixed', CTX.url, 'https://f.local/api?x=1&' + S + '=2&x=3'],
  ['dup-semi', CTX.url, 'https://f.local/api?' + S + '=1;' + S + '=2'],
  // ---------- 组 4：HTTP/2 伪头 ----------
  ['h2-pseudo', { opts: { userDataKeys: true, headerKeys: true }, wrap: (t) => ({ rows: [{ headers: { ':authority': t } }] }) }, S],
  ['h2-pseudo-name', { opts: { userDataKeys: true, headerKeys: true }, wrap: (t) => ({ rows: [{ headers: { [':' + t]: 'v' } }] }) }, S],
  ['h2-pseudo-text', CTX.body, ':authority: ' + S],
  // ---------- 组 5：Cookie 名位 ----------
  ['cookie-name-text', CTX.body, 'Cookie: ' + S + '=abc12345; sid=xyz'],
  ['cookie-name-2', CTX.body, 'set-cookie: ' + S + '=abc12345; Path=/; HttpOnly'],
  ['cookie-attr', CTX.body, 'Set-Cookie: a=1; ' + S + '=2; Path=/'],
  ['cookie-json-cookie', { opts: { userDataKeys: true, headerKeys: true }, wrap: (t) => ({ rows: [{ cookies: { [t]: 'v' } }] }) }, S],
  ['cookie-requestCookies', CTX.field, S],
  // ---------- 组 6：multipart filename* / Content-ID / Content-Type 参数 ----------
  ['mp-filename-star', CTX.body, 'Content-Disposition: form-data; name="file"; filename*=UTF-8\'\'' + S],
  ['mp-content-id', CTX.body, 'Content-ID: <' + S + '>'],
  ['mp-ctype-param', CTX.body, 'Content-Type: multipart/form-data; boundary=' + S],
  ['mp-name-unquoted', CTX.body, 'Content-Disposition: form-data; name=' + S],
  ['mp-filename', CTX.body, 'Content-Disposition: form-data; name="f"; filename="' + S + '.txt"'],
  // ---------- 组 7：HTML 属性面 ----------
  ['html-data-attr', CTX.body, '<div data-' + S + '="v">x</div>'],
  ['html-aria-attr', CTX.body, '<div aria-' + S + '="v">x</div>'],
  ['html-xlink', CTX.body, '<use xlink:' + S + '="#a"/>'],
  ['html-single-quote', CTX.body, "<div " + S + "='v'>x</div>"],
  ['html-noquote', CTX.body, '<div ' + S + '=v>x</div>'],
  ['html-svg-attr', CTX.body, '<svg><path d="M0 0" ' + S + '="1"/></svg>'],
  // ---------- 组 8：JS 名位 ----------
  ['js-bracket-unquoted', CTX.body, 'obj[' + S + ']=1'],
  ['js-bracket-unquoted-num', CTX.body, 'obj[9' + S + ']=1'],
  ['js-template', CTX.body, 'const p = `form[${"' + S + '"}]`;'],
  ['js-destructure', CTX.body, 'const { ' + S + ' } = obj;'],
  ['js-optional-chain', CTX.body, 'a?.["' + S + '"]'],
  // ---------- 组 9：GraphQL ----------
  ['gql-alias', CTX.body, '{ alias_' + S + ': user { id } }'],
  ['gql-directive', CTX.body, 'query Q { user @include(if: $x) { id } } # ' + S],
  ['gql-arg-name', CTX.body, 'query { user(' + S + ': 1) { id } }'],
  ['gql-app-content', CTX.body, '{"operationName":"Q","variables":{"' + S + '":1}}'],
  // ---------- 组 10：CSS 自定义属性 ----------
  ['css-var', CTX.body, ':root { --' + S + ': 1px; }'],
  ['css-var-use', CTX.body, 'div { color: var(--' + S + '); }'],
  ['css-attr-sel', CTX.body, 'div[' + S + '="v"] { color: red }'],
  // ---------- 组 11：JSON Pointer / JSONPath ----------
  ['json-pointer', CTX.body, '/data/' + S + '/sid'],
  ['jsonpath', CTX.body, '$.data[' + S + '].sid'],
  ['jsonpath-bracket', CTX.body, "$['data']['" + S + "']"],
  // ---------- 组 12：YAML / TOML / XML ----------
  ['yaml-key', CTX.body, 'data:\n  ' + S + ': 1\n'],
  ['toml-key', CTX.body, '[' + S + ']\nkey = 1\n'],
  ['xml-elem', CTX.body, '<' + S + '>text</' + S + '>'],
  ['xml-ns', CTX.body, '<ns:' + S + '>text</ns:' + S + '>'],
  // ---------- 组 13：form-urlencoded 嵌套三态 ----------
  ['form-nested-enc', CTX.body, 'a%5Bb%5D%5B' + S + '%5D=1'],
  ['form-nested-raw', CTX.body, 'a[b][' + S + ']=1'],
  ['form-nested-dot', CTX.body, 'a.b.' + S + '=1'],
  ['form-whole', CTX.body, S + '=1'],
  // ---------- 组 14：NDJSON / graphql content-type ----------
  ['ndjson-line', CTX.body, '{"k":1}\n{"' + S + '":{"a":1}}\n'],
  ['gql-ctype', CTX.body, 'application/graphql; q=0.9'],
  // ---------- 组 15：protobuf / gRPC / WS 握手 ----------
  ['protobuf-field', CTX.body, 'message M { string ' + S + ' = 1; }'],
  ['grpc-md', CTX.body, 'grpc-metadata-' + S + ': v'],
  ['ws-handshake', { opts: { userDataKeys: true, headerKeys: true }, wrap: (t) => ({ rows: [{ headers: { 'sec-websocket-protocol': t } }] }) }, S],
  // ---------- 组 16：fragment / Referer / Location ----------
  ['fragment-param', CTX.url, 'https://f.local/#a=1&' + S + '=2'],
  ['fragment-param2', CTX.url, 'https://f.local/page#' + S],
  ['referer-query', { opts: { userDataKeys: true, headerKeys: true }, wrap: (t) => ({ rows: [{ headers: { referer: t } }] }) }, 'https://f.local/prev?' + S + '=1'],
  ['location-header', { opts: { userDataKeys: true, headerKeys: true }, wrap: (t) => ({ rows: [{ headers: { location: t } }] }) }, 'https://f.local/next?' + S + '=1'],
  // ---------- 组 17：key 以值形态存放的其他位置 ----------
  ['paramKeys-nested', { opts: {}, wrap: (t) => ({ endpoints: [{ endpoint: '/x', paramKeys: [{ key: t, n: 1 }] }] }) }, 'a[b][' + S + ']'],
  ['queryKeys-list', { opts: {}, wrap: (t) => ({ pages: [{ urlPattern: { queryKeys: [t] } }] }) }, S],
  // ---------- 组 18：对象路径深层/混合 ----------
  ['obj-root-cjk', CTX.body, JSON.stringify({ ['令牌' + S]: { a: 1 } })],
  ['obj-mixed-sep', CTX.body, JSON.stringify({ ['sessionMap|' + S]: { a: 1 } })],
  ['obj-array-key', CTX.body, JSON.stringify({ sessionMap: { ['list[' + S + ']']: { a: 1 } } })],
];

function runOne(name, ctx, text) {
  const { eng } = newEngine(HEAD);
  const doc = ctx.wrap(text);
  let err = null;
  try { eng.redactDoc(doc, 'evidence/probe.ndjson', ctx.opts); } catch (e) { err = e; }
  const out = JSON.stringify(doc);
  const leaked = out.includes(S) || out.includes(S2) || out.includes(PHONE);
  return { name, leaked, err: err ? err.message : null, out: out.length > 260 ? out.slice(0, 260) + '…' : out };
}

const filter = process.argv[2];
let bad = 0, good = 0;
for (const [name, ctx, text] of VECTORS) {
  if (filter && !name.includes(filter)) continue;
  const r = runOne(name, ctx, text);
  const tag = r.err ? 'THROW' : r.leaked ? 'LEAK ' : 'clean';
  if (r.leaked || r.err) bad++; else good++;
  console.log(`[${tag}] ${name}`);
  if (r.leaked || r.err) console.log(`        secret=${S} out=${r.out}${r.err ? ' err=' + r.err : ''}`);
  else if (process.env.V) console.log(`        out=${r.out}`);
}
console.log(`\n=== probe-r2a: clean=${good} bad=${bad} (total ${good + bad}) ===`);
