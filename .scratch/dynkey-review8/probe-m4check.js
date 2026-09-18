
const {mkEngine,fp}=require('./lib.js');
const S='sess_9f8e7d6c5b4a3f21';
const S2='item_9f3ka2mx7q1zb4c8d5e6';
const cases={
  jsonkey_us:[{rows:[{payload:{text:JSON.stringify({[S]:1})}}]},'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'},S],
  jsonkey_mix:[{rows:[{payload:{text:JSON.stringify({Rq41xK2mVpR4t:1})}}]},'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'},'Rq41xK2mVpR4t'],
  barekey_us:[{rows:[{payload:{text:'{'+S+':1}'}}]},'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'},S],
};
for (const [k,[d0,f,o,s]] of Object.entries(cases)){
  const d=JSON.parse(JSON.stringify(d0)); const e=mkEngine(); e.redactDoc(d,f,o);
  const j=JSON.stringify(d);
  console.log(k,'leak='+j.includes(s),'proxy='+j.includes(fp(s)),'log='+e.log().length);
}
