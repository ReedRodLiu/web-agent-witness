/**
 * probe-keys.js — 第九轮：**键位**（原裁定类：秘密作 JSON dynamic property name / map key）攻击。
 * 引擎级 + 生产级（body JSON 内容副本 → digest.sample / digest.keys）。
 * 用法：REV9_SB=<沙箱> node probe-keys.js
 */
'use strict';
const L = require('./lib9.js');

const S = {
  alpha24: 'ZqXmKpRtVnHbLdWgJfYsQc',            // 纯字母 24（无数字）
  alpha30: 'ZqXmKpRtVnHbLdWgJfYsQcMnBvTr',      // 纯字母 30
  alpha36: 'ZqXmKpRtVnHbLdWgJfYsQcMnBvTrKdHpWzAe',
  space: 'Zq7xK2mV pR4t',                        // 空格分隔，两段 <12
  space3: 'Ak9Xm2 Pq7Zt4 Rw3Nv8',                // 三段 6 字
  dot2: 'Zq7xK2mV.R4tHm3p',                      // 点分隔两段 <12
  colon: 'Zq7xK2mVpR4t:K9mP2nQ7',                // 冒号分隔
  underLower: 'sess_9f3ka2mx7q1zb4',             // 下划线 + 全小写
  lower17: 'a1b2c3d4e5f60718a',                  // 全小写 17
  lowerHex16: 'a1b2c3d4e5f60718',                // 全小写 hex 16
  mixed12: 'Zq7xK2mVpR4t',                        // 混合 12（正对照：应代理）
  b64pad: 'Zq7xK2mVpR4t=Hm3pLd9w',               // 等号在中间
  slash: 'Zq7xK2mVpR4t/Hm3pLd9w',                // 斜杠
};

console.log('==== REV9 probe-keys (engine + prod) SB=' + L.SB + ' ====');
console.log('-- A) 对象路径：根级键（无容器信号）/ 凭证容器深层键 / 外层容器 ----------');
for (const [name, key] of Object.entries(S)) {
  const forms = [
    ['root-obj', { [key]: { a: 1 } }],
    ['root-scalar', { [key]: 1 }],
    ['sessionMap-obj', { sessionMap: { [key]: { a: 1 } } }],
    ['sessionMap-scalar', { sessionMap: { [key]: 1 } }],
    ['nested-plain', { wrapper: { [key]: { a: 1 } } }],
  ];
  for (const [form, doc] of forms) {
    const eng = L.mkEngine();
    const wrapped = { rows: [{ thing: doc }] };
    eng.redactDoc(wrapped, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const out = JSON.stringify(wrapped);
    const leaked = out.includes(JSON.stringify(key).slice(1, -1));
    const proxy = out.includes(L.fp(key));
    console.log((leaked ? 'LEAK ' : 'clean') + ' | ' + name.padEnd(12) + ' ' + form.padEnd(15) + (leaked ? '' : proxy ? ' (fp=' + L.fp(key) + ')' : ' (fp?none)'));
  }
}

console.log('-- B) 文本路径：串内 JSON（截断副本 → 内联扫描）-----------');
for (const [name, key] of Object.entries(S)) {
  const full = JSON.stringify({ sessionMap: { [key]: { sid: 1 } } });
  const trunc = full.slice(0, 200);
  for (const [form, text] of [['str-json', full], ['trunc-200', trunc]]) {
    const eng = L.mkEngine();
    const doc = { rows: [{ payload: { text } }] };
    eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const out = JSON.stringify(doc);
    const leaked = out.includes(JSON.stringify(key).slice(1, -1));
    console.log((leaked ? 'LEAK ' : 'clean') + ' | ' + name.padEnd(12) + ' ' + form.padEnd(15));
  }
}

console.log('-- C) 头名路径（netHeader headerKey）-----------');
for (const [name, key] of Object.entries(S)) {
  const eng = L.mkEngine();
  const doc = { rows: [{ headers: { [key]: 'v' } }] };
  eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  const out = JSON.stringify(doc);
  const leaked = out.includes(JSON.stringify(key).slice(1, -1));
  console.log((leaked ? 'LEAK ' : 'clean') + ' | ' + name);
}

console.log('-- D) 生产级（body JSON → digest.sample/keys）-----------');
const spec = { bodies: [] };
for (const [name, key] of Object.entries(S)) {
  spec.bodies.push({ file: 'blobs/k-' + name + '.json', json: { sessionMap: { [key]: { sid: 1 } } } });
  spec.bodies.push({ file: 'blobs/r-' + name + '.json', json: { [key]: { sid: 2 } } });
}
const runDir = L.mkRun(spec);
const { analysisDir, bundleDir } = L.runProd(runDir);
const aText = L.allText(analysisDir);
const bText = L.allText(bundleDir);
for (const [name, key] of Object.entries(S)) {
  const e = JSON.stringify(key).slice(1, -1);
  console.log(((aText.includes(e) ? 'LEAK ' : 'clean')) + ' | ' + name.padEnd(12) + ' analysis=' + (aText.includes(e) ? 'LEAK' : 'clean') + ' bundle=' + (bText.includes(e) ? 'LEAK' : 'clean') + ' proxy=' + (aText.includes(L.fp(key)) ? 'Y' : '-'));
}
