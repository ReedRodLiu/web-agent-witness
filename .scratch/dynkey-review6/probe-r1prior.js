/* R1: independent reproduction of the 23 prior-round BLOCK vectors, OLD(39c9332) vs HEAD(f9893c4)
   Synthetic raw through the production entry point runOrganize; scan analysis/ + bundle/. */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const fp = L.fp;

const SB_OLD = 'D:/development/dynkey-review6-old';
const BASE = 1788416000000;
const OPEN = 'Rk11Zq7xT2mVp';   // prior rounds' opaque secret

// 23 vectors from the 5 rounds (organized by round & family)
const V = [
  // round 1 (4 families)
  { r: 1, n: '嵌套容器链 sessionMap.user-1001.<S>', kind: 'objkey' },
  { r: 1, n: '根级 {<S>:{}}', kind: 'objkey' },
  { r: 1, n: '截断副本 (键在前 200、值截断)', kind: 'trunc' },
  { r: 1, n: 'socket.io 前缀帧 42[...]', kind: 'prefix' },
  { r: 1, n: '单引号伪 JSON 键位', kind: 'sq' },
  { r: 1, n: '无引号键的键位', kind: 'uq' },
  { r: 1, n: 'canonical 百分号编码键位', kind: 'pct' },
  // round 2 (name positions)
  { r: 2, n: 'URL query 参数名（整键）  ?<S>=1', kind: 'urlName' },
  { r: 2, n: 'URL query 参数名（内嵌 map） data[sessionMap][<S>]', kind: 'urlNameMap' },
  { r: 2, n: 'URL query 参数名（编码态）', kind: 'urlNameEnc' },
  { r: 2, n: 'endpoints paramKeys[].key', kind: 'paramKeys' },
  { r: 2, n: 'HTTP 头名 = 不透明串', kind: 'hdrName' },
  { r: 2, n: 'submit.fields[].name', kind: 'fieldName' },
  { r: 2, n: 'form-urlencoded 参数名', kind: 'formName' },
  { r: 2, n: 'multipart name="…"', kind: 'mpName' },
  { r: 2, n: 'HTML 裸属性名', kind: 'htmlAttr' },
  // round 3
  { r: 3, n: 'query 分隔符 ; | ~ %20', kind: 'seps' },
  { r: 3, n: '对象路径分段 CJK/空格/连字符前缀（≥2 字符）', kind: 'segs2' },
  { r: 3, n: '内联名字位语法面（dataset/计算属性/GraphQL/Content-ID/数字键）', kind: 'syntax1' },
  // round 4
  { r: 4, n: 'name 位无 value 兄弟', kind: 'nameNoVal' },
  { r: 4, n: 'pages[].urlPattern.queryKeys[] (string[])', kind: 'queryKeys' },
  { r: 4, n: 'URL fragment 名字位', kind: 'fragment' },
  { r: 4, n: '文本名字位语法族（10 形态）', kind: 'syntax2' },
  // round 5
  { r: 5, n: '七清单名字位 discovery[].name / reportView.names[]', kind: 'sevenList' },
  { r: 5, n: '嵌套 URL 内层参数名', kind: 'nestedUrl' },
  { r: 5, n: '单字符前缀段 配.<S>', kind: 'seg1' },
  { r: 5, n: '语法族相邻形态（XML属性/PI/CSS条件/JS实参/裸form）', kind: 'syntax3' },
];

