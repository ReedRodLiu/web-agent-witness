/**
 * rev7 R1 — six-round 27-class BLOCK vector reproduction (old 39c9332 vs HEAD 20f4e66),
 * through the PRODUCTION entry runOrganize + exportBundle. Independent implementation.
 *
 * Usage: REV7_SB=<sandbox> node probe-r1.js <tag>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');

const TAG = process.argv[2] || 'HEAD';

// ---- secret factory: opaque (>=12, letters+digits, no underscore/space/CJK) ----
const sec = (i) => 'Zq' + String(i).padStart(2, '0') + 'xK2mVpR4t';

const V = {}; // id -> [secrets]
const S = (id, ...vals) => { V[id] = vals; return vals; };

// ============ round 1 (4 classes) ============
const S_R1A = sec(1);   // nested container chain (netBody blob JSON)
const S_R1B = sec(2);   // root-level opaque property name (netBody blob JSON)
const S_R1C = sec(3);   // truncated WS frame copy (within 200 chars)
const S_R1D = sec(4);   // socket.io prefixed frame
const S_R1E1 = sec(5);  // single-quote pseudo JSON key
const S_R1E2 = sec(6);  // unquoted key
const S_R1E3 = sec(7);  // canonical percent-encoded JSON key
S('r1a', S_R1A); S('r1b', S_R1B); S('r1c', S_R1C); S('r1d', S_R1D);
S('r1e1', S_R1E1); S('r1e2', S_R1E2); S('r1e3', S_R1E3);

// ============ round 2 (4 classes: name positions) ============
const S_R2A = sec(8);   // URL query param name (bracket nested form)
const S_R2B = sec(9);   // HTTP header name
const S_R2C = sec(10);  // submit.fields[].name
const S_R2D = sec(11);  // form-urlencoded param name in body text
const S_R2E = sec(12);  // multipart name="..."
const S_R2F = sec(13);  // HTML bare attribute name
S('r2a', S_R2A); S('r2b', S_R2B); S('r2c', S_R2C); S('r2d', S_R2D); S('r2e', S_R2E); S('r2f', S_R2F);

// ============ round 3 (5 classes) ============
const S_R3A = sec(14);  // header-name provenance (must not enter log where)
const S_R3B1 = sec(15); // query separator ';'
const S_R3B2 = sec(16); // '|'
const S_R3B3 = sec(17); // '~'
const S_R3B4 = sec(18); // %20
const S_R3C1 = sec(19); // CJK prefix segment key
const S_R3C2 = sec(20); // space prefix segment
const S_R3C3 = sec(21); // `x-` prefix
const S_R3D1 = sec(22); // dataset ['...']
const S_R3D2 = sec(23); // computed prop {['...']:1}
const S_R3D3 = sec(24); // GraphQL $var
const S_R3D4 = sec(25); // Content-ID <<...>>
const S_R3D5 = sec(26); // numeric-start unquoted key
const C_R3E1 = 'K00000061514'; // header-name collision pair (real fp8 collision)
const C_R3E2 = 'K00000064653';
S('r3a', S_R3A);
S('r3b', S_R3B1, S_R3B2, S_R3B3, S_R3B4);
S('r3c', S_R3C1, S_R3C2, S_R3C3);
S('r3d', S_R3D1, S_R3D2, S_R3D3, S_R3D4, S_R3D5);
S('r3e', C_R3E1, C_R3E2);

// ============ round 4 (4 classes) ============
const S_R4A = sec(27);  // name position without value sibling (struct button)
const S_R4A2 = sec(28); // landmarks[].name
const S_R4B = sec(29);  // pages[].urlPattern.queryKeys[] real string[] form
const S_R4C = sec(30);  // URL fragment
const S_R4D1 = sec(31); // multipart no-quote name=
const S_R4D2 = sec(32); // filename*=
const S_R4D3 = sec(33); // YAML key
const S_R4D4 = sec(34); // XML element name
const S_R4D5 = sec(35); // JSONPath $.a.<seg>
const S_R4D6 = sec(36); // JS ${...}
const S_R4D7 = sec(37); // protobuf field decl
S('r4a', S_R4A, S_R4A2); S('r4b', S_R4B); S('r4c', S_R4C);
S('r4d', S_R4D1, S_R4D2, S_R4D3, S_R4D4, S_R4D5, S_R4D6, S_R4D7);

// ============ round 5 (6 classes) ============
const S_R5A = sec(38);  // coverage.discovery[].name (control name)
const S_R5A2 = sec(39); // action triggeredBy / actionName
const S_R5B = sec(40);  // queryKeys true form (second secret)
const S_R5C = sec(41);  // nested URL inner param name
const S_R5D = sec(42);  // single-char prefix segment (object path name position)
const S_R5E1 = sec(43); // XML with attributes
const S_R5E2 = sec(44); // PI <?name
const S_R5E3 = sec(45); // CSS @media (name)
const S_R5E4 = sec(46); // JS Reflect.set(o,'name',..)
const S_R5E5 = sec(47); // bare form item `a=1&<name>`
// R5F long key (>120 chars) — inline text path quantifier boundary
const S_R5F = 'Lq' + 'w2KmVpR4t'.repeat(13); // 2+104=106... extend below
const S_R5F_LONG = S_R5F + 'Nn3Px9Yt'; // 114? compute: 2+104=106 +8 = 114. need >120
const S_R5FL = S_R5F_LONG + 'Qm7Zb1Vc'; // 122
S('r5a', S_R5A, S_R5A2); S('r5b', S_R5B); S('r5c', S_R5C); S('r5d', S_R5D);
S('r5e', S_R5E1, S_R5E2, S_R5E3, S_R5E4, S_R5E5);
S('r5f', S_R5FL);

// ============ round 6 (4 classes) ============
const S_R6A = sec(48);  // inline CJK-prefix segment `data.配.<S>`
const S_R6B1 = sec(49); // JSON Pointer multi-segment `#/defs/<S>`
const S_R6B2 = sec(50); // `#/<S>/x`
const S_R6C = sec(51);  // element id via CSS path (struct tree path)
const S_R6C2 = sec(52); // element id in action target.path
const S_R6D1 = sec(53); // INI section name [<S>]
const S_R6D2 = sec(54); // quoted key "<S>" = 1
S('r6a', S_R6A); S('r6b', S_R6B1, S_R6B2); S('r6c', S_R6C, S_R6C2); S('r6d', S_R6D1, S_R6D2);

const ALL = [];
for (const [k, arr] of Object.entries(V)) for (const s of arr) ALL.push({ id: k, secret: s });

// ------------------------------------------------------------------ fixture build
const BASE_TS = 1788416000000;
const PAGE_URL = 'https://fixture.local/app';
const page = { url: PAGE_URL, title: 'app' };

function build() {
  // ---- body blobs ----
  const blobR1a = JSON.stringify({ sessionMap: { 'user-1001': { [S_R1A]: { sid: 1 } } } });
  const blobR1b = JSON.stringify({ [S_R1B]: { sid: 1 } });
  const blobR2d = 'a=1&data%5BsessionMap%5D%5B' + S_R2D + '%5D=2&b=3';
  const blobR2e = '--BOUND\r\nContent-Disposition: form-data; name="data[sessionMap][' + S_R2E + ']"\r\n\r\nv\r\n--BOUND--\r\n';
  const blobR2f = '<div ' + S_R2F + '="v"><span>x</span></div>';
  const blobR4d1 = '--BOUND\r\nContent-Disposition: form-data; name=' + S_R4D1 + '\r\n\r\nv\r\n--BOUND--\r\n';
  const blobR4d2 = '--BOUND\r\nContent-Disposition: form-data; filename*=UTF-8\'\'' + S_R4D2 + '\r\n\r\nv\r\n--BOUND--\r\n';
  const blobR4d3 = 'loglevel: info\n' + S_R4D3 + ': 1\n';
  const blobR4d4 = '<' + S_R4D4 + ' attr="1"><child/></' + S_R4D4 + '>';
  const blobR4d5 = '{"path":"$.data.' + S_R4D5 + '"}';
  const blobR4d6 = 'const tpl = `x=${' + S_R4D6 + '}}`;';
  const blobR4d7 = 'message M {\n  string ' + S_R4D7 + ' = 1;\n}';
  const blobR5c = 'redirect=' + encodeURIComponent('https://in.local/cb?' + S_R5C + '=1');
  const blobR5e1 = '<' + S_R5E1 + ' id="a">x</' + S_R5E1 + '>';
  const blobR5e2 = '<?' + S_R5E2 + ' version="1.0"?>';
  const blobR5e3 = '@media (' + S_R5E3 + ') { a { color: red } }';
  const blobR5e4 = "Reflect.set(o, '" + S_R5E4 + "', 1);";
  const blobR5e5 = 'a=1&' + S_R5E5;

  const blobs = {
    'blobs/body-r1a.json': blobR1a,
    'blobs/body-r1b.json': blobR1b,
    'blobs/body-r2d.txt': blobR2d,
    'blobs/body-r2e.txt': blobR2e,
    'blobs/body-r2f.html': blobR2f,
    'blobs/body-r4d1.txt': blobR4d1,
    'blobs/body-r4d2.txt': blobR4d2,
    'blobs/body-r4d3.yaml': blobR4d3,
    'blobs/body-r4d4.xml': blobR4d4,
    'blobs/body-r4d5.json': blobR4d5,
    'blobs/body-r4d6.js': blobR4d6,
    'blobs/body-r4d7.proto': blobR4d7,
    'blobs/body-r5c.txt': blobR5c,
    'blobs/body-r5e1.xml': blobR5e1,
    'blobs/body-r5e2.xml': blobR5e2,
    'blobs/body-r5e3.css': blobR5e3,
    'blobs/body-r5e4.js': blobR5e4,
    'blobs/body-r5e5.txt': blobR5e5,
    'blobs/shot/snap-00001-v.png': 'png',
  };
  const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

  // ---- struct blob: element id = secret -> struct.path -> coverage.discovery path/normPath ----
  const structDoc = {
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: PAGE_URL, title: 'app',
    viewport: null, guardrails: {}, legend: {},
    tree: {
      tag: 'body', path: 'body', kids: [
        { tag: 'button', path: 'body>button#' + S_R6C, name: S_R4A },
        { tag: 'a', path: 'body>a#x', name: 'go', href: 'https://fixture.local/app?data[sessionMap][' + S_R2A + ']=1' },
        { tag: 'div', path: 'body>div#z', role: 'button', name: S_R5A },
      ],
    },
    landmarks: [{ role: 'navigation', name: S_R4A2 }],
    dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 4, textChars: 10, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  };
  blobs['blobs/struct/snap-00001.json'] = JSON.stringify(structDoc);

  const rows = [];
  let seq = 0;
  const push = (r) => { seq++; rows.push(Object.assign({ v: 1, seq, recv: BASE_TS + seq * 10 }, r)); };

  push({ kind: 'meta.session', ts: BASE_TS, page, runId: 'x', targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  push({ kind: 'action.page-open', ts: BASE_TS + 5, page });
  push({
    kind: 'snap.mark', ts: BASE_TS + 10, page, snapshotId: 'snap-00001', why: 'nav', important: 0,
    shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
    struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: sha(JSON.stringify(structDoc)).slice(0, 8), size: 100 } },
  });

  // net.request #1: URL query param name (R2A) + separators + nested URL + fragment + header names
  push({
    kind: 'net.request', ts: BASE_TS + 20, page, requestId: 'r1',
    url: 'https://fixture.local/api?data%5BsessionMap%5D%5B' + S_R2A + '%5D=1&a=1;' + S_R3B1 + '=2&b=1|' + S_R3B2 + '=2&c=1~' + S_R3B3 + '=2&d=1%20' + S_R3B4 + '=2',
    method: 'GET', resourceType: 'xhr',
    headers: { [S_R2B]: 'v', [S_R3A]: 'v', 'user-agent': 'demo' },
  });
  // NOTE: header-name collision pair (r3e) is deliberately NOT in this fixture — it is fail-closed and
  // would abort the whole organize run. Provenance checked separately in probe-collision.js.
  if (!process.env.REV7_INCLUDE_COLLISION) { /* skip */ }
  else push({ kind: 'net.request', ts: BASE_TS + 30, page, requestId: 'r2', url: 'https://fixture.local/api/coll', method: 'GET', resourceType: 'xhr', headers: { [C_R3E1]: 'vA', [C_R3E2]: 'vB' } });
  // URL fragment vector
  push({ kind: 'net.request', ts: BASE_TS + 40, page, requestId: 'r3', url: 'https://fixture.local/app#' + S_R4C, method: 'GET', resourceType: 'document' });
  // queryKeys true form
  push({ kind: 'net.request', ts: BASE_TS + 50, page, requestId: 'r4', url: 'https://fixture.local/q?' + S_R4B + '=1&' + S_R5B + '=2', method: 'GET', resourceType: 'xhr' });
  // nested URL
  push({ kind: 'net.request', ts: BASE_TS + 60, page, requestId: 'r5', url: 'https://fixture.local/redir?u=' + encodeURIComponent('https://in.local/cb?' + S_R5C + '=1'), method: 'GET', resourceType: 'xhr' });
  // single-char prefix segment in URL name position
  push({ kind: 'net.request', ts: BASE_TS + 70, page, requestId: 'r6', url: 'https://fixture.local/s?' + encodeURIComponent('配.' + S_R5D) + '=1', method: 'GET', resourceType: 'xhr' });

  // net.body rows
  const bodyRows = [
    ['blobs/body-r1a.json', 'r1a', 'json'],
    ['blobs/body-r1b.json', 'r1b', 'json'],
    ['blobs/body-r2d.txt', 'r2d', 'text'],
    ['blobs/body-r2e.txt', 'r2e', 'text'],
    ['blobs/body-r2f.html', 'r2f', 'text'],
    ['blobs/body-r4d1.txt', 'r4d1', 'text'],
    ['blobs/body-r4d2.txt', 'r4d2', 'text'],
    ['blobs/body-r4d3.yaml', 'r4d3', 'text'],
    ['blobs/body-r4d4.xml', 'r4d4', 'text'],
    ['blobs/body-r4d5.json', 'r4d5', 'json'],
    ['blobs/body-r4d6.js', 'r4d6', 'text'],
    ['blobs/body-r4d7.proto', 'r4d7', 'text'],
    ['blobs/body-r5c.txt', 'r5c', 'text'],
    ['blobs/body-r5e1.xml', 'r5e1', 'text'],
    ['blobs/body-r5e2.xml', 'r5e2', 'text'],
    ['blobs/body-r5e3.css', 'r5e3', 'text'],
    ['blobs/body-r5e4.js', 'r5e4', 'text'],
    ['blobs/body-r5e5.txt', 'r5e5', 'text'],
  ];
  bodyRows.forEach(([rel, rid, kind], i) => {
    push({
      kind: 'net.body', ts: BASE_TS + 100 + i, page, url: 'https://fixture.local/b/' + rid, for: 'r' + i, forSeq: 4, dir: 'response',
      requestId: 'r' + i, resourceType: 'xhr', truncated: false, encoding: 'utf8',
      size: { decoded: blobs[rel].length, declared: null },
      ref: { file: rel, sha256: sha(blobs[rel]).slice(0, 8), size: blobs[rel].length },
      sha256: sha(blobs[rel]).slice(0, 8), mimeType: kind === 'json' ? 'application/json' : 'text/plain',
    });
  });

  // WS frames (netBody medial channel)
  const wsTexts = [
    ['r1c', '{"sessionMap":{"' + S_R1C + '":{"sid":1}},"pad":"' + 'P'.repeat(240) + '"}'],
    ['r1d', '42["event",{"' + S_R1D + '":1}]'],
    ['r1e1', "{'sessionMap':{'" + S_R1E1 + "':{}}}"],
    ['r1e2', '{sessionMap:{"' + S_R1E2 + '":{}}}'],
    ['r1e3', encodeURIComponent('{"sessionMap":{"' + S_R1E3 + '":{}}}')],
    ['r3c1', '{"配置[' + S_R3C1 + ']":1}'],
    ['r3c2', '{"user map[' + S_R3C2 + ']":1}'],
    ['r3c3', '{"x-' + S_R3C3 + '":1}'],
    ['r3d1', "el.dataset['" + S_R3D1 + "']"],
    ['r3d2', "{['" + S_R3D2 + "']:1}"],
    ['r3d3', 'query Q($' + S_R3D3 + ': ID) { x }'],
    ['r3d4', 'Content-ID: <<' + S_R3D4 + '>>'],
    ['r3d5', '{9' + S_R3D5 + ':{}}'],
    ['r5f', '{"' + S_R5FL + '":1}'],
    ['r6a', 'expr data.配.' + S_R6A],
    ['r6b1', '{"$ref":"#/defs/' + S_R6B1 + '"}'],
    ['r6b2', '{"$ref":"#/' + S_R6B2 + '/x"}'],
    ['r6d1', '[' + S_R6D1 + ']\nuser = sa\n'],
    ['r6d2', '"' + S_R6D2 + '" = 1'],
  ];
  wsTexts.forEach(([rid, text], i) => {
    push({
      kind: 'net.ws.frame', ts: BASE_TS + 300 + i, page, wsUrl: 'wss://fixture.local/ws',
      direction: 'received', opcode: 1, size: text.length, payload: { text },
    });
  });

  // action rows: name position + submit fields + action label for correlation/endpoints
  push({
    kind: 'action.input', ts: BASE_TS + 500, page, key: 'k1',
    target: { tag: 'input', name: S_R2C, path: 'body>input#a', role: 'textbox', href: null },
    fields: [{ name: S_R2C, type: 'text', value: 'v' }, { name: 'user', type: 'text', value: 'v' }],
    value: 'v', valueLen: 1,
  });
  push({
    kind: 'action.click', ts: BASE_TS + 510, page, key: 'k2',
    target: { tag: 'button', name: S_R5A, path: 'body>button#' + S_R6C2, role: 'button', href: 'https://fixture.local/go' },
    clickCount: 1,
  });
  push({
    kind: 'action.submit', ts: BASE_TS + 520, page, key: 'k3',
    target: { tag: 'form', name: S_R5A2, path: 'body>form#f', role: 'form', href: null },
    fields: [{ name: 'q', type: 'text', value: 'v' }],
  });
  push({ kind: 'meta.seal', ts: BASE_TS + 9000, page: { url: '', title: '' }, reason: 'float-stop', count: seq });

  return { rows, blobs };
}

