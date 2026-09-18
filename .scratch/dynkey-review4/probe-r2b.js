/**
 * probe-r2b.js — R2 第四轮绕过尝试·**生产入口**矩阵（runOrganize 真实落点）。
 * 重点：名字位在**派生视图**（pages.json.urlPattern.queryKeys）与非 JSON body 采样
 * （body-digests.sampleText）两条新面上的可达性。
 * 用法：node probe-r2b.js
 */
const { HEAD, OLD, fp, mkRun, organize, allFiles, whereLeaks, readJson, readText, checker, printCheck } = require('./lib');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const T = 1788416000000;
const page = (u) => ({ url: u, title: '' });
const SEC = 'Rk11Zq7xT2mVp';        // 不透明秘密（无值形态）
const SEC2 = 'Zk9wNb3mQx7V';
const MAPKEY = 'data[sessionMap][' + SEC + ']';

function seal(seq, n) { return { v: 1, seq, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: page(''), reason: 'float-stop', count: n }; }
const META = (u) => [
  { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page: page(u), runId: 'x', targetUrl: u, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page: page(u) },
];
const SNAP = (seq, u) => ({
  v: 1, seq, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: page(u), snapshotId: 'snap-0000' + seq, why: 'nav', important: 0,
  shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } },
  struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } },
});
const STRUCT = JSON.stringify({
  format: 'struct-v0.1', v: 1, capturedAt: T, url: 'https://fixture.local/', title: 'T', viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: [] }, landmarks: [], dialogOpen: false, frames: [],
  meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
});
function bodyRow(seq, u, blob, text) {
  const sha = crypto.createHash('sha256').update(text).digest('hex');
  return { v: 1, seq, kind: 'net.body', ts: T + seq * 10, recv: T + seq * 10 + 1, page: page(u), url: u, for: 'r1', forSeq: 3, dir: 'response', requestId: 'r1', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: text.length, declared: null }, ref: { file: blob, sha256: sha.slice(0, 8), size: text.length }, sha256: sha.slice(0, 8), mimeType: 'text/plain' };
}
const REQ = (seq, u, headers) => ({ v: 1, seq, kind: 'net.request', ts: T + seq * 10, recv: T + seq * 10 + 1, page: page(u), requestId: 'r' + seq, url: u, method: 'GET', resourceType: 'xhr', headers: headers || {} });
const WS = (seq, text) => ({ v: 1, seq, kind: 'net.ws.frame', ts: T + seq * 10, recv: T + seq * 10 + 1, page: page('https://fixture.local/'), wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: text.length, payload: { text } });

