/** 主会话亲手复现第七轮复审 BLOCK-A–C。 */
const { createRedactionEngine, loadRedactionRules } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const S = 'Rk11Zq7xT2mVp';
const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const run = (label, doc, opts, needles) => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  eng.redactDoc(doc, 'probe.json', opts);
  const out = JSON.stringify(doc);
  const leaks = needles.filter((n) => out.includes(n));
  console.log(`[${label}] ${leaks.length ? 'LEAK ' + JSON.stringify(leaks) : 'clean'} :: ${out.slice(0, 165)}`);
};

console.log('===== A：同串内 %XX 使整串兜底失效 =====');
run('A1 同串混入 %XX', { rows: [{ payload: { text: 'a%20b ' + S } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);
run('A2 INI section 名（第六轮 D 复活）', { rows: [{ payload: { text: '[%20' + S + ']' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);
run('A3 downloads textHeadSample 形态', { rows: [{ downloadId: 'd', textHeadSample: 'x%2F ' + S }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);
run('A4 百分号编码的 map key', { rows: [{ payload: { text: encodeURIComponent('{"sessionMap":{"' + S + '":1}}') } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);

console.log('===== B：分词粒度与判据不一致 =====');
run('B1 UUID 作 path', { pages: [{ urlPattern: { path: '/' + UUID } }] }, {}, [UUID]);
run('B2 连字符令牌作 path', { pages: [{ urlPattern: { path: '/' + S + '-suffix' } }] }, {}, [S]);
run('B3 同一 UUID 作键名（对照：应被代理）', { pages: [{ urlPattern: { ['' + UUID]: 1 } }] }, {}, [UUID]);

console.log('===== C：整叶 hex 不扫 =====');
const HEX24 = 'a1b2c3d4e5f60718293a4b5c';
run('C1 裸 24-hex（会话 id 形态）', { rows: [{ payload: { text: HEX24 } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [HEX24]);

console.log('===== 作用面：PATH_LIKE_KEYS 枚举盲区 =====');
for (const [k, label] of [['pagePath', 'pagePath'], ['cssPath', 'cssPath'], ['xpath', 'xpath'], ['filePath', 'filePath'], ['targetPath', 'targetPath']]) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { discovery: [{ [k]: 'body>#' + S }] };
  eng.redactDoc(doc, 'coverage.json');
  console.log(`  [${label}] ${JSON.stringify(doc).includes(S) ? 'LEAK' : 'clean'}`);
}