// build a synthetic raw carrying ALL vectors
const url = 'https://fixture.local/console';
const frames = [];
frames.push(JSON.stringify({ sessionMap: { 'user-1001': { [OPEN]: {} } } }));                       // r1 nested
frames.push(JSON.stringify({ [OPEN]: { a: 1 } }));                                                    // r1 root
frames.push(JSON.stringify({ sessionMap: { [OPEN]: { sid: 1 }, filler: 'x'.repeat(400) } }).slice(0, 200)); // r1 trunc
frames.push('42' + JSON.stringify([{ sessionMap: { [OPEN]: {} } }]));                                 // r1 prefix
frames.push("{'sessionMap':{'" + OPEN + "':{}}}");                                                    // r1 sq
frames.push('{sessionMap:{' + OPEN + ':{}}}');                                                        // r1 uq
frames.push(encodeURIComponent(JSON.stringify({ sessionMap: { [OPEN]: {} } })));                      // r1 pct
frames.push('expr data.' + '配.' + OPEN);                                                             // r3/r5 segments
frames.push('@media (' + OPEN + ') { }');                                                             // r5 css @media
frames.push('<' + OPEN + ' id="1">x</' + OPEN + '>');                                                 // r5 xml w/ attr
frames.push('<?' + OPEN + ' data?>');                                                                 // r5 PI
frames.push("Reflect.set(obj, '" + OPEN + "', 1)");                                                   // r5 js arg
frames.push('a=1&' + OPEN);                                                                           // r5 bare form
frames.push('Content-ID: <' + OPEN + '>');                                                            // r4 syntax2
frames.push('<' + OPEN + '>x</' + OPEN + '>');                                                        // r4 syntax2
frames.push('{' + OPEN + '[a]:{}}');                                                                  // r3 syntax1
frames.push("el.dataset['" + OPEN + "']=1");                                                          // r3 syntax1
frames.push('query($' + OPEN + ':String){x}');                                                        // r3 syntax1
const structKids = [
  { tag: 'button', name: OPEN },                       // r4 name-no-value
  { tag: 'input', name: 'jsessionid', value: OPEN },
];
const structDoc = {
  format: 'struct-v0.1', v: 1, capturedAt: BASE, url, title: 'console', viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: structKids }, landmarks: [], dialogOpen: 0, frames: [],
  meta: { visited: 2, nodes: 2, textChars: 10, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
};
const inner = 'https://i.local/api?data[sessionMap][' + OPEN + ']=1';
const rows = [];
let seq = 1;
rows.push({ v: 1, seq: seq++, kind: 'meta.session', ts: BASE, recv: BASE, page: { url, title: 'console' }, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE, tool: { capture: 'v0.1.0' }, mode: 'demo' });
rows.push({ v: 1, seq: seq++, kind: 'action.page-open', ts: BASE + 10, recv: BASE + 11, page: { url, title: 'console' } });
rows.push({
  v: 1, seq: seq++, kind: 'snap.mark', ts: BASE + 20, recv: BASE + 21, page: { url, title: 'console' }, snapshotId: 'snap-00001', why: 'nav', important: 1,
  struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
});
rows.push({ v: 1, seq: seq++, kind: 'action.click', ts: BASE + 30, recv: BASE + 31, page: { url, title: 'console' }, target: { tag: 'button', name: OPEN, path: 'body < button' } });
rows.push({ v: 1, seq: seq++, kind: 'action.submit', ts: BASE + 40, recv: BASE + 41, page: { url, title: 'console' }, target: { tag: 'form', name: 'login' }, fields: [{ name: OPEN, type: 'text', value: 'ordinary' }] });
const urls = [
  'https://fixture.local/api?' + OPEN + '=1',
  'https://fixture.local/api?data[sessionMap][' + OPEN + ']=1',
  'https://fixture.local/api?' + encodeURIComponent('data[sessionMap][' + OPEN + ']') + '=1',
  'https://fixture.local/api?a=1;' + OPEN + '=2',
  'https://fixture.local/api?a=1|' + OPEN + '=2',
  'https://fixture.local/api?a=1~' + OPEN + '=2',
  'https://fixture.local/api?a=1%20' + OPEN + '=2',
  'https://fixture.local/p#a=1&' + OPEN + '=2',
  'https://fixture.local/redir?u=' + encodeURIComponent(inner),
  'https://fixture.local/detail?' + '配.' + OPEN + '=1',
];
for (const u of urls) rows.push({ v: 1, seq: seq++, kind: 'net.request', ts: BASE + (seq * 5), recv: BASE + (seq * 5 + 1), page: { url, title: 'console' }, requestId: 'r' + seq, method: 'GET', resourceType: 'xhr', url: u, headers: { [OPEN]: 'v', 'user-agent': 'demo' } });
for (const t of frames) rows.push({ v: 1, seq: seq++, kind: 'net.ws.frame', ts: BASE + (seq * 5), recv: BASE + (seq * 5 + 1), page: { url, title: 'console' }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: t } });
// form-urlencoded / multipart / HTML attr in text
for (const t of ['a=1&' + OPEN + '=2', 'Content-Disposition: form-data; name="' + OPEN + '"', '<div ' + OPEN + '="v">x</div>']) {
  rows.push({ v: 1, seq: seq++, kind: 'net.ws.frame', ts: BASE + (seq * 5), recv: BASE + (seq * 5 + 1), page: { url, title: 'console' }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: t } });
}
rows.push({ v: 1, seq: seq++, kind: 'meta.seal', ts: BASE + 9000, recv: BASE + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: seq });

function organizeWith(distRoot, dir) {
  const { runOrganize } = require(path.join(distRoot, 'src/organize/organize-cli.js'));
  runOrganize(dir);
}

