/**
 * probe-r2i.js — R2 末批：CSS/HTML 值位对照、无引号属性值、模板串、以及 `<S>` 在 HTML 文本节点。
 * 目的：区分「名字位缺口」（BLOCK 类）与「值位未覆盖（值形态兜底为既定覆盖面）」（NOTE 类）。
 */
const L = require('./lib.js');
const S = 'Zk9wNb3mQx7V';
const U = { userDataKeys: true, fallbackMedium: 'netBody' };

function one(label, text) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', U);
  const out = doc.rows[0].payload.text;
  console.log((out.includes(S) ? '[LEAK]  ' : '[clean] ') + label.padEnd(44) + ' ' + out.slice(0, 120));
}

console.log('=== 名字位（应为 BLOCK 判定输入） ===');
one('CSS 类名/属性名 .<S> { }', '.' + S + ' { color: red }');
one('CSS 自定义属性 --<S>: 1', '--' + S + ': 1');
one('CSS 内联 url(<S>)', 'body { background: url(' + S + '.png) }');
one('HTML 标签名 <' + S + '>', '<' + S + '></' + S + '>');

console.log('\n=== 值位（值形态兜底为既定覆盖面：不透明串不兜底 → 属既定边界） ===');
one('HTML 无引号属性值 data-x=<S>', '<div data-x=' + S + '>y</div>');
one('HTML 引号属性值 data-x="<S>"', '<div data-x="' + S + '">y</div>');
one('HTML 文本节点 <S>', '<p>' + S + '</p>');
one('CSS 值 url(<S>) 引号态', "body { background: url('" + S + "') }");
one('JS 字符串变量 var x = "<S>"', 'var x = "' + S + '";');
one('JS 模板字符串 `x=${y}` 内嵌字面', 'var t = `' + S + '`;');
