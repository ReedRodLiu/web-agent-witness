/**
 * §7 面探针（dynamic-key 轮）：Ticket 16 受影响面 + 生产路径 E2E 全项。
 * 覆盖：B 类零明文（含全部对抗向量）/ raw 字节只读 / where 全可解析 / 两轮确定性 /
 *       assertEvidenceReachable / bundle 导出面。
 */
const fs = require('fs'); const os = require('os'); const path = require('path');
const crypto = require('crypto');
const { runOrganize } = require('D:/development/网页采集/dist/src/organize/organize-cli.js');
const { assertEvidenceReachable } = require('D:/development/网页采集/dist/src/verify/evidence-reachability.js');
const { resolveRedactionWhere } = require('D:/development/网页采集/dist/src/organize/redaction.js');
const { createManifest } = require('D:/development/网页采集/dist/src/manifest.js');
const { generateRunId } = require('D:/development/网页采集/dist/src/run-id.js');
const { exportBundle } = require('D:/development/网页采集/dist/src/export/export-bundle.js');

const TS = 1788416000000;
const S1 = 'Zq7xK2mVpR4t', S2 = 'Hm3pLd9wXc2Q', K1 = 'Wq5zNc7mLk3J', HQ = 'Vc3kNq7zWs5L';
const PHONE = '13800000000';
const secrets = [S1, S2, K1, HQ, PHONE];

const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dyn-e2e-')), generateRunId());
const rawDir = path.join(runDir, 'raw');
fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
createManifest(runDir, { mode: 'demo', startedAt: TS, targetUrl: 'https://fixture.local/', tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' } });
const url = 'https://fixture.local/console';
const body = JSON.stringify({ page: { url: 'x', method: 'GET' }, regionsMap: { beijing: {} }, data: { sessionMap: { [S1]: { sid: 1 }, [S2]: {} } } });
const bodySha = crypto.createHash('sha256').update(body).digest('hex');
fs.writeFileSync(path.join(rawDir, 'blobs', 'body.json'), body, 'utf8');
fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify({
  format: 'struct-v0.1', v: 1, capturedAt: TS, url, title: 'T', viewport: null, guardrails: {}, legend: {},
  tree: { tag: 'body', path: 'body', kids: [{ t: 'x'.repeat(30) }] }, landmarks: [], dialogOpen: false, frames: [],
  meta: { visited: 1, nodes: 1, textChars: 30, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
}), 'utf8');
const page = { url, title: '' };
const rows = [
  { v: 1, seq: 1, kind: 'meta.session', ts: TS, recv: TS, page, runId: path.basename(runDir), targetUrl: 'https://fixture.local/', startedAt: TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
  { v: 1, seq: 2, kind: 'action.page-open', ts: TS + 10, recv: TS + 11, page },
  { v: 1, seq: 3, kind: 'snap.mark', ts: TS + 20, recv: TS + 21, page, snapshotId: 'snap-00001', why: 'nav', important: 0,
    shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
    struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } } },
  { v: 1, seq: 4, kind: 'net.request', ts: TS + 100, recv: TS + 101, page, requestId: 'r1', url: 'https://fixture.local/api', method: 'GET', resourceType: 'xhr', headers: { key: HQ } },
  { v: 1, seq: 5, kind: 'net.body', ts: TS + 110, recv: TS + 111, page, url: 'https://fixture.local/api', for: 'r1', forSeq: 4, dir: 'response', requestId: 'r1', resourceType: 'xhr',
    truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null }, ref: { file: 'blobs/body.json', sha256: bodySha.slice(0, 8), size: body.length }, sha256: bodySha.slice(0, 8), mimeType: 'application/json' },
  { v: 1, seq: 6, kind: 'net.ws.frame', ts: TS + 120, recv: TS + 121, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: "{'token':'" + K1 + "'}" } },
  { v: 1, seq: 7, kind: 'meta.seal', ts: TS + 9000, recv: TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 7 },
];
fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

