/**
 * probe-t1.js — 第九轮 T1：第八轮 BLOCK-A/B/C（+路径复数派生）向量，旧 69d1813 vs HEAD 64483ae 对照。
 * 全部经生产入口 runOrganize + exportBundle；判据 = B 类零明文 + 代理在位 + 台账。
 * 用法：REV9_SB=<沙箱> node probe-t1.js <HEAD|R8>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib9.js');

const TAG = process.argv[2] || 'X';
const S = (p) => 'Zq7xK2mVpR4t' + p;   // 12 位混合大小写基座 + 后缀（保持混合作随机性信号）

// 对象级内容副本向量（body JSON 字段名 × 值形态）
const SEC = {
  A1_hash: 'Hm3pLd9wXc2Q',                    // 字段名 hash（第八轮 BLOCK-A 宽字段名）
  A2_fileHash: 'Bn6vRt4yUi8O',
  A3_cacheDigest: 'Wq5zNc7mLk3J',
  A4_hashtag: 'Pv2xSf8nQa6D',
  A5_sha256_nonhex: 'Tb4rYe9uIo1P',
  A6_etag_hex24: 'a1b2c3d4e5f60718293a4b5c',
  A7_md5_hex48: '9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928',
  A8_hashPath: 'Vc3kNq7zWs5L',
  A9_digestPath: 'Kx8mQ2vN7pR4',
  A10_sha256_hex32: 'deadbeefdeadbeefdeadbeefdeadbeef',
  A11_checksum: 'Lm4tRq9wZs2V',
  A12_digest: 'Np7yUw3kMj6B',
};
// 值/文本位向量（WS 帧）
const TXT = {
  B1_space: 'Zq7xK2mV pR4tHm3p',              // 空格分隔
  B2_colon: 'Zq7xK2mVpR4t:K9mP2nQ7',
  B3_slash_aws: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  B4_plus_b64: 'Zq7xK2mVpR4t+Hm3pLd9w/Xc2Q==',
  B5_dot: 'Zq7xK2mVpR4t.Hm3pLd9w',
  B6_under_dop: 'dop_v1_' + 'a1b2c3d4e5f60718'.repeat(4),
  B7_under_sess: 'sess_9f3ka2mx7q1zb4',
  C1_item: 'item_9f3ka2mx7q1zb4c8d5e6',
  C2_snap: 'snap-9f3ka2mx7q1z',
  C3_ghp: 'ghp_' + 'aB3dE5fG7hI9jK1lM3nO5pQ7rS9t',
  C4_dop_short: 'dop_v1_' + 'a1b2c3d4e5f60718',
  D1_plain_lower20: 'a1b2c3d4e5f60718293a',   // 全小写 20 位
  D2_plain_lower16: 'a1b2c3d4e5f60718',       // 全小写 16 位
  E1_space_cjk: 'Zq7xK2mVpR4t Hm3pLd9wXc2Q',
};

const bodies = [
  { file: 'blobs/b-a1.json', json: { hash: SEC.A1_hash } },
  { file: 'blobs/b-a2.json', json: { fileHash: SEC.A2_fileHash } },
  { file: 'blobs/b-a3.json', json: { CacheDigest: SEC.A3_cacheDigest } },
  { file: 'blobs/b-a4.json', json: { hashtag: SEC.A4_hashtag } },
  { file: 'blobs/b-a5.json', json: { sha256: SEC.A5_sha256_nonhex } },
  { file: 'blobs/b-a6.json', json: { etag: SEC.A6_etag_hex24 } },
  { file: 'blobs/b-a7.json', json: { md5: SEC.A7_md5_hex48 } },
  { file: 'blobs/b-a8.json', json: { hashPath: 'body>#' + SEC.A8_hashPath } },
  { file: 'blobs/b-a9.json', json: { digestPath: SEC.A9_digestPath } },
  { file: 'blobs/b-a10.json', json: { sha256: SEC.A10_sha256_hex32 } },
  { file: 'blobs/b-a11.json', json: { checksum: SEC.A11_checksum } },
  { file: 'blobs/b-a12.json', json: { digest: SEC.A12_digest } },
  // 对照：同一秘密放在中性命名字段（应 clean）
  { file: 'blobs/b-ctl.json', json: { neutralField: SEC.A1_hash } },
];
const wsFrames = Object.entries(TXT).map(([k, text]) => ({ text, wsUrl: 'wss://fixture.local/ws?case=' + k }));

const runDir = L.mkRun({ bodies, wsFrames });
const { analysisDir, bundleDir } = L.runProd(runDir);
const aText = L.allText(analysisDir);
const bText = fs.existsSync(bundleDir) ? L.allText(bundleDir) : '';
const log = L.readLog(analysisDir);
const logText = JSON.stringify(log);

const rows = [];
for (const [label, s] of Object.entries(SEC)) {
  const inA = aText.includes(s), inB = bText.includes(s);
  rows.push({ vec: label, secret: s, analysis: inA ? 'LEAK' : 'clean', bundle: inB ? 'LEAK' : 'clean', proxy: aText.includes(L.fp(s)) ? 'Y' : '-' });
}
for (const [label, s] of Object.entries(TXT)) {
  const inA = aText.includes(s), inB = bText.includes(s);
  // 部分残留：整串不在但片段在（取每个非分隔符片段逐一检查）
  const frags = s.split(/[^A-Za-z0-9]+/).filter((x) => x.length >= 6);
  const residual = frags.filter((f) => aText.includes(f));
  rows.push({ vec: label, secret: s.slice(0, 28), analysis: inA ? 'LEAK' : 'clean', bundle: inB ? 'LEAK' : 'clean', proxy: aText.includes(L.fp(s)) ? 'Y' : '-', frags: residual.length ? residual.join('|') : '' });
}

console.log('==== REV9 T1 vectors [' + TAG + '] SB=' + L.SB + ' ====');
console.log('runDir=' + path.basename(runDir));
for (const r of rows) console.log(JSON.stringify(r));
console.log('-- log entries: ' + log.length + ' ; log contains any secret: ' + Object.values(SEC).concat(Object.values(TXT)).some((s) => logText.includes(s)));
const leakA = rows.filter((r) => r.analysis === 'LEAK').length;
const leakB = rows.filter((r) => r.bundle === 'LEAK').length;
console.log('-- SUMMARY: analysis LEAK ' + leakA + '/' + rows.length + ' ; bundle LEAK ' + leakB + '/' + rows.length);
console.log('-- files: ' + L.listFiles(analysisDir).join(','));
