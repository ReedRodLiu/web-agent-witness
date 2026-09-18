/**
 * probe-r2c.js — P1 深挖：pages.json.urlPattern.queryKeys[] 名字位残漏。
 * 覆盖：日志条目（是否 0 条）/ 旧构建对照 / bundle 面 / assertEvidenceReachable / endpoints 对称性。
 * 用法：node probe-r2c.js
 */
const { HEAD, OLD, fp, mkRun, organize, allText, whereLeaks, readJson, readText, clearCache } = require('./lib');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const T = 1788416000000;
const SEC = 'Rk11Zq7xT2mVp';
const MAPKEY = 'data[sessionMap][' + SEC + ']';
const u1 = 'https://fixture.local/list?' + SEC + '=1';
const u2 = 'https://fixture.local/list?' + MAPKEY + '=1';

function makeRun(root) {
  const page = (u) => ({ url: u, title: '' });
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page: page(u1), runId: 'x', targetUrl: u1, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page: page(u1) },
    { v: 1, seq: 3, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: page(u1), snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } } },
    { v: 1, seq: 4, kind: 'net.request', ts: T + 100, recv: T + 101, page: page(u2), requestId: 'r1', url: u2, method: 'GET', resourceType: 'xhr', headers: {} },
    { v: 1, seq: 5, kind: 'action.click', ts: T + 150, recv: T + 151, page: page(u2), target: { tag: 'a', name: 'l', path: 'body > a' } },
    { v: 1, seq: 6, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: page(''), reason: 'float-stop', count: 6 },
  ];
  const STRUCT = JSON.stringify({ format: 'struct-v0.1', v: 1, capturedAt: T, url: u1, title: 'T', viewport: null, guardrails: {}, legend: {}, tree: { tag: 'body', path: 'body', kids: [] }, landmarks: [], dialogOpen: false, frames: [], meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 } });
  return mkRun(root, { rows, blobs: { 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': STRUCT } });
}

for (const [label, root] of [['HEAD', HEAD], ['OLD', OLD]]) {
  const runDir = makeRun(root);
  organize(root, runDir);
  const leaks = whereLeaks(path.join(runDir, 'analysis'), [SEC]);
  console.log(`\n===== ${label} (${path.basename(runDir)}) =====`);
  console.log('泄漏落点: ' + JSON.stringify(leaks));
  const pages = readJson(path.join(runDir, 'analysis', 'pages.json'));
  console.log('pages[].urlPattern: ' + JSON.stringify(pages.pages.map((p) => p.urlPattern)));
  const eps = readJson(path.join(runDir, 'analysis', 'endpoints.json'));
  console.log('endpoints[].paramKeys: ' + JSON.stringify(eps.endpoints.map((e) => e.paramKeys)));
  const log = readJson(path.join(runDir, 'analysis', 'redaction', 'log.json'));
  const hits = (log.entries || []).filter((e) => e.valueFp === fp(SEC) || /sessionMap|Rk11/.test(e.where));
  console.log(`日志 entries=${log.entries.length}；与 SEC 相关条目=${hits.length}：` + JSON.stringify(hits.map((e) => ({ where: e.where, rule: e.rule, action: e.action })).slice(0, 6), null, 0));
  if (label === 'HEAD') {
    // bundle 面
    const bundleMod = require(path.join(HEAD, 'dist/src/export/export-bundle.js'));
    let bundleErr = null;
    try { bundleMod.exportBundle(runDir); } catch (e) { bundleErr = e.message; }
    if (bundleErr) console.log('bundle: ' + bundleErr);
    const bundleDir = path.join(runDir, 'bundle');
    const bLeaks = fs.existsSync(bundleDir) ? whereLeaks(bundleDir, [SEC]) : { note: 'no bundle' };
    console.log('bundle 泄漏: ' + JSON.stringify(bLeaks));
    // assertEvidenceReachable
    try {
      const v = require(path.join(HEAD, 'dist/src/verify/evidence-reachability.js'));
      const res = v.assertEvidenceReachable(path.join(runDir, 'analysis'));
      console.log('assertEvidenceReachable: ' + JSON.stringify(res).slice(0, 300));
    } catch (e) { console.log('assertEvidenceReachable THROW: ' + e.message.slice(0, 200)); }
    console.log('pages.json 关键片段: ' + readText(path.join(runDir, 'analysis', 'pages.json')).match(/.{0,80}Rk11.{0,40}/)[0]);
  }
}
