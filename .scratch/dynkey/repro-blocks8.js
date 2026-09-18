/** 主会话亲手复现第八轮 BLOCK-A/B/C。 */
const { createRedactionEngine, loadRedactionRules } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const S = 'Rk11Zq7xT2mVp';
const run = (label, doc, opts, needles) => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  eng.redactDoc(doc, 'probe.json', opts);
  const out = JSON.stringify(doc);
  const leaks = needles.filter((n) => out.includes(n));
  console.log(`[${label}] ${leaks.length ? 'LEAK ' + JSON.stringify(leaks) : 'clean'} :: ${out.slice(0, 170)}`);
};

console.log('===== A：摘要字段名排除的覆盖代价（+R6 回退）=====');
for (const k of ['hash', 'etag', 'md5', 'digest', 'sha256', 'fileHash', 'hashtag', 'CacheDigest']) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ [k]: S }] };
  eng.redactDoc(doc, 'pages.json');
  console.log(`  [${k}] ${JSON.stringify(doc).includes(S) ? 'LEAK' : 'clean'}`);
}
run('A2 body-digests.sample 内 hash 字段', { rows: [{ digest: { sample: { hash: S } } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);

console.log('===== B：值/文本位的分隔符开放集 =====');
for (const [label, text] of [
  ['点分隔', 'a.' + S],
  ['冒号分隔', 'a:' + S],
  ['斜杠分隔', 'a/' + S],
  ['加号分隔', 'a+' + S],
  ['空格分隔', 'a ' + S],
]) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log(`  [${label}] ${JSON.stringify(doc).includes(S) ? 'LEAK' : 'clean'}`);
}

console.log('===== C：机器 token 形秘密（收紧的反向代价）=====');
for (const [label, tok] of [
  ['dop_v1_<64hex>', 'dop_v1_' + 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678abcdef0123456789abcdef0'],
  ['item_<随机>', 'item_' + S],
  ['snap_<随机>', 'snap_' + S],
]) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text: tok } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log(`  [${label}] ${JSON.stringify(doc).includes(tok) ? 'LEAK' : 'clean'}`);
}

console.log('===== 路径类字段的复数/派生名 =====');
for (const k of ['paths', 'refs', 'route', 'hashPath', 'digestPath']) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ [k]: 'body>#' + S }] };
  eng.redactDoc(doc, 'pages.json');
  console.log(`  [${k}] ${JSON.stringify(doc).includes(S) ? 'LEAK' : 'clean'}`);
}
