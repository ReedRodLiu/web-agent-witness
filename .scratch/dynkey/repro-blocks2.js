/** 主会话亲手复现第二轮复审 4 类 BLOCK。 */
const { createRedactionEngine, loadRedactionRules } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const S = 'Rk11Zq7xT2mVp';       // 不透明秘密
const PHONE = '13911112222';
const run = (label, doc, opts, needles) => {
  const eng = createRedactionEngine(loadRedactionRules({ env: {} }));
  eng.redactDoc(doc, 'probe.json', opts);
  const out = JSON.stringify(doc);
  const leaks = needles.filter((n) => out.includes(n));
  console.log(`[${label}] ${leaks.length ? 'LEAK ' + JSON.stringify(leaks) : 'clean'} :: ${out.slice(0, 200)}`);
};

console.log('===== BLOCK-1 URL query map 序列化参数名 =====');
run('B1 endpoints paramKeys 形态', { endpoints: [{ endpoint: '/x', paramKeys: [{ key: 'data[sessionMap][' + S + ']', n: 1 }] }] }, {},
  [S]);
run('B1b network url 带 map query 名', { rows: [{ url: 'https://f.local/api?data%5BsessionMap%5D%5B' + S + '%5D=1' }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);
run('B1c network url 未编码 map query 名', { rows: [{ url: 'https://f.local/api?data[sessionMap][' + S + ']=1' }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);

console.log('===== BLOCK-2 URL query 整键 = 秘密 =====');
run('B2 repUrl 手机号整键', { pages: [{ repUrl: 'https://f.local/list?' + PHONE + '=1' }] }, {}, [PHONE]);
run('B2b 不透明整键', { pages: [{ repUrl: 'https://f.local/list?' + S + '=1' }] }, {}, [S]);
run('B2c 无值整键', { pages: [{ repUrl: 'https://f.local/list?' + PHONE }] }, {}, [PHONE]);

console.log('===== BLOCK-3 HTTP 头名 =====');
run('B3 头名 = 不透明', { rows: [{ headers: { [S]: 'v' } }] }, { userDataKeys: true, headerKeys: true }, [S]);
run('B3b 头名 = 手机号', { rows: [{ headers: { [PHONE]: 'v' } }] }, { userDataKeys: true, headerKeys: true }, [PHONE]);

console.log('===== BLOCK-4 字段名 / form / multipart / HTML 属性名 =====');
run('B4a submit.fields[].name', { rows: [{ kind: 'action.submit', fields: [{ name: S, value: 'ordinary' }] }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);
run('B4b form-urlencoded 文本', { rows: [{ payload: { text: 'a=1&data%5BsessionMap%5D%5B' + S + '%5D=2' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);
run('B4c multipart name=', { rows: [{ payload: { text: 'Content-Disposition: form-data; name="data[sessionMap][' + S + ']"' } }] }, { userDataKeys: true, fallbackMedium: 'netBody' }, [S]);
run('B4d HTML 属性名', { rows: [{ payload: { text: '<div ' + S + '="v">x</div>' } }] }, { userDataKeys: true, fallbackMedium: 'html' }, [S]);
