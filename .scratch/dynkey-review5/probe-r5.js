/** probe-r5.js — R5 碰撞：独立构造真实 sha256-8 碰撞对（≥12 字符，须真被改名），
 *  对象路径 + 头名路径；核验 fail closed / 错误信息 / 抛错后对象不变 / 台账。 */
const fs=require('fs'),path=require('path');
const crypto=require('crypto');
const {load,SBX,mkRun,readLog,runAllText}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const fp=v=>'sha256:'+crypto.createHash('sha256').update(v).digest('hex').slice(0,8);

// 暴力搜索：12+ 字符、字母+数字（满足 isOpaqueKey）的真实碰撞对
const seen=new Map(); let pair=null, n=0;
for(let i=0;i<20000000 && !pair;i++){
  const cand='K'+String(i).padStart(11,'0');   // K00000000001 → 12 字符
  n++;
  const h=fp(cand);
  if(seen.has(h)&&seen.get(h)!==cand){pair=[seen.get(h),cand,h];} else seen.set(h,cand);
}
console.log('搜索 '+n+' 个候选；碰撞对 =', pair[0], '/', pair[1], '→', pair[2], '（两者均满足 isOpaqueKey:', (pair[0].length>=12), ')');

// ---- 对象路径（声明式入口）
const eng=HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));
const obj={sessionMap:{[pair[0]]:{sid:1},[pair[1]]:{sid:2}}};
let threw=null, errMsg=null;
try{ eng.redactUserDataKeys(obj,{file:'evidence/body-digests.ndjson',pointer:'/rows/0/digest/sample',medium:'netBody'});}catch(e){threw='THREW';errMsg=String(e.message);}
console.log('\n[对象路径] threw='+threw);
console.log('  错误信息含原键 = '+ (errMsg? (errMsg.includes(pair[0])||errMsg.includes(pair[1])) : 'n/a')+' ; 信息 = '+errMsg);
console.log('  抛错后对象键集 = '+JSON.stringify(Object.keys(obj.sessionMap).sort())+' （应保持原样）');
console.log('  台账 = '+eng.log().length+' 条');

// ---- 头名路径（生产入口）
const spec={rows:[{seq:90,kind:'net.request',url:'https://fixture.local/api',method:'GET',resourceType:'xhr',requestId:'r90',headers:{[pair[0]]:'vA',[pair[1]]:'vB'}}]};
const runDir=mkRun(HEAD,spec);
let threw2=null, msg2=null;
try{ HEAD.runOrganize(runDir); }catch(e){threw2='THREW';msg2=String(e.message);}
console.log('\n[头名路径/生产入口] threw='+threw2+'  msg='+msg2);
if(threw2){
  console.log('  错误信息含原键 = '+(msg2.includes(pair[0])||msg2.includes(pair[1])));
  const net=path.join(runDir,'analysis/evidence/network.ndjson');
  console.log('  network.ndjson 存在 = '+fs.existsSync(net));
  if(fs.existsSync(net)){const h=JSON.parse(fs.readFileSync(net,'utf8').split('\n').filter(l=>l.trim())[0]).headers;console.log('  headers 键集 = '+JSON.stringify(Object.keys(h).sort()));}
  console.log('  analysis 台账文件存在 = '+fs.existsSync(path.join(runDir,'analysis/redaction/log.json')));
}
// ---- 头名路径（引擎级：直接 redactDoc, headerKeys）
{const e2=HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));
 const doc={rows:[{headers:{[pair[0]]:'vA',[pair[1]]:'vB'}}]};
 let t=null,m=null; try{e2.redactDoc(doc,'evidence/network.ndjson',{userDataKeys:true,headerKeys:true});}catch(err){t='THREW';m=String(err.message);}
 console.log('\n[头名路径/引擎级] threw='+t+'  含原键='+(m?(m.includes(pair[0])||m.includes(pair[1])):'n/a')+'  对象键集='+JSON.stringify(Object.keys(doc.rows[0].headers).sort())+'  台账='+e2.log().length);
}
// ---- 植入既有兄弟代理名
{const e3=HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));
 const planted={sessionMap:{[pair[0]]:{sid:1},[fp(pair[0])]:{sid:2}}};
 let t=null,m=null; try{e3.redactUserDataKeys(planted,{file:'f',pointer:'/p',medium:'netBody'});}catch(err){t='THREW';m=String(err.message);}
 console.log('\n[植入既有代理名] threw='+t+'  含原键='+(m?(m.includes(pair[0])):'n/a')+'  键集='+JSON.stringify(Object.keys(planted.sessionMap).sort())+'  台账='+e3.log().length);
}
// ---- 串内对象路径（WS 帧 payload.text 内）
{const e4=HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));
 const doc={rows:[{payload:{text:JSON.stringify({sessionMap:{[pair[0]]:{},[pair[1]]:{}}})}}]};
 let t=null,m=null; try{e4.redactDoc(doc,'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'});}catch(err){t='THREW';m=String(err.message);}
 console.log('\n[串内对象路径] threw='+t+'  含原键='+(m?(m.includes(pair[0])||m.includes(pair[1])):'n/a'));
}
