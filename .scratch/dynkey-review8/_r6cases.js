/* 同一批用例在「轮6 构建 20f4e66」与「HEAD 69d1813」上各跑一次：证明 digest 字段名排除是否为本轮引入的回退。 */
'use strict';
const { mkEngine, fp } = require('./lib.js');

const MIX = 'Rq41xK2mVpR4t';
const U24 = 'sess_9f8e7d6c5b4a3f21';
const UUID = '550e8400-e29b-41d4-a716-446655440000';
const H24 = 'f3a7b1c9d2e40586a1b2c3d4';

const CASES = {};
for (const [k, v] of [['hash', MIX], ['etag', MIX], ['md5', MIX], ['digest', MIX], ['checksum', MIX], ['sha256', MIX], ['fileHash', MIX], ['hashtag', MIX], ['CacheDigest', MIX]]) {
  CASES['obj_' + k + '_mix'] = { doc: { digest: { sample: { [k]: v } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: v };
}
CASES['obj_hash_uuid'] = { doc: { digest: { sample: { hash: UUID } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: UUID };
CASES['obj_hash_u24'] = { doc: { digest: { sample: { hash: U24 } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: U24 };
CASES['obj_hash_h24'] = { doc: { digest: { sample: { hash: H24 } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: H24 };
CASES['ctl_nothash_mix'] = { doc: { digest: { sample: { sid: MIX } } }, file: 'evidence/body-digests.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: MIX };
CASES['str_hash_mix'] = { doc: { rows: [{ payload: { text: JSON.stringify({ hash: MIX }) } }] }, file: 'evidence/net-ws.ndjson', opts: { userDataKeys: true, fallbackMedium: 'netBody' }, secret: MIX };
CASES['coverage_hash_mix'] = { doc: { discovery: [{ hash: MIX }] }, file: 'coverage.json', opts: {}, secret: MIX };
CASES['actions_hash_mix'] = { doc: { rows: [{ valueFp: MIX }] }, file: 'evidence/actions.ndjson', opts: { userDataKeys: true }, secret: MIX };

const out = {};
for (const [k, c] of Object.entries(CASES)) {
  const eng = mkEngine();
  eng.redactDoc(c.doc, c.file, c.opts);
  const json = JSON.stringify(c.doc);
  out[k] = { leak: json.includes(c.secret), proxy: json.includes(fp(c.secret)), logN: eng.log().length, out: json.slice(0, 120) };
}
process.stdout.write(JSON.stringify(out));
