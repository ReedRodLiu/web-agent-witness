/**
 * lib9.js — 第九轮独立复审自写探针库（不依赖前八轮任何脚本；全部由本轮审查方独立实现）。
 *
 * 用法：REV9_SB=<沙箱根> node <probe>.js
 * 沙箱根须已完成 `npx tsc -p tsconfig.json`（dist/ 存在）。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const SB = process.env.REV9_SB || 'D:/development/dynkey-review9';
const D = (rel) => path.join(SB, 'dist', rel);
const C = (rel) => path.join(SB, 'config', rel);

const redactionMod = require(D('src/organize/redaction.js'));
const organizeMod = require(D('src/organize/organize-cli.js'));
const manifestMod = require(D('src/manifest.js'));
const runIdMod = require(D('src/run-id.js'));

const BASE_TS = 1788416000000;

const mkEngine = () => redactionMod.createRedactionEngine(redactionMod.loadRedactionRules({ env: {} }));

const fp = (v) => 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);

/** 递归读取目录全部文本 */
function allText(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(dir);
  return out.join('\n');
}

/** 目录内文件相对路径 → sha256（用于字节一致/只读核验） */
function treeHashes(dir) {
  const m = new Map();
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, z) => (a.name < z.name ? -1 : 1))) {
      const rp = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rp);
      else m.set(rp, crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex'));
    }
  };
  walk(dir, '');
  return m;
}

function listFiles(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rp = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...listFiles(path.join(dir, e.name), rp));
    else out.push(rp);
  }
  return out;
}

/**
 * 建合成 raw run。
 * spec: {
 *   bodies: [{file, json?:any, text?:string, mimeType?, url?}],   // net.body 行
 *   wsFrames: [{text, wsUrl?}],                                   // net.ws.frame 行
 *   downloads: [{suggestedFilename, url?}],
 *   requests: [{url, headers?, resourceType?}],                   // net.request 行（含头名向量）
 *   extraRows: [...],                                             // 追加原始行
 *   structs: [{name, doc}],                                       // blobs/struct/*.json + snap.mark
 * }
 */
function mkRun(spec = {}) {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev9-')), runIdMod.generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  manifestMod.createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const url = 'https://fixture.local/console';
  const page = { url, title: '' };
  const rows = [];
  let seq = 1;
  const push = (r) => { rows.push(Object.assign({ v: 1, seq: seq++, ts: BASE_TS + seq * 10, recv: BASE_TS + seq * 10 + 1, page }, r)); };
  push({ kind: 'meta.session', runId: path.basename(runDir), targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  push({ kind: 'action.page-open' });

  // struct 快照（可选）
  let snapIdx = 0;
  for (const s of spec.structs || []) {
    const n = String(snapIdx++ + 1).padStart(5, '0');
    const rel = 'blobs/struct/snap-' + n + '.json';
    fs.writeFileSync(path.join(rawDir, rel), JSON.stringify(s.doc), 'utf8');
    push({
      kind: 'snap.mark', snapshotId: 'snap-' + n, why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-' + n + '-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: rel, sha256: 'b'.repeat(8), size: 10 } },
    });
    fs.writeFileSync(path.join(rawDir, 'blobs/shot/snap-' + n + '-v.png'), 'png');
  }

  // net.request（含 headers）
  for (const q of spec.requests || []) {
    const row = { kind: 'net.request', requestId: 'r' + seq, url: q.url, method: 'GET', resourceType: q.resourceType || 'xhr' };
    if (q.headers) row.headers = q.headers;
    push(row);
  }

  // net.body
  for (const b of spec.bodies || []) {
    const text = b.text !== undefined ? b.text : JSON.stringify(b.json);
    fs.writeFileSync(path.join(rawDir, b.file), text, 'utf8');
    const sha = crypto.createHash('sha256').update(text).digest('hex');
    push({
      kind: 'net.body', url: b.url || 'https://fixture.local/api/data', for: 'r' + seq, dir: 'response',
      requestId: 'r' + seq, resourceType: 'xhr', truncated: false, encoding: 'utf8',
      size: { decoded: text.length, declared: null },
      ref: { file: b.file, sha256: sha.slice(0, 8), size: text.length },
      sha256: sha.slice(0, 8), mimeType: b.mimeType || 'application/json',
    });
  }

  // net.ws.frame
  for (const w of spec.wsFrames || []) {
    push({ kind: 'net.ws.frame', wsUrl: w.wsUrl || 'wss://fixture.local/ws', direction: 'received', opcode: 1, size: w.text.length, payload: { text: w.text } });
  }

  // download.record
  for (const d of spec.downloads || []) {
    push({ kind: 'download.record', downloadId: 'dl' + seq, url: d.url || 'https://fixture.local/files/x.bin', suggestedFilename: d.suggestedFilename, sourceType: 'link', state: 'completed', ext: path.extname(d.suggestedFilename || ''), size: 10, contentIncluded: false });
  }

  for (const r of spec.extraRows || []) push(r);
  push({ kind: 'meta.seal', page: { url: '', title: '' }, reason: 'float-stop', count: seq });

  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

/** 生产入口：organize + exportBundle */
function runProd(runDir) {
  organizeMod.runOrganize(runDir);
  let bundleRes = null;
  try {
    bundleRes = require(D('src/export/export-bundle.js')).exportBundle(runDir);
  } catch (e) {
    bundleRes = { error: String(e && e.message) };
  }
  return { runDir, analysisDir: path.join(runDir, 'analysis'), bundleDir: path.join(runDir, 'bundle'), bundleRes };
}

function readLog(analysisDir) {
  const p = path.join(analysisDir, 'redaction', 'log.json');
  if (!fs.existsSync(p)) return [];
  return JSON.parse(fs.readFileSync(p, 'utf8')).entries || [];
}

/** 结果评判：返回 { leaks:[], proxies:[], missing:[] } */
function judge(texts, secrets) {
  const leaks = [], proxies = [], missing = [];
  for (const [label, s] of Object.entries(secrets)) {
    const found = [];
    for (const [tn, t] of Object.entries(texts)) if (t.includes(s)) found.push(tn);
    if (found.length) leaks.push({ label, secret: s, inTexts: found });
    else {
      if (t.includes(fp(s))) proxies.push(label);
      else missing.push(label);
    }
  }
  return { leaks, proxies, missing };
}

function textsOf(dir) {
  const m = {};
  for (const rel of listFiles(dir)) m[rel] = fs.readFileSync(path.join(dir, rel), 'utf8');
  return m;
}

/** 引擎级：单文档 pass，返回 {json, log} */
function engPass(doc, file, opts) {
  const eng = mkEngine();
  eng.redactDoc(doc, file, opts);
  return { json: JSON.stringify(doc), doc, log: eng.log() };
}

/** 键位代理核验：字符串中是否出现 fp(原键) */
function hasFp(text, key) { return text.includes(fp(key)); }

module.exports = {
  SB, D, C, BASE_TS, fp, mkEngine, allText, treeHashes, listFiles, mkRun, runProd,
  readLog, judge, textsOf, engPass, hasFp, redactionMod, organizeMod,
};
