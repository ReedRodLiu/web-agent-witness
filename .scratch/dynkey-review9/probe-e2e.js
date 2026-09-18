/**
 * probe-e2e.js — 第九轮 T2e/T2f：生产 E2E（runOrganize + exportBundle + assertEvidenceReachable +
 * verifyArchive + 幂等 + raw 只读 + where 回查 + bundle 同步 + capture 期门控）。
 * 用法：REV9_SB=<沙箱> node probe-e2e.js <TAG>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib9.js');

const TAG = process.argv[2] || 'X';
const out = [];
const say = (k, v, extra) => { out.push(k + ' = ' + v + (extra ? '  ' + extra : '')); };

// ---------- fixture：阳性对照（应 clean）+ 本轮 B 类形态（应 clean 才能 PASS） ----------
const CLEAN_S = 'Rk11Zq7xT2mVp';                 // 混合 12（既有防线）
const HIST_S = 'Hm3pLd9wXc2Q';                   // 混合 12（历史轮向量）
const NEW = {
  alpha24: 'ZqXmKpRtVnHbLdWgJfYsQc',             // 纯字母 24（键位）
  alpha30: 'ZqXmKpRtVnHbLdWgJfYsQcMnBvTr',       // 纯字母 30（键位）
  spaceKey: 'Zq7xK2mV pR4t',                     // 空格分隔（键位）
  space3: 'Ak9Xm2 Pq7Zt4 Rw3Nv8',                // 空格三段（键位）
  lower17: 'a1b2c3d4e5f60718a',                  // 全小写 17（键位）
  underLow: 'sess_9f3ka2mx7q1zb4',               // 下划线+全小写
  underMixed: 'sess9f3ka2mx7q1zb4c8d',
  hex16: 'a1b2c3d4e5f60718',                     // 16 hex
  hex24: 'a1b2c3d4e5f60718293a4b5c',             // 24 hex
  hex32: 'deadbeefdeadbeefdeadbeefdeadbeef',
  fieldSha256Hex32: 'feedfacefeedfacefeedfacefeedface',
  fieldEtagHex24: 'b00bb00bb00bb00bb00bb00b',
  hashPathVal: 'Vc3kNq7zWs5L',                   // → hashPath 字段
  digestPathVal: 'Kx8mQ2vN7pR4',
  wsSpace: 'Zq7xK2mV pR4tHm3p',
  wsSlash: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  wsColon: 'Zq7xK2mVpR4t:K9mP2nQ7',
  wsLower17: 'a1b2c3d4e5f60718a',
  wsSnap: 'snap-9f3ka2mx7q1z',
  wsSess: 'sess_9f3ka2mx7q1zb4',
  wsDopShort: 'dop_v1_a1b2c3d4e5f60718',
};

const spec = {
  bodies: [
    // 键位向量（对象级内容副本 → digest.sample/keys）
    { file: 'blobs/k1.json', json: { sessionMap: { [NEW.alpha24]: { sid: 1 } } } },
    { file: 'blobs/k2.json', json: { sessionMap: { [NEW.alpha30]: { sid: 2 } } } },
    { file: 'blobs/k3.json', json: { [NEW.spaceKey]: { sid: 3 } } },
    { file: 'blobs/k4.json', json: { [NEW.space3]: { sid: 4 } } },
    { file: 'blobs/k5.json', json: { [NEW.lower17]: { sid: 5 } } },
    { file: 'blobs/k6.json', json: { sessionMap: { [NEW.underLow]: { sid: 6 } } } },
    { file: 'blobs/k7.json', json: { [NEW.hex16]: { sid: 7 } } },
    { file: 'blobs/k8.json', json: { [NEW.hex24]: { sid: 8 } } },
    // 摘要字段名 × 用户值
    { file: 'blobs/d1.json', json: { sha256: NEW.fieldSha256Hex32 } },
    { file: 'blobs/d2.json', json: { etag: NEW.fieldEtagHex24 } },
    { file: 'blobs/d3.json', json: { hashPath: 'body>#' + NEW.hashPathVal } },
    { file: 'blobs/d4.json', json: { digestPath: NEW.digestPathVal } },
    // 阳性对照
    { file: 'blobs/c1.json', json: { sessionMap: { [CLEAN_S]: { sid: 9 } } } },
    { file: 'blobs/c2.json', json: { payloadText: HIST_S } },
  ],
  wsFrames: [
    { text: 'ws1 ' + NEW.wsSpace }, { text: 'ws2 ' + NEW.wsSlash }, { text: 'ws3 ' + NEW.wsColon },
    { text: 'ws4 ' + NEW.wsLower17 }, { text: 'ws5 ' + NEW.wsSnap }, { text: 'ws6 ' + NEW.wsSess },
    { text: 'ws7 ' + NEW.wsDopShort }, { text: 'ws8 ' + CLEAN_S }, { text: 'ws9 ' + NEW.hex24 },
    { text: JSON.stringify({ sessionMap: { [NEW.alpha24]: {} } }) },
  ],
  requests: [
    { url: 'https://fixture.local/api/x?token=' + CLEAN_S, headers: { authorization: 'Bearer ' + CLEAN_S, 'x-api-key': HIST_S } },
  ],
  downloads: [{ suggestedFilename: 'report-' + NEW.wsLower17 + '.csv' }],
  structs: [{ doc: { format: 'struct-v0.1', v: 1, tree: { tag: 'body', path: 'body', kids: [{ tag: 'button', name: CLEAN_S, path: 'body>button#' + NEW.hashPathVal }] }, landmarks: [], legend: {}, meta: {} } }],
};

const runDir = L.mkRun(spec);
const rawBefore = L.treeHashes(path.join(runDir, 'raw'));
const { analysisDir, bundleDir, bundleRes } = L.runProd(runDir);
const analysisFirst = L.treeHashes(analysisDir);
// 幂等：第二轮
const { analysisDir: ad2 } = L.runProd(runDir);
const analysisSecond = L.treeHashes(ad2);
const rawAfter = L.treeHashes(path.join(runDir, 'raw'));

const aText = L.allText(analysisDir);
const bText = fs.existsSync(bundleDir) ? L.allText(bundleDir) : '';
const log = L.readLog(analysisDir);
const logText = JSON.stringify(log);

say('① raw 只读', JSON.stringify([...rawAfter.entries()].sort()) === JSON.stringify([...rawBefore.entries()].sort()));
say('② 两轮 analysis 字节一致', JSON.stringify([...analysisSecond.entries()].sort()) === JSON.stringify([...analysisFirst.entries()].sort()), 'files=' + analysisFirst.size);
say('③ bundle 产出', bundleRes && !bundleRes.error ? 'ok' : 'ERR ' + JSON.stringify(bundleRes).slice(0, 120));
const positives = { CLEAN_S, HIST_S };
for (const [n, s] of Object.entries(positives)) say('④ 阳性对照 clean[' + n + ']', !aText.includes(s) && !!L.fp(s), 'proxy=' + aText.includes(L.fp(s)));
// ⑤ 本轮形态（键位）：这是裁定面
const keyVec = { alpha24: NEW.alpha24, alpha30: NEW.alpha30, spaceKey: NEW.spaceKey, space3: NEW.space3, lower17: NEW.lower17, underLow: NEW.underLow, hex16: NEW.hex16, hex24: NEW.hex24 };
const keyLeaks = Object.entries(keyVec).filter(([n, s]) => aText.includes(s));
say('⑤ 本轮键位向量 analysis 明文数', keyLeaks.length + '/' + Object.keys(keyVec).length, keyLeaks.length ? 'LEAKED=' + keyLeaks.map(([n]) => n).join(',') : '');
const keyLeaksB = Object.entries(keyVec).filter(([n, s]) => bText.includes(s));
say('⑤b 同上 bundle 明文数', keyLeaksB.length + '/' + Object.keys(keyVec).length, keyLeaksB.length ? 'LEAKED=' + keyLeaksB.map(([n]) => n).join(',') : '');
// ⑥ 摘要字段名 × 用户值
const digestVec = { fieldSha256Hex32: NEW.fieldSha256Hex32, fieldEtagHex24: NEW.fieldEtagHex24, hashPathVal: NEW.hashPathVal, digestPathVal: NEW.digestPathVal };
const dLeaks = Object.entries(digestVec).filter(([n, s]) => aText.includes(s));
say('⑥ 摘要字段名×用户值 analysis 明文数', dLeaks.length + '/' + Object.keys(digestVec).length, dLeaks.length ? 'LEAKED=' + dLeaks.map(([n]) => n).join(',') : '');
// ⑦ 值/文本位
const valVec = { wsSpace: NEW.wsSpace, wsSlash: NEW.wsSlash, wsColon: NEW.wsColon, wsLower17: NEW.wsLower17, wsSnap: NEW.wsSnap, wsSess: NEW.wsSess, wsDopShort: NEW.wsDopShort };
const vLeaks = Object.entries(valVec).filter(([n, s]) => aText.includes(s));
const vFrag = [];
for (const [n, s] of Object.entries(valVec)) {
  const fr = s.split(/[^A-Za-z0-9]+/).filter((x) => x.length >= 6).filter((f) => aText.includes(f));
  if (fr.length) vFrag.push(n + '[' + fr.join('|') + ']');
}
say('⑦ 值/文本位 analysis 明文数', vLeaks.length + '/' + Object.keys(valVec).length, vLeaks.length ? 'LEAKED=' + vLeaks.map(([n]) => n).join(',') : '');
say('⑦b 值/文本位 残留片段', vFrag.length ? vFrag.join(' ; ') : 'none');
// ⑧ 台账
say('⑧ 台账条目数', log.length, 'zero-original-value=' + !Object.values(NEW).concat([CLEAN_S, HIST_S]).some((s) => logText.includes(s)));
let unresolved = 0;
for (const e of log) {
  try { if (L.redactionMod.resolveRedactionWhere(analysisDir, e.where) === undefined) unresolved++; } catch (err) { unresolved++; }
}
say('⑧b where 全解析', unresolved === 0 ? 'true' : 'false (' + unresolved + ' unresolved)');
// ⑨ assertEvidenceReachable
let reach = null;
try { reach = require(L.D('src/verify/evidence-reachability.js')).assertEvidenceReachable(analysisDir, { rawTimeline: path.join(runDir, 'raw', 'timeline.ndjson') }); }
catch (e) { reach = { pass: false, error: String(e && e.message).slice(0, 200) }; }
say('⑨ assertEvidenceReachable.pass', reach.pass === true, 'checks=' + (reach.checks ? reach.checks.filter((c) => c.pass).length + '/' + reach.checks.length : 'n/a') + (reach.error ? ' err=' + reach.error : ''));
// ⑩ verifyArchive
let verify = null;
try { verify = require(L.D('src/verify/verify-archive.js')).verifyArchive(runDir); } catch (e) { verify = { error: String(e && e.message).slice(0, 200) }; }
say('⑩ verifyArchive', JSON.stringify(verify).slice(0, 200));
// ⑪ bundle 与 analysis 同步（副本一致）
const bundleAnalysis = fs.readdirSync(path.join(bundleDir, 'analysis', 'evidence'));
const aEvid = fs.readdirSync(path.join(analysisDir, 'evidence'));
say('⑪ bundle/analysis/evidence 文件集一致', JSON.stringify(bundleAnalysis.sort()) === JSON.stringify(aEvid.sort()), aEvid.join(','));
// ⑫ capture 期门控（是否被 capture 拦下 → pass-through 才可达本探针的 export 面）
try {
  const sup = require(L.D('src/capture/suppress.js'));
  const eng = sup.createSuppressEngine();
  const gate = {};
  for (const [n, s] of Object.entries(Object.assign({}, keyVec, valVec))) {
    const r = typeof eng.suppressText === 'function' ? eng.suppressText(s) : null;
    gate[n] = r === s ? 'pass-through' : 'capture-blocked';
  }
  say('⑫ capture 期门控', JSON.stringify(gate));
} catch (e) { say('⑫ capture 期门控', 'n/a ' + String(e && e.message).slice(0, 80)); }

console.log('==== REV9 E2E [' + TAG + '] SB=' + L.SB + ' run=' + path.basename(runDir) + ' ====');
console.log(out.join('\n'));
