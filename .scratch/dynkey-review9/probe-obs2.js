'use strict';
const L = require('./lib9.js');
const W={userDataKeys:true,fallbackMedium:'netBody'};
const out=[];
const say=(v,l)=>out.push(v+'\t'+l);
const run=(doc,file,opts)=>{const e=L.mkEngine();e.redactDoc(doc,file,opts);return {json:JSON.stringify(doc),doc,log:e.log()};};
// 长度支（12-19 全小写无下划线，路径类字段）
say(run({coverage:{pagePath:'body>#abcdefghijkl'}},'coverage.json',{}).json.includes('abcdefghijkl')?'LEAK':'ok','len/low17-pagePath');
say(run({coverage:{pagePath:'body>#a1b2c3d4e5f60718a'}},'coverage.json',{}).json.includes('a1b2c3d4e5f60718a')?'LEAK':'ok','len/low17hex-pagePath');
say(run({coverage:{pagePath:'body>#mznqtwrpvhkl'}},'coverage.json',{}).json.includes('mznqtwrpvhkl')?'LEAK':'ok','len/low12-pagePath');
// 机器 token 小写无点形态（长度支 12 时会被代理 → 误伤）
say(run({coverage:{pagePath:'body>#snap00001v'}},'coverage.json',{}).json.includes('snap00001v')?'ok':'CHANGED','machine/snap00001v');
say(run({coverage:{pagePath:'snap-00001-v'}},'coverage.json',{}).json.includes('snap-00001-v')?'ok':'CHANGED','machine/snap-00001-v');
// 加号支（base64 尾段）
say(run({rows:[{payload:{text:'v: Zq7xK2mVpR4t+Hm3pLd9w'}}]},'evidence/net-ws.ndjson',W).json.includes('Hm3pLd9w')?'LEAK':'ok','plus/tail-frag');
say(run({rows:[{payload:{text:'v: Zq7xK2mVpR4t+Hm3pLd9w'}}]},'evidence/net-ws.ndjson',W).json.includes('Zq7xK2mVpR4t+Hm3pLd9w')?'LEAK':'ok','plus/full');
// 摘要排除半径（宽字段名方向）
say(run({coverage:{hashtag:'body>#Vc3kNq7zWs5L'}},'coverage.json',{}).json.includes('Vc3kNq7zWs5L')?'LEAK':'ok','digest/hashtag-widen');
say(run({coverage:{sha256Path:'body>#Vc3kNq7zWs5L'}},'coverage.json',{}).json.includes('Vc3kNq7zWs5L')?'LEAK':'ok','digest/sha256Path');
say(run({rows:[{payload:{text:JSON.stringify({sha256:'Zq7xK2mV pR4t'})}}]},'evidence/net-ws.ndjson',W).json.includes('Zq7xK2mV pR4t')?'LEAK':'ok','digest/sha256-space-value');
console.log(out.join('\n'));
