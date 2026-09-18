const fs=require('fs'),os=require('os'),path=require('path');
const base=os.tmpdir();
const dirs=fs.readdirSync(base).filter(d=>d.startsWith('ac-m16-')&&!d.startsWith('ac-m16min')).map(d=>path.join(base,d)).sort();
const runDir=path.join(dirs[dirs.length-1],fs.readdirSync(dirs[dirs.length-1]).filter(x=>x.startsWith('run-'))[0]);
const c=JSON.parse(fs.readFileSync(path.join(runDir,'analysis','correlation.json'),'utf8'));
console.log('forward keys',Object.keys(c.forward[0]||{}));
console.log('reverse',JSON.stringify(c.reverse).slice(0,400));
console.log('chains',JSON.stringify(c.chains).slice(0,400));
