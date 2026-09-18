const fs=require('fs'),path=require('path'),crypto=require('crypto');
const run=process.argv[2];
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const tree=d=>{const m=new Map();const w=(x,r)=>{for(const e of fs.readdirSync(x,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){const p=path.join(x,e.name);const rel=r?r+'/'+e.name:e.name;if(e.isDirectory())w(p,rel);else m.set(rel,sha(fs.readFileSync(p)));}};w(d,'');return m;};
const rawBefore=tree(path.join(run,'raw'));
const a1=tree(path.join(run,'analysis'));
// re-run organize
const {runOrganize}=require('D:/development/网页采集/dist/src/organize/organize-cli.js');
runOrganize(run);
const a2=tree(path.join(run,'analysis'));
const rawAfter=tree(path.join(run,'raw'));
let diff=0;
for(const [k,v] of a1){ if(a2.get(k)!==v){console.log('DIFF',k);diff++;} }
console.log('analysis files',a1.size,'diffs',diff);
let rawDiff=0;
for(const [k,v] of rawBefore){ if(rawAfter.get(k)!==v){console.log('RAW DIFF',k);rawDiff++;} }
console.log('raw files',rawBefore.size,'rawDiffs',rawDiff);
// size by medium
const sz=(d)=>{let t=0;const w=x=>{for(const e of fs.readdirSync(x,{withFileTypes:true})){const p=path.join(x,e.name);if(e.isDirectory())w(p);else t+=fs.statSync(p).size;}};w(d);return t;};
const ev=path.join(run,'analysis','evidence');
let total=0;const rows=[];
const add=(k,v)=>{rows.push([k,v]);total+=v;};
for(const e of fs.readdirSync(ev,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
  if(e.isDirectory())add(e.name+'/',sz(path.join(ev,e.name)));
  else add(e.name,fs.statSync(path.join(ev,e.name)).size);
}
add('analysis 其余（七清单+redaction）/分析', sz(path.join(run,'analysis'))-sz(ev));
console.log('EVIDENCE PACK total', sz(ev), 'bytes =', (sz(ev)/1048576).toFixed(3),'MB');
for(const [k,v] of rows.sort((a,b)=>b[1]-a[1])) console.log('  ',k, v, (v*100/sz(path.join(run,'analysis'))).toFixed(1)+'%');
