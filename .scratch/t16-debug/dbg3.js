const fs=require('fs'),os=require('os'),path=require('path');
const base=os.tmpdir();
const dirs=fs.readdirSync(base).filter(d=>d.startsWith('ac-m16-')&&!d.startsWith('ac-m16min')).map(d=>path.join(base,d)).sort();
const runDir=path.join(dirs[dirs.length-1],fs.readdirSync(dirs[dirs.length-1]).filter(x=>x.startsWith('run-'))[0]);
const rows=fs.readFileSync(path.join(runDir,'raw','timeline.ndjson'),'utf8').split('\n').filter(Boolean).map(JSON.parse);
for(const r of rows) if(r.kind && r.kind.startsWith('action.')) console.log(JSON.stringify(r).slice(0,220));
