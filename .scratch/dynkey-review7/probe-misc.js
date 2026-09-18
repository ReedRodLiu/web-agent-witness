/**
 * rev7 R3/R4/R5/R6/R7/R9 — structural boundary, over-redaction, collisions,
 * representation/provenance, recursion boundaries, idempotence/determinism/raw-read-only.
 * Usage: REV7_SB=<sandbox> node probe-misc.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');

const out = [];
const P = (s) => { out.push(s); console.log(s); };
const RED = path.join(L.DIST, 'src/organize/redaction.js');
const RED_ORIG = fs.readFileSync(RED);
const RED_HASH = crypto.createHash('sha256').update(RED_ORIG).digest('hex');
const patch = (a, b) => { if (!RED_ORIG.toString().includes(a)) throw new Error('anchor miss: ' + a); fs.writeFileSync(RED, RED_ORIG.toString().split(a).join(b)); };
const unload = () => { for (const k of Object.keys(require.cache)) if (k.includes('dynkey-review7')) delete require.cache[k]; };
const restore = () => { fs.writeFileSync(RED, RED_ORIG); const h = crypto.createHash('sha256').update(fs.readFileSync(RED)).digest('hex'); if (h !== RED_HASH) throw new Error('restore failed'); };

// ============================================================ R3 structural boundary
P('## R3 structural / user-data boundary');
{
  const eng = L.engine();
  const STRUCT_DOC = {
    v: 1, kind: 'pages', rows: [],
    pages: [{ id: 'pg-001', category: 'home', homeCandidate: true, homeBy: ['max-returns'], repSnapSeq: 3, repUrl: 'https://a/b', path: '/b', title: 'T', urlPattern: { host: 'a', path: '/b', queryKeys: ['a', 'b'] }, occurrences: 2, returns: 1, overlayOn: [], inSources: [], outTargets: [], evidence: [1, 2] }],
    summary: { identities: 1, byCategory: { home: 1 }, home: 'pg-001', homeCandidates: [], homeCriteria: {}, forwardEdges: [], returnEdges: [], dialogOverlays: [] },
  };
  const before = JSON.stringify(STRUCT_DOC);
  const keysBefore = [];
  (function collect(o, p) { if (o && typeof o === 'object') { if (!Array.isArray(o)) keysBefore.push(p + ':' + Object.keys(o).join(',')); for (const [k, v] of Object.entries(o)) collect(v, p + '/' + k); } })(STRUCT_DOC, '');
  eng.redactDoc(STRUCT_DOC, 'pages.json');
  const keysAfter = [];
  (function collect(o, p) { if (o && typeof o === 'object') { if (!Array.isArray(o)) keysAfter.push(p + ':' + Object.keys(o).join(',')); for (const [k, v] of Object.entries(o)) collect(v, p + '/' + k); } })(STRUCT_DOC, '');
  P('- schema structure keys preserved: ' + (JSON.stringify(keysBefore) === JSON.stringify(keysAfter) ? 'PASS' : 'FAIL\n   before=' + JSON.stringify(keysBefore) + '\n   after=' + JSON.stringify(keysAfter)));
  P('- home/repUrl/evidence untouched (safe keys, no rewrite needed): ' + (JSON.stringify(STRUCT_DOC).includes('"pg-001"') && JSON.stringify(STRUCT_DOC).includes('"max-returns"') ? 'PASS' : 'FAIL'));
  P('- doc byte length change: ' + before.length + ' -> ' + JSON.stringify(STRUCT_DOC).length);

  // safe dynamic keys must survive in user-data scope
  const eng2 = L.engine();
  const safe = { regionsMap: { beijing: { pop: 1 }, shanghai: { pop: 2 } }, sessionMap: { user1001: { sid: 1 } } };
  eng2.redactDoc(safe, 'evidence/x.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  P('- safe dynamic keys in user-data scope: ' + (safe.regionsMap.beijing && safe.regionsMap.shanghai ? 'PASS (beijing/shanghai kept)' : 'FAIL') + ' | sessionMap keys kept=' + JSON.stringify(Object.keys(safe.sessionMap)));

  // static prose must not be rewritten
  const eng3 = L.engine();
  const prose = { sourceNote: '说明：本档案按 export-time 规则脱敏；截图不做自动模糊。', knownBlindSpots: ['画面文字无法自动判定'] };
  const proseBefore = JSON.stringify(prose);
  eng3.redactDoc(prose, 'index.json');
  P('- static prose untouched: ' + (proseBefore === JSON.stringify(prose) ? 'PASS' : 'FAIL'));
}

// ============================================================ R4 over-redaction quantification
P('\n## R4 over-redaction (scrub surface)');
{
  const eng = L.engine();
  // representative raw netBody payload (typical business API response) as an opaque text blob
  const biz = JSON.stringify({
    code: 0, message: 'ok', total: 42, page: 1, pageSize: 20,
    items: [
      { id: 'item_1_title_link', sku: 'SKU-2026-000123', name: '示例商品', price: 19.9, qty: 3, status: 'on', traceId: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', createdAt: '2026-09-01T10:00:00Z', updatedAt: '2026-09-02T11:00:00Z' },
    ],
  });
  const doc = { x: biz };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const afterX = doc.x;
  const rules = {};
  for (const e of eng.log()) rules[e.rule] = (rules[e.rule] || 0) + 1;
  P('- log rules: ' + JSON.stringify(rules));
  P('- sample after: ' + afterX.slice(0, 400));
  // count changed ratio
  const a = biz, b = afterX;
  P('- byte ratio: ' + a.length + ' -> ' + b.length + ' (' + (100 * b.length / a.length).toFixed(1) + '%)');

  // per-leaf over-redaction ratio in a path-like field set
  const eng2 = L.engine();
  const paths = ['body>div#app', 'body>div#root', 'body>main>section#content', 'body>ul#item_1_title_link', 'body>div#52d0599c', 'body>div#550e8400-e29b-41d4-a716-446655440000'];
  const doc2 = paths.map((p) => ({ path: p, normPath: p }));
  eng2.redactDoc(doc2, 'coverage.json');
  const rewritten = doc2.filter((d, i) => d.path !== paths[i]).length;
  P('- representative element paths rewritten: ' + rewritten + '/' + paths.length + ' -> ' + JSON.stringify(doc2.map((d) => d.path)));

  // business text in non-scrub fields (struct channel) must be untouched
  const eng3 = L.engine();
  const d3 = { items: [{ sku: 'SKU-2026-000123', traceId: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', orderNo: 'SO20260901000123' }] };
  const b3 = JSON.stringify(d3);
  eng3.redactDoc(d3, 'evidence/structs/snap-00001.json', { userDataKeys: true });
  P('- struct-copy business text untouched: ' + (b3 === JSON.stringify(d3) ? 'PASS' : 'CHANGED: ' + JSON.stringify(d3)));
}

// ============================================================ R5 collision safety
P('\n## R5 collision safety (fail closed)');
{
  const C1 = 'K00000061514', C2 = 'K00000064653';
  // (1) object path via declarative entry
  {
    const eng = L.engine();
    const doc = { [C1]: { a: 1 }, [C2]: { b: 2 } };
    const before = JSON.stringify(doc);
    let threw = false, msg = '';
    try { eng.redactUserDataKeys(doc, { file: 'f.json', pointer: '/x', medium: 'netBody' }); } catch (e) { threw = true; msg = e.message; }
    P('- object path two colliding keys: threw=' + threw + ' | object byte-identical after throw=' + (before === JSON.stringify(doc)) + ' | msg contains originals=' + (msg.includes(C1) || msg.includes(C2)));
    P('  log entries after throw: ' + eng.log().length);
  }
  // (2) header-name path (production)
  {
    const BASE_TS = 1788416000000;
    const page = { url: 'https://fixture.local/app', title: 'app' };
    const rows = [];
    let seq = 0; const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
    push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
    push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
    push({ kind: 'net.request', ts: BASE_TS + 20, page, requestId: 'r1', url: 'https://fixture.local/api', method: 'GET', resourceType: 'xhr', headers: { [C1]: 'vA', [C2]: 'vB' } });
    push({ kind: 'meta.seal', ts: BASE_TS + 900, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
    const runDir = L.makeRun('coll', { rows, blobs: { 'blobs/shot/snap-00001-v.png': 'png' } });
    let threw = false, msg = '';
    try { L.organize(runDir); } catch (e) { threw = true; msg = e.message; }
    P('- header path two colliding header names: organize threw=' + threw + ' | msg contains originals=' + (msg.includes(C1) || msg.includes(C2)));
    const a = path.join(runDir, 'analysis');
    P('  analysis files written: ' + (fs.existsSync(a) ? L.allText(a).length : 0));
  }
  // (3) planted sibling proxy name (collision with pre-existing proxy key)
  {
    const S = 'Zq41xK2mVpR4t';
    const proxy = L.fp(S);
    const eng = L.engine();
    const doc = { [S]: 1, [proxy]: 2 };
    const before = JSON.stringify(doc);
    let threw = false;
    try { eng.redactUserDataKeys(doc, { file: 'f.json', pointer: '/x', medium: 'netBody' }); } catch { threw = true; }
    P('- planted sibling proxy key: threw=' + threw + ' | byte-identical=' + (before === JSON.stringify(doc)));
  }
}

// ============================================================ R6 representation / provenance
P('\n## R6 representation & provenance');
{
  // build a run with a mix of hits and inspect the ledger
  const BASE_TS = 1788416000000;
  const page = { url: 'https://fixture.local/app', title: 'app' };
  const S = 'RqB1xK2mVpR4t';
  const P1 = '13911112222';
  const rows = [];
  let seq = 0; const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
  push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
  push({ kind: 'net.ws.frame', ts: BASE_TS + 30, page, wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 40, payload: { text: JSON.stringify({ sessionMap: { [S]: { sid: 1 } }, phone: P1 }) } });
  push({ kind: 'net.request', ts: BASE_TS + 40, page, requestId: 'r1', url: 'https://fixture.local/api?k=' + S + '&p=' + P1, method: 'GET', resourceType: 'xhr', headers: { authorization: 'Bearer abcdefghijklmnopqrstuvwxyz' } });
  push({ kind: 'action.input', ts: BASE_TS + 50, page, key: 'k', target: { tag: 'input', name: 'password', path: 'body>input#p', role: 'textbox' }, fields: [{ name: 'password', type: 'password', value: 'hunter2' }], value: 'hunter2' });
  push({ kind: 'meta.seal', ts: BASE_TS + 900, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
  const runDir = L.makeRun('prov', { rows, blobs: { 'blobs/shot/snap-00001-v.png': 'png' } });
  L.organize(runDir);
  const a = path.join(runDir, 'analysis');
  const log = JSON.parse(fs.readFileSync(path.join(a, 'redaction/log.json'), 'utf8'));
  const entries = log.entries || [];
  P('- log entries: ' + entries.length + ' | rules: ' + JSON.stringify([...new Set(entries.map((e) => e.rule))]));
  const logTxt = fs.readFileSync(path.join(a, 'redaction/log.json'), 'utf8');
  const originals = [S, P1, 'hunter2', 'abcdefghijklmnopqrstuvwxyz'];
  P('- log contains any original: ' + originals.filter((o) => logTxt.includes(o)).join(',') || '-');
  const fpRe = /^sha256:[0-9a-f]{8}$/;
  P('- all valueFp well-formed: ' + entries.every((e) => fpRe.test(e.valueFp)));
  P('- all action in {drop,placeholder,hash,mask}: ' + entries.every((e) => ['drop', 'placeholder', 'hash', 'mask'].includes(e.action)));
  // resolve every where pointer
  const rd = L.loadModules().redaction;
  let resolved = 0, unresolved = [];
  for (const e of entries) {
    const v = rd.resolveRedactionWhere(a, e.where);
    if (v === undefined) unresolved.push(e.where);
    else resolved++;
  }
  P('- where pointers: resolved ' + resolved + '/' + entries.length + (unresolved.length ? ' | unresolved: ' + unresolved.join(' ; ') : ''));
  P('- where shape sample: ' + JSON.stringify(entries.slice(0, 6).map((e) => e.where)));
  // proxy in place, no double-hash
  const allTxt = L.allText(a).map(([, t]) => t).join('\n');
  P('- proxy present: ' + allTxt.includes(L.fp(S)) + ' | no double hash of proxy: ' + !allTxt.includes(L.fp(L.fp(S))));
}

// ============================================================ R7 recursion boundaries (user §5, 10 items)
P('\n## R7 recursion boundaries');
{
  const BASE_TS = 1788416000000;
  const S = 'RqC1xK2mVpR4t';
  const page = { url: 'https://fixture.local/app', title: 'app' };
  const mk = (wsTexts, extra) => {
    const rows = []; let seq = 0; const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
    push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
    push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
    wsTexts.forEach((t, i) => push({ kind: 'net.ws.frame', ts: BASE_TS + 30 + i, page, wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: t.length, payload: { text: t } }));
    for (const r of (extra || [])) push(r);
    push({ kind: 'meta.seal', ts: BASE_TS + 900, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
    const runDir = L.makeRun('rec', { rows, blobs: { 'blobs/shot/snap-00001-v.png': 'png' } });
    let err = null; try { L.organize(runDir); } catch (e) { err = e.message; }
    const a = path.join(runDir, 'analysis');
    return { runDir, err, leak: fs.existsSync(a) ? L.scan(a, [S]).map((h) => h.file) : ['NO ANALYSIS'] };
  };
  const results = [];
  // ① first-level map key inside a JSON string
  results.push(['① first-level map key in JSON string', mk(['{"sessionMap":{"' + S + '":{}}}'])]);
  // ② three-level object nesting
  results.push(['② three-level nested object key', mk(['{"a":{"b":{"sessionMap":{"' + S + '":{}}}}}'])]);
  // ③ declarative entry (digest.sample)
  {
    const body = JSON.stringify({ sessionMap: { [S]: {} } });
    const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
    const blobs = { 'blobs/shot/snap-00001-v.png': 'png', 'blobs/b.json': body };
    const rows = []; let seq = 0; const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
    push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
    push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
    push({ kind: 'net.body', ts: BASE_TS + 20, page, url: 'https://f/b', for: 'r1', forSeq: 4, dir: 'response', requestId: 'r1', resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, ref: { file: 'blobs/b.json', sha256: sha(body).slice(0, 8), size: body.length }, sha256: sha(body).slice(0, 8), mimeType: 'application/json' });
    push({ kind: 'meta.seal', ts: BASE_TS + 900, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
    const runDir = L.makeRun('rec3', { rows, blobs });
    L.organize(runDir);
    const a = path.join(runDir, 'analysis');
    results.push(['③ declarative entry (digest.sample)', { runDir, err: null, leak: L.scan(a, [S]).map((h) => h.file) }]);
    // ⑤ digest.keys[] + ⑥ digest.sample
    const bd = L.readNdjson(path.join(a, 'evidence/body-digests.ndjson'));
    P('- ⑤ digest.keys[] = ' + JSON.stringify(bd[0].digest.keys));
    P('- ⑥ digest.sample = ' + JSON.stringify(bd[0].digest.sample));
    P('- no double hash: ' + !JSON.stringify(bd).includes(L.fp(L.fp(S))));
  }
  // ④ multi-layer serialization 1..8
  for (let n = 1; n <= 8; n++) {
    let t = JSON.stringify({ sessionMap: { [S]: {} } });
    for (let i = 0; i < n; i++) t = JSON.stringify(t);
    const r = mk([t]);
    results.push(['④ serialization depth ' + (n + 1), r]);
  }
  // ⑨ two secrets co-existing must not merge
  {
    const S2 = 'RqD1xK2mVpR4t';
    const r = mk([JSON.stringify({ sessionMap: { [S]: { a: 1 }, [S2]: { b: 2 } } })]);
    const a = path.join(r.runDir, 'analysis');
    const txt = fs.existsSync(a) ? L.allText(a).map(([, t]) => t).join('\n') : '';
    results.push(['⑨ two secrets distinct proxies', { runDir: r.runDir, err: r.err, leak: [...L.scan(a, [S, S2]).map((h) => h.file), L.fp(S) !== L.fp(S2) ? 'distinct-fp' : 'MERGED'] }]);
  }
  // ⑩ same key twice stable
  {
    const r = mk([JSON.stringify({ sessionMap: { [S]: {} }, other: { sessionMap: { [S]: {} } } })]);
    const a = path.join(r.runDir, 'analysis');
    const txt = fs.existsSync(a) ? L.allText(a).map(([, t]) => t).join('\n') : '';
    const occ = txt.split(L.fp(S)).length - 1;
    results.push(['⑩ same key twice -> same proxy (occurrences=' + occ + ')', { runDir: r.runDir, err: r.err, leak: r.leak }]);
  }
  for (const [label, r] of results) P('- ' + label + ': ' + (r.leak.length ? '**LEAK ' + r.leak.join(',') + '**' : 'clean') + (r.err ? ' (err ' + r.err + ')' : ''));
}

// ============================================================ R9 idempotence / determinism / raw read-only
P('\n## R9 idempotence / determinism / raw read-only');
{
  const BASE_TS = 1788416000000;
  const S = 'RqE1xK2mVpR4t';
  const page = { url: 'https://fixture.local/app', title: 'app' };
  const rows = []; let seq = 0; const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };
  push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
  push({ kind: 'net.ws.frame', ts: BASE_TS + 20, page, wsUrl: 'wss://f/ws', direction: 'received', opcode: 1, size: 40, payload: { text: JSON.stringify({ sessionMap: { [S]: {} } }) } });
  push({ kind: 'snap.mark', ts: BASE_TS + 30, page, snapshotId: 'snap-00001', why: 'nav', important: 0, shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } } });
  push({ kind: 'meta.seal', ts: BASE_TS + 900, page: { url: '', title: '' }, reason: 'float-stop', count: seq });
  const runDir = L.makeRun('det', { rows, blobs: { 'blobs/shot/snap-00001-v.png': 'png' } });
  const rawH = L.treeHashes(path.join(runDir, 'raw'));
  L.organize(runDir);
  const h1 = L.treeHashes(path.join(runDir, 'analysis'));
  L.organize(runDir);
  const h2 = L.treeHashes(path.join(runDir, 'analysis'));
  const rawH2 = L.treeHashes(path.join(runDir, 'raw'));
  const diff12 = [...h1.keys()].filter((k) => h1.get(k) !== h2.get(k));
  const rawDiff = [...rawH.keys()].filter((k) => rawH.get(k) !== rawH2.get(k));
  P('- determinism (two organize passes over the same raw): differing files = ' + (diff12.length ? diff12.join(',') : 'none') + ' (' + h1.size + ' files)');
  P('- raw read-only: differing raw files = ' + (rawDiff.length ? rawDiff.join(',') : 'none') + ' (' + rawH.size + ' files)');

  // in-memory second pass (idempotence of proxy form, including ledger growth)
  const eng = L.engine();
  const doc = { x: JSON.stringify({ sessionMap: { [S]: {} } }) };
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const n1 = eng.log().length; const t1 = JSON.stringify(doc);
  eng.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const n2 = eng.log().length; const t2 = JSON.stringify(doc);
  P('- second in-memory pass: text stable=' + (t1 === t2) + ' | ledger ' + n1 + ' -> ' + n2);
  P('- proxy of proxy: ' + (t2.includes(L.fp(L.fp(S))) ? '**DOUBLE HASH**' : 'none'));
}
restore();
P('\n(redaction.js sandbox restore verified)');
fs.writeFileSync(path.join(__dirname, 'misc.out.txt'), out.join('\n'), 'utf8');
