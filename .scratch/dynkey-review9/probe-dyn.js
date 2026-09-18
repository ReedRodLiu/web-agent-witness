'use strict';
const L = require('./lib9.js');
const KEYS = {
  alpha24: 'ZqXmKpRtVnHbLdWgJfYsQc',
  alpha30: 'ZqXmKpRtVnHbLdWgJfYsQcMnBvTr',
  space2: 'Zq7xK2mV pR4t',
  space3: 'Ak9Xm2 Pq7Zt4 Rw3Nv8',
  nbsp:   'Zq7xK2mV\u00A0pR4t',
  fwspace:'Zq7xK2mV\u3000pR4t',
  tab:    'Zq7xK2mV\tpR4t',
  underlow:'sess_9f3ka2mx7q1zb4',
  mixed12:'Zq7xK2mVpR4t',
  lower17:'a1b2c3d4e5f60718a',
  colon:  'Zq7xK2mVpR4t:K9mP2nQ7',
  slash:  'Zq7xK2mVpR4t/Hm3pLd9w',
};
const forms = {
  'decl-root-obj':   (k) => ({ [k]: { sid: 1 } }),
  'decl-scope-obj':  (k) => ({ sessionMap: { [k]: { sid: 1 } } }),
  'decl-root-scal':  (k) => ({ [k]: 1 }),
  'decl-scope-scal': (k) => ({ sessionMap: { [k]: 1 } }),
};
console.log('==== dynamicKeyRule via declarative entry (redactUserDataKeys) ====');
for (const [kn, k] of Object.entries(KEYS)) {
  const line = [];
  for (const [fn, mk] of Object.entries(forms)) {
    const eng = L.mkEngine();
    const doc = mk(k);
    eng.redactUserDataKeys(doc, { file: 'x.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
    const out = JSON.stringify(doc);
    const renamed = !out.includes(k);
    line.push(fn + '=' + (renamed ? 'RENAMED' : 'VERBATIM'));
  }
  console.log(kn.padEnd(10) + ' ' + line.join('  '));
}
console.log('\n==== rationale: 判据分支逐支实测（对同一 key 直接调动态键判定 —— 经 ref 值窥探）====');
// 代表性：比较 alpha24 vs alpha30 vs space2 在 scope-obj 下的 log rule
for (const kn of ['alpha24','alpha30','space2','space3','underlow','mixed12']) {
  const k = KEYS[kn];
  const eng = L.mkEngine();
  const doc = { sessionMap: { [k]: { sid: 1 } } };
  eng.redactUserDataKeys(doc, { file: 'x.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  console.log(kn.padEnd(10) + ' log=' + JSON.stringify(eng.log().map(e=>({rule:e.rule,where:e.where,valueFp:e.valueFp}))) + '  out=' + JSON.stringify(doc).slice(0,90));
}
console.log('\n==== isOpaqueKey / isPathSecretToken 复算（我独立实现，用于归因）====');
const isOpaqueKey = (k) => k.length >= 12 && /[A-Za-z]/.test(k) && /\d/.test(k) && !/[\s\u4e00-\u9fff]/.test(k);
const isPathSecretToken = (t) => {
  if (!isOpaqueKey(t)) return false;
  if (t.includes('.')) return false;
  if (/[A-Z]/.test(t) && /[a-z]/.test(t)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return true;
  if (/^[0-9a-fA-F]{24,}$/.test(t)) return true;
  return t.length >= 20 && !t.includes('_');
};
for (const [kn,k] of Object.entries(KEYS)) console.log(kn.padEnd(10)+' isOpaqueKey='+isOpaqueKey(k)+' isPathSecretToken='+isPathSecretToken(k));
