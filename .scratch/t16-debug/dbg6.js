const fs=require('fs'),os=require('os'),path=require('path');
const base=os.tmpdir();
const dirs=fs.readdirSync(base).filter(d=>d.startsWith('ac-m16-')&&!d.startsWith('ac-m16min')).map(d=>path.join(base,d)).sort();
const runDir=path.join(dirs[dirs.length-1],fs.readdirSync(dirs[dirs.length-1]).filter(x=>x.startsWith('run-'))[0]);
const ep=JSON.parse(fs.readFileSync(path.join(runDir,'analysis','endpoints.json'),'utf8'));
console.log('endpoints:',JSON.stringify(ep.endpoints.map(x=>({endpoint:x.endpoint,host:x.host,pathPattern:x.pathPattern}))));
const c=JSON.parse(fs.readFileSync(path.join(runDir,'analysis','correlation.json'),'utf8'));
console.log('fforward reqUrl:',JSON.stringify(c.forward.map(x=>({reqUrl:x.reqUrl,ev:x.evidence}))).slice(0,400));
