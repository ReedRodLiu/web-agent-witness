/* R1: production old-vs-HEAD对照 for the new (round-6) vectors */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');

const SB_OLD = 'D:/development/dynkey-review6-old';
const fp = L.fp;
const BASE = 1788416000000;

// —— 新向量（第六轮）—— 每个 = 一个独立 secret，各自落在不同 B 类字段
const V = {
  escapedKeyText: 'Aq6xK2mVpR4t',   // \u-escaped key in text form
  b64Val:         'Cd8pLd9wXc2Q',   // base64-ish k=v value in text (VR08 charset)
  hdrBlock:       'Ef2rNy4yUi8O',   // raw header block in text (Set-Cookie/cookie/x-api-key)
  urlPathSeg:     'Gh5zNc7mLk3J',   // URL path segment
  iniSection:     'Ij8xSf8nQa6D',   // INI section name
  cssSelector:    'Kl4rYe9uIo1P',   // CSS class selector / id selector
  htmlAttrVal:    'Mn7kNq7zWs5L',   // HTML aria-label / id attribute VALUE (name position semantics)
  tomlQuoted:     'Op2vRt4yUi8O',   // TOML quoted key
  key121:         'Qr5wNc7mLk3J' + 'Xy9zAb2cDe4fGh6iJk8lMn0pQr2sTu4vWx6yZa8bCd0eFg2hIj4kLm6nOp8qRs0tUv2wXy4zAb6cDe8fGh0iJk2lMn4oPq6rSt8uVw0xYz2aBc4dEf6', // 121 chars
  deep8:          'St8xKd9wXc2Q',   // 8-layer serialization
  discPath:       'Uv2yLe8uIo1P',   // coverage discovery[].path (element id in path)
  gapsPath:       'Wx6zMf8nQa6D',   // coverage gaps.unmatched target.path
  pageTitle:      'Yz3aNq7zWs5L',   // pages[].title / struct title
  endpointPath:   'Ab7bRt4yUi8O',   // endpoints[].endpoint path
};
V.key121 = 'Qr5wNc7mLk3J' + 'Xy9zAb2cDe4fGh6iJk8lMn0pQr2sTu4vWx6yZa8bCd0eFg2hIj4kLm6nOp8qRs0tUv2wXy4zAb6cDe8fGh0iJk2lMn4oPq6rSt8uVw0xYz2aBc4dEf6';
const ALL = Object.values(V);

