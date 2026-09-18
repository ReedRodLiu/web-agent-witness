/** 主会话亲手复现复审 4 类 BLOCK（dynamic-key 轮）。 */
const { createRedactionEngine, loadRedactionRules } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const S = 'Rk11Zq7xT2mVp';   // 不透明秘密（复审所用形态）
const S2 = 'Qz9xT2mKvR4t';

const run = (label, doc, opts, expectLeakFree = true) => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  try { eng.redactDoc(doc, 'evidence/net-ws.ndjson', opts); } catch (e) { console.log(`[${label}] THROW ${e.message.slice(0, 80)}`); return; }
  const out = JSON.stringify(doc);
  const leak = out.includes(S) || out.includes(S2);
  console.log(`[${label}] ${leak ? 'LEAK  ' : 'clean '} ${out.slice(0, 190)}`);
  return { leak, log: eng.log() };
};

console.log('===== BLOCK-1 嵌套容器 =====');
run('B1a sessionMap.user-1001.<secret>', { rows: [{ payload: { text: JSON.stringify({ sessionMap: { 'user-1001': { [S]: {} } } }) } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('B1b sessionMap.data.<secret>', { rows: [{ payload: { text: JSON.stringify({ sessionMap: { data: { [S]: {} } } }) } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });

console.log('===== BLOCK-2 根级 =====');
run('B2 root {"<secret>":{}}', { rows: [{ payload: { text: JSON.stringify({ [S2]: { a: 1 } }) } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });

console.log('===== BLOCK-3 截断 / 前缀 =====');
const full = JSON.stringify({ sessionMap: { [S]: { sid: 1 }, filler: 'x'.repeat(400) } });
run('B3a truncated', { rows: [{ payload: { text: full.slice(0, 200) } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('B3b socket.io prefix', { rows: [{ payload: { text: '42' + JSON.stringify([{ sessionMap: { [S]: {} } }]) } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });

console.log('===== BLOCK-4 编码变体的键位 =====');
run('B4a single-quote key', { rows: [{ payload: { text: "{'sessionMap':{'" + S + "':{}}}" } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('B4b unquoted key', { rows: [{ payload: { text: '{sessionMap:{' + S + ':{}}}' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('B4c percent-encoded key', { rows: [{ payload: { text: encodeURIComponent(JSON.stringify({ sessionMap: { [S]: {} } })) } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });

console.log('===== 参考：已修复面（应 clean）=====');
run('flat sessionMap.<secret>', { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [S]: {} } }) } }] }, { userDataKeys: true, fallbackMedium: 'netBody' });
run('declarative sample nested', (() => { const d = { data: { sessionMap: { [S]: {} } } }; const e = createRedactionEngine(loadRedactionRules({ env: {} })); e.redactUserDataKeys(d, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' }); return d; })(), { userDataKeys: true });
