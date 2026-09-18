const {load,SBX,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const mk=()=>HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));
const cases=[];
const fw12='Ｒｇ７ｘＫ２ｍＶｐＱｗ８ｚ';
const fw12b='Ｒｇ７ｘＫ２ｍＶｐＱｗ８ｚＹ';
const mix='Rg7xK2mVＲｔＱｗ８ｚ';
const nfkc=Array.from('Rg7xK2mVpHq8z').map(c=>String.fromCharCode(0xFF00+c.charCodeAt(0))).join('');
cases.push(['全角 12（顶层对象键）', JSON.stringify({[fw12]:{a:1}})]);
cases.push(['全角 13（顶层对象键）', JSON.stringify({[fw12b]:{a:1}})]);
cases.push(['全角 12（凭证容器内）', JSON.stringify({sessionMap:{[fw12]:{a:1}}})]);
cases.push(['全角 12（文本键位）', '{"'+fw12+'":1}']);
cases.push(['混合 12（顶层对象键）', JSON.stringify({[mix]:{a:1}})]);
cases.push(['NFKC 源串逐字符全角化（14 位）', JSON.stringify({[nfkc]:{a:1}})]);
for(const [label,text] of cases){
  const d={rows:[{payload:{text}}]};
  mk().redactDoc(d,'evidence/net-ws.ndjson',{userDataKeys:true,fallbackMedium:'netBody'});
  const out=JSON.stringify(d);
  console.log(label+'\n   in : '+text.slice(0,90)+'\n   out: '+out.slice(0,130));
}
