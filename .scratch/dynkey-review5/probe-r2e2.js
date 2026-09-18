const fs=require('fs'),path=require('path');
const {load,SBX,mkRun,runAllText,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const K='Kq7xT2mVpR4t';
const O=()=>{const o={};return o;};
const o1=O(); o1['配 '+K]={a:1};
const cases=[
 ['空格分隔（百分号编码名）', {rows:[{seq:80,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:60,payload:{text:'a=1&'+encodeURIComponent('配 '+K)+'=2'}}]}],
 ['空格分隔（文本 key 形态）', {rows:[{seq:81,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:60,payload:{text:'{"配 '+K+'":1}'}}]}],
 ['单字符 CJK + 空格（对象键）', {bodyRows:[{seq:82,file:'blobs/body-sp.json',text:JSON.stringify(o1)}]}],
];
for(const [label,spec] of cases){
  const runDir=mkRun(HEAD,spec);
  HEAD.runOrganize(runDir);
  const files=runAllText(path.join(runDir,'analysis'));
  const hits=[];
  for(const f of files){
    if(f.text.includes(K)){
      const i=f.text.indexOf(K);
      hits.push(f.rel+' :: '+f.text.slice(Math.max(0,i-80),i+K.length+20).replace(/\n/g,' ')+'   [命名形态见上]');
    }
  }
  console.log('\n== '+label);
  console.log('  裸串 K 命中: '+(hits.length? '\n    '+hits.join('\n    ') : '(无)'));
  console.log('  整键代理 '+fp8('配 '+K)+' 在位 = '+files.some(f=>f.text.includes(fp8('配 '+K))));
}
