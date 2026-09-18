'use strict';
const fs=require('fs'),path=require('path');
const L = require('./lib9.js');
const KEY_ALPHA = 'ZqXmKpRtVnHbLdWgJfYsQc';           // 纯字母 24（无数字）
const KEY_SPACE = 'Zq7xK2mV pR4t';                     // 空格分隔
const KEY_PUREALPHA30='ZqXmKpRtVnHbLdWgJfYsQcMnBvTr';
const runDir = L.mkRun({ bodies: [
  { file:'blobs/a.json', json:{ sessionMap: { [KEY_ALPHA]: { sid: 1 } } } },
  { file:'blobs/b.json', json:{ [KEY_SPACE]: { sid: 2 } } },
  { file:'blobs/c.json', json:{ [KEY_PUREALPHA30]: { sid: 3 } } },
]});
const { analysisDir, bundleDir } = L.runProd(runDir);
const txt = fs.readFileSync(path.join(analysisDir,'evidence','body-digests.ndjson'),'utf8');
console.log('=== analysis/evidence/body-digests.ndjson ===');
for (const line of txt.split('\n')) {
  if (!line.trim()) continue;
  const row = JSON.parse(line);
  console.log(JSON.stringify(row, null, 1));
}
console.log('=== bundle 副本同一文件 ===');
const bt = fs.readFileSync(path.join(bundleDir,'analysis','evidence','body-digests.ndjson'),'utf8');
for (const line of bt.split('\n')) { if (!line.trim()) continue; const r=JSON.parse(line);
  console.log('seq='+r.seq+' keys='+JSON.stringify(r.digest.keys)+' sampleKeys='+JSON.stringify(Object.keys(r.digest.sample||{})));
}
const log = L.readLog(analysisDir);
console.log('=== redaction log ('+log.length+') ===');
for (const e of log) console.log(JSON.stringify(e));
