const fs=require('fs'),path=require('path');
const {load,SBX,mkRun,runAllText,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const S=(n)=>'R5x'+n+'Zq7xT2mVp';
// click 后紧跟请求 → 归因应落到 click（name=秘密）
const struct={'snap-00001.json':{format:'struct-v0.1',v:1,capturedAt:1788416000000,url:'https://fixture.local/console',title:'控制台',viewport:null,guardrails:{},legend:{},tree:{tag:'body',path:'body',kids:[{tag:'button',path:'body>button#b',name:S(1)}]},landmarks:[],dialogOpen:false,frames:[],meta:{visited:1,nodes:1,textChars:5,hidden:0,budgetHit:0,budgetReason:null,overVisit:0}}};
const rows=[
 {seq:11,kind:'action.click',target:{tag:'button',name:S(1),path:'body>button#b'}},
 {seq:12,kind:'net.request',url:'https://fixture.local/api/list',method:'GET',resourceType:'xhr',requestId:'r12',headers:{}},
 {seq:13,kind:'net.response',url:'https://fixture.local/api/list',method:'GET',resourceType:'xhr',requestId:'r12',status:200},
];
const runDir=mkRun(HEAD,{structs:struct,rows});
HEAD.runOrganize(runDir,{evidence:{shots:'all',structs:'all'}});
const files=runAllText(path.join(runDir,'analysis'));
for(const rel of ['coverage.json','correlation.json','endpoints.json','flows.json','pages.json','snapshots.json','index.json']){
 const f=files.find(x=>x.rel===rel);
 if(!f){console.log(rel+' (缺)');continue;}
 const has=f.text.includes(S(1));
 console.log(rel+' : 明文='+has+(has?'  ::  '+f.text.slice(Math.max(0,f.text.indexOf(S(1))-100),f.text.indexOf(S(1))+60).replace(/\n/g,' '):''));
}
// 归因详情
const cor=JSON.parse(fs.readFileSync(path.join(runDir,'analysis/correlation.json'),'utf8'));
console.log('\nforward:', JSON.stringify(cor.forward));
const ep=JSON.parse(fs.readFileSync(path.join(runDir,'analysis/endpoints.json'),'utf8'));
console.log('endpoints.triggeredBy:', JSON.stringify(ep.endpoints[0].triggeredBy));
