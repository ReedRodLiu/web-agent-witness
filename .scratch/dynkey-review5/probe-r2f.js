/** probe-r2f.js — 边界长度名字（内联正则 {1,120} 量词）在「非 JSON 整串 / 截断副本」下的可达性。 */
const fs=require('fs'),path=require('path');
const {load,SBX,mkRun,runAllText,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const k121='K'+'x'.repeat(119)+'12';   // 121 字符，字母+数字，无空白 → isOpaqueKey
const k128='K'+'y'.repeat(123)+'9078'; // 128 字符（真实长密钥形态）
function prod(label,text,secret){
  const runDir=mkRun(HEAD,{rows:[{seq:90,kind:'net.ws.frame',wsUrl:'wss://f/ws',direction:'received',opcode:1,size:text.length,payload:{text:text.slice(0,200)}}]});
  HEAD.runOrganize(runDir);
  const files=runAllText(path.join(runDir,'analysis'));
  const hits=files.filter(f=>f.text.includes(secret)).map(f=>f.rel);
  console.log('  '+label+'（len='+secret.length+'）→ '+(hits.length?'LEAK@'+hits.join(','):'clean')+(files.some(f=>f.text.includes(fp8(secret)))?'（代理在位）':''));
  return hits.length>0;
}
let any=false;
console.log('== 长键（>120）名字位');
any=prod('121 字符键 / socket.io 前缀帧', '42{"'+k121+'":1}', k121)||any;
any=prod('128 字符键 / socket.io 前缀帧', '42{"'+k128+'":1}', k128)||any;
any=prod('121 字符键 / 截断副本', ('{"'+k121+'":1,"z":"'+'x'.repeat(300)+'"}').slice(0,200), k121)||any;
any=prod('120 字符键 / socket.io 前缀帧（对照）', '42{"'+('K'+'x'.repeat(118)+'12')+'":1}', 'K'+'x'.repeat(118)+'12')||any;
any=prod('128 字符键 / 头名形态（netHeader）', 'x', 'zzz'); 
// 头名形态单独跑
{const s=k128;const spec={rows:[{seq:91,kind:'net.request',url:'https://f.local/api',method:'GET',resourceType:'xhr',requestId:'r91',headers:{[s]:'v','user-agent':'d'}}]};
 const runDir=mkRun(HEAD,spec);HEAD.runOrganize(runDir);
 const files=runAllText(path.join(runDir,'analysis'));
 const hits=files.filter(f=>f.text.includes(s)).map(f=>f.rel);
 console.log('  128 字符键 / 头名形态 → '+(hits.length?'LEAK@'+hits.join(','):'clean')+(files.some(f=>f.text.includes(fp8(s)))?'（代理在位）':''));
}
console.log('存在泄漏 = '+any);
