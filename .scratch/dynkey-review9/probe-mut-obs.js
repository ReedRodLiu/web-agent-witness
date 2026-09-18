/**
 * probe-mut-obs.js — 变异「可观测性」判定向量集。
 * 输出：每行 `<verdict>\t<label>`（verdict ∈ ok/LEAK/CHANGED/DIFF/n）。
 * 与 baseline 逐行比对（由 mutate9.js 完成）→ 有差异即「该变异可观测（真盲区/真防线）」。
 * 用法：REV9_SB=<沙箱> node probe-mut-obs.js
 */
'use strict';
const L = require('./lib9.js');

const out = [];
const say = (v, label) => out.push(v + '\t' + label);

function run(doc, file, opts) {
  const e = L.mkEngine();
  e.redactDoc(doc, file, opts);
  return { json: JSON.stringify(doc), doc, log: e.log() };
}
const W = { userDataKeys: true, fallbackMedium: 'netBody' };
const txt = (t) => ({ rows: [{ payload: { text: t } }] });
/** 从 pass 后文档取回 payload.text（改写后） */
const getText = (r) => r.doc.rows[0].payload.text;

// 1) 摘要字段排除半径
say(run({ coverage: { hashPath: 'body>#Vc3kNq7zWs5L' } }, 'coverage.json', {}).json.includes('Vc3kNq7zWs5L') ? 'LEAK' : 'ok', 'digest/hashPath-user-value');
say(run(txt(JSON.stringify({ hash: 'Hm3pLd9wXc2Q' })), 'evidence/net-ws.ndjson', W).json.includes('Hm3pLd9wXc2Q') ? 'LEAK' : 'ok', 'digest/hash-field-mixed');
say(run(txt(JSON.stringify({ hashtag: 'Pv2xSf8nQa6D' })), 'evidence/net-ws.ndjson', W).json.includes('Pv2xSf8nQa6D') ? 'LEAK' : 'ok', 'digest/hashtag-widen-probe');
say(run({ rows: [{ sha256: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678' }] }, 'evidence/network.ndjson', {}).json.includes('a1b2c3d4e5f60718293a4b5c6d7e8f9012345678') ? 'ok' : 'CHANGED', 'digest/archive-sha256-preserved');
// 2) 路径判据（复数/派生）
for (const [k, v] of [['paths', 'paths'], ['refs', 'refs'], ['route', 'route'], ['pathSegments', 'pathSegments'], ['locator', 'locator']]) {
  say(run({ coverage: { [k]: 'body>#Vc3kNq7zWs5L' } }, 'coverage.json', {}).json.includes('Vc3kNq7zWs5L') ? 'LEAK' : 'ok', 'pathlike/' + v);
}
// 3) 值/文本位分隔符
for (const [n, s] of [
  ['under-mixed', 'ghp_aB3dE5fG7hI9jK1lM3nO5pQ7'],
  ['under-low', 'sess_9f3ka2mx7q1zb4c8d5e6'],
  ['plain-mixed', 'Zq7xK2mVpR4t'],
  ['space', 'Zq7xK2mV pR4tHm3p'],
  ['colon', 'Zq7xK2mVpR4t:K9mP2nQ7'],
  ['plus-b64', 'Zq7xK2mVpR4t+Hm3pLd9w'],
  ['dot-mixed-seg', 'Zq7xK2mVpR4t.Hm3pLd9w'],
  ['dot-derived', 'data.sessionMap.sha256:84a7f0bb'],
]) {
  const r = run(txt('v: ' + s), 'evidence/net-ws.ndjson', W);
  const frag = s.split(/[^A-Za-z0-9]+/).filter((x) => x.length >= 6).filter((f) => r.json.includes(f));
  say((r.json.includes(s) ? 'LEAK' : 'ok') + (frag.length ? '+FRAG' : ''), 'valtext/' + n);
}
// 4) 机器 token 不误伤（长度支 12 vs 20）
for (const m of ['snap-00001-v.png', 'item_1_title_link', 'user_profile_avatar', 'blobs/shot/snap-00002-v.png']) {
  const r = run({ rows: [{ packPath: m }] }, 'pages.json', {});
  say(r.json.includes(m) ? 'ok' : 'CHANGED', 'machine/' + m);
}
// 5) 长 hex 支
say(run(txt('a1b2c3d4e5f60718293a4b5c'), 'evidence/net-ws.ndjson', W).json.includes('a1b2c3d4e5f60718293a4b5c') ? 'LEAK' : 'ok', 'signal/longhex24');
// 6) UUID 支
say(run({ pages: [{ urlPattern: { path: '/3f2504e0-4f89-11d3-9a0c-0305e82c3301' } }] }, 'pages.json', {}).json.includes('3f2504e0-4f89-11d3-9a0c-0305e82c3301') ? 'LEAK' : 'ok', 'signal/uuid-path');
// 7) isOpaqueKey 门槛（8 vs 12；空白）
say(run(txt(JSON.stringify({ container: { Ab12Cd34: { a: 1 } } })), 'evidence/net-ws.ndjson', W).json.includes('Ab12Cd34') ? 'ok' : 'CHANGED', 'opaque/len8-verbatim');
say(run(txt(JSON.stringify({ 'Zq7xK2mV pR4t': { sid: 1 } })), 'evidence/net-ws.ndjson', W).json.includes('Zq7xK2mV pR4t') ? 'LEAK' : 'ok', 'opaque/space-keyspace');
// 8) 纯字母词豁免（过度改写方向）
say(run(txt(JSON.stringify({ token: { type: 'bearer', alg: 'HS256' } })), 'evidence/net-ws.ndjson', W).json.includes('type') && run(txt(JSON.stringify({ token: { type: 'bearer', alg: 'HS256' } })), 'evidence/net-ws.ndjson', W).json.includes('alg') ? 'ok' : 'CHANGED', 'letterword/record-fields');
// 9) 兜底 provenance / 兜底启用
{
  const r = run(txt('v: Zq7xK2mVpR4t'), 'evidence/net-ws.ndjson', W);
  say(r.json.includes('Zq7xK2mVpR4t') ? 'LEAK' : 'ok', 'fallback/active');
  say(r.log.length > 0 ? 'ok' : 'DIFF', 'fallback/provenance');
}
// 10) 碰撞 fail closed（两条路径）
{
  let t1 = false;
  try { const e = L.mkEngine(); e.redactDoc({ rows: [{ headers: { K00000061514: 'a', K00000064653: 'b' } }] }, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true }); } catch (err) { t1 = true; }
  say(t1 ? 'ok' : 'DIFF', 'collision/headers');
  let t2 = false;
  try { L.mkEngine().redactUserDataKeys({ sessionMap: { K00000061514: { a: 1 }, [L.fp('K00000061514')]: { b: 2 } } }, { file: 'x.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' }); } catch (err) { t2 = true; }
  say(t2 ? 'ok' : 'DIFF', 'collision/decl');
}
// 11) 作用域继承（非不透明 id 键）
say(run(txt(JSON.stringify({ sessionMap: { wrapper: { ab12: { sid: 1 } } } })), 'evidence/net-ws.ndjson', W).json.includes('ab12') ? 'LEAK' : 'ok', 'scope/inherit-deep-id');
// 12) 结构键不误伤（对照）
say(run({ pages: [{ url: 'https://f.local/x', title: 'demo' }] }, 'pages.json', {}).json.includes('"url"') ? 'ok' : 'CHANGED', 'struct/schema-keys');

console.log(out.join('\n'));
