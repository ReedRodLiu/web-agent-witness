/**
 * probe-r1.js — R1：首轮 4 类 BLOCK 是否真修复（旧构建 94c47c1 vs HEAD 59ef07a 对照）。
 *
 * 用法：node probe-r1.js <HEAD沙箱> <旧沙箱>
 * 判据：每组「旧 LEAK / 新 CLEAN」= 真修复；若新构建仍 LEAK = BLOCK。
 */
const L = require('./probe-lib.js');
const HEAD = process.argv[2] || 'D:/development/dynkey-review2';
const OLD = process.argv[3] || 'D:/development/dynkey-review2-old';

// 秘密：全部不透明（≥12、字母+数字、无空白/中文）——只有键位通道能兜底
const S_MID = 'Rk11Zq7xT2mVp';    // BLOCK-1 二层映射深层键
const S_ROOT = 'Rk12Zq7xT2mVp';   // BLOCK-2 根级键
const S_TRUNC = 'Rk13Zq7xT2mVp';  // BLOCK-3 截断副本内
const S_PREFIX = 'Rk14Zq7xT2mVp'; // BLOCK-3b socket.io 前缀帧内
const S_SQ = 'Rk15Zq7xT2mVp';     // BLOCK-4a 单引号键位
const S_UQ = 'Rk16Zq7xT2mVp';     // BLOCK-4b 无引号键位
const S_PC = 'Rk17Zq7xT2mVp';     // BLOCK-4c 百分号编码键位
const S_MULTI = 'Rk18Zq7xT2mVp';  // 多层序列化内
const ALL = [S_MID, S_ROOT, S_TRUNC, S_PREFIX, S_SQ, S_UQ, S_PC, S_MULTI];

function buildRun(root, tag) {
  const body = JSON.stringify({
    data: {
      sessionMap: { 'user-1001': { [S_MID]: { sid: 1 } } },     // BLOCK-1 二层映射（中间键非凭证词）
      },
    // BLOCK-2 根级 map 键（无容器信号）
    [S_ROOT]: { sid: 2 },
  });
  const bodySha = L.sha8(body);
  // BLOCK-3 截断副本：秘密在 200 字内、值被截断
  const wsTruncFull = JSON.stringify({ sessionMap: { [S_TRUNC]: { sid: 1 }, filler: 'x'.repeat(400) } });
  const wsTrunc = wsTruncFull.slice(0, 200);
  // BLOCK-3b socket.io 前缀帧
  const wsPrefix = '42' + JSON.stringify([{ sessionMap: { [S_PREFIX]: {} } }]);
  // 多层序列化（2 层）
  const wsMulti = JSON.stringify(JSON.stringify({ sessionMap: { [S_MULTI]: {} } }));

  const page = { url: 'https://fixture.local/p', title: '' };
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'r', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page,
      snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    {
      v: 1, seq: 4, kind: 'net.body', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page,
      url: 'https://fixture.local/api/list', for: 'r1', forSeq: 2, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
      ref: { file: 'blobs/body1.json', sha256: bodySha, size: body.length }, sha256: bodySha, mimeType: 'application/json',
    },
    { v: 1, seq: 5, kind: 'net.ws.frame', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsTrunc } },
    { v: 1, seq: 6, kind: 'net.ws.frame', ts: L.BASE_TS + 210, recv: L.BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsPrefix } },
    { v: 1, seq: 7, kind: 'net.ws.frame', ts: L.BASE_TS + 220, recv: L.BASE_TS + 221, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsMulti } },
    { v: 1, seq: 8, kind: 'net.ws.frame', ts: L.BASE_TS + 230, recv: L.BASE_TS + 231, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "{'sessionMap':{'" + S_SQ + "':{}}}" } },
    { v: 1, seq: 9, kind: 'net.ws.frame', ts: L.BASE_TS + 240, recv: L.BASE_TS + 241, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: '{sessionMap:{' + S_UQ + ':{}}}' } },
    { v: 1, seq: 10, kind: 'net.ws.frame', ts: L.BASE_TS + 250, recv: L.BASE_TS + 251, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: encodeURIComponent(JSON.stringify({ sessionMap: { [S_PC]: {} } })) } },
    { v: 1, seq: 11, kind: 'meta.seal', ts: L.BASE_TS + 9000, recv: L.BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 11 },
  ];
  const runDir = L.mkRun(root, {
    rows,
    blobs: { 'blobs/body1.json': body, 'blobs/shot/snap-00001-v.png': 'png' },
    structs: { 'snap-00001': { url: 'https://fixture.local/p', title: 't', tree: { tag: 'body', path: 'body', kids: [] } } },
  });
  return runDir;
}

function runBuild(root, label) {
  console.log(`\n########## ${label} (${root}) ##########`);
  const runDir = buildRun(root, label);
  try {
    L.organizeCli(root).runOrganize(runDir);
  } catch (e) {
    console.log('organize THREW: ' + e.message);
    return { threw: true, runDir };
  }
  const analysis = require('path').join(runDir, 'analysis');
  const hits = L.scanSecrets(analysis, ALL);
  const perSecret = {};
  for (const s of ALL) perSecret[s] = hits[s] ? 'LEAK(' + hits[s].join(',') + ')' : 'clean';
  console.log('secret 落点：');
  for (const s of ALL) console.log('  ' + s + ' → ' + perSecret[s]);
  // 非真空：代理在位检查（body-digests 与 net-ws）
  let proxyPresent = {};
  try {
    const bd = L.ndjson(runDir, 'evidence/body-digests.ndjson')[0];
    proxyPresent.bodyKeys = JSON.stringify(bd.digest.keys || []);
    proxyPresent.sample = JSON.stringify(bd.digest.sample || {}).slice(0, 400);
  } catch (e) { proxyPresent.bodyErr = String(e.message); }
  console.log('  body-digests digest.keys = ' + String(proxyPresent.bodyKeys).slice(0, 300));
  console.log('  body-digests digest.sample = ' + String(proxyPresent.sample).slice(0, 300));
  // 日志条目
  try {
    const log = L.readJson(require('path').join(analysis, 'redaction/log.json'));
    const keyHits = log.entries.filter((e) => e.rule === 'KEY-OPAQUE' || (e.where && e.where.includes('sha256:')));
    console.log('  log entries=' + log.entries.length + ' 键位条目=' + keyHits.length);
  } catch (e) { console.log('  log err ' + e.message); }
  return { threw: false, leaks: Object.keys(hits).length, perSecret, runDir, proxyPresent };
}

const head = runBuild(HEAD, 'HEAD 59ef07a');
const old = runBuild(OLD, 'OLD 94c47c1');

console.log('\n########## R1 裁定 ##########');
let allFixed = true;
for (const s of ALL) {
  const o = old.perSecret && old.perSecret[s];
  const h = head.perSecret && head.perSecret[s];
  const fixed = String(o).startsWith('LEAK') && h === 'clean';
  if (!fixed) allFixed = false;
  console.log(`  ${s}: OLD=${o} NEW=${h} → ${fixed ? 'FIXED' : (h !== 'clean' ? 'STILL LEAK (BLOCK)' : 'was-clean-before(?)')}`);
}
console.log(allFixed ? '\nR1 = ALL FOUR CLASSES FIXED (old LEAK → new clean)' : '\nR1 = SOME CLASS STILL LEAKS → BLOCK');
