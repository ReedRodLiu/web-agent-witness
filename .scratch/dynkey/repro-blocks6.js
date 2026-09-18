/** 主会话亲手复现第六轮复审 BLOCK-A–D。 */
const { createRedactionEngine, loadRedactionRules } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const S = 'Rk11Zq7xT2mVp';
const run = (label, doc, opts, needles) => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  eng.redactDoc(doc, 'probe.json', opts);
  const out = JSON.stringify(doc);
  const leaks = needles.filter((n) => out.includes(n));
  console.log(`[${label}] ${leaks.length ? 'LEAK ' + JSON.stringify(leaks) : 'clean'} :: ${out.slice(0, 175)}`);
};

console.log('===== A：CJK 前缀段的内联形态 =====');
run('A1 data.配.<S>', { rows: [{ payload: { text: 'data.配.' + S } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);

console.log('===== B：JSON Pointer 多段 =====');
run('B1 #/defs/<S>', { rows: [{ payload: { text: '{"$ref":"#/defs/' + S + '"}' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);
run('B2 #/<S>/x', { rows: [{ payload: { text: '#/' + S + '/x' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);

console.log('===== C：元素 id 经 CSS 路径 =====');
run('C1 body>button#<S>', { discovery: [{ name: 'n', path: 'body>button#' + S }] }, {}, [S]);
run('C2 struct path', { tree: { kids: [{ tag: 'button', path: 'body>button#' + S, name: 'ok' }] } }, { userDataKeys: true, fallbackMedium: 'struct' }, [S]);

console.log('===== D：INI/TOML section 名与带引号键 =====');
run('D1 [<S>] section', { rows: [{ payload: { text: '[' + S + ']\nkey=1' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);
run('D2 "<S>" = 1', { rows: [{ payload: { text: '"' + S + '" = 1' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);
