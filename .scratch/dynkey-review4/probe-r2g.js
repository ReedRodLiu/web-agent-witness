/**
 * probe-r2g.js — 现实形态增强取证（把「名字位残漏」钉在真实可达的形态上）。
 *  - target.name（表单控件 name 属性）：`data[sessionMap][<S>]` 与裸不透明串两态 × 有无 value 兄弟
 *  - struct 节点 name / path（含 id 形态）
 *  - queryKeys 派生视图（jQuery 序列化 map 键）
 *  - multipart 名位语法变体（name 无引号 / filename* / Content-ID 单尖括号）
 * 用法：node probe-r2g.js
 */
const { HEAD, OLD, fp, mkRun, organize, whereLeaks, readJson, readText, allFiles } = require('./lib');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const T = 1788416000000;
const S = 'Rk11Zq7xT2mVp';
const WRAPPED = 'data[sessionMap][' + S + ']';
const U = 'https://fixture.local/console';
const page = { url: U, title: '' };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function structWith(nodes) {
  return JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: T, url: U, title: 'T', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: nodes },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: nodes.length, nodes: nodes.length + 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  });
}

function build(root, variant) {
  const nodes = variant === 'bare'
    ? [{ tag: 'a', path: 'body > a.x', name: S, kids: [] }]
    : variant === 'id'
      ? [{ tag: 'div', path: 'body > div#' + S, name: 'panel', kids: [] }]
      : [{ tag: 'a', path: 'body > a.x', name: WRAPPED, kids: [] }];
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page, runId: 'x', targetUrl: U, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page },
    { v: 1, seq: 3, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: { url: U, title: 'T' }, snapshotId: 'snap-00001', why: 'nav', important: 1,
      shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } } },
    // 无 value 兄弟的点击（现实：<a name="…">）
    { v: 1, seq: 4, kind: 'action.click', ts: T + 40, recv: T + 41, page,
      target: { tag: 'a', name: variant === 'bare' ? S : variant === 'id' ? 'panel' : WRAPPED, path: nodes[0].path } },
    { v: 1, seq: 5, kind: 'net.request', ts: T + 100, recv: T + 101, page, requestId: 'r1',
      url: variant === 'id' ? U : 'https://fixture.local/list?' + encodeURIComponent(WRAPPED) + '=1', method: 'GET', resourceType: 'xhr', headers: {} },
    { v: 1, seq: 6, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: { url: '', title: '' }, reason: 'float-stop', count: 6 },
  ];
  return mkRun(root, { rows, blobs: { 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': structWith(nodes) } });
}

for (const variant of ['wrapped', 'bare', 'id']) {
  for (const [label, root] of [['HEAD', HEAD], ['OLD', OLD]]) {
    const runDir = build(root, variant);
    organize(root, runDir);
    const files = allFiles(path.join(runDir, 'analysis')).filter((f) => f.text != null);
    const hits = files.filter((f) => f.text.includes(S));
    const pages = readJson(path.join(runDir, 'analysis', 'pages.json'));
    console.log(`\n### variant=${variant} ${label}`);
    console.log('  泄漏文件: ' + JSON.stringify(hits.map((h) => h.rel)));
    for (const h of hits.slice(0, 3)) {
      const i = h.text.indexOf(S);
      console.log(`    [${h.rel}] …${h.text.slice(Math.max(0, i - 80), i + S.length + 30).replace(/\n/g, '⏎')}…`);
    }
    console.log('  pages.urlPattern=' + JSON.stringify(pages.pages.map((p) => p.urlPattern)));
    const log = readJson(path.join(runDir, 'analysis', 'redaction', 'log.json'));
    console.log('  日志条目=' + log.entries.length + ' 代理在位=' + files.some((f) => f.text.includes(fp(S))));
  }
}

// --------- multipart 名位语法变体（body-digests 采样面）----------
console.log('\n### multipart 名位语法变体（body-digests.sampleText）');
const bodies = {
  'quoted name=（第三轮已修）': 'Content-Disposition: form-data; name="' + WRAPPED + '"',
  'unquoted name=（RFC 7578 token 形态）': 'Content-Disposition: form-data; name=' + WRAPPED,
  'filename*=UTF-8\'\'（RFC 5987）': "Content-Disposition: form-data; name=\"file\"; filename*=UTF-8''" + S,
  'filename=（引号，第三轮称已覆盖）': 'Content-Disposition: form-data; name="file"; filename="' + S + '.txt"',
  'Content-ID 单尖括号（RFC 2045）': 'Content-ID: <' + S + '>',
  'Content-ID 双尖括号（第三轮已修）': 'Content-ID: <<' + S + '>>',
  'HTML 无引号属性名（第三轮已修）': '<div ' + WRAPPED + '=v>x</div>',
  'HTML 引号属性名': '<div ' + WRAPPED + '="v">x</div>',
  'multipart boundary（值位）': 'Content-Type: multipart/form-data; boundary=' + S,
};
{
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page, runId: 'x', targetUrl: U, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page },
  ];
  let seq = 3;
  const blobs = {};
  for (const [label, text] of Object.entries(bodies)) {
    rows.push({ v: 1, seq: seq, kind: 'net.request', ts: T + seq * 10, recv: T + seq * 10 + 1, page, requestId: 'r' + seq, url: U + '/up', method: 'POST', resourceType: 'xhr', headers: {} });
    rows.push({ v: 1, seq: seq + 1, kind: 'net.body', ts: T + seq * 10 + 2, recv: T + seq * 10 + 3, page, url: U + '/up', for: 'r' + seq, forSeq: seq, dir: 'request', requestId: 'r' + seq, resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: text.length, declared: null }, ref: { file: 'blobs/b' + seq + '.txt', sha256: sha(text).slice(0, 8), size: text.length }, sha256: sha(text).slice(0, 8), mimeType: 'multipart/form-data; boundary=x' });
    blobs['blobs/b' + seq + '.txt'] = text;
    seq += 2;
  }
  rows.push({ v: 1, seq, kind: 'meta.seal', ts: T + 900000, recv: T + 900001, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
  const runDir = mkRun(HEAD, { rows, blobs });
  organize(HEAD, runDir);
  const d = readText(path.join(runDir, 'analysis', 'evidence', 'body-digests.ndjson'));
  const lines = d.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  const bySeq = new Map(lines.map((r) => [r.seq, r]));
  let i = 0;
  for (const label of Object.keys(bodies)) {
    const s = 3 + i * 2 + 1;
    const row = bySeq.get(s);
    const txt = row ? JSON.stringify(row.digest.sampleText) : '(缺行)';
    const bad = txt.includes(S) || txt.includes(WRAPPED);
    console.log(`  ${bad ? 'LEAK ' : 'clean'} ${label}\n        ${txt}`);
    i++;
  }
}
