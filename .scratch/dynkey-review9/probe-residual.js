'use strict';
const fs=require('fs'),path=require('path');
const L = require('./lib9.js');
const S_ALPHA='ZqXmKpRtVnHbLdWgJfYsQc', S_SPACE='Zq7xK2mV pR4t', S_CTRL='Zq7xK2mVpR4t';
console.log('== 1) 凭证容器名覆盖（哪些容器名能触发作用域支）==');
const containers=['secrets','auth','credentials','tokens','keys','apiKeys','sessionMap','token','passwordMap','secretMap','vault','keyMap','credMap','accessTokens','authTokens'];
for(const c of containers){
  const e=L.mkEngine(); const doc={ [c]: { [S_ALPHA]: { sid:1 } } };
  e.redactDoc(doc,'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'});
  console.log((JSON.stringify(doc).includes(S_ALPHA)?'PLAINTEXT':'clean    ')+' container='+c);
}
console.log('\n== 2) 生产 run 台账：键位泄漏是否有条目 ==');
const runDir=L.mkRun({bodies:[
  {file:'blobs/a.json',json:{[S_ALPHA]:{sid:1}}},
  {file:'blobs/b.json',json:{[S_SPACE]:{sid:2}}},
  {file:'blobs/c.json',json:{[S_CTRL]:{sid:3}}},
]});
const {analysisDir}=L.runProd(runDir);
const log=L.readLog(analysisDir);
console.log('log entries='+log.length);
for(const e of log) console.log('  '+JSON.stringify(e));
const bd=fs.readFileSync(path.join(analysisDir,'evidence','body-digests.ndjson'),'utf8').split('\n').filter(x=>x.trim()).map(x=>JSON.parse(x));
console.log('body-digests keys/sample:');
for(const r of bd) console.log('  seq'+r.seq+' '+JSON.stringify(r.digest.keys)+' '+JSON.stringify(r.digest.sample));
console.log('\n== 3) 双重编码 / 部分改写形态（⑬NOTE-8 复核）==');
for(const t of ['%257B%2522token%2522%253A%2522'+S_CTRL+'%2522%257D','%7B%22token%22%3A%22'+S_CTRL+'%22%7D','a%2520b '+S_CTRL]){
  const e=L.mkEngine(); const doc={rows:[{payload:{text:t}}]};
  e.redactDoc(doc,'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'});
  const out=doc.rows[0].payload.text;
  console.log((out.includes(S_CTRL)?'PLAINTEXT':'clean    ')+' in='+t.slice(0,40)+'  out='+out.slice(0,80));
}
console.log('\n== 4) 误伤量化：典型业务响应字段（12 个）==');
const biz={traceId:'d3f1a9c4b7e2508f',sessionToken:'AbCdEfGhIjKlMnOp',orderNo:'SKU-2026-000123',iso:'2026-09-17T19:54:56.123Z',uuid:'3f2504e0-4f89-11d3-9a0c-0305e82c3301',email:'user@example.com',url:'https://f.local/api/items?page=2',title:'商品列表',count:12,hex8:'a1b2c3d4',lower20:'abcdefghijklmnopqrst',snap:'snap-00001-v.png'};
let changed=0,total=0;
for(const [k,v] of Object.entries(biz)){
  const e=L.mkEngine(); const doc={rows:[{[k]:v}]};
  e.redactDoc(doc,'pages.json',{});
  const out=JSON.stringify(doc);
  const ch=!out.includes(JSON.stringify(v).slice(1,-1)) && typeof v==='string';
  if(typeof v==='string'){total++; if(ch)changed++;}
  console.log((ch?'REWRITTEN ':'verbatim  ')+k+'='+String(v).slice(0,32));
}
console.log('rewrite '+changed+'/'+total);
