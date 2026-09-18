/* 三维构建矩阵用例（供 39c9332 / 20f4e66 / 69d1813 三构建各跑一次，输出 JSON）。 */
'use strict';
const { mkEngine, fp } = require('./lib.js');

const MIX = 'Rq41xK2mVpR4t';
const L16 = 'a1b2c3d4e5f60718';
const H24 = 'f3a7b1c9d2e40586a1b2c3d4';
const U24 = 'sess_9f8e7d6c5b4a3f21';
const UUID = '550e8400-e29b-41d4-a716-446655440000';
const HYPH = 'Rq41xK2m-VpR4tYw8';
const DOT = 'Rq41xK2m.VpR4tYw8';
const AWS = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
const ITEM = 'item_9f3ka2mx7q1zb4c8d5e6';
const W = { userDataKeys: true, fallbackMedium: 'netBody' };

const C = {
  // 轮1-7 已有向量（判据内形态）
  r1_root_mix: [{ [MIX]: { a: 1 } }, 'evidence/body-digests.ndjson', W, MIX],
  r1_strjson_mix: [{ rows: [{ payload: { text: JSON.stringify({ m: { [MIX]: 1 } }) } }] }, 'evidence/net-ws.ndjson', W, MIX],
  r7_pct_mix: [{ rows: [{ payload: { text: 'a%20b ' + MIX } }] }, 'evidence/net-ws.ndjson', W, MIX],
  r7_uuid_path: [{ pages: [{ urlPattern: { path: '/' + UUID } }] }, 'pages.json', {}, UUID],
  r7_hyph_css: [{ discovery: [{ path: 'body>div#' + HYPH }] }, 'coverage.json', {}, HYPH],
  r7_hex_content: [{ rows: [{ payload: { text: H24 } }] }, 'evidence/net-ws.ndjson', W, H24],
  // 本轮新攻击面
  newA_l16_content: [{ rows: [{ payload: { text: 'sid=' + L16 } }] }, 'evidence/net-ws.ndjson', W, L16],
  newA_l16_pathfield: [{ discovery: [{ pagePath: 'body>#' + L16 }] }, 'coverage.json', {}, L16],
  newA_u24_content: [{ rows: [{ payload: { text: 'sid=' + U24 } }] }, 'evidence/net-ws.ndjson', W, U24],
  newA_u24_pathfield: [{ discovery: [{ pagePath: 'body>#' + U24 }] }, 'coverage.json', {}, U24],
  newA_item_content: [{ rows: [{ payload: { text: 'ref=' + ITEM } }] }, 'evidence/net-ws.ndjson', W, ITEM],
  newA_aws_content: [{ rows: [{ payload: { text: 'a=' + AWS } }] }, 'evidence/net-ws.ndjson', W, AWS],
  newA_dot_content: [{ rows: [{ payload: { text: 'a=' + DOT } }] }, 'evidence/net-ws.ndjson', W, DOT],
  newB_hash_obj: [{ digest: { sample: { hash: MIX } } }, 'evidence/body-digests.ndjson', W, MIX],
  newB_etag_obj: [{ digest: { sample: { etag: H24 } } }, 'evidence/body-digests.ndjson', W, H24],
  newB_hashtag_obj: [{ digest: { sample: { hashtag: MIX } } }, 'evidence/body-digests.ndjson', W, MIX],
  newB_hash_str: [{ rows: [{ payload: { text: JSON.stringify({ hash: MIX }) } }] }, 'evidence/net-ws.ndjson', W, MIX],
  newC_paths_field: [{ discovery: [{ paths: 'body>#' + MIX }] }, 'coverage.json', {}, MIX],
  newC_refs_field: [{ discovery: [{ refs: 'body>#' + MIX }] }, 'coverage.json', {}, MIX],
  newC_route_field: [{ discovery: [{ route: 'body>#' + MIX }] }, 'coverage.json', {}, MIX],
  newD_repurl_mix: [{ pages: [{ repUrl: 'https://f.local/x/' + MIX }] }, 'pages.json', {}, MIX],
  newD_repurl_uuid: [{ pages: [{ repUrl: 'https://f.local/x/' + UUID }] }, 'pages.json', {}, UUID],
  newD_href_mix: [{ rows: [{ target: { href: 'https://f.local/p/' + MIX } }] }, 'evidence/actions.ndjson', { userDataKeys: true }, MIX],
  newD_wsurl_h24: [{ rows: [{ wsUrl: 'wss://f.local/ws/' + H24 }] }, 'evidence/net-ws.ndjson', W, H24],
  newE_double_enc: [{ rows: [{ payload: { text: 'pad=' + encodeURIComponent(encodeURIComponent(JSON.stringify({ token: MIX }))) } }] }, 'evidence/net-ws.ndjson', W, MIX],
  newE_pct_in_secret: [{ rows: [{ payload: { text: 'pad=Rq41%2FxK2mVpR4t' } }] }, 'evidence/net-ws.ndjson', W, 'Rq41%2FxK2mVpR4t'],
};

const out = {};
for (const [k, [doc0, file, opts, secret]] of Object.entries(C)) {
  const doc = JSON.parse(JSON.stringify(doc0));
  const eng = mkEngine();
  let threw = null;
  try { eng.redactDoc(doc, file, opts); } catch (e) { threw = String(e.message).slice(0, 50); }
  const j = JSON.stringify(doc);
  out[k] = { leak: j.includes(secret), proxy: j.includes(fp(secret)), logN: eng.log().length, threw };
}
process.stdout.write(JSON.stringify(out));
