'use strict';
const L = require('./lib9.js');
// 引擎级快速判定：内容副本上下文（userDataKeys+netBody）与路径字段上下文
const cases = [
  // 摘要字段名 × 值形态（HEAD 残余）
  ['FIELD hash + lower24hex', {rows:[{hash:'a1b2c3d4e5f60718293a4b5c'}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['FIELD sha256 + 48hex', {rows:[{sha256:'9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928'}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['FIELD etag + 32hex', {rows:[{etag:'deadbeefdeadbeefdeadbeefdeadbeef'}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['FIELD md5 + 16hex', {rows:[{md5:'a1b2c3d4e5f60718'}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  // 分隔符向量（值/文本位）
  ['VAL space-sep', {rows:[{payload:{text:'token=Zq7xK2mV pR4tHm3p'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['VAL colon-sep', {rows:[{payload:{text:'Zq7xK2mVpR4t:K9mP2nQ7'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['VAL dot-sep', {rows:[{payload:{text:'Zq7xK2mVpR4t.Hm3pLd9w'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['VAL slash-aws', {rows:[{payload:{text:'AKIAIOSFODNN7EXAMPLE wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['VAL base64plus', {rows:[{payload:{text:'Zq7xK2mVpR4t+Hm3pLd9w/Xc2Q=='}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['VAL chr(10) sep', {rows:[{payload:{text:'Zq7xK2mVpR4t\nHm3pLd9wXc2Q'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['VAL tab sep', {rows:[{payload:{text:'Zq7xK2mVpR4t\tHm3pLd9wXc2Q'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['VAL NBSP sep', {rows:[{payload:{text:'Zq7xK2mVpR4t\u00A0Hm3pLd9wXc2Q'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['VAL fullwidth space', {rows:[{payload:{text:'Zq7xK2mVpR4t\u3000Hm3pLd9wXc2Q'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  // 下划线/机器 token
  ['MACHINE sess_', {rows:[{payload:{text:'sess_9f3ka2mx7q1zb4'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['MACHINE snap-', {rows:[{payload:{text:'snap-9f3ka2mx7q1z'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['MACHINE dopshort', {rows:[{payload:{text:'dop_v1_a1b2c3d4e5f60718'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  ['MACHINE lowercase16', {rows:[{payload:{text:'a1b2c3d4e5f60718'}}]}, {userDataKeys:true,fallbackMedium:'netBody'}],
  // 路径类字段
  ['PATHFIELD hashPath 12mix', {coverage:{hashPath:'body>#Vc3kNq7zWs5L'}}, {}],
  ['PATHFIELD digestPath 12mix', {coverage:{digestPath:'Kx8mQ2vN7pR4'}}, {}],
  ['PATHFIELD pathRefs[]', {coverage:{pathRefs:['/apps/Vc3kNq7zWs5L/x']}}, {}],
  ['PATHFIELD route', {coverage:{route:'Vc3kNq7zWs5L'}}, {}],
  ['PATHFIELD xpathExpr', {coverage:{xpathExpr:'//div[@id="Vc3kNq7zWs5L"]'}}, {}],
  ['PATHFIELD locator', {coverage:{locator:'css=Vc3kNq7zWs5L'}}, {}],
  ['PATHFIELD sourceReference', {coverage:{sourceReference:'Vc3kNq7zWs5L'}}, {}],
];
for (const [label, doc, opts] of cases) {
  const r = L.engPass(doc, 'evidence/net-ws.ndjson', opts);
  const secrets = ['a1b2c3d4e5f60718293a4b5c','9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928','deadbeefdeadbeefdeadbeefdeadbeef','a1b2c3d4e5f60718','Zq7xK2mV','Hm3pLd9w','K9mP2nQ7','wJalrXUtnFEMI','K7MDENG','bPxRfiCYEXAMPLEKEY','9f3ka2mx7q1zb4','9f3ka2mx7q1z','Vc3kNq7zWs5L','Kx8mQ2vN7pR4'];
  const hit = secrets.filter(s => r.json.includes(s));
  console.log((hit.length ? 'LEAK ' : 'clean') + ' | ' + label + (hit.length ? '  <<' + hit.join(',') + '>>' : '') + (r.log.length ? ' (log ' + r.log.length + ')' : ''));
}