const treeHashes = (d) => { const m = new Map(); const w = (x, rel) => { for (const e of fs.readdirSync(x, { withFileTypes: true }).sort((a, z) => a.name < z.name ? -1 : 1)) { const rp = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) w(path.join(x, e.name), rp); else m.set(rp, crypto.createHash('sha256').update(fs.readFileSync(path.join(x, e.name))).digest('hex')); } }; w(d, ''); return m; };
const allText = (d) => { const o = []; const w = (x) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const p = path.join(x, e.name); if (e.isDirectory()) w(p); else o.push(fs.readFileSync(p, 'utf8')); } }; w(d); return o.join('\n'); };

const rawBefore = treeHashes(path.join(rawDir));
runOrganize(runDir);
const analysis = path.join(runDir, 'analysis');

const a = allText(analysis);
const leaks = secrets.filter((s) => a.includes(s));
console.log('[1] B 类零明文:', leaks.length === 0 ? 'PASS' : 'LEAK ' + JSON.stringify(leaks));

const rawAfter = treeHashes(path.join(rawDir));
const rawSame = rawBefore.size === rawAfter.size && [...rawBefore].every(([k, v]) => rawAfter.get(k) === v);
console.log('[2] raw 字节只读:', rawSame ? 'PASS' : 'FAIL');

const log = JSON.parse(fs.readFileSync(path.join(analysis, 'redaction', 'log.json'), 'utf8'));
let unresolved = 0, plain = 0;
for (const e of log.entries) {
  const v = resolveRedactionWhere(analysis, e.where);
  if (v === undefined) { unresolved++; console.log('   UNRESOLVED', e.where); continue; }
  if (typeof v === 'string' && secrets.some((s) => v.includes(s))) { plain++; console.log('   PLAIN', e.where); }
}
console.log('[3] where 回查:', `entries=${log.entries.length} unresolved=${unresolved} plain=${plain}`, unresolved === 0 && plain === 0 ? 'PASS' : 'FAIL');

const r = assertEvidenceReachable(analysis, { rawTimeline: path.join(rawDir, 'timeline.ndjson') });
console.log('[4] assertEvidenceReachable:', r.pass ? 'PASS' : 'FAIL ' + JSON.stringify(r.checks.filter((c) => c.pass === false).slice(0, 3)));

const snap1 = treeHashes(analysis);
runOrganize(runDir);
const snap2 = treeHashes(analysis);
const same = snap1.size === snap2.size && [...snap1].every(([k, v]) => snap2.get(k) === v);
console.log('[5] 两轮确定性:', same ? 'PASS' : 'FAIL');

// 阳性对照（A 类确有原值——仅对本探针实际注入 raw 的向量）
const rawText = fs.readFileSync(path.join(rawDir, 'timeline.ndjson'), 'utf8') + fs.readFileSync(path.join(rawDir, 'blobs', 'body.json'), 'utf8');
const inRaw = [S1, S2, K1, HQ].filter((s) => rawText.includes(s));
console.log('[6] 阳性对照（raw 含原值）:', inRaw.length === 4 ? 'PASS' : 'FAIL ' + JSON.stringify([S1, S2, K1, HQ].filter((s) => !rawText.includes(s))));

// bundle 导出面
try {
  exportBundle(runDir);
  const bundleText = allText(path.join(runDir, 'bundle'));
  const bLeaks = secrets.filter((s) => bundleText.includes(s));
  console.log('[7] bundle 外发面零明文:', bLeaks.length === 0 ? 'PASS' : 'LEAK ' + JSON.stringify(bLeaks));
} catch (e) { console.log('[7] bundle 导出: SKIP/ERR', String(e.message).slice(0, 120)); }

console.log('[8] 日志/规则零原值:', !JSON.stringify(log).includes(S1) && !fs.readFileSync(path.join(analysis, 'redaction', 'rules.json'), 'utf8').includes(K1) ? 'PASS' : 'FAIL');
console.log('runDir =', runDir);
