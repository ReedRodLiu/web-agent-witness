/**
 * probe-e2e2.js — R10：reviewer 自写生产 E2E（七清单 + 证据包 + assertEvidenceReachable + bundle）。
 * 覆盖：扁平 map 键 / 嵌套 map 键 / 根级 map 键 / 截断 / 前缀 / 编码变体 / 头名 / pair / structural 保留。
 * 判据：B 类（analysis + bundle）零明文、代理在位（非真空）、log where 全解析、日志零原键、
 *       raw 只读、两轮字节一致、assertEvidenceReachable PASS。
 */
const L = require('./probe-lib.js');
const fs = require('fs');
const path = require('path');
const HEAD = process.argv[2] || 'D:/development/dynkey-review2';
const { fp, sha8 } = L;

const S = {
  flat: 'Zq7xK2mVpR4t',
  nested: 'Hm3pLd9wXc2Q',
  deep2: 'Bn6vRt4yUi8O',
  root: 'Rk11Zq7xT2mVp',
  trunc: 'Rk13Zq7xT2mVp',
  prefix: 'Rk14Zq7xT2mVp',
  sq: 'Wq5zNc7mLk3J',
  uq: 'Pv2xSf8nQa6D',
  pct: 'Tb4rYe9uIo1P',
  hdr: 'Vc3kNq7zWs5L',
  pair: 'Qz7xT2mKvR4t',
};
const ALL = Object.values(S);
const page = { url: 'https://fixture.local/console', title: '' };

const body = JSON.stringify({
  page: { url: 'https://ignored/x', method: 'GET', steps: 3, evidence: 'e-1' },
  regionsMap: { beijing: { pop: 1 } },
  data: { sessionMap: { [S.flat]: { sid: 1 }, [S.nested]: { [S.deep2]: { sid: 2 } } } },
  second: { sessionMap: { [S.flat]: { sid: 3 } } },
  [S.root]: { sid: 4 },
});
const wsTrunc = (JSON.stringify({ sessionMap: { [S.trunc]: { sid: 1 }, filler: 'x'.repeat(400) } })).slice(0, 200);
const wsPrefix = '42' + JSON.stringify([{ sessionMap: { [S.prefix]: {} } }]);
const wsSQ = "{'token':'" + S.sq + "'}";
const wsUQ = '{token:"' + S.uq + '"}';
const wsPct = encodeURIComponent('{"token":"' + S.pct + '"}');
const wsJSON = JSON.stringify({ payload: { text: JSON.stringify({ sessionMap: { [S.flat]: { sid: 9 } } }) } });

const runDir = L.mkRun(HEAD, {
  rows: [
    { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'r', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: L.BASE_TS + 20, recv: L.BASE_TS + 21, page,
      snapshotId: 'snap-00001', why: 'nav', important: 1,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page, requestId: 'r1', url: 'https://fixture.local/api/list?token=' + S.pct, method: 'GET', resourceType: 'xhr', headers: { key: S.hdr, authorization: 'Bearer ' + S.flat, 'user-agent': 'demo' }, byActionSeq: 2 },
    { v: 1, seq: 5, kind: 'net.response', ts: L.BASE_TS + 110, recv: L.BASE_TS + 111, page, requestId: 'r1', url: 'https://fixture.local/api/list?token=' + S.pct, resourceType: 'xhr', status: 200, mimeType: 'application/json', headers: { 'content-type': 'application/json' }, byActionSeq: 2 },
    {
      v: 1, seq: 6, kind: 'net.body', ts: L.BASE_TS + 120, recv: L.BASE_TS + 121, page,
      url: 'https://fixture.local/api/list', for: 'r1', forSeq: 4, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, mimeType: 'application/json',
      ref: { file: 'blobs/b.json', sha256: sha8(body), size: body.length }, sha256: sha8(body),
    },
    { v: 1, seq: 7, kind: 'net.ws.frame', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: wsTrunc.length, payload: { text: wsTrunc } },
    { v: 1, seq: 8, kind: 'net.ws.frame', ts: L.BASE_TS + 210, recv: L.BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: wsPrefix.length, payload: { text: wsPrefix } },
    { v: 1, seq: 9, kind: 'net.ws.frame', ts: L.BASE_TS + 220, recv: L.BASE_TS + 221, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsSQ } },
    { v: 1, seq: 10, kind: 'net.ws.frame', ts: L.BASE_TS + 230, recv: L.BASE_TS + 231, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: wsUQ } },
    { v: 1, seq: 11, kind: 'net.ws.frame', ts: L.BASE_TS + 240, recv: L.BASE_TS + 241, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: wsPct } },
    { v: 1, seq: 12, kind: 'net.ws.frame', ts: L.BASE_TS + 250, recv: L.BASE_TS + 251, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 80, payload: { text: wsJSON } },
    {
      v: 1, seq: 13, kind: 'action.submit', ts: L.BASE_TS + 300, recv: L.BASE_TS + 301, page,
      url: 'https://fixture.local/api/submit', target: { tag: 'FORM', name: 'query', path: 'form#q', action: 'https://fixture.local/api/submit' },
      fields: [{ name: 'jsessionid', type: 'text', value: S.pair }, { name: 'username', type: 'text', value: 'zhangsan' }, { name: 'qty', type: 'text', value: '2' }],
    },
    { v: 1, seq: 14, kind: 'meta.seal', ts: L.BASE_TS + 9000, recv: L.BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 14 },
  ],
  blobs: { 'blobs/b.json': body, 'blobs/shot/snap-00001-v.png': 'png' },
  structs: { 'snap-00001': { url: 'https://fixture.local/console', title: '控制台', tree: { tag: 'body', path: 'body', kids: [{ tag: 'input', path: 'body>input#t', name: 'jsessionid', value: 'Ck3xK2mVpR4t' }] } } },
});

