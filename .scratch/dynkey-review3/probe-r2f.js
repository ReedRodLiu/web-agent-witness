/**
 * probe-r2f.js — 对象路径（解析自字符串的 JSON / 声明式入口）的「分段名位」覆盖核验：
 * 整键不满足不透明判据（CJK/空格前缀）但内嵌片段是秘密时，是否被改写？
 * 生产级：灌 body JSON + WS；对照 URL 名位（应 clean）。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const { fp } = L;

const A = 'Zk9wNb3mQx7V';   // 秘密段
const KCJK = '配置[' + A + ']';
const KSP = 'user map[' + A + ']';
const KDOT = '配置.map.' + A;

console.log('=== 引擎级：对象路径（解析自字符串的 JSON） ===');
for (const [name, k] of [['CJK+括号 ' + KCJK, KCJK], ['空格+括号 ' + KSP, KSP], ['CJK+点分 ' + KDOT, KDOT]]) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: JSON.stringify({ [k]: { sid: 1 } }) } }] };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const t = doc.rows[0].payload.text;
  console.log((t.includes(A) ? '[LEAK] ' : '[clean] ') + name.padEnd(34) + ' out=' + t);
}
console.log('\n=== 引擎级：声明式入口（digest.sample 形态） ===');
for (const [name, k] of [['CJK+括号 ' + KCJK, KCJK], ['空格+括号 ' + KSP, KSP], ['CJK+点分 ' + KDOT, KDOT]]) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = { [k]: { sid: 1 } };
  eng.redactUserDataKeys(doc, { file: 'evidence/body-digests.ndjson', pointer: '/rows/0/digest/sample', medium: 'netBody' });
  console.log((JSON.stringify(doc).includes(A) ? '[LEAK] ' : '[clean] ') + name.padEnd(34) + ' out=' + JSON.stringify(doc));
}
console.log('\n=== 引擎级：文本名字位（同一键形，截断/非 JSON 文本）——对照组 ===');
for (const [name, k] of [['CJK+括号', KCJK], ['空格+括号', KSP]]) {
  const { eng } = L.newEngine(L.HEAD);
  const doc = { rows: [{ payload: { text: '.' + k + '=1' } }] };   // 非 JSON（前缀点，破坏 parse）
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const t = doc.rows[0].payload.text;
  console.log((t.includes(A) ? '[LEAK] ' : '[clean] ') + name.padEnd(34) + ' out=' + t);
}

console.log('\n=== 生产级：runOrganize（body JSON + WS 帧） ===');
{
  const body = JSON.stringify({ [KCJK]: { sid: 1 }, [KSP]: { sid: 2 } });
  const page = { url: 'https://fixture.local/console', title: '' };
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: L.BASE_TS, recv: L.BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: L.BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: L.BASE_TS + 10, recv: L.BASE_TS + 11, page },
    { v: 1, seq: 3, kind: 'net.body', ts: L.BASE_TS + 100, recv: L.BASE_TS + 101, page,
      url: 'https://fixture.local/api/x', for: 'r1', forSeq: 4, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
      ref: { file: 'blobs/b.json', sha256: 'c'.repeat(8), size: body.length }, sha256: 'c'.repeat(8), mimeType: 'application/json' },
    { v: 1, seq: 4, kind: 'net.request', ts: L.BASE_TS + 110, recv: L.BASE_TS + 111, page, requestId: 'r1',
      url: 'https://fixture.local/api/x?' + encodeURIComponent(KCJK) + '=1', method: 'GET', resourceType: 'xhr' },
    { v: 1, seq: 5, kind: 'net.ws.frame', ts: L.BASE_TS + 200, recv: L.BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 120,
      payload: { text: JSON.stringify({ [KSP]: { sid: 3 } }) } },
  ];
  const runDir = L.mkRun(L.HEAD, { rows, blobs: { 'blobs/b.json': body } });
  L.organizeCli(L.HEAD).runOrganize(runDir);
  const analysis = path.join(runDir, 'analysis');
  const hits = L.scan(analysis, [A, KCJK, KSP]);
  console.log('明文落点 = ' + JSON.stringify(hits, null, 1));
  const log = L.readJson(path.join(analysis, 'redaction', 'log.json'));
  console.log('日志条目 = ' + log.entries.length + '；含秘密条数 = ' + log.entries.filter((e) => JSON.stringify(e).includes(A)).length);
  const bd = L.allText(analysis).find((f) => f.rel === 'evidence/body-digests.ndjson');
  console.log('body-digest.keys = ' + JSON.stringify(JSON.parse(bd.text)?.digest?.keys ?? bd.text.slice(0, 200)));
  console.log('runDir=' + runDir);
}
