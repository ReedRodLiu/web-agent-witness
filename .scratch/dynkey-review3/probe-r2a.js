/**
 * probe-r2a.js — 头名秘密的日志明文泄漏（最小复现，引擎级） + where 形态错误（双重 #）证据。
 */
const L = require('./lib.js');
const H = 'Yy3mNb8wQz6P';
const P = '13911112222';   // 手机号形头名
const Q = 'Uq7xK2mVpR4t';

console.log('=== A) 引擎级最小复现：headers 键名 = 不透明秘密 ===');
{
  const { eng, R } = L.newEngine(L.HEAD);
  const doc = { rows: [{ headers: { [H]: 'v', 'user-agent': 'demo' }, url: 'https://f.local/a?' + Q + '=1' }] };
  eng.redactDoc(doc, 'evidence/network.ndjson', { headerKeys: true });
  console.log('脱敏后文档 = ' + JSON.stringify(doc));
  console.log('日志 = ' + JSON.stringify(eng.log(), null, 1));
  const logText = JSON.stringify(eng.log());
  console.log('日志含原头名 ' + H + ' ? ' + logText.includes(H) + '   <== 必须为 false');
}

console.log('\n=== B) 手机号形头名（值形态规则） ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ headers: { [P]: 'v' } }] };
  eng.redactDoc(doc, 'evidence/network.ndjson', { headerKeys: true });
  console.log('脱敏后 = ' + JSON.stringify(doc));
  console.log('日志 = ' + JSON.stringify(eng.log()));
  console.log('日志含原头名 ' + P + ' ? ' + JSON.stringify(eng.log()).includes(P) + '   <== 必须为 false');
}

console.log('\n=== C) URL 参数名命中的 where 形态（双重 # 不可解析） ===');
{
  const { eng, R } = L.newEngine(L.HEAD);
  const doc = { rows: [{ url: 'https://f.local/a?' + Q + '=1' }] };
  eng.redactDoc(doc, 'pages.json');
  console.log('脱敏后 = ' + JSON.stringify(doc));
  console.log('日志 = ' + JSON.stringify(eng.log()));
}

console.log('\n=== D) 声明式入口（digest.sample）头名不在其内，验证对照：字段名 name 位 where ===');
{
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ fields: [{ name: H, type: 'text', value: 'x' }] }] };
  eng.redactDoc(doc, 'evidence/actions.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('脱敏后 = ' + JSON.stringify(doc));
  console.log('日志 = ' + JSON.stringify(eng.log()));
}
