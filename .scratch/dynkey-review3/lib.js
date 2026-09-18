/**
 * lib.js — 第三轮独立复审（dynkey-review3）：reviewer 自写探针库。
 * 只做四件事：造 run / 扫明文 / 载引擎 / 载生产入口。零引用实现方与前两轮探针代码。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MAIN = 'D:/development/网页采集';
const HEAD = 'D:/development/dynkey-review3';
const OLD = 'D:/development/dynkey-review3-old';
const BASE_TS = 1788416000000;

const sha8 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 8);
const fp = (s) => 'sha256:' + sha8(s);

function mod(root, rel) {
  return require(path.join(root, 'dist/src', rel));
}
function redaction(root) { return mod(root, 'organize/redaction.js'); }
function organizeCli(root) { return mod(root, 'organize/organize-cli.js'); }
function manifestMod(root) { return mod(root, 'manifest.js'); }
function runIdMod(root) { return mod(root, 'run-id.js'); }

/** 清除指定根的 require 缓存（变异注入后必须调用，否则模块级缓存使改动不可见）。 */
function clearCache(root) {
  const norm = root.replace(/\\/g, '/');
  for (const k of Object.keys(require.cache)) {
    if (k.replace(/\\/g, '/').startsWith(norm + '/dist')) delete require.cache[k];
  }
}

function newEngine(root) {
  clearCache(root);
  const R = redaction(root);
  const loaded = R.loadRedactionRules({ env: {} });
  return { R, loaded, eng: R.createRedactionEngine(loaded) };
}

/** 造 run：spec = { rows, blobs: {rel: text} } */
function mkRun(root, spec) {
  const runId = runIdMod(root).generateRunId();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-r3-'));
  const runDir = path.join(tmp, runId);
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  manifestMod(root).createManifest(runDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  for (const [rel, content] of Object.entries(spec.blobs || {})) {
    const p = path.join(rawDir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content, 'utf8');
  }
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), (spec.rows || []).map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

function allFiles(dir, base) {
  const out = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        let text = null;
        try { text = fs.readFileSync(p, 'utf8'); } catch { /* binary */ }
        out.push({ rel: (base ? base + '/' : '') + path.relative(dir, p).replace(/\\/g, '/'), text });
      }
    }
  };
  walk(dir);
  return out;
}

function allText(dir) {
  return allFiles(dir).filter((f) => f.text != null);
}

/** 秘密 → 命中文件清单（只列命中的） */
function scan(dir, secrets) {
  const files = allText(dir);
  const hits = {};
  for (const s of secrets) {
    const f = files.filter((x) => x.text.includes(s)).map((x) => x.rel);
    if (f.length) hits[s] = f;
  }
  return hits;
}

function treeHashes(dir) {
  const m = new Map();
  for (const f of allFiles(dir)) {
    m.set(f.rel, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f.rel))).digest('hex'));
  }
  return m;
}

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

module.exports = { clearCache, MAIN, HEAD, OLD, BASE_TS, sha8, fp, mod, redaction, organizeCli, manifestMod, runIdMod, newEngine, mkRun, allFiles, allText, scan, treeHashes, readJson };
