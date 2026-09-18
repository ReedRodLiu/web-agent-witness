/*
 * R2 生产入口复现：合成 raw（承载本轮关键向量）→ runOrganize → exportBundle →
 * 扫 analysis/ 与 bundle/ 全量文本的零明文 + 台账条目 + bundle 副本。
 * 判据与第七轮一致：B 类不得保留明文；代理/台账须在位（非真空）。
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
const exportMod = (() => {
  for (const p of ['dist/src/export/export-bundle.js', 'dist/src/export/export.js']) {
    try { return require(path.join(SB, p)); } catch { /* next */ }
  }
  return null;
})();

const BASE_TS = 1788416000000;
const SECRETS = {
  MIX: 'Rq41xK2mVpR4t',                 // 混合大小写（补丁判据内）
  L16: 'a1b2c3d4e5f60718',              // 全小写 16hex（判据外）
  H24: 'f3a7b1c9d2e40586a1b2c3d4',      // 全小写 24hex 会话 id（判据外 + hash 字段名）
  U24: 'sess_9f8e7d6c5b4a3f21',         // 下划线（判据外）
  UUID: '550e8400-e29b-41d4-a716-446655440000',
  DOP: 'dop_v1_' + 'a1b2c3d4e5f60718'.repeat(4),
  DOT: 'Rq41xK2m.VpR4tYw8',
  AWS: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  ITEM: 'item_9f3ka2mx7q1zb4c8d5e6',
};
const ALL = Object.values(SECRETS);

function writeRaw() {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-r8-')), runIdMod.generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  manifestMod.createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const url = 'https://fixture.local/app';
  const page = { url, title: 'app' };

  // body JSON：含 hash 字段名秘密 + 根级秘密键 + 路径秘密（判据外）+ 对照（混合，判据内）
  const bodyObj = {
    hash: SECRETS.H24,
    etag: SECRETS.H24,
    SessionMap: { [SECRETS.L16]: { v: 1 } },
    token: SECRETS.MIX,
    paths: ['body>#' + SECRETS.MIX, 'body>#' + SECRETS.L16],
    note: 'sid=' + SECRETS.U24,
  };
  const body = JSON.stringify(bodyObj);
  const bodySha = crypto.createHash('sha256').update(body).digest('hex');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'body-1.json'), body, 'utf8');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
  fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify({
    format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url, title: 'app', viewport: null, guardrails: {}, legend: {},
    tree: { tag: 'body', path: 'body', kids: [
      { tag: 'div', path: 'body>div#' + SECRETS.UUID, name: 'ok' },
      { tag: 'div', path: 'body>div#' + SECRETS.L16, name: 'ok2' },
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
      v: 1, seq: 4, kind: 'net.request', ts: BASE_TS + 100, recv: BASE_TS + 101, page,
      requestId: 'r1', url: 'https://fixture.local/api/list', method: 'GET', resourceType: 'xhr',
      headers: { 'user-agent': 'demo', 'x-trace': SECRETS.MIX, key: SECRETS.MIX },
    },
    {
      v: 1, seq: 5, kind: 'net.body', ts: BASE_TS + 110, recv: BASE_TS + 111, page,
      url: 'https://fixture.local/api/list', for: 'r1', forSeq: 4, dir: 'response', requestId: 'r1', resourceType: 'xhr',
      truncated: false, encoding: 'utf8', size: { decoded: body.length, declared: null },
      ref: { file: 'blobs/body-1.json', sha256: bodySha.slice(0, 8), size: body.length }, sha256: bodySha.slice(0, 8), mimeType: 'application/json',
    },
    { v: 1, seq: 6, kind: 'net.ws.frame', ts: BASE_TS + 200, recv: BASE_TS + 201, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'pad=' + SECRETS.L16 + ' cfg=' + SECRETS.MIX } },
    { v: 1, seq: 7, kind: 'net.ws.frame', ts: BASE_TS + 210, recv: BASE_TS + 211, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'a=' + SECRETS.AWS } },
    { v: 1, seq: 8, kind: 'net.ws.frame', ts: BASE_TS + 220, recv: BASE_TS + 221, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'u=' + SECRETS.DOT } },
    { v: 1, seq: 9, kind: 'net.ws.frame', ts: BASE_TS + 230, recv: BASE_TS + 231, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'auth=' + SECRETS.DOP } },
    { v: 1, seq: 10, kind: 'net.ws.frame', ts: BASE_TS + 240, recv: BASE_TS + 241, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'ref=' + SECRETS.ITEM } },
    { v: 1, seq: 11, kind: 'net.ws.frame', ts: BASE_TS + 250, recv: BASE_TS + 251, page, wsUrl: 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: 40, payload: { text: 'p=' + SECRETS.UUID } },
    { v: 1, seq: 12, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: 12 },
  ];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

function allText(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push({ rel: path.relative(dir, p), text: fs.readFileSync(p, 'utf8') });
    }
  };
  walk(dir);
  return out;
}

(async () => {
  const runDir = writeRaw();
  const rawBefore = allText(path.join(runDir, 'raw')).map((f) => [f.rel, crypto.createHash('sha256').update(f.text).digest('hex')]);
  organize.runOrganize(runDir);
  const analysis = allText(path.join(runDir, 'analysis'));
  const hits = [];
  for (const f of analysis) for (const s of ALL) if (f.text.includes(s)) hits.push({ file: f.rel, secret: s });
  // 代理在位（非真空）
  const proxies = ALL.map((s) => ({ secret: s, proxyInAnalysis: analysis.some((f) => f.text.includes(fp(s))) })).filter((x) => x.proxyInAnalysis);
  // 台账
  const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8'));
  const logText = JSON.stringify(log);
  const logLeaks = ALL.filter((s) => logText.includes(s));
  // raw 只读
  const rawAfter = allText(path.join(runDir, 'raw')).map((f) => [f.rel, crypto.createHash('sha256').update(f.text).digest('hex')]);
  const rawSame = JSON.stringify(rawBefore) === JSON.stringify(rawAfter);
  console.log('runDir =', runDir);
  console.log('ANALYSIS LEAKS =', hits.length);
  for (const h of hits.slice(0, 40)) console.log('   ', h.file, '::', h.secret.slice(0, 34));
  console.log('PROXIES IN ANALYSIS =', proxies.map((p) => p.secret.slice(0, 18)).join(' | '));
  console.log('LOG entries =', log.entries.length, '| log leaks =', logLeaks.length, '| raw unchanged =', rawSame);

  // ---- bundle 副本 ----
  if (exportMod) {
    let bundleDir = null;
    try {
      const res = exportMod.exportBundle(runDir);
      bundleDir = res.bundleDir;
    } catch (e) { console.log('BUNDLE export error:', String(e && e.message || e).slice(0, 200)); }
    const bt = bundleDir ? allText(bundleDir) : [];
    const bhits = [];
    for (const f of bt) for (const s of ALL) if (f.text.includes(s)) bhits.push({ file: f.rel, secret: s });
    console.log('BUNDLE dir =', bundleDir, '| files =', bt.length);
    console.log('BUNDLE LEAKS =', bhits.length);
    for (const h of bhits.slice(0, 40)) console.log('   ', h.file, '::', h.secret.slice(0, 34));
  } else {
    console.log('BUNDLE export module not found (skip)');
  }
})();
