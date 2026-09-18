'use strict';
const L=require('./lib9.js');
const AWS='wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
const W={userDataKeys:true,fallbackMedium:'netBody'};
// 键位（串内 JSON，生产等价路径）
const e=L.mkEngine();
const doc={rows:[{payload:{text:JSON.stringify({container:{[AWS]:{sid:1}}})}}]};
e.redactDoc(doc,'evidence/net-ws.ndjson',W);
console.log('KEY(串内JSON) out='+doc.rows[0].payload.text+'  log='+JSON.stringify(e.log().map(x=>x.rule)));
console.log('  full-present='+doc.rows[0].payload.text.includes(AWS)+'  proxy='+doc.rows[0].payload.text.includes(L.fp(AWS)));
// 生产级
const runDir=L.mkRun({bodies:[{file:'blobs/s.json',json:{container:{[AWS]:{sid:1}}}}]});
const {analysisDir}=L.runProd(runDir);
const fs=require('fs'),path=require('path');
const bd=JSON.parse(fs.readFileSync(path.join(analysisDir,'evidence','body-digests.ndjson'),'utf8').trim());
console.log('PROD keys='+JSON.stringify(bd.digest.keys)+' sample='+JSON.stringify(bd.digest.sample));
console.log('  log='+JSON.stringify(L.readLog(analysisDir).map(x=>x.rule)));
