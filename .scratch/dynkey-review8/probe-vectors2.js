/* 定向向量：为 x2/x3/x5/x9 各自的可观测性设计。 */
'use strict';
const { mkEngine, fp } = require('./lib.js');
const out = [];
const run = (label, doc0, file, opts, needles) => {
  const doc = JSON.parse(JSON.stringify(doc0));
  const eng = mkEngine();
  let threw = null;
  try { eng.redactDoc(doc, file, opts); } catch (e) { threw = String(e.message).slice(0, 30); }
  const j = JSON.stringify(doc);
  out.push(label + ' :: ' + needles.map((n) => (j.includes(n) ? 'IN' : 'out')).join(',') + ' log=' + eng.log().length + (threw ? ' THREW' : ''));
};
const W = { userDataKeys: true, fallbackMedium: 'netBody' };
// x2：下划线段 + 连字符 —— 整串含下划线（③ 支对整串失效），但某段 ≥20 且无下划线（seg 支命中）
const SEGLONG = '9f3ka2mx7q1zb4c8d5e6';      // 20 位，含字母+数字，全小写，无下划线
run('x2_seg_only', { rows: [{ payload: { text: 'k=x_y-' + SEGLONG } }] }, 'evidence/net-ws.ndjson', W, ['x_y-' + SEGLONG, fp('x_y-' + SEGLONG), SEGLONG, fp(SEGLONG)]);
// x2b：纯下划线 + 短段（不该命中——对照组）
run('x2_ctrl', { rows: [{ payload: { text: 'k=snap-00001-v' } }] }, 'evidence/net-ws.ndjson', W, ['snap-00001-v']);
// x3：UUID 形态（36 位，③ 支兜住）
const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
run('x3_uuid', { pages: [{ urlPattern: { path: '/' + UUID } }] }, 'pages.json', {}, [UUID, fp(UUID)]);
// x3b：短 uuid 形态？不存在（固定 36）——测带 braces 形态（非标准，用作对照）
run('x3_ctrl', { pages: [{ urlPattern: { path: '/{9f8e7d6c-5b4a-3f21-9e8d}' } }] }, 'pages.json', {}, ['9f8e7d6c-5b4a-3f21-9e8d']);
// x5：字段名同时匹配 HEX_DIGEST_KEY_RE 与 PATH_LIKE_KEY_RE（digestPath）
const H = 'a1b2c3d4e5f60718293a4b5c';
run('x5_digestpath', { discovery: [{ digestPath: 'body>#' + H }] }, 'coverage.json', {}, [H, fp(H)]);
run('x5_hashPath', { discovery: [{ hashPath: 'body>#' + H }] }, 'coverage.json', {}, [H, fp(H)]);
run('x5_ctrl_plainpath', { discovery: [{ pagePath: 'body>#' + H }] }, 'coverage.json', {}, [H, fp(H)]);
// x9：兜底记账（KEY-OPAQUE where 条目）
const MIX = 'Rq41xK2mVpR4t';
run('x9_log', { rows: [{ payload: { text: 'k=' + MIX } }] }, 'evidence/net-ws.ndjson', W, [MIX, fp(MIX)]);
process.stdout.write(out.join('\n') + '\n');
