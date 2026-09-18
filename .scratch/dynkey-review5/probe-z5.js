/** probe-z5.js — 存活变异性质判定：注入 → 探针复跑 → 字节级复原（逐次 sha256 校验）。 */
const fs = require('fs');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const RED = 'D:/development/dynkey-review5/dist/src/organize/redaction.js';
const sha = () => crypto.createHash('sha256').update(fs.readFileSync(RED)).digest('hex');

const INJ = {
  u1_segment_minlen1: (s) => s.replaceAll('filter((s) => s.length >= 2)', 'filter((s) => s.length >= 1)'),
  u2_opaque_min11: (s) => s.replace('return k.length >= 12 &&', 'return k.length >= 11 &&'),
  u7_generic_guard_off: (s) => s.replace(
    "const genericNameTokenRule = (k, medium) => {\n        if (!k || REDACTED_FORM_RE.test(k) || PLACEHOLDER_FORMS.has(k))\n            return null;",
    "const genericNameTokenRule = (k, medium) => {\n        if (!k)\n            return null;"),
};
const PROBE = `
const {load,SBX,fp8}=require('D:/development/网页采集/.scratch/dynkey-review5/lib.js');
const HEAD=load(SBX);
const e=()=>HEAD.createRedactionEngine(HEAD.loadRedactionRules({env:{}}));
const res={};
{const d={rows:[{payload:{text:JSON.stringify({sessionMap:{Kq7xT2mVpR4:{a:1},ab:{c:2}}})}}]};
 e().redactDoc(d,'f',{userDataKeys:true,fallbackMedium:'netBody'});
 res.shortKey=JSON.stringify(d.rows[0].payload.text);}
{const d2={rows:[{payload:{text:'{"sha256:01234567":1}'}}]};
 e().redactDoc(d2,'f',{userDataKeys:true,fallbackMedium:'netBody'});
 res.quotedProxyKey=JSON.stringify(d2.rows[0].payload.text);}
{const d={rows:[{payload:{text:'data.sessionMap.sha256:84a7f0bb'}}]};
 e().redactDoc(d,'f',{userDataKeys:true,fallbackMedium:'netBody'});
 res.derived=JSON.stringify(d.rows[0].payload.text);}
{const s='Wq7zNc4mLk3J';const d={rows:[{payload:{text:JSON.stringify({sessionMap:{[s]:{a:1}}})}}]};
 e().redactDoc(d,'f',{userDataKeys:true,fallbackMedium:'netBody'});
 res.leakSentinel=JSON.stringify(d).includes(s);}
console.log(JSON.stringify(res));
`;
for (const name of ['u1_segment_minlen1', 'u2_opaque_min11', 'u7_generic_guard_off']) {
  const orig = fs.readFileSync(RED, 'utf8'); const h0 = sha();
  const next = INJ[name](orig);
  if (next === orig) { console.log(name + ': NO-OP'); continue; }
  fs.writeFileSync(RED, next);
  let out = '';
  try { out = execFileSync(process.execPath, ['-e', PROBE], { encoding: 'utf8' }).trim(); }
  catch (err) { out = 'ERR ' + err.message; }
  finally { fs.writeFileSync(RED, orig); if (sha() !== h0) { console.log(name + ': RESTORE FAILED'); process.exit(4); } }
  console.log('\n' + name + ' → ' + out);
  try {
    const r = JSON.parse(out);
    console.log('  未命中短键是否被改名（u2 方向：过度改写）= ' + r.shortKey);
    console.log('  代理名再入（u7 方向：双重哈希）= ' + r.quotedProxyKey);
    console.log('  派生路径串误伤（r5 类）= ' + r.derived);
    console.log('  泄漏哨兵（应为 false）= ' + r.leakSentinel);
  } catch { /* 保留原始输出 */ }
}
console.log('\n复原校验（末次）= ' + sha());
