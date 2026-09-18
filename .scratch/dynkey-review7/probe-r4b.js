/** rev7 R4b — proper over-redaction quantification on the scrub surface, plus R3 boundary recheck. */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');

console.log('## R4b: path-field rewrite ratio (coverage.discovery-like samples)');
{
  const samples = [
    'body', 'body>div#app', 'body>div#root', 'body>main>section#content',
    'body>ul>li#item_1_title_link', 'body>div#user_profile_avatar_2',
    'body>div#a1b2c3d4e5f60718293a4b5c6d7e8f90',          // 32-hex (kept by hex guard)
    'body>div#550e8400-e29b-41d4-a716-446655440000',       // UUID (no >=12 run)
    'body>div#Zq73xK2m-VpR4tYw8',                          // dash pair (no >=12 run)
    'body>input#searchInput', 'body>a#nav-home', 'body>button#submit_btn',
    'body>div#RqT7xK2mVpR4t',                              // 12-char mixed opaque
    'body>div#sk_live_51H8xK2mVpR4tQwZ',                   // stripe-like (lower+underscore)
    'body>div#eyJhbGciOiJIUzI1NiJ9',                       // jwt header seg
  ];
  const eng = L.engine();
  const doc = samples.map((p) => ({ path: p, normPath: p }));
  const before = doc.map((d) => d.path);
  eng.redactDoc(doc, 'coverage.json');
  let rewritten = 0;
  const detail = doc.map((d, i) => { const ch = d.path !== before[i]; if (ch) rewritten++; return [before[i], d.path]; });
  console.log(`- rewritten ${rewritten}/${samples.length} = ${(100 * rewritten / samples.length).toFixed(1)}%`);
  for (const [a, b] of detail) if (a !== b) console.log(`    ${a}\n      -> ${b}`);
  console.log('- rule counts: ' + JSON.stringify(eng.stats().byRule));
}

console.log('\n## R4b-2: netBody content copy rewrite ratio (typical API response containing a token + long ids)');
{
  const biz = JSON.stringify({
    code: 0, message: 'ok', total: 42, page: 1, pageSize: 20,
    items: [{ id: 'item_1_title_link', sku: 'SKU-2026-000123', name: '示例商品', price: 19.9, qty: 3, traceId: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', createdAt: '2026-09-01T10:00:00Z', sessionToken: 'Zq41xK2mVpR4t', orderNo: 'SO20260901000123' }],
  });
  const eng = L.engine();
  const doc = { x: biz };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('- input : ' + biz);
  console.log('- output: ' + doc.x);
  console.log('- ratio 284 vs ' + doc.x.length + ' ; rules ' + JSON.stringify(eng.stats().byRule));
}

console.log('\n## R3b: static/structural fields must not be rewritten (byte compare)');
{
  const eng = L.engine();
  const doc = {
    vocabulary: { 'meta.session': '会话元数据', 'gaps（覆盖缺口）': 'x' },
    knownBlindSpots: ['画面文字无法自动判定'],
    navigation: [{ url: 'https://a/b', title: '首页' }],
    sourceNote: '说明文本 a1b2c3d4e5f60718293a4b5c6d7e8f90',
    redaction: { sourceNoteAmendment: 'x' },
  };
  const b = JSON.stringify(doc);
  eng.redactDoc(doc, 'index.json');
  console.log('- unchanged: ' + (b === JSON.stringify(doc)) + ' | rule hits: ' + JSON.stringify(eng.stats().byRule));
}

console.log('\n## R6b: provenance for the fallback (rule/where/valueFp honesty)');
{
  const S = 'RqU1xK2mVpR4t';
  const eng = L.engine();
  const doc = { path: 'body>div#' + S };
  eng.redactDoc(doc, 'coverage.json');
  const e = eng.log()[0];
  console.log('- entry: ' + JSON.stringify(e));
  console.log('- valueFp == fp(original): ' + (e.valueFp === L.fp(S)));
  console.log('- where points at the scrubbed leaf, resolvable shape: ' + e.where);
}