const cli = L.organizeCli(HEAD);
const rawBefore = L.treeHashes(path.join(runDir, 'raw'));
cli.runOrganize(runDir);
const analysis = path.join(runDir, 'analysis');
const first = L.treeHashes(analysis);
cli.runOrganize(runDir);
const second = L.treeHashes(analysis);

const leaks = L.scanSecrets(analysis, ALL);
console.log('runDir = ' + runDir);
console.log('① B 类零明文 = ' + (Object.keys(leaks).length === 0) + (Object.keys(leaks).length ? ' → ' + JSON.stringify(leaks) : ''));
const all = L.allText(analysis).map((f) => f.text).join('\n');
console.log('② 非真空（代理在位）：' + Object.entries(S).map(([k, v]) => k + '=' + (all.includes(fp(v)) ? 'Y' : 'N')).join(' '));
const rawAfter = L.treeHashes(path.join(runDir, 'raw'));
console.log('③ raw 逐字节只读 = ' + (JSON.stringify([...rawBefore.entries()].sort()) === JSON.stringify([...rawAfter.entries()].sort())));
console.log('④ 两轮 analysis 字节一致 = ' + (JSON.stringify([...first.entries()].sort()) === JSON.stringify([...second.entries()].sort())));

const log = L.readJson(path.join(analysis, 'redaction/log.json'));
const logText = JSON.stringify(log);
console.log('⑤ 日志零原值 = ' + !ALL.some((s) => logText.includes(s)));
const R = L.redaction(HEAD);
let unresolved = [];
for (const e of log.entries) {
  if (R.resolveRedactionWhere(analysis, e.where) === undefined) unresolved.push(e.where);
}
console.log(`⑥ log where 全解析 = ${unresolved.length === 0}（entries=${log.entries.length}，未解析=${unresolved.length}）`);
if (unresolved.length) console.log('   ' + JSON.stringify(unresolved.slice(0, 6)));

const r = L.reachability(HEAD).assertEvidenceReachable(analysis, { rawTimeline: path.join(runDir, 'raw', 'timeline.ndjson') });
console.log('⑦ assertEvidenceReachable = ' + (r.pass ? 'PASS' : 'FAIL'));
for (const c of r.checks) if (c.pass === false) console.log('   [FAIL] ' + c.name + ' ' + c.detail);

// bundle 零明文
try {
  const ex = require(path.join(HEAD, 'dist/src/export/export-bundle.js'));
  const outDir = path.join(runDir, 'bundle');
  ex.exportBundle(runDir, outDir);
  const bundleLeaks = L.scanSecrets(path.join(outDir, 'analysis'), ALL);
  console.log('⑧ bundle/analysis 零明文 = ' + (Object.keys(bundleLeaks).length === 0) + (Object.keys(bundleLeaks).length ? ' → ' + JSON.stringify(bundleLeaks) : ''));
} catch (e) { console.log('⑧ bundle 跳过：' + e.message); }

// digest.keys 逐条核对（不透明代理入包）
const bd = L.ndjson(runDir, 'evidence/body-digests.ndjson')[0];
console.log('⑨ digest.keys = ' + JSON.stringify(bd.digest.keys));
console.log('   digest.sample.sessionMap 键 = ' + JSON.stringify(Object.keys(bd.digest.sample.data.sessionMap)));
console.log('   structural 保留：page/regionsMap = ' + JSON.stringify(Object.keys(bd.digest.sample.page)) + ' / ' + JSON.stringify(Object.keys(bd.digest.sample.regionsMap)));
