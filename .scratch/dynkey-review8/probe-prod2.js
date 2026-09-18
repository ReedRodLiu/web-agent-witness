/*
 * R2/R1 生产入口对照（三段构建：39c9332 / 20f4e66 / HEAD 69d1813）：
 * 合成 raw 承载 (a) 轮 1–7 向量，(b) 本轮新攻击向量；runOrganize + exportBundle；
 * 扫 analysis/ 与 bundle/ 全量文本 + 台账 + capture 期门控。用法：REV8_SB=<sb> node probe-prod2.js <TAG>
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
const suppressMod = require(path.join(SB, 'dist/src/capture/suppress.js'));

const TAG = process.argv[2] || 'HEAD';
const BASE_TS = 1788416000000;

// 秘密字典：label -> value（分组标注「是否为已登记残余」）
const SEC = {
  'r7-A %XX同串保护(应 clean)': 'Rq41xK2mVpR4t',
  'r7-B UUID路径(应 clean)': '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
  'r7-B 连字符(应 clean)': 'Zq02xK2m-VpR4tYw8',
  'r7-C 裸24hex(应 clean)': 'f3a7b1c9d2e40586a1b2c3d4',
  '新A 12-19小写无下划线': 'a1b2c3d4e5f60718',
  '新A 小写+下划线长串': 'sess_9f8e7d6c5b4a3f21',
  '新B hash字段名(mixed)': 'Rq41xK2mVpR4t',
  '新B etag字段名(24hex)': 'a1b2c3d4e5f60718293a4b5c',
  '新B hashtag字段名(mixed)': 'Hm3pLd9wXc2Qv8nB',
  '新C paths/refs/route 字段名': 'Rq41xK2mVpR4t',
  '新D URL路径段(混合)': 'Rq41xK2mVpR4t',
  '新D URL路径段(UUID)': '550e8400-e29b-41d4-a716-446655440000',
  '新F 点分隔': 'Rq41xK2m.VpR4tYw8',
  '新F 冒号分隔': 'Rq41xK2m:VpR4tYw8',
  '新F 斜杠(AWS形)': 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  '新F base64(+/)': 'Rq41xK2m+VpR4tYw8/abc9Z=',
  '新F 空格分隔': 'Rq41xK2m VpR4tYw8',
  '新G machine形(item_)': 'item_9f3ka2mx7q1zb4c8d5e6',
};
const ALL = [...new Set(Object.values(SEC))];

function mkRaw() {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-r8b-')), runIdMod.generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  manifestMod.createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const url = 'https://fixture.local/app';
  const page = { url, title: 'app' };
  // body 对象（内容副本 → digest.sample / digest.keys）
  const body = JSON.stringify({
    hash: SEC['新B hash字段名(mixed)'],                  // digest 字段名守卫
    etag: SEC['新B etag字段名(24hex)'],
    hashtag: SEC['新B hashtag字段名(mixed)'],
    token: SEC['r7-A %XX同串保护(应 clean)'],            // 键名规则应命中（对照组）
    Sid: SEC['新A 12-19小写无下划线'],                    // 12-19 小写
    note: 'x=' + SEC['新F 斜杠(AWS形)'] + ' y=' + SEC['新F base64(+/)'] + ' z=' + SEC['新F 点分隔'] + ' w=' + SEC['新F 冒号分隔'] + ' v=' + SEC['新F 空格分隔'],
  });
  const bodySha = crypto.createHash('sha256').update(body).digest('hex');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'body-1.json'), body, 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url, title: 'app', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [
      { tag: 'div', path: 'body>div#' + SEC['新D URL路径段(UUID)'], name: 'ok' },
      { tag: 'div', path: 'body>div#' + SEC['r7-B 连字符(应 clean)'], name: 'ok2' },
      { tag: 'input', path: 'body>input#t', name: 'jsessionid', value: 'x'.repeat(20) },
    ] },
    landmarks: [], dialogOpen: false, frames: [],
    meta: { visited: 1, nodes: 3, textChars: 20, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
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
    {
      v: 1, seq: 4, kind: 'action.click', ts: BASE_TS + 30, recv: BASE_TS + 31, page,
      target: { tag: 'a', name: 'ok', href: 'https://fixture.local/reset/' + SEC['新D URL路径段(混合)'], path: 'body>a' },
    },
    {
      v: 1, seq: 5, kind: 'net.request', ts: BASE_TS + 100, recv: BASE_TS + 101, page,
      requestId: 'r1', url: 'https://fixture.local/api/' + SEC['新D URL路径段(混合)'] + '?q=1', method: 'GET', resourceType: 'xhr',
      headers: { 'user-agent': 'demo' },
    },
    {
      v: 1, seq: 6, kind: 'net.body', ts: BASE_TS + 110, recv: BASE_TS + 111, page,
      url: 'https://fixture.local/api/' + SEC['新D URL路径段(混合)'], for: 'r1', forSeq: 5, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
      ref: { file: 'blobs/body-1.json', sha256: bodySha.slice(0, 8), size: body.length }, sha256: bodySha.slice(0, 8), mimeType: 'application/json',
    },
    { v: 1, seq: 7, kind: 'net.ws.frame', ts: BASE_TS + 200, recv: BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'pad=%20' + SEC['r7-A %XX同串保护(应 clean)'] + ' cfg=' + SEC['新A 12-19小写无下划线'] } },
    { v: 1, seq: 8, kind: 'net.ws.frame', ts: BASE_TS + 210, recv: BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'a=' + SEC['新F 斜杠(AWS形)'] } },
    { v: 1, seq: 9, kind: 'net.ws.frame', ts: BASE_TS + 220, recv: BASE_TS + 221, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'b=' + SEC['新F base64(+/)'] } },
    { v: 1, seq: 10, kind: 'net.ws.frame', ts: BASE_TS + 230, recv: BASE_TS + 231, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'c=' + SEC['新F 点分隔'] + ' d=' + SEC['新F 冒号分隔'] } },
    { v: 1, seq: 11, kind: 'net.ws.frame', ts: BASE_TS + 240, recv: BASE_TS + 241, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'e=' + SEC['新G machine形(item_)'] + ' f=' + SEC['新A 小写+下划线长串'] } },
    { v: 1, seq: 12, kind: 'net.ws.frame', ts: BASE_TS + 250, recv: BASE_TS + 251, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'g=' + SEC['r7-B UUID路径(应 clean)'] + ' h=' + SEC['r7-C 裸24hex(应 clean)'] } },
    { v: 1, seq: 13, kind: 'download.record', ts: BASE_TS + 300, recv: BASE_TS + 301, page, downloadId: 'd1', url: 'https://fixture.local/dl/' + SEC['新D URL路径段(混合)'], suggestedFilename: 'report-' + SEC['新A 12-19小写无下划线'] + '.pdf', state: 'completed' },
    { v: 1, seq: 14, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 14 },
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

const runDir = mkRaw();
const rawBefore = readAll(path.join(runDir, 'raw')).map((f) => [f.rel, crypto.createHash('sha256').update(f.text).digest('hex')]);
organize.runOrganize(runDir);
const analysis = readAll(path.join(runDir, 'analysis'));

// capture 期门控：对每个秘密的原文本跑 capture suppressText（是否 pass-through）
let captureGate = {};
try {
  const se = suppressMod.createSuppressEngine ? suppressMod.createSuppressEngine() : null;
  if (se) for (const s of ALL) captureGate[s] = String(se.suppressText('x=' + s)) === 'x=' + s;
} catch (e) { captureGate = { error: String(e && e.message || e).slice(0, 60) }; }

const labelOf = new Map(Object.entries(SEC).map(([k, v]) => [v, k]));
const perSecret = {};
for (const s of ALL) {
  const files = analysis.filter((f) => f.text.includes(s)).map((f) => f.rel);
  perSecret[s] = files;
}
console.log('### ' + TAG + '  run=' + runDir);
console.log('CAPTURE-GATE pass-through all =', Object.values(captureGate).every((x) => x === true));
for (const s of ALL) {
  const files = perSecret[s];
  const lbl = labelOf.get(s);
  console.log((files.length ? 'LEAK ' : 'clean') + '  ' + lbl.padEnd(34) + '  files=[' + files.join(', ') + ']');
}
// 台账
const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8'));
const logText = JSON.stringify(log);
console.log('LOG entries =', log.entries.length, '| log leaks =', ALL.filter((s) => logText.includes(s)).length);
// bundle
let bundleLeak = null;
try {
  const res = exportMod.exportBundle(runDir);
  const bt = readAll(res.bundleDir);
  const hits = [];
  for (const f of bt) for (const s of ALL) if (f.text.includes(s)) hits.push(f.rel + ' :: ' + labelOf.get(s));
  bundleLeak = { files: bt.length, hits };
} catch (e) { bundleLeak = { error: String(e && e.message || e).slice(0, 80) }; }
console.log('BUNDLE files =', bundleLeak.files, '| hits =', (bundleLeak.hits || []).length);
for (const h of (bundleLeak.hits || []).slice(0, 30)) console.log('    ', h);
const rawAfter = readAll(path.join(runDir, 'raw')).map((f) => [f.rel, crypto.createHash('sha256').update(f.text).digest('hex')]);
console.log('RAW readonly =', JSON.stringify(rawBefore) === JSON.stringify(rawAfter));
