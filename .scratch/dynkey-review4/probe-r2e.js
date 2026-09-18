/**
 * probe-r2e.js — 名字位「派生视图 / 元素名位」生产可达性实证。
 * 覆盖：action.target.name / action.input 具名控件 / coverage.discovery[].name /
 * correlation.actionName / endpoints.triggeredBy[].actionName / gaps.unmatchedInteractions[].target.name /
 * pages.urlPattern.queryKeys（对照：endpoints.paramKeys 已修）。
 * 用法：node probe-r2e.js
 */
const { HEAD, OLD, fp, mkRun, organize, whereLeaks, readJson, readText } = require('./lib');
const path = require('path');
const fs = require('fs');

const T = 1788416000000;
const SEC = 'Rk11Zq7xT2mVp';       // 不透明秘密（作元素 name 属性）
const SEC2 = 'Zk9wNb3mQx7V';       // 不透明秘密（作 URL 参数名）
const PHONE = '13911112222';
const U1 = 'https://fixture.local/list?' + SEC2 + '=1';

const STRUCT = JSON.stringify({
  format: 'struct-v0.1', v: 1, capturedAt: T, url: U1, title: 'T', viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: [
    { tag: 'input', path: 'body > input#' + SEC, name: SEC, value: 'v', kids: [] },
    { tag: 'a', path: 'body > a.x', name: SEC, kids: [] },
  ] },
  landmarks: [], dialogOpen: false, frames: [],
  meta: { visited: 2, nodes: 3, textChars: 2, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
});

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: T, recv: T, page: { url: U1, title: '' }, runId: 'x', targetUrl: U1, startedAt: T, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: T + 5, recv: T + 6, page: { url: U1, title: '' } },
  { v: 1, seq: 3, kind: 'snap.mark', ts: T + 20, recv: T + 21, page: { url: U1, title: '' }, snapshotId: 'snap-00001', why: 'nav', important: 1,
    shot: { ref: { file: 'blobs/shot/s.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/s.json', sha256: 'b'.repeat(8), size: 10 } } },
  // 元素 name 属性 = 秘密（输入控件：具名控件 + pair 形态）
  { v: 1, seq: 4, kind: 'action.input', ts: T + 30, recv: T + 31, page: { url: U1, title: '' },
    target: { tag: 'input', name: SEC, path: 'body > input', value: 'v' }, value: 'v' },
  // 元素 name 属性 = 秘密（点击：无 value 兄弟）
  { v: 1, seq: 5, kind: 'action.click', ts: T + 40, recv: T + 41, page: { url: U1, title: '' },
    target: { tag: 'a', name: SEC, path: 'body > a.x' }, ctxText: 'x' },
  // URL 参数名 = 秘密（页面 URL）
  { v: 1, seq: 6, kind: 'net.request', ts: T + 100, recv: T + 101, page: { url: U1, title: '' }, requestId: 'r1', url: U1, method: 'GET', resourceType: 'xhr', headers: {} },
  { v: 1, seq: 7, kind: 'meta.seal', ts: T + 90000, recv: T + 90001, page: { url: '', title: '' }, reason: 'float-stop', count: 7 },
];

function build(root) {
  return mkRun(root, { rows, blobs: { 'blobs/shot/s.png': 'png', 'blobs/struct/s.json': STRUCT } });
}

for (const [label, root] of [['HEAD', HEAD], ['OLD', OLD]]) {
  const runDir = build(root);
  organize(root, runDir);
  console.log(`\n===== ${label} =====`);
  console.log('泄漏落点: ' + JSON.stringify(whereLeaks(path.join(runDir, 'analysis'), [SEC, SEC2, PHONE])));
  const g = (f) => readJson(path.join(runDir, 'analysis', f));
  const cov = g('coverage.json');
  if (cov) {
    console.log('coverage.reportView.links: ' + JSON.stringify((cov.reportView.links || {}).visited || []).slice(0, 200));
    console.log('coverage.discovery[].name: ' + JSON.stringify(cov.discovery.map((d) => d.name)));
    console.log('coverage.gaps.unmatchedInteractions: ' + JSON.stringify(cov.gaps.unmatchedInteractions).slice(0, 300));
  }
  const cor = g('correlation.json');
  if (cor) console.log('correlation.forward[].actionName: ' + JSON.stringify(cor.forward.map((f) => f.actionName)));
  const eps = g('endpoints.json');
  if (eps) console.log('endpoints.triggeredBy[].actionName: ' + JSON.stringify(eps.endpoints.map((e) => (e.triggeredBy || []).map((t) => t.actionName))));
  const pages = g('pages.json');
  console.log('pages[].urlPattern.queryKeys: ' + JSON.stringify(pages.pages.map((p) => p.urlPattern.queryKeys)));
  const snaps = g('snapshots.json');
  console.log('snapshots groups repUrl: ' + JSON.stringify(snaps.groups.map((s) => s.repUrl)));
  const fl = g('flows.json');
  if (fl) console.log('flows steps: ' + JSON.stringify(fl.flows.map((f) => f.steps.map((s) => ({ enterVia: s.enterVia })))).slice(0, 200));
  const ev = readText(path.join(runDir, 'analysis', 'evidence', 'actions.ndjson'));
  console.log('evidence/actions.ndjson: ' + ev.trim().slice(0, 400));
  const log = readJson(path.join(runDir, 'analysis', 'redaction', 'log.json'));
  console.log('日志条目=' + log.entries.length + ' ' + JSON.stringify(log.entries.map((e) => e.where).slice(0, 12)));
}
