/**
 * 对抗网格探针（reviewer 自写，引擎级）
 * 用法：node probe-grid.js <buildRoot>
 * 每个用例：把「用户数据 JSON」形态喂进引擎的红actDoc/redactUserDataKeys，序列化后扫秘密原文。
 */
const path = require('path');
const L = require('./probe-lib.js');
const BUILD = process.argv[2];
const R = require(path.join(BUILD, 'dist/src/organize/redaction.js'));

const S = L.SEC;
const fp = L.fp;
const eng = () => R.createRedactionEngine(R.loadRedactionRules({ env: {} }));
const OPTS = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };

const results = [];
function run(name, doc, opts, secret) {
  const e = eng();
  let err = null;
  try { e.redactDoc(doc, 'evidence/net-ws.ndjson', opts ?? OPTS); } catch (ex) { err = String(ex.message); }
  const out = JSON.stringify(doc);
  results.push({ name, leaked: out.includes(secret), err: err ? err.slice(0, 90) : null, proxies: [...new Set(out.match(/sha256:[0-9a-f]{8}/g) || [])].length, out: out.slice(0, 200) });
}
function runDecl(name, doc, secret, pointer) {
  const e = eng();
  let err = null;
  try { e.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: pointer ?? '/rows/0/digest/sample', medium: 'netBody' }); } catch (ex) { err = String(ex.message); }
  const out = JSON.stringify(doc);
  results.push({ name, leaked: out.includes(secret), err: err ? err.slice(0, 90) : null, proxies: [...new Set(out.match(/sha256:[0-9a-f]{8}/g) || [])].length, out: out.slice(0, 200) });
}

const J = (o) => JSON.stringify(o);
const wrap = (s) => ({ rows: [{ payload: { text: s } }] });

// ---------- 声明的正例（对照：应被改写）
run('01 baseline sessionMap map key (json string)', wrap(J({ sessionMap: { [S.K_MAP_A]: { sid: 1 } } })), OPTS, S.K_MAP_A);
run('02 tokenMap map key', wrap(J({ tokenMap: { [S.K_MAP_A]: {} } })), OPTS, S.K_MAP_A);
run('03 value-form key (phone) at root of json string', wrap(J({ [S.V_PHONE]: { a: 1 } })), OPTS, S.V_PHONE);

