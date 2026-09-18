
const {mkEngine,fp}=require('./lib.js');
const cases=[['key','sess_9f8e7d6c5b4a3f21'],['key','dop_v1_a1b2c3d4e5f60718a1b2c3d4e5f60718'],['key','Rq41xK2mVpR4t']];
for (const [h,v] of cases){
  const d={rows:[{headers:{[h]:v}}]}; const e=mkEngine();
  e.redactDoc(d,'evidence/network.ndjson',{userDataKeys:true,headerKeys:true});
  const j=JSON.stringify(d);
  console.log(h+'='+v.slice(0,20),'leak='+j.includes(v),'proxy='+j.includes(fp(v)),'log='+e.log().length);
}
