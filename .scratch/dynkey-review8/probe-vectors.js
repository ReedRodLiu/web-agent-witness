/* 行为探针向量集（供 probe-survivors.js 判定变异是否可观测）。输出须确定性（无时间戳）。 */
'use strict';
const { mkEngine, fp } = require('./lib.js');
const out = [];
const S = 'Rk11Zq7xT2mVp';
const K2 = 'Pv2xSf8nQa6D';
const S7 = 'Rk11Zq7xT2mVp';
const W = { userDataKeys: true, fallbackMedium: 'netBody' };
const run = (label, doc0, file, opts, needles) => {
  const doc = JSON.parse(JSON.stringify(doc0));
  const eng = mkEngine();
  let threw = null;
  try { eng.redactDoc(doc, file, opts); } catch (e) { threw = String(e.message).slice(0, 30); }
  const j = JSON.stringify(doc);
  out.push(label + ' :: ' + needles.map((n) => (j.includes(n) ? 'IN' : 'out')).join(',') + ' log=' + eng.log().length + (threw ? ' THREW' : ''));
};
// ① 截断 JSON 内的键位（依赖 quoted-key 改名规则）
run('trunc_key', { rows: [{ payload: { text: (JSON.stringify({ sessionMap: { [S]: { sid: 1 }, filler: 'x'.repeat(400) } })).slice(0, 200) } }] }, 'evidence/net-ws.ndjson', W, [S, fp(S)]);
// ② 无引号键的键位（依赖 unquoted-key 改名规则）
run('unquoted_key', { rows: [{ payload: { text: '{sessionMap:{' + S + ':{}}}' } }] }, 'evidence/net-ws.ndjson', W, [S, fp(S)]);
// ③ 单引号伪 JSON 的键位（依赖 single-quote 规则）
run('singlequote_key', { rows: [{ payload: { text: "{'sessionMap':{'" + S + "':{}}}" } }] }, 'evidence/net-ws.ndjson', W, [S, fp(S)]);
// ④ 单引号伪 JSON 的**值位**（键锚定）
run('singlequote_val', { rows: [{ payload: { text: "{'token':'" + K2 + "'}" } }] }, 'evidence/net-ws.ndjson', W, [K2, fp(K2)]);
// ⑤ 计算属性 / dataset 内联名位（q4）
run('computed_key', { rows: [{ payload: { text: "{['" + S + "']:1} el.dataset['" + S + "']=1" } }] }, 'evidence/net-ws.ndjson', W, [S, fp(S)]);
// ⑥ 转义相邻（t3 的守卫半径）
run('escape_adj', { rows: [{ payload: { text: '%20' + S7 + ' x=%2F' + S7 } }] }, 'evidence/net-ws.ndjson', W, [S7, fp(S7)]);
// ⑦ 转义 on its own（守卫若移除是否改写转义本身）
run('escape_only', { rows: [{ payload: { text: 'a=%20b%2Fc' } }] }, 'evidence/net-ws.ndjson', W, ['%20', '%2F']);
// ⑧ 裸 key 头
run('bare_key_header', { rows: [{ headers: { key: K2 } }] }, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true }, [K2, fp(K2)]);
process.stdout.write(out.join('\n') + '\n');
