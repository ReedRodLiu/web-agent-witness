/* 单进程内跑一组固定用例（供 probe-oldnew.js 对两个构建各跑一次）。 */
'use strict';
const { mkEngine, fp } = require('./lib.js');

const MIX = 'Rq41xK2mVpR4t';            // 混合大小写不透明（补丁自带判据的典型秘密）
const H24 = 'f3a7b1c9d2e40586a1b2c3d4'; // 24 位全小写 hex（ASP.NET 会话 id 形态）
const L16 = 'a1b2c3d4e5f60718';         // 16 位全小写 hex
const U24 = 'sess_9f8e7d6c5b4a3f21';    // 全小写 + 下划线
const CASES = {
  obj_hash_mix: { doc: { digest: { sample: { hash: MIX } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: MIX },
  obj_etag_h24: { doc: { digest: { sample: { etag: H24 } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: H24 },
  obj_digest_mix: { doc: { digest: { sample: { digest: MIX } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: MIX },
  obj_checksum_h24: { doc: { digest: { sample: { checksum: H24 } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: H24 },
  obj_nothash_mix: { doc: { digest: { sample: { sid: MIX } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: MIX },
  obj_nothash_l16: { doc: { digest: { sample: { sid: L16 } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: L16 },
  obj_pathsign_u24: { doc: { digest: { sample: { sid: U24 } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: U24 },
  text_mix: { doc: { rows: [{ payload: { text: 'pad=' + MIX } }] }, file: 'evidence/net-ws.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: MIX },
  text_l16: { doc: { rows: [{ payload: { text: 'pad=' + L16 } }] }, file: 'evidence/net-ws.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: L16 },
  text_u24: { doc: { rows: [{ payload: { text: 'pad=' + U24 } }] }, file: 'evidence/net-ws.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: U24 },
  path_mix: { doc: { discovery: [{ pagePath: 'body>#' + MIX }] }, file: 'coverage.json', opts: {}, secret: MIX },
  path_paths_mix: { doc: { discovery: [{ paths: 'body>#' + MIX }] }, file: 'coverage.json', opts: {}, secret: MIX },
  path_refs_mix: { doc: { discovery: [{ refs: 'body>#' + MIX }] }, file: 'coverage.json', opts: {}, secret: MIX },
  path_path_mix: { doc: { discovery: [{ path: 'body>#' + MIX }] }, file: 'coverage.json', opts: {}, secret: MIX },
  url_uuid: { doc: { pages: [{ repUrl: 'https://f.local/reset/550e8400-e29b-41d4-a716-446655440000' }] }, file: 'pages.json', opts: {}, secret: '550e8400-e29b-41d4-a716-446655440000' },
  url_mix: { doc: { pages: [{ repUrl: 'https://f.local/reset/' + MIX }] }, file: 'pages.json', opts: {}, secret: MIX },
  url_h24: { doc: { pages: [{ repUrl: 'https://f.local/reset/' + H24 }] }, file: 'pages.json', opts: {}, secret: H24 },
  href_mix: { doc: { a: { href: 'https://f.local/p/' + MIX } }, file: 'pages.json', opts: {}, secret: MIX },
  dotsep_mix: { doc: { rows: [{ payload: { text: 'v=Rq41xK2m.VpR4tYw8' } }] }, file: 'evidence/net-ws.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: 'Rq41xK2m.VpR4tYw8' },
  colonsep_mix: { doc: { rows: [{ payload: { text: 'v=Rq41xK2m:VpR4tYw8' } }] }, file: 'evidence/net-ws.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: 'Rq41xK2m:VpR4tYw8' },
  space_mix: { doc: { rows: [{ payload: { text: 'v=Rq41xK2m VpR4tYw8' } }] }, file: 'evidence/net-ws.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: 'Rq41xK2m VpR4tYw8' },
  nbsp_mix: { doc: { rows: [{ payload: { text: 'v=Rq41xK2m\u00a0VpR4tYw8' } }] }, file: 'evidence/net-ws.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: 'Rq41xK2m\u00a0VpR4tYw8' },
};

const out = {};
for (const [k, c] of Object.entries(CASES)) {
  const eng = mkEngine();
  eng.redactDoc(c.doc, c.file, c.opts);
  const json = JSON.stringify(c.doc);
  out[k] = { leak: json.includes(c.secret), proxy: json.includes(fp(c.secret)), logN: eng.log().length, out: json.slice(0, 130) };
}
process.stdout.write(JSON.stringify(out));