const runHead = L.makeRun('r1head', { rows, blobs: { 'blobs/struct/snap-00001.json': JSON.stringify(structDoc) } });
const runOld = L.makeRun('r1old', { rows, blobs: { 'blobs/struct/snap-00001.json': JSON.stringify(structDoc) } });
let e1 = null, e2 = null;
try { organizeWith(path.join(L.SB, 'dist'), runHead); } catch (e) { e1 = e.message; }
try { organizeWith(path.join(SB_OLD, 'dist'), runOld); } catch (e) { e2 = e.message; }
console.log('HEAD organize err:', e1 || '(ok)');
console.log('OLD  organize err:', e2 || '(ok)');

const headLeak = L.scan(path.join(runHead, 'analysis'), [OPEN]);
const oldLeak = L.scan(path.join(runOld, 'analysis'), [OPEN]);
const headProxy = L.scan(path.join(runHead, 'analysis'), [fp(OPEN)]);
console.log('\n=== 统一向量集（27 项，同一 raw） OLD vs HEAD ===');
console.log('  OLD 泄漏文件数 =', oldLeak.length, oldLeak.slice(0, 12).map((h) => h.file).join(', '));
console.log('  HEAD 泄漏文件数 =', headLeak.length, headLeak.map((h) => h.file).join(', '));
console.log('  HEAD 代理在位 =', headProxy.length > 0, '(' + headProxy.length + ' 个文件含 ' + fp(OPEN) + ')');