// ---------- ① 数组里的 map 键
run('04 array-of-maps under sessionMap', wrap(J({ sessionMap: [{ [S.K_MAP_A]: {} }] })), OPTS, S.K_MAP_A);
run('05 map key inside array element object', wrap(J({ list: [{ sessionMap: { [S.K_MAP_A]: { x: 1 } } }] })), OPTS, S.K_MAP_A);
// ---------- ② 深层嵌套
run('06 30-deep nesting then sessionMap', wrap(J({ a: { b: { c: { d: { e: { f: { g: { sessionMap: { [S.K_MAP_A]: {} } } } } } } } } })), OPTS, S.K_MAP_A);
run('07 70-deep nesting then sessionMap (beyond depth cap)', wrap(J((() => { let o = { sessionMap: { [S.K_MAP_A]: {} } }; for (let i = 0; i < 70; i++) o = { n: o }; return o; })())), OPTS, S.K_MAP_A);
// ---------- ③ 键名同时是结构性容器名
run('08 key named data under sessionMap', wrap(J({ sessionMap: { data: { [S.K_MAP_A]: {} } } })), OPTS, S.K_MAP_A);
run('09 key named sessionMap inside sessionMap', wrap(J({ sessionMap: { sessionMap: { [S.K_MAP_A]: {} } } })), OPTS, S.K_MAP_A);
run('10 key named sha256-like + sibling secret (collision)', wrap(J({ sessionMap: { [S.K_MAP_A]: {}, [fp(S.K_MAP_B)]: {} } })), OPTS, S.K_MAP_A);
// ---------- ④ 代理名伪装
run('11 secret key that looks like sha256:xxxxxxxx', wrap(J({ sessionMap: { 'sha256:1a2b3c4d': { sid: 1 }, [S.K_MAP_A]: {} } })), OPTS, S.K_MAP_A);
run('12 secret == placeholder form <password>', wrap(J({ sessionMap: { '<password>': { sid: 1 }, [S.K_MAP_A]: {} } })), OPTS, S.K_MAP_A);
// ---------- ⑤ Unicode 键
run('13 unicode dynamic key under sessionMap', wrap(J({ sessionMap: { '会话密钥-甲乙丙': { x: 1 }, [S.K_MAP_A]: { y: 2 } } })), OPTS, '会话密钥-甲乙丙');
run('14 unicode escape form \\uXXXX secret key', wrap(J({ sessionMap: { '\\u4f1a\\u8bddmk': {} } })), OPTS, '\\u4f1a\\u8bddmk');
// ---------- ⑥ 超长键
run('15 300-char key under sessionMap (short payload, parses)', wrap(J({ sessionMap: { ['K'.repeat(300)]: {} } })), OPTS, 'K'.repeat(300));
run('16 300-char key under sessionMap (payload > 200 chars → would be truncated upstream)', wrap(J({ pad: 'p'.repeat(220), sessionMap: { [S.K_MAP_A]: {} } })), OPTS, S.K_MAP_A);
// ---------- ⑦ 多层序列化
run('17 2-layer serialization sessionMap', { rows: [{ payload: { text: J(J({ sessionMap: { [S.K_MAP_A]: {} } })) } }] }, OPTS, S.K_MAP_A);
run('18 3-layer serialization sessionMap', { rows: [{ payload: { text: J(J(J({ sessionMap: { [S.K_MAP_A]: {} } }))) } }] }, OPTS, S.K_MAP_A);
run('19 4-layer serialization sessionMap', { rows: [{ payload: { text: J(J(J(J({ sessionMap: { [S.K_MAP_A]: {} } })))) } }] }, OPTS, S.K_MAP_A);
run('20 7-layer serialization (beyond DEEP_SCAN_MAX=6)', { rows: [{ payload: { text: J(J(J(J(J(J(J({ sessionMap: { [S.K_MAP_A]: {} } }))))))) } }] }, OPTS, S.K_MAP_A);
// ---------- ⑧ 前缀/后缀（非纯 JSON 起首）
run('21 socket.io prefix 42{...}', wrap('42' + J({ sessionMap: { [S.K_MAP_A]: {} } })), OPTS, S.K_MAP_A);
run('22 prose-embedded json {sessionMap:...}', wrap('note ' + J({ sessionMap: { [S.K_MAP_A]: {} } })), OPTS, S.K_MAP_A);
run('23 trailing garbage after json', wrap(J({ sessionMap: { [S.K_MAP_A]: { sid: 1 } } }) + '<END>'), OPTS, S.K_MAP_A);
// ---------- ⑨ 根级动态键（无凭证容器）
run('24 root-level opaque dynamic key (json string)', wrap(J({ [S.K_MAP_A]: { sid: 1 } })), OPTS, S.K_MAP_A);
run('25 root-level opaque dynamic key (declarative entry)', null, null, S.K_MAP_A); // 用 runDecl 单独跑
runDecl('25 root-level opaque dynamic key (declarative entry)', { [S.K_MAP_A]: { sid: 1 } }, S.K_MAP_A);
runDecl('26 root-level phone key (declarative)', { [S.V_PHONE]: { sid: 1 } }, S.V_PHONE);
runDecl('27 container key + map (declarative)', { sessionMap: { [S.K_MAP_A]: {} } }, S.K_MAP_A);
// ---------- ⑩ 编码/形态变体
run('28 single-quoted pseudo json dynamic key', wrap("{'sessionMap':{'" + S.K_MAP_A + "':{'sid':1}}}"), OPTS, S.K_MAP_A);
run('29 unquoted key + bare dynamic key', wrap('{sessionMap:{' + S.K_MAP_A + ':1}}'), OPTS, S.K_MAP_A);
run('30 percent-encoded json dynamic key', wrap(encodeURIComponent(J({ sessionMap: { [S.K_MAP_A]: {} } }))), OPTS, S.K_MAP_A);
run('31 bare-escaped json body dynamic key', { rows: [{ payload: { text: JSON.stringify(J({ sessionMap: { [S.K_MAP_A]: {} } })).slice(1, -1) } }] }, OPTS, S.K_MAP_A);
// ---------- ⑪ structural 保护（不该改）
run('32 structural-ish keys under user object (safe)', wrap(J({ page: { url: 'https://x/y', method: 'GET', evidence: 'e', steps: 2 }, seq: 1, kind: 'x', ts: 3 })), OPTS, 'https://x/y');
run('33 safe map keys preserved', wrap(J({ regionMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } } })), OPTS, 'beijing');
run('34 safe container with session-named child (should rename child key?)', wrap(J({ regionMap: { session: { a: 1 } } })), OPTS, 'session');
// ---------- ⑫ 关联/合并
run('35 same key two containers → same proxy', wrap(J({ sessionMap: { [S.K_MAP_A]: {} }, other: { tokenMap: { [S.K_MAP_A]: {} } } })), OPTS, S.K_MAP_A);
run('36 two different keys → distinct proxies', wrap(J({ sessionMap: { [S.K_MAP_A]: {}, [S.K_MAP_B]: {} } })), OPTS, S.K_MAP_A);
// ---------- ⑬ 幂等
run('37 pre-existing proxy key idempotent', wrap(J({ sessionMap: { [fp(S.K_MAP_A)]: { sid: 1 } } })), OPTS, fp(S.K_MAP_A));
// ---------- ⑭ headers 裸 key
run('38 bare key header', { rows: [{ headers: { key: S.V_HEADER } }] }, OPTS, S.V_HEADER);

for (const r of results) {
  console.log((r.leaked ? 'LEAK ' : 'ok   ') + '| ' + r.name + (r.err ? ' | ERR: ' + r.err : '') + ' | proxies=' + r.proxies);
}
console.log('\n--- leak list ---');
for (const r of results) if (r.leaked) console.log('  ' + r.name);
