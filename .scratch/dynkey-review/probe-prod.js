/**
 * 生产入口对抗夹具（reviewer 自写）：多形态 dynamic-key 用例 → runOrganize → 扫 analysis。
 * 用法：node probe-prod.js <buildRoot>
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const L = require('./probe-lib.js');

const BUILD = process.argv[2];
const dist = path.join(BUILD, 'dist');
const { runOrganize } = require(path.join(dist, 'src/organize/organize-cli.js'));
const { createManifest } = require(path.join(dist, 'src/manifest.js'));
const { generateRunId } = require(path.join(dist, 'src/run-id.js'));
const R = require(path.join(dist, 'src/organize/redaction.js'));

const BASE_TS = 1789000000000;
const S = L.SEC;
let __n = 0;
const uniq = () => 'Rk' + String(__n++).padStart(2, '0') + 'Zq7xT2mVp';
const fp = L.fp;
const J = JSON.stringify;

// 每个用例：{ id, secret, body? , ws? , header? }
const CASES = (() => {
  let n = 0;
  const U = () => 'Rk' + String(n++).padStart(2, '0') + 'Zq7xT2mVp';   // 每例独立不透明秘密
  const out = [];
  const push = (id, obj) => { const sec = U(); out.push({ id, secret: sec, ...obj(sec) }); };
  push('A_control_body_direct',      (s) => ({ body: J({ sessionMap: { [s]: { sid: 1 } } }) }));
  push('B_body_root_key',            (s) => ({ body: J({ [s]: { sid: 1 } }) }));
  push('C_body_nested_container',    (s) => ({ body: J({ sessionMap: { data: { [s]: { sid: 1 } } } }) }));
  push('C2_body_nested_user',        (s) => ({ body: J({ sessionMap: { 'user-1001': { [s]: { sid: 1 } } } }) }));
  push('H_body_jsonp_prefix',        (s) => ({ body: 'callback(' + J({ sessionMap: { [s]: { sid: 1 } } }) + ')' }));
  push('D_ws_socketio_prefix',       (s) => ({ ws: '42' + J({ sessionMap: { [s]: { sid: 1 } } }) }));
  push('D2_ws_prose_prefix',         (s) => ({ ws: 'note ' + J({ sessionMap: { [s]: { sid: 1 } } }) }));
  push('D3_ws_trailing',             (s) => ({ ws: J({ sessionMap: { [s]: { sid: 1 } } }) + '!!' }));
  push('E_ws_truncated',             (s) => ({ ws: '42' + J({ pad: 'x'.repeat(150), sessionMap: { [s]: { sid: 1 } } }) }));
  push('F_ws_singlequote_dynkey',    (s) => ({ ws: "{'sessionMap':{'" + s + "':{'sid':1}}}" }));
  push('G_ws_percent_dynkey',        (s) => ({ ws: encodeURIComponent(J({ sessionMap: { [s]: { sid: 1 } } })) }));
  push('I_ws_unquoted_dynkey',       (s) => ({ ws: '{sessionMap:{"' + s + '":{}}}' }));
  push('J_control_header_barekey',   (s) => ({ header: { key: s } }));
  push('K_control_ws_pair_value',    (s) => ({ ws: '{"token":"' + s + '"}' }));
  push('L_ws_unicode_dynkey',        ()  => ({ ws: J({ sessionMap: { '会话密钥甲乙丙': { sid: 9 } } }), secret: '会话密钥甲乙丙' }));
  push('M_ws_longkey_dynkey',        ()  => ({ ws: J({ sessionMap: { ['L'.repeat(160)]: { sid: 9 } } }), secret: 'L'.repeat(160) }));
  return out;
})();

const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-rev-prod-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
createManifest(runDir, { mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://probe.local/', tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });
const page = { url: 'https://probe.local/app', title: 't' };

fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), J({
  format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: page.url, title: 'p', viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: [] }, landmarks: [], dialogOpen: false, frames: [],
  meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
}));

const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://probe.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, recv: BASE_TS + 11, page },
  { v: 1, seq: 3, kind: 'snap.mark', ts: BASE_TS + 20, recv: BASE_TS + 21, page, snapshotId: 'snap-00001', why: 'nav', important: 0, shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } }, struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } } },
];
let seq = 4;
const bodies = [];
for (const c of CASES) {
  if (c.body != null) {
    const file = 'blobs/body-' + c.id + '.json';
    fs.writeFileSync(path.join(rawDir, file), c.body, 'utf8');
    const sha = crypto.createHash('sha256').update(c.body).digest('hex');
    const rid = 'r' + seq;
    rows.push({ v: 1, seq, kind: 'net.request', ts: BASE_TS + seq * 10, recv: BASE_TS + seq * 10 + 1, page, requestId: rid, url: 'https://probe.local/api/' + c.id, method: 'GET', resourceType: 'xhr', headers: {} });
    rows.push({ v: 1, seq: seq + 1, kind: 'net.body', ts: BASE_TS + seq * 10 + 2, recv: BASE_TS + seq * 10 + 3, page, url: 'https://probe.local/api/' + c.id, for: rid, forSeq: seq, dir: 'response', requestId: rid, resourceType: 'xhr', truncated: false, encoding: 'utf8', size: { decoded: c.body.length, declared: null }, ref: { file, sha256: sha.slice(0, 8), size: c.body.length }, sha256: sha.slice(0, 8), mimeType: 'application/json' });
    bodies.push({ case: c, seq: seq + 1 });
    seq += 2;
  } else if (c.ws != null) {
    rows.push({ v: 1, seq, kind: 'net.ws.frame', ts: BASE_TS + seq * 10, recv: BASE_TS + seq * 10 + 1, page, wsUrl: 'wss://probe.local/ws', direction: 'received', opcode: 1, size: c.ws.length, payload: { text: c.ws } });
    seq += 1;
  } else if (c.header != null) {
    rows.push({ v: 1, seq, kind: 'net.request', ts: BASE_TS + seq * 10, recv: BASE_TS + seq * 10 + 1, page, requestId: 'rh', url: 'https://probe.local/api/hdr', method: 'GET', resourceType: 'xhr', headers: c.header });
    seq += 1;
  }
}
rows.push({ v: 1, seq: seq + 1, kind: 'meta.seal', ts: BASE_TS + 90000, recv: BASE_TS + 90001, page: { url: '', title: '' }, reason: 'float-stop', count: seq });

fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => J(r)).join('\n') + '\n', 'utf8');

runOrganize(runDir);
const analysisDir = path.join(runDir, 'analysis');
const files = L.allText(analysisDir);

console.log('build =', BUILD);
console.log('runDir =', runDir);
console.log('\n%-28s %-10s %s', 'case', 'verdict', 'where-leaked');
for (const c of CASES) {
  const hits = files.filter((f) => f.t.includes(c.secret)).map((f) => f.p);
  const proxy = fp(c.secret);
  const proxyHits = files.filter((f) => f.t.includes(proxy)).map((f) => f.p);
  console.log((hits.length ? 'LEAK  ' : 'ok    ') + '| ' + c.id.padEnd(26) + '| leakedIn=' + JSON.stringify(hits) + ' proxyIn=' + JSON.stringify(proxyHits));
}

// 日志零原值 + where 可解析
const log = JSON.parse(fs.readFileSync(path.join(analysisDir, 'redaction', 'log.json'), 'utf8'));
let unresolved = [];
for (const e of log.entries) {
  if (R.resolveRedactionWhere(analysisDir, e.where) === undefined) unresolved.push(e.where);
}
const logText = J(log);
console.log('\nlog entries =', log.entries.length, ' whereUnresolved =', unresolved.length, unresolved.slice(0, 5));
for (const c of CASES) if (logText.includes(c.secret)) console.log('LOG LEAK:', c.id);
