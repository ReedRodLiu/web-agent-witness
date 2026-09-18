const fs=require('fs'),os=require('os'),path=require('path');
const {assertEvidenceReachable}=require('D:/development/网页采集/dist/src/verify/evidence-reachability.js');
const base=os.tmpdir();
let best=null,bt=0;
for(const d of fs.readdirSync(base).filter(d=>d.startsWith('ac-m16-'))){
  const p=path.join(base,d);
  try{const st=fs.statSync(p);if(st.mtimeMs>bt){bt=st.mtimeMs;best=p}}catch{}
}
console.log('newest',best);
const runDir=path.join(best,fs.readdirSync(best).filter(x=>x.startsWith('run-'))[0]);
console.log('runDir',runDir);
const r=assertEvidenceReachable(path.join(runDir,'analysis'));
console.log(JSON.stringify(r.hostPathHits,null,1));
for(const f of ['evidence/structs/snap-00001.json']){
  const t=fs.readFileSync(path.join(runDir,'analysis',f),'utf8');
  const i=t.indexOf('{t:');
  console.log('legend:',JSON.stringify(t.slice(i-40,i+80)));
}
