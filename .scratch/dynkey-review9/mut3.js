'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process');
const SB='D:/development/dynkey-review9-mut';
const T=path.join(SB,'dist/src/organize/redaction.js');
const ORIG=fs.readFileSync(T,'utf8'); const H0=crypto.createHash('sha256').update(ORIG).digest('hex');
const M={
 v1_widen:[[`if (isArchiveDigestField(key, valued))\n                return valued;`,`if (/(?:hash|digest|checksum|etag|md5|sha1|sha256|sha512)/i.test(key))\n                return valued;`]],
 v3_no_plus:[[`[A-Za-z0-9_.+-]{8,}`,`[A-Za-z0-9._-]{8,}`]],
 v5_len12:[[`return tok.length >= 20 && !tok.includes('_');`,`return tok.length >= 12 && !tok.includes('_');`]],
 v7_no_longhex:[[`if (/^[0-9a-fA-F]{24,}$/.test(tok))\n            return true;`,`if (false)\n            return true;`]],
 v8_no_uuid:[[`if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tok))\n            return true;`,`if (false)\n            return true;`]],
};
const obs=()=>cp.execFileSync(process.execPath,['probe-obs2.js'],{cwd:'D:/development/网页采集/.scratch/dynkey-review9',env:Object.assign({},process.env,{REV9_SB:SB}),encoding:'utf8'});
const base=obs(); const bm=new Map(base.split('\n').filter(l=>l.includes('\t')).map(l=>l.split('\t')));
console.log('baseline:'); console.log(base.split('\n').map(l=>'  '+l).join('\n'));
for(const [n,edits] of Object.entries(M)){
  let t=ORIG,ok=true;
  for(const [f,to] of edits){ if(!t.includes(f)){console.log('!! '+n+' anchor miss');ok=false;break;} t=t.split(f).join(to); }
  if(!ok) continue;
  fs.writeFileSync(T,t,'utf8');
  const o=obs(); const m=new Map(o.split('\n').filter(l=>l.includes('\t')).map(l=>l.split('\t')));
  const diffs=[]; for(const [l,v] of m) if(bm.get(l)!==v) diffs.push(bm.get(l)+' → '+v+'  ['+l+']');
  console.log('\n### '+n+'  diffs='+diffs.length); diffs.forEach(d=>console.log('  OBS-DIFF '+d));
  fs.writeFileSync(T,ORIG,'utf8');
}
console.log('\nrestore match='+(crypto.createHash('sha256').update(fs.readFileSync(T)).digest('hex')===H0));