// ------------------------------------------------------------------ run
const built = build();
const runDir = L.makeRun('r1-' + TAG, built);
const runId = path.basename(runDir);
let organizeErr = null;
try { L.organize(runDir); } catch (e) { organizeErr = String(e && e.message); }
let bundleErr = null;
try { L.bundle(runDir); } catch (e) { bundleErr = String(e && e.message); }

const analysisDir = path.join(runDir, 'analysis');
const bundleDir = path.join(runDir, 'bundle');
const exists = fs.existsSync(analysisDir);

const hitsA = exists ? L.scan(analysisDir, ALL.map((x) => x.secret)) : [];
const hitsB = fs.existsSync(bundleDir) ? L.scan(bundleDir, ALL.map((x) => x.secret)) : [];

// log.json provenance check (originals must not appear as log where/valueFp)
let logTxt = '';
try { logTxt = fs.readFileSync(path.join(analysisDir, 'redaction/log.json'), 'utf8'); } catch {}
let checklistTxt = '';
try { checklistTxt = fs.readFileSync(path.join(analysisDir, 'redaction/review-checklist.md'), 'utf8'); } catch {}
let rulesTxt = '';
try { rulesTxt = fs.readFileSync(path.join(analysisDir, 'redaction/rules.json'), 'utf8'); } catch {}

