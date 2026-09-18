/**
 * probe-r2f.js — 逐向量取证：每个名字位漏点的「文件 + 片段 + 日志条目 + 旧构建对照 + bundle」。
 * 用法：node probe-r2f.js
 */
const { HEAD, OLD, fp, mkRun, organize, whereLeaks, readJson, readText, allFiles } = require('./lib');
const path = require('path');
const fs = require('fs');

const T = 1788416000000;
const SEC = 'Rk11Zq7xT2mVp';   // 元素 name 属性 / multipart 名位
const SEC2 = 'Zk9wNb3mQx7V';   // URL 参数名（页面 URL）
const SEC3 = 'Qm8tZe4vNr7K';   // multipart filename*
const U1 = 'https://fixture.local/list?' + SEC2 + '=1';

const STRUCT = JSON.stringify({
  format: 'struct-v0.1', v: 1, capturedAt: T, url: U1, title: 'T', viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: [
    { tag: 'input', path: 'body > input', name: SEC, value: 'v', kids: [] },      // 有 value 兄弟
    { tag: 'a', path: 'body > a.x', name: SEC, kids: [] },                        // 无 value 兄弟
  ] },
  landmarks: [], dialogOpen: false, frames: [],
  meta: { visited: 2, nodes: 3, textChars: 2, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
});
// multipart 请求体（binary mime → .bin blob，内容仍按 utf8 读进 sampleText）
const MIME_BODY = "Content-Disposition: form-data; name=\"file\"; filename*=UTF-8''" + SEC3 + "\r\nContent-Type: text/plain\r\n\r\nbody";
const sha = (s) => require('crypto').createHash('sha256').update(s).digest('hex');

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page: { url: U1, title: '' }, runId: 'x', targetUrl: U1, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page: { url: U1, title: '' } },
  { v: 1, seq: 3, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: { url: U1, title: '' }, snapshotId: 'snap-00001', why: 'nav', important: 1,
    shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } } },
  { v: 1, seq: 4, kind: 'action.input', ts: T + 30, recv: T + 31, page: { url: U1, title: '' }, target: { tag: 'input', name: SEC, path: 'body > input', value: 'v' }, value: 'v' },
  { v: 1, seq: 5, kind: 'action.click', ts: T + 40, recv: T + 41, page: { url: U1, title: '' }, target: { tag: 'a', name: SEC, path: 'body > a.x' }, ctxText: 'x' },
  { v: 1, seq: 6, kind: 'net.request', ts: T + 100, recv: T + 101, page: { url: U1, title: '' }, requestId: 'r1', url: U1, method: 'GET', resourceType: 'xhr', headers: {} },
  { v: 1, seq: 7, kind: 'net.body', ts: T + 110, recv: T + 111, page: { url: U1, title: '' }, url: 'https://fixture.local/upload', for: 'r1', forSeq: 6, dir: 'request', requestId: 'r1', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: MIME_BODY.length, declared: null }, ref: { file: 'blobs/body.bin', sha256: sha(MIME_BODY).slice(0, 8), size: MIME_BODY.length }, sha256: sha(MIME_BODY).slice(0, 8), mimeType: 'multipart/form-data; boundary=x' },
  { v: 1, seq: 8, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: { url: '', title: '' }, reason: 'float-stop', count: 8 },
];

function build(root) {
  return mkRun(root, { rows, blobs: { 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': STRUCT, 'blobs/body.bin': MIME_BODY } });
}

const SECRETS = [SEC, SEC2, SEC3];
for (const [label, root] of [['HEAD', HEAD], ['OLD', OLD]]) {
  const runDir = build(root);
  organize(root, runDir);
  const files = allFiles(path.join(runDir, 'analysis')).filter((f) => f.text != null);
  console.log(`\n===== ${label} (${path.basename(runDir)}) =====`);
  for (const s of SECRETS) {
    const hits = files.filter((f) => f.text.includes(s));
    console.log(`secret ${s} → ${hits.length} 文件: ` + hits.map((h) => h.rel).join(', '));
    for (const h of hits) {
      const i = h.text.indexOf(s);
      console.log(`    [${h.rel}] …${h.text.slice(Math.max(0, i - 90), i + s.length + 40).replace(/\n/g, '⏎')}…`);
    }
  }
  const log = readJson(path.join(runDir, 'analysis', 'redaction', 'log.json'));
  const ents = log.entries.filter((e) => SECRETS.some((s) => e.valueFp === fp(s)));
  console.log(`日志条目=${log.entries.length}；三个秘密相关=${ents.length}: ` + JSON.stringify(ents.map((e) => ({ where: e.where, fp: e.valueFp }))));
  // 逐名字位是否入台账
  for (const [pos, pred] of [
    ['queryKeys（pages.json）', (e) => e.where.startsWith('pages.json#') && /queryKeys/.test(e.where)],
    ['coverage.discovery.name', (e) => e.where.startsWith('coverage.json#')],
    ['correlation.actionName', (e) => e.where.startsWith('correlation.json#')],
    ['endpoints.triggeredBy.actionName', (e) => e.where.startsWith('endpoints.json#')],
    ['actions.target.name', (e) => /actions\.ndjson#.*target\/name/.test(e.where)],
    ['structs.tree.kids.name', (e) => /structs\/.*#.*kids\/\d+\/name/.test(e.where)],
    ['body-digests.sampleText', (e) => /body-digests\.ndjson#.*sampleText/.test(e.where)],
  ]) {
    console.log(`  台账(${pos}) = ${log.entries.filter(pred).length} 条`);
  }
  if (label === 'HEAD') {
    const bmod = require(path.join(HEAD, 'dist/src/export/export-bundle.js'));
    try { bmod.exportBundle(runDir); } catch (e) { console.log('bundle err ' + e.message); }
    console.log('bundle 泄漏: ' + JSON.stringify(whereLeaks(path.join(runDir, 'bundle'), SECRETS)));
    const v = require(path.join(HEAD, 'dist/src/verify/evidence-reachability.js'));
    const r = v.assertEvidenceReachable(path.join(runDir, 'analysis'));
    console.log('assertEvidenceReachable.pass=' + r.pass + ' 失败项=' + JSON.stringify(r.checks.filter((c) => !c.pass).map((c) => c.name)));
  }
}
