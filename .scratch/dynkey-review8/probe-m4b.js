
const {mkEngine,fp}=require('./lib.js');
const U='sess_9f8e7d6c5b4a3f21';
const cases={
  trunc_uskey: [{rows:[{payload:{text:('{"sessionMap":{"'+U+'":{"sid":1},"pad":"'+'x'.repeat(300)+'"}}').slice(0,180)}}]},'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'},U],
  nest_uskey: [{rows:[{payload:{text:JSON.stringify({a:{[U]:1}})}}]},'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'},U],
};
for (const [k,[d0,f,o,s]] of Object.entries(cases)){
  const d=JSON.parse(JSON.stringify(d0)); const e=mkEngine(); e.redactDoc(d,f,o);
  const j=JSON.stringify(d);
  console.log(k,'leak='+j.includes(s),'proxy='+j.includes(fp(s)),'log='+e.log().length);
}
