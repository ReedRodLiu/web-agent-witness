/**
 * probe-surfaces.js — 第九轮：结构上下文非兜底面字段 / URL 通道 / 摘要排除因果归属 / 键位逃逸面。
 * 用法：REV9_SB=<沙箱> node probe-surfaces.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib9.js');

const MIX = 'Zq7xK2mVpR4t';
const HEX24 = 'a1b2c3d4e5f60718293a4b5c';
const HEX32 = 'deadbeefdeadbeefdeadbeefdeadbeef';
const HEX48 = '9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928';
const LOW17 = 'a1b2c3d4e5f60718a';
const jok = (o) => JSON.stringify(o).slice(1, -1);

console.log('==== REV9 probe-surfaces SB=' + L.SB + ' ====');

console.log('-- S1) 结构上下文（非 PATH_LIKE_KEY_RE 后缀）字段 ----');
const structFields = ['title', 'text', 'note', 'label', 'caption', 'summary', 'description', 'content', 'snippet', 'message', 'comment', 'subject', 'body', 'value', 'name', 'headline', 'why'];
for (const f of structFields) {
  const eng = L.mkEngine();
  const doc = { rows: [{ [f]: 'prefix ' + MIX + ' suffix' }] };
  eng.redactDoc(doc, 'pages.json', {});
  const out = JSON.stringify(doc);
  console.log((out.includes(MIX) ? 'LEAK ' : 'clean') + ' | pages.json field=' + f);
}
// 生产级：pages[].title / coverage 文本
const runDir = L.mkRun({});
const titleSecret = 'Zq7xK2mVpR4tTitle';
const runDir2 = L.mkRun({ extraRows: [] });
console.log('-- S1b) 生产级：snapshots/coverage 结构文本字段（引擎级已覆盖，生产落点见 note）');

console.log('-- S2) URL 通道路径段（netUrl 通道提前 return，兜底不参与）----');
const urlCases = {
  repUrl_path: { pages: [{ repUrl: 'https://f.local/app/' + MIX + '/detail' }] },
  repUrl_uuid: { pages: [{ repUrl: 'https://f.local/app/3f2504e0-4f89-11d3-9a0c-0305e82c3301' }] },
  repUrl_hex24: { pages: [{ repUrl: 'https://f.local/app/' + HEX24 }] },
  repUrl_under: { pages: [{ repUrl: 'https://f.local/app/sess_9f3ka2mx7q1zb4' }] },
  endpoint_path: { endpoints: [{ endpoint: '/api/' + MIX }] },
  href_seg: { rows: [{ target: { href: 'https://f.local/x/' + MIX } }] },
  ws_path: { rows: [{ wsUrl: 'wss://f.local/ws/' + MIX }] },
  dl_url: { rows: [{ url: 'https://f.local/dl/' + HEX24 + '/file.bin' }] },
};
for (const [name, doc] of Object.entries(urlCases)) {
  const eng = L.mkEngine();
  eng.redactDoc(doc, 'pages.json', { userDataKeys: true, headerKeys: true });
  const out = JSON.stringify(doc);
  const needles = [MIX, HEX24, '3f2504e0-4f89-11d3-9a0c-0305e82c3301', 'sess_9f3ka2mx7q1zb4'];
  const hit = needles.filter((n) => out.includes(n));
  console.log((hit.length ? 'LEAK ' : 'clean') + ' | ' + name + (hit.length ? '  <<' + hit.join(',') + '>>' : '') + '  out=' + out.slice(0, 110));
}

console.log('-- S3) 摘要排除（isArchiveDigestField）——用户 payload 内精确字段名 + 纯 hex ----');
const dig = {
  'sha256+hex32': { sha256: HEX32 },
  'sha256+hex48': { sha256: HEX48 },
  'sha1+hex40': { sha1: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678' },
  'sha512+hex32': { sha512: HEX32 },
  'md5+hex24': { md5: HEX24 },
  'etag+hex24': { etag: HEX24 },
  'etag+hex32': { etag: HEX32 },
  'SHA256上限': { SHA256: HEX32 },
  'sha256+hex-with-space': { sha256: ' ' + HEX32 + ' ' },
  'sha256+hex15': { sha256: 'a1b2c3d4e5f6071' },
  'sha256+mixed-secret': { sha256: MIX },
  'hash+hex24': { hash: HEX24 },
  'fileHash+hex24': { fileHash: HEX24 },
};
for (const [name, json] of Object.entries(dig)) {
  // 用户内容副本上下文（userDataKeys=真）
  const e1 = L.mkEngine();
  const d1 = { rows: [{ payload: { text: JSON.stringify(json) } }] };
  e1.redactDoc(d1, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const o1 = JSON.stringify(d1);
  // 归档自身上下文（无 userDataKeys；如 net.body 行的 sha256 字段）
  const e2 = L.mkEngine();
  const d2 = { rows: [json] };
  e2.redactDoc(d2, 'evidence/network.ndjson', {});
  const o2 = JSON.stringify(d2);
  const val = Object.values(json)[0];
  console.log((o1.includes(val) ? 'LEAK' : 'ok  ') + ' | content-copy | ' + name + '   || 归档自检 | ' + (o2.includes(val) ? 'LEAK' : 'ok'));
}

console.log('-- S4) reachability: 生产 run 中 digest.sample 内的精确摘要字段（用户 payload）----');
const r3 = L.mkRun({ bodies: [
  { file: 'blobs/d1.json', json: { sha256: HEX32 } },
  { file: 'blobs/d2.json', json: { etag: HEX24 } },
  { file: 'blobs/d3.json', json: { neutral: HEX24 } },
]});
const { analysisDir: a3, bundleDir: b3 } = L.runProd(r3);
const a3t = L.allText(a3), b3t = L.allText(b3);
for (const [n, v] of [['sha256+hex32', HEX32], ['etag+hex24', HEX24], ['neutral+hex24(对照)', HEX24]]) {
  console.log(n + ': analysis=' + (a3t.includes(v) ? 'LEAK' : 'clean') + ' bundle=' + (b3t.includes(v) ? 'LEAK' : 'clean'));
}
const row3 = fs.readFileSync(path.join(a3, 'evidence', 'body-digests.ndjson'), 'utf8').split('\n').filter((x) => x.trim()).map((x) => JSON.parse(x));
console.log('body-digests rows: ' + row3.map((r) => 'seq' + r.seq + ' keys=' + JSON.stringify(r.digest.keys) + ' sample=' + JSON.stringify(r.digest.sample)).join(' || '));
