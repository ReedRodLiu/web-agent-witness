/**
 * lib.js — 第五轮独立复审（验收轮）共用探针库。
 * reviewer 自写；只用沙箱 dist 产物，绝不写主仓工作树。
 * 用法：node probe-xxx.js [SANDBOX_ROOT]
 *   默认 SBX = D:/development/dynkey-review5（HEAD 9952e76）
 *   旧基线：SBX_OLD = D:/development/dynkey-review5-old（39c9332，T15 修复前）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const SBX = process.argv[2] || process.env.SBX || 'D:/development/dynkey-review5';
const SBX_OLD = process.env.SBX_OLD || 'D:/development/dynkey-review5-old';

function load(sbx) {
  const root = sbx || SBX;
  return {
    root,
    runOrganize: require(path.join(root, 'dist/src/organize/organize-cli.js')).runOrganize,
    createManifest: require(path.join(root, 'dist/src/manifest.js')).createManifest,
    generateRunId: require(path.join(root, 'dist/src/run-id.js')).generateRunId,
    loadRedactionRules: require(path.join(root, 'dist/src/organize/redaction.js')).loadRedactionRules,
    createRedactionEngine: require(path.join(root, 'dist/src/organize/redaction.js')).createRedactionEngine,
    resolveRedactionWhere: require(path.join(root, 'dist/src/organize/redaction.js')).resolveRedactionWhere,
    exportBundle: require(path.join(root, 'dist/src/export/export-bundle.js')).exportBundle,
    assertEvidenceReachable: require(path.join(root, 'dist/src/verify/evidence-reachability.js')).assertEvidenceReachable,
  };
}

const BASE_TS = 1788416000000;
const fp8 = (v) => 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);

/**
 * 建一个合成 raw run。spec:
 *  { rows?: [], structs?: {name: obj}, shots?: [name], blobs?: {rel: text|Buffer},
 *    bodyRows?: [{seq, file, text}] }  —— body 行便捷构造（net.body + blobs 落盘）
 */
