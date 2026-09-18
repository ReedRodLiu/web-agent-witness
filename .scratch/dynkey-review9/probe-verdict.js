/**
 * probe-verdict.js — 第九轮：**判决证据 dump**（before/after 逐字，判据眼见为实）。
 * 结构上下文（coverage.json / pages.json）+ 内容副本（net-ws/netBody）+ 生产 digest.sample。
 * 用法：REV9_SB=<沙箱> node probe-verdict.js <TAG>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib9.js');
const TAG = process.argv[2] || 'X';

const V = {
  'K1 混合12（正对照，应代理）': 'Zq7xK2mVpR4t',
  'K2 纯字母24（无数字）': 'ZqXmKpRtVnHbLdWgJfYsQc',
  'K3 纯字母36（无数字）': 'ZqXmKpRtVnHbLdWgJfYsQcMnBvTrKdHpWzAe',
  'K4 空格分隔2段': 'Zq7xK2mV pR4t',
  'K5 空格分隔3段': 'Ak9Xm2 Pq7Zt4 Rw3Nv8',
  'K6 NBSP分隔': 'Zq7xK2mV\u00A0pR4t',
  'K7 全角空格分隔': 'Zq7xK2mV\u3000pR4t',
  'K8 长度11': 'Zq7xK2mVpR',
  'K9 全小写16hex': 'a1b2c3d4e5f60718',
  'K10 全小写17': 'a1b2c3d4e5f60718a',
  'K11 下划线+全小写': 'sess_9f3ka2mx7q1zb4',
  'K12 机器token snap-': 'snap-9f3ka2mx7q1z',
  'K13 等号结尾base64': 'Zq7xK2mVpR4t+Hm3pLd9w==',
  'K14 斜杠AWS': 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  'K15 点分隔': 'Zq7xK2mVpR4t.Hm3pLd9w',
  'K16 冒号分隔': 'Zq7xK2mVpR4t:K9mP2nQ7',
};
// 值/文本位（WS 裸载荷）
console.log('==== [' + TAG + '] 值/文本位：WS 帧裸载荷（netBody 内容副本 → 内联+兜底）====');
for (const [n, s] of Object.entries(V)) {
  const e = L.mkEngine();
  const doc = { rows: [{ payload: { text: 'ws ' + s } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = doc.rows[0].payload.text;
  const full = out.includes(s);
  const frags = s.split(/[^A-Za-z0-9]+/).filter((x) => x.length >= 6).filter((f) => out.includes(f));
  console.log((full ? 'PLAINTEXT ' : 'clean    ') + n.padEnd(28) + ' → ' + JSON.stringify(out) + (frags.length ? '  FRAG=' + frags.join('|') : ''));
}
console.log('\n==== [' + TAG + '] 键位（对象路径，根级 → 无容器信号）====');
for (const [n, s] of Object.entries(V)) {
  const e = L.mkEngine();
  const doc = { rows: [{ payload: { text: JSON.stringify({ [s]: { sid: 1 } }) } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = doc.rows[0].payload.text;
  console.log((out.includes(s) ? 'PLAINTEXT ' : 'clean    ') + n.padEnd(28) + ' → ' + JSON.stringify(out));
}
console.log('\n==== [' + TAG + '] 键位（对象路径，sessionMap 凭证容器内）====');
for (const [n, s] of Object.entries(V)) {
  const e = L.mkEngine();
  const doc = { rows: [{ payload: { text: JSON.stringify({ sessionMap: { [s]: { sid: 1 } } }) } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = doc.rows[0].payload.text;
  console.log((out.includes(s) ? 'PLAINTEXT ' : 'clean    ') + n.padEnd(28) + ' → ' + JSON.stringify(out));
}
console.log('\n==== [' + TAG + '] 摘要精确字段名 × 值形态（用户 payload 内）====');
for (const [f, v] of [['sha256', 'deadbeefdeadbeefdeadbeefdeadbeef'], ['sha256', '9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928'], ['etag', 'a1b2c3d4e5f60718293a4b5c'], ['md5', 'a1b2c3d4e5f60718293a4b5c'], ['sha256', 'Zq7xK2mVpR4t'], ['hash', 'Zq7xK2mVpR4t'], ['hashPath', 'body>#Vc3kNq7zWs5L']]) {
  const e = L.mkEngine();
  const doc = { rows: [{ payload: { text: JSON.stringify({ [f]: v }) } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = doc.rows[0].payload.text;
  console.log((out.includes(v) ? 'PLAINTEXT ' : 'clean    ') + (f + ' = ' + v.slice(0, 26)).padEnd(46) + ' → ' + out);
}
console.log('\n==== [' + TAG + '] 路径类字段后缀（结构上下文，coverage.json）====');
for (const k of ['pagePath', 'hashPath', 'digestPath', 'paths', 'pathSegments', 'refs', 'route', 'locator', 'xpathExpr', 'sourceReference', 'path']) {
  const e = L.mkEngine();
  const doc = { coverage: { [k]: 'body>#Vc3kNq7zWs5L' } };
  e.redactDoc(doc, 'coverage.json', {});
  const out = JSON.stringify(doc);
  console.log((out.includes('Vc3kNq7zWs5L') ? 'PLAINTEXT ' : 'clean    ') + k.padEnd(18) + ' → ' + out);
}
console.log('\n==== [' + TAG + '] 结构上下文非兜底面字段（pages.json）====');
for (const k of ['title', 'text', 'note', 'message', 'value', 'snippet']) {
  const e = L.mkEngine();
  const doc = { pages: [{ [k]: 'prefix Zq7xK2mVpR4t suffix' }] };
  e.redactDoc(doc, 'pages.json', {});
  console.log((JSON.stringify(doc).includes('Zq7xK2mVpR4t') ? 'PLAINTEXT ' : 'clean    ') + k);
}
console.log('\n==== [' + TAG + '] 引擎自身指纹往返（sha256:<16hex>，误伤判据）====');
{
  const e = L.mkEngine();
  const fpv = 'sha256:abcdef0123456789';
  const doc = { rows: [{ payload: { text: 'auth=' + fpv } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('verbatim=' + doc.rows[0].payload.text.includes(fpv) + '  out=' + doc.rows[0].payload.text);
}
console.log('\n==== [' + TAG + '] 生产级：WS 帧 + body JSON（键位）落点实测 ====');
const runDir = L.mkRun({
  bodies: [{ file: 'blobs/v1.json', json: { [V['K2 纯字母24（无数字）']]: { sid: 1 } } },
           { file: 'blobs/v2.json', json: { [V['K4 空格分隔2段']]: { sid: 2 } } },
           { file: 'blobs/v3.json', json: { sessionMap: { [V['K2 纯字母24（无数字）']]: { sid: 3 } } } },
           { file: 'blobs/v4.json', json: { sha256: 'deadbeefdeadbeefdeadbeefdeadbeef' } }],
  wsFrames: [{ text: 'ws ' + V['K4 空格分隔2段'] }],
});
const { analysisDir, bundleDir } = L.runProd(runDir);
const bd = fs.readFileSync(path.join(analysisDir, 'evidence', 'body-digests.ndjson'), 'utf8').split('\n').filter((x) => x.trim()).map((x) => JSON.parse(x));
for (const r of bd) console.log('body-digests seq' + r.seq + ' keys=' + JSON.stringify(r.digest.keys) + ' sample=' + JSON.stringify(r.digest.sample));
const ws = fs.readFileSync(path.join(analysisDir, 'evidence', 'net-ws.ndjson'), 'utf8').trim();
console.log('net-ws: ' + ws);
const bt = L.allText(bundleDir);
console.log('bundle 明文命中: K2=' + bt.includes(V['K2 纯字母24（无数字）']) + ' K4=' + bt.includes(V['K4 空格分隔2段']) + ' sha256hex=' + bt.includes('deadbeefdeadbeefdeadbeefdeadbeef'));