const url = 'https://fixture.local/console';
const structDoc = {
  format: 'struct-v0.1', v: 1, capturedAt: BASE, url,
  title: V.pageTitle,
  viewport: null, guardrails: {}, legend: {},
  tree: {
    tag: 'body', path: 'body',
    kids: [
      { t: 'text ' + V.htmlAttrVal },
      { tag: 'input', path: 'body>input#e1', ref: 'e1', name: 'phone', value: V.htmlAttrVal, bbox: [0,0,1,1] },
      { tag: 'div', path: 'body>div#' + V.discPath, ref: 'e2', bbox: [0,0,1,1] },
    ],
  },
  landmarks: [], dialogOpen: 0, frames: [],
  meta: { visited: 3, nodes: 3, textChars: 30, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
};
const structText = JSON.stringify(structDoc);

// WS frame payloads with the new text-form vectors
const framePayloads = [
  '42{"jses\\u0073ionid":"' + V.escapedKeyText + '"}',
  'cfg secret=' + V.b64Val + '&token=' + V.b64Val,
  'Set-Cookie: jsessionid=' + V.b64Val + '; Path=/',
  'x-api-key: ' + V.hdrBlock,
  '[dbi]\n[' + V.iniSection + ']\nuser = sa',
  '.' + V.cssSelector + ' { color: red; }',
  '<button aria-label="' + V.htmlAttrVal + '">x</button>',
  '"' + V.tomlQuoted + '" = 1',
  '42{"' + V.key121 + '":1}',
];

// 8-layer serialization
let deepObj = { sessionMap: {} };
{
  let cur = deepObj.sessionMap;
  for (let i = 0; i < 4; i++) { cur.n = { sessionMap: {} }; cur = cur.n.sessionMap; }
  cur[V.deep8] = { sid: 1 };
}
let deepText = JSON.stringify(deepObj);
for (let i = 0; i < 7; i++) deepText = JSON.stringify(deepText);
framePayloads.push(deepText);

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE, recv: BASE, page: { url, title: V.pageTitle }, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: BASE + 10, recv: BASE + 11, page: { url, title: V.pageTitle } },
  {
    v: 1, seq: 3, kind: 'snap.mark', ts: BASE + 20, recv: BASE + 21, page: { url, title: V.pageTitle },
    snapshotId: 'snap-00001', why: 'nav', important: 1,
    struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: structText.length } },
  },
  { v: 1, seq: 4, kind: 'action.click', ts: BASE + 30, recv: BASE + 31, page: { url, title: V.pageTitle }, target: { tag: 'div', name: 'ok', path: 'body < div#' + V.discPath } },
  {
    v: 1, seq: 5, kind: 'net.request', ts: BASE + 100, recv: BASE + 101, page: { url, title: V.pageTitle },
    requestId: 'r1', method: 'GET', resourceType: 'xhr', url: 'https://fixture.local/detail/' + V.urlPathSeg, headers: { 'user-agent': 'demo' },
  },
  { v: 1, seq: 6, kind: 'net.ws.frame', ts: BASE + 120, recv: BASE + 121, page: { url, title: V.pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: framePayloads[0] } },
  { v: 1, seq: 7, kind: 'net.ws.frame', ts: BASE + 125, recv: BASE + 126, page: { url, title: V.pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: framePayloads[1] } },
  { v: 1, seq: 8, kind: 'net.ws.frame', ts: BASE + 130, recv: BASE + 131, page: { url, title: V.pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: framePayloads[2] } },
  { v: 1, seq: 9, kind: 'net.ws.frame', ts: BASE + 135, recv: BASE + 136, page: { url, title: V.pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: framePayloads[3] } },
  { v: 1, seq: 10, kind: 'net.ws.frame', ts: BASE + 140, recv: BASE + 141, page: { url, title: V.pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: framePayloads[4] } },
  { v: 1, seq: 11, kind: 'net.ws.frame', ts: BASE + 145, recv: BASE + 146, page: { url, title: V.pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: framePayloads[5] } },
  { v: 1, seq: 12, kind: 'net.ws.frame', ts: BASE + 150, recv: BASE + 151, page: { url, title: V.pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: framePayloads[6] } },
  { v: 1, seq: 13, kind: 'net.ws.frame', ts: BASE + 155, recv: BASE + 156, page: { url, title: V.pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 60, payload: { text: framePayloads[7] } },
  { v: 1, seq: 14, kind: 'net.ws.frame', ts: BASE + 160, recv: BASE + 161, page: { url, title: V.pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 200, payload: { text: framePayloads[8] } },
  { v: 1, seq: 15, kind: 'net.ws.frame', ts: BASE + 165, recv: BASE + 166, page: { url, title: V.pageTitle }, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 400, payload: { text: framePayloads[9] } },
  { v: 1, seq: 16, kind: 'meta.seal', ts: BASE + 9000, recv: BASE + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 16 },
];

function runWith(distRoot, runDir) {
  const mods = { organize: require(path.join(distRoot, 'src/organize/organize-cli.js')) };
  mods.organize.runOrganize(runDir);
}

const runDir = L.makeRun('r1new', { rows, blobs: { 'blobs/struct/snap-00001.json': structText } });
console.log('runDir =', runDir);

// organize with HEAD
const headHits0 = null;
try { runWith(path.join(L.SB, 'dist'), runDir); } catch (e) { console.log('HEAD organize threw:', e.message); }
fs.cpSync(path.join(runDir, 'analysis'), path.join(runDir, 'analysis-head'), { recursive: true });

// rebuild a fresh run for OLD
const runDir2 = L.makeRun('r1newold', { rows, blobs: { 'blobs/struct/snap-00001.json': structText } });
try { runWith(path.join(SB_OLD, 'dist'), runDir2); } catch (e) { console.log('OLD organize threw:', e.message); }
fs.cpSync(path.join(runDir2, 'analysis'), path.join(runDir2, 'analysis-old'), { recursive: true });

console.log('\n=== per-vector: OLD vs HEAD (B 类 analysis/ 全量文本) ===');
console.log('vector'.padEnd(18), 'OLD'.padEnd(6), 'HEAD'.padEnd(7), 'locator(HEAD)');
const rowsOut = [];
for (const [name, s] of Object.entries(V)) {
  const oldLeak = L.scan(path.join(runDir2, 'analysis-old'), [s]);
  const headLeak = L.scan(path.join(runDir, 'analysis-head'), [s]);
  const loc = headLeak.map((h) => h.file).join(',') || '-';
  rowsOut.push({ name, old: oldLeak.length > 0, head: headLeak.length > 0, loc });
  console.log(name.padEnd(18), (oldLeak.length ? 'LEAK' : 'clean').padEnd(6), (headLeak.length ? 'LEAK' : 'clean').padEnd(7), loc);
}
console.log('\nHEAD leaks:', rowsOut.filter((r) => r.head).map((r) => r.name).join(', ') || '(none)');
console.log('OLD leaks:', rowsOut.filter((r) => r.old).map((r) => r.name).join(', ') || '(none)');
fs.writeFileSync(path.join(__dirname, 'r1new-rundirs.txt'), runDir + '\n' + runDir2);
