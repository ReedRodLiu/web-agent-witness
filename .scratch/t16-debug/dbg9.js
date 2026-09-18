const fs=require('fs'),os=require('os'),path=require('path');
const {assertEvidenceReachable}=require('D:/development/网页采集/dist/src/verify/evidence-reachability.js');
const base=os.tmpdir();
const dirs=fs.readdirSync(base).filter(d=>d.startsWith('ac-m16-')&&!d.startsWith('ac-m16min')).map(d=>path.join(base,d)).sort();
const runDir=path.join(dirs[dirs.length-1],fs.readdirSync(dirs[dirs.length-1]).filter(x=>x.startsWith('run-'))[0]);
const r=assertEvidenceReachable(path.join(runDir,'analysis'));
console.log(JSON.stringify(r.hostPathHits,null,1));
