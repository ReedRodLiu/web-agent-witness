const {load,SBX,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const e=()=>HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));
const res={};
{const s='Kq7xT2mVpR4t';const obj={};obj['配.'+s]={a:1};const d={rows:[{payload:{text:JSON.stringify(obj)}}]};
 e().redactDoc(d,'f',{userDataKeys:true,fallbackMedium:'netBody'});
 res.cjk1segText=d.rows[0].payload.text;}
{const obj={};obj['Kq7xT2mVpR4']={a:1};const d={rows:[{payload:{text:JSON.stringify(obj)}}]};
 e().redactDoc(d,'f',{userDataKeys:true,fallbackMedium:'netBody'});
 res.k11=d.rows[0].payload.text;}
{const d={rows:[{payload:{text:'Content-Disposition: form-data; name=sha256:01234567'}}]};
 e().redactDoc(d,'f',{userDataKeys:true,fallbackMedium:'netBody'});
 res.familyProxy=d.rows[0].payload.text;}
console.log(JSON.stringify(res));