// per-vector engine-level classification (HEAD)
const { redaction } = L.loadModules();
const engine = () => redaction.createRedactionEngine(redaction.loadRedactionRules({ env: {} }));
const results = [];
function check(name, doc, opts, file, find) {
  const e = engine();
  e.redactDoc(doc, file, opts);
  const txt = JSON.stringify(doc);
  const leak = txt.includes(OPEN);
  results.push({ name, leak });
  console.log('  ' + (leak ? 'LEAK' : 'clean') + '  ' + name);
}
const W = { userDataKeys: true, fallbackMedium: 'netBody' };
const wrap = (t) => ({ rows: [{ payload: { text: t } }] });
check('r1 nested container chain', wrap(JSON.stringify({ sessionMap: { 'user-1001': { [OPEN]: {} } } })), W, 'evidence/net-ws.ndjson');
check('r1 root-level map key', wrap(JSON.stringify({ [OPEN]: { a: 1 } })), W, 'evidence/net-ws.ndjson');
check('r1 truncated copy', wrap(JSON.stringify({ sessionMap: { [OPEN]: {}, f: 'x'.repeat(400) } }).slice(0, 200)), W, 'evidence/net-ws.ndjson');
check('r1 socket.io prefix frame', wrap('42' + JSON.stringify([{ sessionMap: { [OPEN]: {} } }])), W, 'evidence/net-ws.ndjson');
check('r1 single-quote pseudo JSON keys', wrap("{'sessionMap':{'" + OPEN + "':{}}}"), W, 'evidence/net-ws.ndjson');
check('r1 unquoted keys', wrap('{sessionMap:{' + OPEN + ':{}}}'), W, 'evidence/net-ws.ndjson');
check('r1 canonical percent encoding keys', wrap(encodeURIComponent(JSON.stringify({ sessionMap: { [OPEN]: {} } }))), W, 'evidence/net-ws.ndjson');
check('r2 URL query param name', { pages: [{ repUrl: 'https://f.local/a?' + OPEN + '=1' }] }, undefined, 'pages.json');
check('r2 URL query param name (map form)', { pages: [{ repUrl: 'https://f.local/a?data[sessionMap][' + OPEN + ']=1' }] }, undefined, 'pages.json');
check('r2 URL query param name (encoded)', { rows: [{ url: 'https://f.local/a?' + encodeURIComponent('data[sessionMap][' + OPEN + ']') + '=1' }] }, undefined, 'pages.json');
check('r2 endpoints paramKeys[].key', { endpoints: [{ paramKeys: [{ key: 'data[sessionMap][' + OPEN + ']', n: 1 }] }] }, undefined, 'endpoints.json');
check('r2 HTTP header name', { rows: [{ headers: { [OPEN]: 'v' } }] }, { userDataKeys: true, headerKeys: true }, 'evidence/network.ndjson');
check('r2 submit.fields[].name', { rows: [{ fields: [{ name: OPEN, value: 'x' }] }] }, W, 'evidence/actions.ndjson');
check('r2 form-urlencoded param name', wrap('a=1&data%5BsessionMap%5D%5B' + OPEN + '%5D=2'), W, 'evidence/net-ws.ndjson');
check('r2 multipart name="…"', wrap('Content-Disposition: form-data; name="data[sessionMap][' + OPEN + ']"'), W, 'evidence/net-ws.ndjson');
check('r2 HTML bare attribute name', wrap('<div ' + OPEN + '="v">x</div>'), W, 'evidence/net-ws.ndjson');
for (const sep of [';', '|', '~', '%20']) check('r3 query separator ' + sep, { rows: [{ url: 'https://f.local/a?x=1' + sep + OPEN + '=2' }] }, undefined, 'pages.json');
for (const k of ['配置[' + OPEN + ']', 'user map[' + OPEN + ']', '配置.map.' + OPEN, 'x-' + OPEN]) check('r3 object-path segment ' + k.slice(0, 6), wrap(JSON.stringify({ c: { [k]: { a: 1 } } })), W, 'evidence/net-ws.ndjson');
for (const [lbl, t] of [['digit-leading key', '{sessionMap:{9' + OPEN + ':{}}}'], ['bracket key', '{' + OPEN + '[a]:{}}'], ['dataset', "el.dataset['" + OPEN + "']=1"], ['computed prop', "{['" + OPEN + "']:1}"], ['GraphQL var', 'query($' + OPEN + ':String){x}'], ['Content-ID', 'Content-ID: <<' + OPEN + '>>']]) check('r3 inline syntax ' + lbl, wrap(t), W, 'evidence/net-ws.ndjson');
check('r4 name position without value sibling', { tree: { kids: [{ tag: 'button', name: OPEN }] } }, W, 'evidence/structs/s.json');
check('r4 urlPattern.queryKeys[] (string[])', { pages: [{ urlPattern: { queryKeys: [OPEN, 'page'] } }] }, undefined, 'pages.json');
check('r4 URL fragment name', { rows: [{ url: 'https://f.local/p#a=1&' + OPEN + '=2' }] }, W, 'evidence/network.ndjson');
for (const [lbl, t] of [['multipart unquoted name=', 'Content-Disposition: form-data; name=data[sessionMap][' + OPEN + ']'], ['filename*', "Content-Disposition: form-data; filename*=UTF-8''" + OPEN + '.txt'], ['Content-ID single', 'Content-ID: <' + OPEN + '>'], ['TOML', OPEN + ' = 1'], ['XML element', '<' + OPEN + '>x</' + OPEN + '>'], ['JSON Pointer', '{"$ref":"#/' + OPEN + '"}'], ['JSONPath', '$.data.' + OPEN], ['JS destructure', 'const {' + OPEN + '} = obj'], ['JS template', '`x${' + OPEN + '}y`'], ['protobuf', 'string ' + OPEN + ' = 1;']]) check('r4 syntax family ' + lbl, wrap(t), W, 'evidence/net-ws.ndjson');
check('r5 seven-list discovery[].name', { discovery: [{ name: OPEN, path: 'body>button' }] }, undefined, 'coverage.json');
check('r5 seven-list reportView names[]', { reportView: { buttons: { clicked: [{ names: [OPEN, '登录'] }] } } }, undefined, 'coverage.json');
check('r5 seven-list correlation.actionName', { forward: [{ actionName: OPEN }] }, undefined, 'correlation.json');
check('r5 seven-list endpoints.triggeredBy[].action', { endpoints: [{ triggeredBy: [{ action: OPEN }] }] }, undefined, 'endpoints.json');
check('r5 nested URL inner param name', { rows: [{ url: 'https://f.local/redir?u=' + encodeURIComponent(inner) }] }, W, 'evidence/network.ndjson');
for (const k of ['配.' + OPEN, '配[' + OPEN + ']', '配 ' + OPEN]) check('r5 single-char prefix segment ' + k.slice(0, 2), { endpoints: [{ triggeredBy: [{ action: k }] }] }, undefined, 'endpoints.json');
for (const [lbl, t] of [['XML w/ attr', '<' + OPEN + ' id="1">x</' + OPEN + '>'], ['XML PI', '<?' + OPEN + ' data?>'], ['CSS @media', '@media (' + OPEN + ') { }'], ['Reflect.set', "Reflect.set(obj, '" + OPEN + "', 1)"], ['defineProperty', "Object.defineProperty(obj, '" + OPEN + "', {})"], ['bare form item', 'a=1&' + OPEN]]) check('r5 syntax adjacency ' + lbl, wrap(t), W, 'evidence/net-ws.ndjson');

const leaks = results.filter((r) => r.leak);
console.log('\n=== 逐向量（引擎级，HEAD）: total=' + results.length + ' leak=' + leaks.length + ' ===');
leaks.forEach((l) => console.log('  LEAK: ' + l.name));
fs.writeFileSync(path.join(__dirname, 'r1-prior.txt'), JSON.stringify({ oldLeak: oldLeak.map((h) => h.file), headLeak: headLeak.map((h) => h.file), perVector: results }, null, 1));
console.log('\nrunDirs:', runHead, runOld);
