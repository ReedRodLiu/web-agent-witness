/**
 * probe-2std.js — 第九轮：对象路径 vs 文本路径的判据不一致（同键两态）+ 值位分隔符片段存活分析。
 * 用法：REV9_SB=<沙箱> node probe-2std.js
 */
'use strict';
const L = require('./lib9.js');

const CASES = {
  alpha24: 'ZqXmKpRtVnHbLdWgJfYsQc',
  alpha30: 'ZqXmKpRtVnHbLdWgJfYsQcMnBvTr',
  space2: 'Zq7xK2mV pR4t',
  space3: 'Ak9Xm2 Pq7Zt4 Rw3Nv8',
  ws_tab: 'Zq7xK2mV\tpR4t',
  nbsp: 'Zq7xK2mV\u00A0pR4t',
  fwspace: 'Zq7xK2mV\u3000pR4t',
  colon: 'Zq7xK2mVpR4t:K9mP2nQ7',
  slash: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  comma: 'Zq7xK2mVpR4t,K9mP2nQ7',
  semi: 'Zq7xK2mVpR4t;K9mP2nQ7',
  pipe: 'Zq7xK2mVpR4t|K9mP2nQ7',
  equal: 'Zq7xK2mVpR4t=K9mP2nQ7',
  eqpad: 'Zq7xK2mVpR4tXc2Q==',
  paren: 'Zq7xK2mVpR4t(K9mP2nQ7)',
  bracket: '[Zq7xK2mVpR4t K9mP2nQ7]',
  quote: '"Zq7xK2mVpR4t K9mP2nQ7"',
  cjk: 'Zq7xK2mVpR4t 密码',
  hash: 'Zq7xK2mVpR4t#K9mP2nQ7',
  at: 'Zq7xK2mVpR4t@K9mP2nQ7',
  star: 'Zq7xK2mVpR4t*K9mP2nQ7',
  pct: 'Zq7xK2mVpR4t%20K9mP2nQ7',
  lower20: 'a1b2c3d4e5f60718293a',
  lower17: 'a1b2c3d4e5f60718a',
  underlow: 'sess_9f3ka2mx7q1zb4c8d5e6',
  machinesnap: 'snap-9f3ka2mx7q1z',
  ctrl_mixed: 'Zq7xK2mVpR4t',   // 正对照（应代理）
};

/** 提取 ≥6 字的字母数字片段（用于检测部分残留） */
function frags(s) { return s.split(/[^A-Za-z0-9]+/).filter((x) => x.length >= 6); }

function objCase(key) {
  const eng = L.mkEngine();
  const doc = { rows: [{ container: { [key]: { sid: 1 } } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  return { leak: out.includes(key), proxy: out.includes(L.fp(key)), out };
}
function txtCase(key) {
  const eng = L.mkEngine();
  const text = JSON.stringify({ container: { [key]: { sid: 1 } } });
  const doc = { rows: [{ payload: { text } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  return { leak: out.includes(key), proxy: out.includes(L.fp(key)), out };
}
function valCase(secret) {
  const eng = L.mkEngine();
  const doc = { rows: [{ payload: { text: 'payload: ' + secret } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc);
  const surviving = frags(secret).filter((f) => out.includes(f));
  return { leak: out.includes(secret), surviving, proxy: out.includes(L.fp(secret)), out };
}
function pathFieldCase(secret) {
  const eng = L.mkEngine();
  const doc = { coverage: { pagePath: 'body>' + secret } };
  eng.redactDoc(doc, 'coverage.json');
  const out = JSON.stringify(doc);
  const surviving = frags(secret).filter((f) => out.includes(f));
  return { leak: out.includes(secret), surviving, out };
}

console.log('==== REV9 probe-2std SB=' + L.SB + ' ====');
console.log('name | KEY-obj | KEY-text(串内JSON) | VALUE-text | PATHFIELD(pagePath)');
for (const [name, s] of Object.entries(CASES)) {
  const o = objCase(s), t = txtCase(s), v = valCase(s), p = pathFieldCase(s);
  const j = (r) => (r.leak ? 'LEAK' : 'ok') + (r.surviving && r.surviving.length ? ' [' + r.surviving.join(',') + ']' : '');
  console.log(name.padEnd(12) + ' | ' + j(o).padEnd(10) + ' | ' + j(t).padEnd(10) + ' | ' + j(v).padEnd(24) + ' | ' + j(p));
}
console.log('\n-- 生产级：值位/文本位（WS 帧裸载荷）与路径字段（coverage）--');
const wsFrames = Object.entries(CASES).map(([n, s]) => ({ text: 'ws-payload ' + s, wsUrl: 'wss://f.local/ws?c=' + n }));
const runDir = L.mkRun({ wsFrames });
const { analysisDir, bundleDir } = L.runProd(runDir);
const aText = L.allText(analysisDir), bText = L.allText(bundleDir);
for (const [name, s] of Object.entries(CASES)) {
  const full_a = aText.includes(s), full_b = bText.includes(s);
  const surv = frags(s).filter((f) => aText.includes(f));
  console.log((full_a ? 'LEAK-full' : surv.length ? 'LEAK-frag' : 'clean').padEnd(10) + ' | ' + name.padEnd(12) + ' bundle=' + (full_b ? 'LEAK' : 'clean') + (surv.length ? ' surviving=[' + surv.join(',') + ']' : ''));
}
