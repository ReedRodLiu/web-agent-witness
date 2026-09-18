'use strict';
const L = require('./lib9.js');
const S_ALPHA='ZqXmKpRtVnHbLdWgJfYsQc', S_SPACE='Zq7xK2mV pR4t', S_CTRL='Zq7xK2mVpR4t';
const containers=['secrets','auth','credentials','tokens','keys','apiKeys','sessionMap','token','vault','sessions','secretStore','passwords'];
console.log('== 容器名覆盖（经**串内 JSON**路径，与生产一致）==');
for(const c of containers){
  const e=L.mkEngine();
  const doc={rows:[{payload:{text:JSON.stringify({[c]:{[S_ALPHA]:{sid:1}}})}}]};
  e.redactDoc(doc,'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'});
  const out=doc.rows[0].payload.text;
  console.log((out.includes(S_ALPHA)?'PLAINTEXT':'clean    ')+' container='+c.padEnd(13)+' rule='+(e.log()[0]?.rule??'-'));
}
console.log('\n== 生产级（body JSON → digest.sample）嵌套容器 ==');
const cases={
  'root-level':{[S_ALPHA]:{sid:1}},
  'data-wrapper':{data:{[S_ALPHA]:{sid:1}}},
  'deep-wrapper':{a:{b:{[S_ALPHA]:{sid:1}}}},
  'array-of-maps':[{[S_ALPHA]:{sid:1}}],
  'sessionMap':{sessionMap:{[S_ALPHA]:{sid:1}}},
  'space-root':{[S_SPACE]:{sid:1}},
  'space-data':{data:{[S_SPACE]:{sid:1}}},
  'ctrl-map':{sessionMap:{[S_CTRL]:{sid:1}}},
};
for(const [n,json] of Object.entries(cases)){
  const runDir=L.mkRun({bodies:[{file:'blobs/x.json',json}]});
  const {analysisDir,bundleDir}=L.runProd(runDir);
  const bd=require('fs').readFileSync(require('path').join(analysisDir,'evidence','body-digests.ndjson'),'utf8').split('\n').filter(x=>x.trim()).map(x=>JSON.parse(x))[0];
  const log=L.readLog(analysisDir);
  console.log(n.padEnd(14)+' keys='+JSON.stringify(bd.digest.keys).slice(0,70)+' log='+log.length);
}
