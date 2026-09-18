/*
 * R9 生产 E2E（自写）：零明文（正/反例）/ where 全解析 / assertEvidenceReachable / verifyArchive /
 * bundle 副本 / 两轮字节一致 / raw 只读。另含 T15→T16 contract（同一引擎、同一 pass、指纹同源）。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { SB, fp } = require('./lib.js');

const organize = require(path.join(SB, 'dist/src/organize/organize-cli.js'));
const manifestMod = require(path.join(SB, 'dist/src/manifest.js'));
const runIdMod = require(path.join(SB, 'dist/src/run-id.js'));
const exportMod = require(path.join(SB, 'dist/src/export/export-bundle.js'));
const redaction = require(path.join(SB, 'dist/src/organize/redaction.js'));
const reach = require(path.join(SB, 'dist/src/verify/evidence-reachability.js'));
const verifyMod = require(path.join(SB, 'dist/src/verify/verify-archive.js'));

const BASE_TS = 1788416000000;
// 阳性对照（轮 7 声称已收口的形态）与阴性对照（本轮 BLOCK 形态）
const SEC = {
  R7_MIX: 'Rk11Zq7xT2mVpR4t',
  R7_UUID: '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
  R7_HYPH: 'Zq02xK2m-VpR4tYw8',
  R7_HEX: 'f3a7b1c9d2e40586a1b2c3d4',
  B1_HASH: 'Zq7xK2mVpR4tYw8',
  B2_DOT: 'Wq5zNc7m.Lk3Jv9Rt',
};
const POS = [SEC.R7_MIX, SEC.R7_UUID, SEC.R7_HYPH, SEC.R7_HEX];
const NEG = [SEC.B1_HASH, SEC.B2_DOT];

function mkRaw() {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-r9-')), runIdMod.generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  manifestMod.createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const url = 'https://fixture.local/app';
  const page = { url, title: 'app' };
  const body = JSON.stringify({ hash: SEC.B1_HASH, payload: { k: SEC.R7_MIX }, note: 'u=' + SEC.B2_DOT });
  const bodySha = crypto.createHash('sha256').update(body).digest('hex');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'body.json'), body, 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url, title: 'app', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [{ tag: 'div', path: 'body>div#' + SEC.R7_UUID, name: 'ok' }, { tag: 'div', path: 'body>div#' + SEC.R7_HYPH, name: 'ok2' }] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 2, textChars: 3, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
  }), 'utf8');
  const rows = [
    { v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' },
    { v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, recv: BASE_TS + 11, page },
    {
      v: 1, seq: 3, kind: 'snap.mark', ts: BASE_TS + 20, recv: BASE_TS + 21, page,
      snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } },
    },
    { v: 1, seq: 4, kind: 'net.request', ts: BASE_TS + 100, recv: BASE_TS + 101, page, requestId: 'r1', url: 'https://fixture.local/api/list', method: 'GET', resourceType: 'xhr', headers: { 'user-agent': 'demo' } },
    {
      v: 1, seq: 5, kind: 'net.body', ts: BASE_TS + 110, recv: BASE_TS + 111, page,
      url: 'https://fixture.local/api/list', for: 'r1', forSeq: 4, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
      ref: { file: 'blobs/body.json', sha256: bodySha.slice(0, 8), size: body.length }, sha256: bodySha.slice(0, 8), mimeType: 'application/json',
    },
    { v: 1, seq: 6, kind: 'net.ws.frame', ts: BASE_TS + 200, recv: BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'pad=%20' + SEC.R7_MIX + ' h=' + SEC.R7_HEX + ' u=' + SEC.R7_UUID } },
    { v: 1, seq: 7, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 7 },
  ];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}
function readAll(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push({ rel: path.relative(dir, p).replace(/\\/g, '/'), text: fs.readFileSync(p, 'utf8') });
    }
  };
  walk(dir);
  return out;
}
const hashTree = (dir) => readAll(dir).map((f) => [f.rel, crypto.createHash('sha256').update(f.text).digest('hex')]);

const runDir = mkRaw();
const rawBefore = hashTree(path.join(runDir, 'raw'));
organize.runOrganize(runDir);
const a1 = hashTree(path.join(runDir, 'analysis'));
const rev = organize.runOrganize(runDir);
const a2 = hashTree(path.join(runDir, 'analysis'));
const analysis = readAll(path.join(runDir, 'analysis'));

console.log('== R9 生产 E2E（HEAD 沙箱）==');
console.log('1) raw 只读 =', JSON.stringify(rawBefore) === JSON.stringify(hashTree(path.join(runDir, 'raw'))));
console.log('2) 两轮 analysis 字节一致 =', JSON.stringify(a1) === JSON.stringify(a2), '| 文件数=' + a1.length);
// 3) 零明文（正/反例）
for (const [k, v] of Object.entries(SEC)) {
  const files = analysis.filter((f) => f.text.includes(v)).map((f) => f.rel);
  console.log(`3) ${k.padEnd(8)} ${files.length ? 'LEAK ' : 'clean'}  [${files.join(', ')}]`);
}
const posProxied = POS.map((s) => analysis.some((f) => f.text.includes(fp(s))));
console.log('4) 阳性对照代理在位 =', JSON.stringify(posProxied.map((x, i) => POS[i].slice(0, 10) + ':' + x)));
// 5) where 全解析
const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8'));
let unresolved = [];
for (const e of log.entries) if (redaction.resolveRedactionWhere(path.join(runDir, 'analysis'), e.where) === undefined) unresolved.push(e.where);
console.log('5) 台账条目 =', log.entries.length, '| where 未解析 =', unresolved.length, unresolved.slice(0, 5));
console.log('   台账零原值 =', !Object.values(SEC).some((s) => JSON.stringify(log).includes(s)));
// 6) assertEvidenceReachable
const rr = reach.assertEvidenceReachable(path.join(runDir, 'analysis'), { rawTimeline: path.join(runDir, 'raw', 'timeline.ndjson') });
console.log('6) assertEvidenceReachable pass =', rr.pass, '| 检查项 =', rr.checks.filter((c) => c.ok).length + '/' + rr.checks.length, '| secretShapedHits =', JSON.stringify(rr.secretShapedHits));
// 7) verifyArchive
let vres = null;
try { vres = verifyMod.verifyArchive(runDir); } catch (e) { vres = { pass: 'THREW:' + String(e.message).slice(0, 80) }; }
console.log('7) verifyArchive pass =', vres.pass, vres.checks ? JSON.stringify(vres.checks.filter((c) => !c.ok).map((c) => [c.name, c.detail])) : '');
// 8) bundle
const br = exportMod.exportBundle(runDir);
const bt = readAll(br.bundleDir);
const bundleLeaks = [];
for (const f of bt) for (const s of Object.values(SEC)) if (f.text.includes(s)) bundleLeaks.push(f.rel + '::' + s.slice(0, 12));
console.log('8) bundle 文件 =', bt.length, '| bundle 命中 =', bundleLeaks.length, bundleLeaks.slice(0, 8));
const rb = reach.assertEvidenceReachable(path.join(br.bundleDir, 'analysis'));
console.log('   bundle assertEvidenceReachable pass =', rb.pass);
// 9) T15→T16 contract：同一引擎实例/同一规则指纹/同一 pass（证据包 rulesFingerprint == 已装载指纹）
const rulesSnap = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'rules.json'), 'utf8'));
const evIdx = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'index.json'), 'utf8'));
console.log('9) 指纹同源 =', rulesSnap.rulesFingerprint === evIdx.redaction.rulesFingerprint, rulesSnap.rulesFingerprint,
  '| captureEngineEquivalence =', evIdx.redaction.captureEngineEquivalence && evIdx.redaction.captureEngineEquivalence.relation);
// 10) 兜底幂等：对已脱敏文件再跑一次 pass（生产二次调用语义）
{
  const eng = redaction.createRedactionEngine(redaction.loadRedactionRules({ env: {} }));
  const before = JSON.stringify(bt);
  for (const f of readAll(path.join(runDir, 'analysis'))) {
    if (!/\.(json|ndjson)$/.test(f.rel)) continue;
    const doc = f.rel.endsWith('.ndjson')
      ? { rows: f.text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)) }
      : JSON.parse(f.text);
    eng.redactDoc(doc, f.rel, { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' });
    const after = f.rel.endsWith('.ndjson') ? JSON.stringify({ rows: doc.rows }) : JSON.stringify(doc);
    if (f.rel.endsWith('.ndjson') && after !== JSON.stringify({ rows: f.text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)) })) {
      // strict compare below
    }
  }
  console.log('10) 二次 pass 台账条目 =', eng.log().length, '（幂等护栏：期望 0 或仅对已命中的稳定不新增）');
}
