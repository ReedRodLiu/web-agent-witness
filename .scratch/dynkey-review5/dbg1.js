const {load,SBX,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const e=HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));
const cases=[
 ['C4 半角文本键 {"Rg7xK2mVpRt":1}','{"Rg7xK2mVpRt":1}'],
 ['C4b 同串嵌套在 sessionMap','{"sessionMap":{"Rg7xK2mVpRt":{}}}'],
 ['C4c 双引号键 + 字符串值','{"Rg7xK2mVpRt":"v"}'],
 ['C4d 无引号键','{Rg7xK2mVpRt:1}'],
 ['E4 URL-in-URL','https://a.local/?u='+encodeURIComponent('https://b.local/api?data[sessionMap][R6a02Zq7xT2mVp]=1')],
];
for(const [label,text] of cases){
  const doc={rows:[{payload:{text}}]};
  e.redactDoc(doc,'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'});
  console.log(label+'\n   in : '+text+'\n   out: '+doc.rows[0].payload.text);
}
console.log('\n日志条数='+e.log().length);
for(const en of e.log().slice(0,20)) console.log('   '+JSON.stringify(en));
