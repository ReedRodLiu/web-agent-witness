/**
 * probe-r2i.js — URL fragment 名字位 + Referer/Location + 派生视图对照（生产入口）。
 * 用法：node probe-r2i.js
 */
const { HEAD, OLD, fp, mkRun, organize, whereLeaks, readJson, readText } = require('./lib');
const path = require('path');
const crypto = require('crypto');

const T = 1788416000000;
const S = 'Rk11Zq7xT2mVp';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function build(root, u) {
  const page = { url: u, title: '' };
  const struct = JSON.stringify({ format: 'struct-v0.1', v: 1, capturedAt: T, url: u, title: 'T', viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } });
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page, runId: 'x', targetUrl: u, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page },
    { v: 1, seq: 3, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: { url: u, title: 'T' }, snapshotId: 'snap-00001', why: 'nav', important: 1, shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } } },
    { v: 1, seq: 4, kind: 'action.click', ts: T + 30, recv: T + 31, page, target: { tag: 'a', name: 'link', path: 'body > a' } },
    // 头名/头值带 URL（Referer / Location）——引擎应处理 URL 内的参数名
    { v: 1, seq: 5, kind: 'net.request', ts: T + 100, recv: T + 101, page, requestId: 'r1', url: 'https://fixture.local/api', method: 'GET', resourceType: 'xhr',
      headers: { referer: 'https://fixture.local/prev?' + S + '=1', location: 'https://fixture.local/next?' + S + '=1', 'x-request-id': 'abc' } },
    { v: 1, seq: 6, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: { url: '', title: '' }, reason: 'float-stop', count: 6 },
  ];
  return mkRun(root, { rows, blobs: { 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': struct } });
}

// ① fragment 内的参数名
// ② fragment 内的 map 形态
// ③ 对照：query 内的同名参数（应 clean）
const CASES = [
  ['fragment-param', 'https://fixture.local/page#a=1&' + S + '=2'],
  ['fragment-bare', 'https://fixture.local/page#' + S],
  ['query-对照', 'https://fixture.local/page?a=1&' + S + '=2'],
  ['query-map-对照', 'https://fixture.local/page?data[sessionMap][' + S + ']=2'],
];
for (const [label, u] of CASES) {
  for (const [tag, root] of [['HEAD', HEAD], ['OLD', OLD]]) {
    const runDir = build(root, u);
    organize(root, runDir);
    const leaks = whereLeaks(path.join(runDir, 'analysis'), [S])[S];
    const snaps = readJson(path.join(runDir, 'analysis', 'snapshots.json'));
    console.log(`${label} [${tag}] → 泄漏 ${JSON.stringify(leaks)}  repUrl=${JSON.stringify(snaps.groups.map((g) => g.repUrl))}`);
  }
}
