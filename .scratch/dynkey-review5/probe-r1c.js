/** probe-r1c.js — 校正 R1 中「missProxy=artifact」的 5 条：用**整键代理**精确核对。 */
const fs=require('fs'),path=require('path');
const {load,SBX,mkRun,runAllText,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const S=(n)=>'R5v'+n+'Zq7xT2mVp';
const PH=(n)=>'1391111'+String(1000+n).slice(-4);
function check(label,spec,proxies,secrets){
  const runDir=mkRun(HEAD,spec);HEAD.runOrganize(runDir);
  const files=runAllText(path.join(runDir,'analysis'));
  const txt=files.map(f=>f.text).join('\n');
  const miss=proxies.filter(p=>!txt.includes(p));
  const leak=secrets.filter(s=>txt.includes(s));
  console.log('  '+label+'\n     整键代理 '+(miss.length?'缺失:'+JSON.stringify(miss):'全部在位')+' ; 明文 '+(leak.length?'LEAK:'+JSON.stringify(leak):'零'));
}
check('R2-1 内嵌 map URL 参数名（未编码）',{rows:[{seq:21,kind:'net.request',url:'https://fixture.local/api?data[sessionMap]['+S(12)+']=1',method:'GET',resourceType:'xhr',requestId:'r22',headers:{}}]},[fp8('data[sessionMap]['+S(12)+']')],[S(12)]);
check('R2-1 内嵌 map URL 参数名（编码）',{rows:[{seq:22,kind:'net.request',url:'https://fixture.local/api?data%5BsessionMap%5D%5B'+S(13)+'%5D=1',method:'GET',resourceType:'xhr',requestId:'r23',headers:{}}]},[fp8('data[sessionMap]['+S(13)+']')],[S(13)]);
check('R2-4 form-urlencoded 编码参数名（内嵌 map）',{rows:[{seq:28,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:40,payload:{text:'a=1&data%5BsessionMap%5D%5B'+S(17)+'%5D=2'}}]},[fp8('data[sessionMap]['+S(17)+']')],[S(17)]);
check('R3-C 分段（CJK/空格/连字符前缀，2 字符 CJK 起）',{bodyRows:[{seq:40,file:'blobs/b.json',text:JSON.stringify({c:{['配置['+S(26)+']']:{a:1},['user map['+S(27)+']']:{b:2},['x-'+S(28)]:{c:3}}})}]},[fp8('配置['+S(26)+']'),fp8('user map['+S(27)+']'),fp8('x-'+S(28))],[S(26),S(27),S(28)]);
check('R3-D 内联名字位（数字起始/括号键/GraphQL 变量）',{rows:[
  {seq:41,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:40,payload:{text:'{sessionMap:{9'+S(29)+':{}}}'}},
  {seq:42,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:40,payload:{text:'{'+S(30)+'[a]:{}}'}},
  {seq:45,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:40,payload:{text:'query($'+S(33)+':String){x}'}}]},
  [fp8('9'+S(29)), 'v_'+fp8(S(33)).slice(7), fp8(S(30)+'[a]')],[S(29),S(30),S(33)]);
check('R4-D multipart 无引号 name / filename*',{rows:[
  {seq:71,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:40,payload:{text:'Content-Disposition: form-data; name=data[sessionMap]['+S(45)+']'}},
  {seq:72,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:40,payload:{text:"Content-Disposition: form-data; filename*=UTF-8''"+S(46)+'.txt'}}]},
  [fp8('data[sessionMap]['+S(45)+']'), fp8(S(46)+'.txt')],[S(45),S(46)]);
// 附带：裸 form 项（无 =）在**文本**路径的可达性（对照 URL 路径已修）
check('对照 X1 URL 路径无 = 整项（应 clean）',{rows:[{seq:80,kind:'net.request',url:'https://fixture.local/list?'+S(50),method:'GET',resourceType:'xhr',requestId:'r80',headers:{}}]},[fp8(S(50))],[S(50)]);
check('对照 X2 文本路径无 = 整项（裸 form 项）',{rows:[{seq:81,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:40,payload:{text:'a=1&'+S(51)}}]},[fp8(S(51))],[S(51)]);
