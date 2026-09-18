const fs=require('fs'),path=require('path');
const {load,SBX,mkRun,runAllText,fp8,readLog}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const S=(n)=>'R9h'+String(n).padStart(2,'0')+'Zq7xT2mVp';
// 值位 vs 名位判定：不同位置形态
const cases=[
 ['1 JSON 对象键（对象路径）', {rows:[{payload:{text:JSON.stringify({m:{[S(1)]:{a:1}}})}}]},{userDataKeys:true,fallbackMedium:'netBody'}],
 ['2 JSON 对象键（顶层无容器）', {rows:[{payload:{text:JSON.stringify({[S(2)]:{a:1}})}}]},{userDataKeys:true,fallbackMedium:'netBody'}],
 ['3 JSON 字符串值（值位；既有覆盖面）', {rows:[{payload:{text:JSON.stringify({note:S(3)})}}]},{userDataKeys:true,fallbackMedium:'netBody'}],
 ['4 裸值（非 JSON 文本）', {rows:[{payload:{text:S(4)}}]},{userDataKeys:true,fallbackMedium:'netBody'}],
 ['5 form-urlencoded 名位', {rows:[{payload:{text:'a=1&'+S(5)+'=2'}}]},{userDataKeys:true,fallbackMedium:'netBody'}],
];
for(const [label,doc,opt] of cases){
 const d=JSON.parse(JSON.stringify(doc));
 HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}})).redactDoc(d,'evidence/net-ws.ndjson',opt);
 console.log(label+'\n   out='+JSON.stringify(d).slice(0,200));
}
