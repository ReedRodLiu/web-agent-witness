'use strict';
const L=require('./lib9.js');
const vals=['sess.9f3ka2mx7q1zb4c8d','Zq7xK2mVpR4t.Hm3pLd9w','9f3ka2mx7q1zb4c8d','sess.abc','data.sessionMap.sha256:84a7f0bb'];
for(const v of vals){
  for(const [k,file] of [['pagePath','coverage.json'],['packPath','pages.json']]){
    const e=L.mkEngine(); const doc={coverage:{[k]:'body>#'+v},pages:[{[k]:v}]};
    e.redactDoc(doc,file,{});
    console.log(k.padEnd(10)+' '+v.padEnd(32)+' → '+JSON.stringify(doc).slice(0,90)+' log='+JSON.stringify(e.log().map(x=>x.rule)));
  }
}
