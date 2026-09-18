/* R12/R2-final: docs claims + static-field check + object-path long-key + bundle scope */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const { redaction } = L.loadModules();
const S = 'Zq7xK2mVpR4t';
function eng() { return redaction.createRedactionEngine(redaction.loadRedactionRules({ env: {} })); }
const P = (...a) => console.log(a.join(' '));

P('=== 1) 长键量词：对象路径 vs 文本面（schema 追记⑪㈥ 声称「对象/头名路径 128 已覆盖」）===');
for (const n of [120, 121, 128, 129, 200]) {
  const k = 'K'.repeat(n);
  // object path (direct JSON object, userDataKeys on)
  const e1 = eng(); const d1 = { m: { [k]: 1 } };
  e1.redactDoc(d1, 'evidence/structs/s.json', { userDataKeys: true, fallbackMedium: 'struct' });
  const objLeak = JSON.stringify(d1).includes(k);
  // header path
  const e2 = eng(); const d2 = { rows: [{ headers: { [k]: 'v' } }] };
  e2.redactDoc(d2, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  const hdrLeak = JSON.stringify(d2).includes(k);
  // text inline path
  const e3 = eng(); const d3 = { rows: [{ payload: { text: '42{"' + k + '":1}' } }] };
  e3.redactDoc(d3, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const txtLeak = d3.rows[0].payload.text.includes(k);
  P('   len=' + String(n).padEnd(4) + ' object=' + (objLeak ? 'LEAK' : 'clean') + '  header=' + (hdrLeak ? 'LEAK' : 'clean') + '  text-inline=' + (txtLeak ? 'LEAK' : 'clean'));
}

P('');
P('=== 2) 静态自由文本字段（用户点名的 sourceNote/vocabulary/knownBlindSpots/navigation）===');
{
  const runDir = fs.readFileSync(path.join(__dirname, 'lp-rundir.txt'), 'utf8').trim();
  const idx = L.readJson(path.join(runDir, 'analysis', 'index.json'));
  P('  index.redaction.sourceNote 是否被引擎改写:', !/^诚实标注：本档案（B 类 analysis）/.test(String(idx.redaction.sourceNote)));
  P('  vocabulary 键数:', Object.keys(idx.vocabulary || {}).length);
  const cov = L.readJson(path.join(runDir, 'analysis', 'coverage.json'));
  P('  knownBlindSpots 存在:', !!cov.knownBlindSpots, '条目数:', (cov.knownBlindSpots || []).length);
  const ei = L.readJson(path.join(runDir, 'analysis', 'evidence', 'index.json'));
  P('  evidence.index.navigation[0]:', String(ei.navigation[0]).slice(0, 90));
  P('  media[].note 字段存在:', Object.keys(ei.media).length + ' 个介质');
}

P('');
P('=== 3) rules.json / log.json 明文检查（用户点名落点）===');
{
  const runDir = fs.readFileSync(path.join(__dirname, 'lp-rundir.txt'), 'utf8').trim();
  for (const f of ['redaction/rules.json', 'redaction/log.json']) {
    const t = fs.readFileSync(path.join(runDir, 'analysis', f), 'utf8');
    const bad = L.scan(path.join(runDir, 'analysis'), [S]);
    P('  ' + f + ' 长度=' + t.length + ' 含 S=' + t.includes(S));
  }
}

P('');
P('=== 4) 派生视图一致性总表（同一 secret 的多落点）===');
{
  const e = eng();
  const doc = {
    discovery: [{ name: S, path: 'body>div#' + S, normPath: 'body>div#' + S, href: 'https://x/' + S, seenInSnaps: [3] }],
    reportView: { buttons: { clicked: [{ names: [S], pagePath: '/' + S }] } },
    gaps: { unmatchedInteractions: [{ seq: 1, target: { tag: 'a', name: S, path: 'body>a#' + S } }] },
    endpoints: [{ endpoint: 'GET x/' + S, pathPattern: '/' + S, paramKeys: [{ key: S, n: 1 }], triggeredBy: [{ action: S }] }],
    correlation: { forward: [{ actionName: S }] },
    pages: [{ title: S, path: '/' + S, repUrl: 'https://x/?p=' + S, urlPattern: { host: 'x', path: '/' + S, queryKeys: [S] } }],
    snapshots: { groups: [{ title: S, repUrl: 'https://x/' + S, path: '/' + S }] },
  };
  e.redactDoc(doc, 'coverage.json');
  const t = JSON.stringify(doc);
  const fields = [
    ['discovery[].name', doc.discovery[0].name],
    ['discovery[].path', doc.discovery[0].path],
    ['discovery[].normPath', doc.discovery[0].normPath],
    ['discovery[].href', doc.discovery[0].href],
    ['reportView buttons names[]', JSON.stringify(doc.reportView.buttons.clicked[0].names)],
    ['reportView pagePath', doc.reportView.buttons.clicked[0].pagePath],
    ['gaps target.path', doc.gaps.unmatchedInteractions[0].target.path],
    ['endpoints[].endpoint', doc.endpoints[0].endpoint],
    ['endpoints[].pathPattern', doc.endpoints[0].pathPattern],
    ['endpoints paramKeys[].key', doc.endpoints[0].paramKeys[0].key],
    ['endpoints triggeredBy[].action', doc.endpoints[0].triggeredBy[0].action],
    ['correlation actionName', doc.correlation.forward[0].actionName],
    ['pages[].title', doc.pages[0].title],
    ['pages[].path', doc.pages[0].path],
    ['pages[].repUrl', doc.pages[0].repUrl],
    ['pages urlPattern.path', doc.pages[0].urlPattern.path],
    ['pages urlPattern.queryKeys[]', JSON.stringify(doc.pages[0].urlPattern.queryKeys)],
    ['snapshots groups[].title', doc.snapshots.groups[0].title],
    ['snapshots groups[].repUrl', doc.snapshots.groups[0].repUrl],
    ['snapshots groups[].path', doc.snapshots.groups[0].path],
  ];
  for (const [n, v] of fields) {
    const s = JSON.stringify(v);
    P('  ' + (s.includes(S) ? 'LEAK ' : 'clean') + '  ' + n.padEnd(32) + ' → ' + String(s).slice(0, 80));
  }
  // as a page-classify style doc (no opts) — the real path is pages.json
  const e2 = eng(); const pdoc = { pages: [{ title: S, path: '/' + S, repUrl: 'https://x/' + S }] };
  e2.redactDoc(pdoc, 'pages.json');
  P('  [pages.json no-opts] title=' + (pdoc.pages[0].title.includes(S) ? 'LEAK' : 'clean') + ' path=' + (pdoc.pages[0].path.includes(S) ? 'LEAK' : 'clean') + ' repUrl=' + (pdoc.pages[0].repUrl.includes(S) ? 'LEAK' : 'clean'));
}
