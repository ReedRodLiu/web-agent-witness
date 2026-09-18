/** probe-z5b.js — 存活变异的判别性探针（基线 → 逐组注入 → 字节级复原）。 */
const fs=require('fs'),crypto=require('crypto');
const {execFileSync}=require('child_process');
const RED='D:/development/dynkey-review5/dist/src/organize/redaction.js';
const sha=()=>crypto.createHash('sha256').update(fs.readFileSync(RED)).digest('hex');
function run(){try{return execFileSync(process.execPath,['D:/development/网页采集/.scratch/dynkey-review5/probe_inner.js'],{encoding:'utf8'}).trim();}catch(err){return 'ERR '+err.message.split('\n')[0];}}
const INJ={
 u1_segment_minlen1:(s)=>s.replaceAll('filter((s) => s.length >= 2)','filter((s) => s.length >= 1)'),
 u2_opaque_min11:(s)=>s.replace('return k.length >= 12 &&','return k.length >= 11 &&'),
 u7_generic_guard_off:(s)=>s.replace("const genericNameTokenRule = (k, medium) => {\n        if (!k || REDACTED_FORM_RE.test(k) || PLACEHOLDER_FORMS.has(k))\n            return null;","const genericNameTokenRule = (k, medium) => {\n        if (!k)\n            return null;"),
};
const base=run();
console.log('[baseline] '+base);
let b; try{b=JSON.parse(base);}catch{ process.exit(1); }
for(const name of Object.keys(INJ)){
  const orig=fs.readFileSync(RED,'utf8');const h0=sha();
  const next=INJ[name](orig);
  if(next===orig){console.log(name+' NO-OP');continue;}
  fs.writeFileSync(RED,next);
  const out=run();
  fs.writeFileSync(RED,orig);
  if(sha()!==h0){console.log(name+' RESTORE FAILED');process.exit(4);}
  console.log('\n'+name);
  try{const r=JSON.parse(out);for(const k of Object.keys(b)) console.log('  '+(b[k]===r[k]?'same ':'DIFF ')+k+'\n      base='+b[k]+'\n      inj ='+r[k]);}
  catch{console.log('  '+out);}
}
console.log('\n[复原] 末次 sha256 = '+sha());