function mkRun(lib, spec = {}) {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ac-r5-')), lib.generateRunId());
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  lib.createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  const page = spec.page || { url: 'https://fixture.local/console', title: '' };
  const rows = [];
  rows.push({ v: 1, seq: 1, kind: 'meta.session', ts: BASE_TS, recv: BASE_TS, page, runId: path.basename(runDir), targetUrl: 'https://fixture.local/', startedAt: BASE_TS, tool: { capture: 'v0.1.0' }, mode: 'demo' });
  rows.push({ v: 1, seq: 2, kind: 'action.page-open', ts: BASE_TS + 10, recv: BASE_TS + 11, page });
  if (spec.structs) {
    let i = 0;
    for (const [name, doc] of Object.entries(spec.structs)) {
      i++;
      const rel = 'blobs/struct/' + name;
      fs.writeFileSync(path.join(rawDir, rel), typeof doc === 'string' ? doc : JSON.stringify(doc), 'utf8');
      rows.push({
        v: 1, seq: spec.structSeqs ? spec.structSeqs[name] : 100 + i, kind: 'snap.mark', ts: BASE_TS + 20 * i, recv: BASE_TS + 20 * i + 1, page,
        snapshotId: name.replace(/\.json$/, ''), why: 'nav', important: 0,
        shot: { ref: { file: 'blobs/shot/' + name.replace(/\.json$/, '') + '-v.png', sha256: 'a'.repeat(8), size: 3 } },
        struct: { ref: { file: rel, sha256: 'b'.repeat(8), size: 10 } },
      });
      fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', name.replace(/\.json$/, '') + '-v.png'), 'png');
    }
  } else {
    fs.writeFileSync(path.join(rawDir, 'blobs', 'struct', 'snap-00001.json'), JSON.stringify({
      format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: page.url, title: '控制台', viewport: null, guardrails: {}, legend: {},
      tree: { tag: 'body', path: 'body', kids: [] }, landmarks: [], dialogOpen: false, frames: [],
      meta: { visited: 1, nodes: 1, textChars: 0, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
    }), 'utf8');
    fs.writeFileSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'), 'png');
    rows.push({ v: 1, seq: 101, kind: 'snap.mark', ts: BASE_TS + 20, recv: BASE_TS + 21, page, snapshotId: 'snap-00001', why: 'nav', important: 0,
      shot: { ref: { file: 'blobs/shot/snap-00001-v.png', sha256: 'a'.repeat(8), size: 3 } },
      struct: { ref: { file: 'blobs/struct/snap-00001.json', sha256: 'b'.repeat(8), size: 10 } } });
  }
  if (spec.bodyRows) {
    for (const b of spec.bodyRows) {
      fs.writeFileSync(path.join(rawDir, b.file), b.text, 'utf8');
      const sha = crypto.createHash('sha256').update(b.text).digest('hex');
      rows.push({
        v: 1, seq: b.seq, kind: 'net.body', ts: BASE_TS + b.seq, recv: BASE_TS + b.seq + 1, page,
        url: b.url || 'https://fixture.local/api/list', for: 'r' + b.seq, forSeq: b.seq - 1, dir: 'response', requestId: 'r' + b.seq, resourceType: 'xhr',
        truncated: false, encoding: 'utf8', size: { decoded: b.text.length, declared: null },
        ref: { file: b.file, sha256: sha.slice(0, 8), size: b.text.length }, sha256: sha.slice(0, 8), mimeType: b.mime || 'application/json',
      });
    }
  }
  if (spec.rows) rows.push(...spec.rows.map((r) => Object.assign({ v: 1, ts: BASE_TS + 300 + (r.seq || 0), recv: BASE_TS + 301 + (r.seq || 0), page }, r)));
  rows.push({ v: 1, seq: 9999, kind: 'meta.seal', ts: BASE_TS + 9000, recv: BASE_TS + 9001, page: { url: '', title: '' }, reason: 'float-stop', count: rows.length });
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  if (spec.blobs) for (const [rel, txt] of Object.entries(spec.blobs)) fs.writeFileSync(path.join(rawDir, rel), txt, 'utf8');
  return runDir;
}

function runAllText(dir) {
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

/** 在 analysis（及可选 bundle）里找秘密；返回落点文件列表。 */
function findLeaks(lib, runDir, secrets, opts = {}) {
  const files = [];
  const analysis = path.join(runDir, 'analysis');
  if (fs.existsSync(analysis)) files.push(...runAllText(analysis));
  if (opts.bundle) {
    const b = path.join(runDir, 'bundle');
    if (fs.existsSync(b)) files.push(...runAllText(b).map((f) => ({ rel: 'bundle/' + f.rel, text: f.text })));
  }
  const hits = [];
  for (const s of secrets) {
    for (const f of files) {
      if (f.text.includes(s)) {
        const i = f.text.indexOf(s);
        hits.push({ secret: s, file: f.rel, snippet: f.text.slice(Math.max(0, i - 60), i + s.length + 40) });
        break;
      }
    }
  }
  return hits;
}

function readLog(runDir) {
  const p = path.join(runDir, 'analysis', 'redaction', 'log.json');
  if (!fs.existsSync(p)) return [];
  return JSON.parse(fs.readFileSync(p, 'utf8')).entries || [];
}

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

/** 通用 case 运行器：每个 case 独立 run（生产入口 runOrganize）。 */
function runCases(lib, cases, opts = {}) {
  const results = [];
  for (const c of cases) {
    let runDir;
    try {
      runDir = mkRun(lib, c.spec);
      lib.runOrganize(runDir, c.opts);
      let bundleErr = null;
      if (opts.bundle || c.bundle) {
        try { lib.exportBundle(runDir); } catch (e) { bundleErr = String(e && e.message); }
      }
      const leaks = findLeaks(lib, runDir, c.secrets, { bundle: opts.bundle || c.bundle });
      const log = readLog(runDir);
      const logText = JSON.stringify(log);
      const logLeak = c.secrets.filter((s) => logText.includes(s));
      const proxied = c.proxied || [];
      const missingProxy = proxied.filter((s) => {
        const p = fp8(s);
        const t = JSON.stringify(runAllText(path.join(runDir, 'analysis')));
        return !t.includes(p);
      });
      results.push({ name: c.name, leaks, logLeak, missingProxy, runDir, bundleErr });
    } catch (e) {
      results.push({ name: c.name, error: String(e && e.stack || e), runDir });
    }
  }
  return results;
}

function printResults(results, { verbose = false } = {}) {
  let bad = 0;
  for (const r of results) {
    if (r.error) { console.log(`ERR   ${r.name}\n      ${r.error.split('\n').slice(0, 3).join('\n      ')}`); bad++; continue; }
    const ok = r.leaks.length === 0 && r.logLeak.length === 0 && r.missingProxy.length === 0;
    if (!ok) bad++;
    const tags = [];
    if (r.leaks.length) tags.push('LEAK=' + r.leaks.map((h) => h.secret + '@' + h.file).join(','));
    if (r.logLeak.length) tags.push('LOGLEAK=' + r.logLeak.join(','));
    if (r.missingProxy.length) tags.push('NO-PROXY=' + r.missingProxy.join(','));
    console.log(`${ok ? 'clean' : 'BAD  '} ${r.name}${tags.length ? '  ' + tags.join('  ') : ''}`);
    if (!ok) for (const h of r.leaks) console.log('        ' + h.snippet.replace(/\n/g, ' ').slice(0, 200));
  }
  console.log(`--- ${results.length - bad}/${results.length} clean`);
  return bad;
}

module.exports = { SBX, SBX_OLD, BASE_TS, load, mkRun, runAllText, findLeaks, readLog, readJson, runCases, printResults, fp8 };
