/** probe-r2e.js — 第五轮新发现：单字符段前缀（1 字符 CJK/空白段）+ 分隔符 + 不透明秘密
 *  在 对象/文本/URL/头名 四路的生产级可达性核验（旧构建对照）。 */
const fs=require('fs'),path=require('path');
const {load,SBX,SBX_OLD,mkRun,runAllText,readLog,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX), OLD=load(SBX_OLD);
const S='配.Kq7xT2mVpR4t';        // 1 字符 CJK + `.` + 12 字符不透明串
const S2='配[Kq7xT2mVpR4t]';      // 1 字符 CJK + 方括号
const S3='配 Kq7xT2mVpR4t';       // 1 字符 CJK + 空格
const S4='中.Kq7xT2mVpR4t';       // 另一 1 字符 CJK
function prod(lib,label,spec,secrets){
  const runDir=mkRun(lib,spec);
  let threw=null; try{lib.runOrganize(runDir);}catch(e){threw=String(e.message);}
  const files=runAllText(path.join(runDir,'analysis'));
  const res=secrets.map(s=>({s,leak:files.filter(f=>f.text.includes(s)).map(f=>f.rel),proxy:files.some(f=>f.text.includes(fp8(s)))}));
  console.log('  ['+label+'] '+res.map(r=>r.s+' → '+(r.leak.length?'LEAK@'+r.leak.join(','):'clean')+(r.proxy?'（代理在位）':'')).join(' | '));
  return res;
}
const spec={
  rows:[
    {seq:70,kind:'net.request',url:'https://fixture.local/api?'+encodeURIComponent(S)+'=1',method:'GET',resourceType:'xhr',requestId:'r70',headers:{[S2]:'v','user-agent':'d'}},
    {seq:71,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:60,payload:{text:JSON.stringify({[S4]:{a:1}})}},
    {seq:72,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:60,payload:{text:'a=1&'+encodeURIComponent(S3)+'=2'}},
  ],
  bodyRows:[{seq:73,file:'blobs/body-1seg.json',text:JSON.stringify({'配':{[S4]:{z:1}}})}],
};
console.log('== 单字符段前缀向量（生产入口）');
console.log(' OLD(39c9332)：'); prod(OLD,'old',spec,[S,S2,S3,S4]);
console.log(' HEAD(9952e76)：'); prod(HEAD,'head',spec,[S,S2,S3,S4]);
console.log('\n== 对照：双字符 CJK 前缀（第三轮已修，应 clean）');
const S5='配置.Kq7xT2mVpR4t', S6='配置[Kq7xT2mVpR4t]';
prod(HEAD,'head-2char',{
  rows:[{seq:74,kind:'net.request',url:'https://fixture.local/api?'+encodeURIComponent(S5)+'=1',method:'GET',resourceType:'xhr',requestId:'r74',headers:{}},
        {seq:75,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:60,payload:{text:encodeURIComponent(S6)+'=2'}}],
},[S5,S6]);