const byId = {};
for (const { id, secret } of ALL) {
  const a = hitsA.filter((h) => h.secret === secret);
  const b = hitsB.filter((h) => h.secret === secret);
  byId[id] = byId[id] || { secrets: [], leakA: [], leakB: [], inLog: false, inChecklist: false, inRules: false, proxyInA: false };
  byId[id].secrets.push(secret);
  if (a.length) byId[id].leakA.push(...a);
  if (b.length) byId[id].leakB.push(...b);
  if (logTxt.includes(secret)) byId[id].inLog = true;
  if (checklistTxt.includes(secret)) byId[id].inChecklist = true;
  if (rulesTxt.includes(secret)) byId[id].inRules = true;
  if (exists && L.allText(analysisDir).some(([, t]) => t.includes(L.fp(secret)))) byId[id].proxyInA = true;
}

const totalLeak = Object.values(byId).filter((v) => v.leakA.length > 0).length;
const lines = [];
lines.push('### REV7 R1 — sandbox=' + L.SB + ' tag=' + TAG + ' run=' + runId);
lines.push('organize thrown: ' + (organizeErr ?? 'no'));
lines.push('bundle thrown: ' + (bundleErr ?? 'no'));
lines.push('analysis exists: ' + exists + ' ; files: ' + (exists ? L.allText(analysisDir).length : 0));
lines.push('');
lines.push('| vector | secrets | LEAK(analysis) | LEAK(bundle) | inLog | inChecklist | proxy in A | files |');
lines.push('|---|---|---|---|---|---|---|---|');
for (const [id, v] of Object.entries(byId)) {
  const files = [...new Set(v.leakA.map((h) => h.file))].join(', ');
  lines.push(`| ${id} | ${v.secrets.join(' / ')} | ${v.leakA.length ? '**YES(' + v.leakA.length + ')**' : 'no'} | ${v.leakB.length ? '**YES(' + v.leakB.length + ')**' : 'no'} | ${v.inLog ? '**YES**' : '-'} | ${v.inChecklist ? '**YES**' : '-'} | ${v.proxyInA ? 'yes' : 'no'} | ${files} |`);
}
lines.push('');
lines.push('**vectors with plaintext leak into analysis: ' + totalLeak + ' / ' + Object.keys(byId).length + '**');
const outPath = path.join(__dirname, 'r1-' + TAG + '.out.txt');
fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
console.log(lines.join('\n'));
console.log('RUNDIR=' + runDir);