function build(rows, blobs) {
  return mkRun(HEAD, { rows: rows.concat([seal(rows.length + 1, rows.length)]), blobs: Object.assign({ 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': STRUCT }, blobs) });
}

const cases = [];
// P1 派生视图：页面 URL 的参数名 = 秘密（整键 / 内嵌 map 两态）
for (const [tag, u] of [
  ['p1-page-whole', 'https://fixture.local/list?' + SEC + '=1'],
  ['p1-page-map', 'https://fixture.local/list?' + MAPKEY + '=1'],
  ['p1-page-enc', 'https://fixture.local/list?data%5BsessionMap%5D%5B' + SEC + '%5D=1'],
]) {
  cases.push({
    tag, secrets: [SEC], probe: (runDir) => {
      const pages = readJson(path.join(runDir, 'analysis', 'pages.json'));
      const snaps = readJson(path.join(runDir, 'analysis', 'snapshots.json'));
      return { pagesUrlPattern: JSON.stringify(pages && pages.pages ? pages.pages.map((p) => p.urlPattern) : null), snapsRep: JSON.stringify(snaps && snaps.groups ? snaps.groups.map((g) => g.repUrl) : null) };
    },
    run: () => build([
      ...META(u), SNAP(3, u),
      REQ(4, u, {}),
      { v: 1, seq: 5, kind: 'action.click', ts: T + 60, recv: T + 61, page: page(u), target: { tag: 'a', name: 'l', path: 'body > a' } },
    ], {}),
  });
}
// P2 非 JSON body 采样（sampleText 2048）：multipart / YAML / XML / JS / CSS 的名字位
const nonJson = [
  ['p2-mp-filename-star', 'application/octet-stream', 'Content-Disposition: form-data; name="file"; filename*=UTF-8\'\'' + SEC + '\r\nContent-Type: text/plain\r\n\r\nbody'],
  ['p2-mp-name-unquoted', 'application/octet-stream', 'Content-Disposition: form-data; name=' + SEC + '\r\n\r\nx'],
  ['p2-mp-contentid', 'application/octet-stream', 'Content-ID: <' + SEC + '>\r\n\r\nx'],
  ['p2-yaml-key', 'text/yaml', 'data:\n  ' + SEC + ': 1\n'],
  ['p2-xml-elem', 'application/xml', '<doc><' + SEC + '>v</' + SEC + '></doc>'],
  ['p2-js-destructure', 'application/javascript', 'const { ' + SEC + ' } = obj;'],
  ['p2-js-template', 'application/javascript', 'const p = `a[${"' + SEC + '"}].b`;'],
  ['p2-css-var-use', 'text/css', 'x { color: var(--' + SEC + '); }'],
  ['p2-jsonpointer', 'text/plain', 'pointer=/data/' + SEC + '/sid'],
  ['p2-jsonpath', 'text/plain', 'expr=$.data[' + SEC + '].sid'],
  ['p2-restart', 'text/plain', 'a[b][' + SEC + ']=1'],
  ['p2-urlencoded-nest', 'application/x-www-form-urlencoded', 'a%5Bb%5D%5B' + SEC + '%5D=1&z=2'],
];
for (const [tag, mime, text] of nonJson) {
  const u = 'https://fixture.local/api/list';
  const rows = [...META(u), REQ(3, u, {}), bodyRow(4, u, 'blobs/body.json', text)];
  cases.push({
    tag, secrets: [SEC], mime, probe: (runDir) => {
      const d = readText(path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson'));
      return { sample: d };
    },
    run: () => build(rows, { 'blobs/body.json': text }),
  });
}
// P3 值位对照（登记边界，作为对照锚）
cases.push({
  tag: 'p3-value-free-text（对照：值位不透明串=既有边界）', secrets: [SEC], boundary: true, probe: (runDir) => ({ body: readText(path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson')) }),
  run: () => {
    const text = 'sess=' + SEC;
    const u = 'https://fixture.local/x';
    return build([...META(u), REQ(3, u, {}), bodyRow(4, u, 'blobs/body.json', text)], { 'blobs/body.json': text });
  },
});

let allPass = true;
for (const c of cases) {
  const runDir = c.run();
  let err = null;
  try { organize(HEAD, runDir); } catch (e) { err = e; }
  const leaks = whereLeaks(path.join(runDir, 'analysis'), c.secrets);
  const leakedFiles = [...new Set(Object.values(leaks).flat())];
  const info = err ? 'THROW ' + err.message : c.probe(runDir);
  console.log(`\n[${err ? 'THROW' : leakedFiles.length ? 'LEAK ' : 'clean'}] ${c.tag}${c.boundary ? '  (boundary-anchor)' : ''}`);
  if (leakedFiles.length) console.log('        leak files: ' + leakedFiles.join(', '));
  console.log('        probe: ' + (typeof info === 'string' ? info.slice(0, 400) : JSON.stringify(info).slice(0, 400)));
  const bad = (leakedFiles.length > 0 || err) && !c.boundary;
  if (bad) allPass = false;
}
console.log('\n=== probe-r2b ' + (allPass ? 'ALL PASS（无 new leak）' : 'HAS LEAKS') + ' ===');
