/** probe-r2g.js — 内联正则键长量词 {1,120} 的精确边界（socket.io 前缀帧 = 非 JSON 整串）。 */
const fs=require('fs'),path=require('path');
const {load,SBX,mkRun,runAllText,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
function key(n){return 'K'+'x'.repeat(n-3)+'12';} // 长度 n，字母+数字
for(const n of [119,120,121,122,128]){
  const k=key(n);
  const text='42{"'+k+'":1}';
  const runDir=mkRun(HEAD,{rows:[{seq:95+n%7,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:text.length,payload:{text}}]});
  HEAD.runOrganize(runDir);
  const files=runAllText(path.join(runDir,'analysis'));
  const leak=files.filter(f=>f.text.includes(k)).map(f=>f.rel);
  const prox=files.some(f=>f.text.includes(fp8(k)));
  console.log(`  键长 ${n}: ${leak.length?'LEAK@'+leak.join(','):'clean'}${prox?'（代理在位）':''}`);
}
// 头名/对象路径对照（无内联正则）
for(const n of [128]){
  const k=key(n);
  const spec={rows:[{seq:120,kind:'net.request',url:'https://f.local/api',method:'GET',resourceType:'xhr',requestId:'r120',headers:{[k]:'v'}}]};
  const runDir=mkRun(HEAD,spec);HEAD.runOrganize(runDir);
  const files=runAllText(path.join(runDir,'analysis'));
  console.log(`  头名形态 ${n}（对象路径对照）: ${files.some(f=>f.text.includes(k))?'LEAK':'clean'}${files.some(f=>f.text.includes(fp8(k)))?'（代理在位）':''}`);
}
