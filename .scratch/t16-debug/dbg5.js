const fs=require('fs'),os=require('os'),path=require('path');
const base=os.tmpdir();
const dirs=fs.readdirSync(base).filter(d=>d.startsWith('ac-m16-')&&!d.startsWith('ac-m16min')).map(d=>path.join(base,d)).sort();
const runDir=path.join(dirs[dirs.length-1],fs.readdirSync(dirs[dirs.length-1]).filter(x=>x.startsWith('run-'))[0]);
const sd=path.join(runDir,'analysis','evidence','structs');
for(const f of fs.readdirSync(sd)){const j=JSON.parse(fs.readFileSync(path.join(sd,f),'utf8'));console.log(f,'title=',JSON.stringify(j.title));}
