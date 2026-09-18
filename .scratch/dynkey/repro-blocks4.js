/** 主会话亲手复现第四轮复审 BLOCK-A–D。 */
const { createRedactionEngine, loadRedactionRules } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const S = 'Rk11Zq7xT2mVp';
const PHONE = '13911112222';
const run = (label, doc, opts, needles) => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  eng.redactDoc(doc, 'probe.json', opts);
  const out = JSON.stringify(doc);
  const leaks = needles.filter((n) => out.includes(n));
  console.log(`[${label}] ${leaks.length ? 'LEAK ' + JSON.stringify(leaks) : 'clean'} :: ${out.slice(0, 190)}`);
};

console.log('===== BLOCK-A：name 位无 value 兄弟（pair-aware 门过窄）=====');
run('A1 action.focus target.name', { rows: [{ kind: 'action.focus', target: { tag: 'input', name: S } }] }, { userDataKeys: true, fallbackMedium: 'action' }, [S]);
run('A2 action.click target.name', { rows: [{ kind: 'action.click', target: { tag: 'button', name: PHONE } }] }, { userDataKeys: true, fallbackMedium: 'action' }, [PHONE]);
run('A3 struct landmark name（无 value 兄弟）', { tree: { kids: [{ tag: 'button', name: S }] } }, { userDataKeys: true, fallbackMedium: 'struct' }, [S]);

console.log('===== BLOCK-B：pages[].urlPattern.queryKeys[] =====');
run('B1 queryKeys[] 键名 = 秘密', { pages: [{ urlPattern: { queryKeys: [{ key: 'data[sessionMap][' + S + ']', n: 1 }] } }] }, {}, [S]);
run('B2 queryKeys[] 整键 = 手机号', { pages: [{ urlPattern: { queryKeys: [{ key: PHONE, n: 1 }] } }] }, {}, [PHONE]);

console.log('===== BLOCK-C：URL fragment 名字位 =====');
run('C1 fragment 参数名', { pages: [{ repUrl: 'https://f.local/p#a=1&' + S + '=2' }] }, {}, [S]);
run('C2 fragment 整项', { rows: [{ url: 'https://f.local/p#' + PHONE }] }, { userDataKeys: true }, [PHONE]);

console.log('===== BLOCK-D：文本名字位语法族（分诊）=====');
for (const [label, text] of [
  ['multipart 无引号 name=', 'Content-Disposition: form-data; name=data[sessionMap][' + S + ']'],
  ['filename*', "Content-Disposition: form-data; filename*=UTF-8''" + S + '.txt'],
  ['Content-ID 单尖括号', 'Content-ID: <' + S + '>'],
  ['YAML 键', S + ': 1'],
  ['TOML 键', S + ' = 1'],
  ['XML 元素名', '<' + S + '>x</' + S + '>'],
  ['JSON Pointer', '{"$ref":"#/' + S + '"}'],
  ['JSONPath', '$.data.' + S],
  ['JS 解构', 'const {' + S + '} = obj'],
  ['JS 模板串', '`x${' + S + '}y`'],
  ['CSS var', ':root{--' + S + ':1}'],
  ['protobuf 字段名', 'string ' + S + ' = 1;'],
]) {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  const doc = { rows: [{ payload: { text } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  console.log(`  [${label}] ${out.includes(S) ? 'LEAK' : 'clean'} :: ${doc.rows[0].payload.text.slice(0, 110)}`);
}
