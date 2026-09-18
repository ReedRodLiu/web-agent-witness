/**
 * lib.js — 第四轮独立复审（dynkey-review4）：reviewer 自写探针库（零引用实现方与前几轮探针代码）。
 * 只做四件事：造 run / 扫明文 / 载引擎 / 载生产入口。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MAIN = 'D:/development/网页采集';
const HEAD = 'D:/development/dynkey-review4';
const OLD = 'D:/development/dynkey-review4-old';
const BASE_TS = 1788416000000;

const sha8 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 8);
const fp = (s) => 'sha256:' + sha8(s);

function mod(root, rel) { return require(path.join(root, 'dist/src', rel)); }
function redaction(root) { return mod(root, 'organize/redaction.js'); }
function organizeCli(root) { return mod(root, 'organize/organize-cli.js'); }
function manifestMod(root) { return mod(root, 'manifest.js'); }
function runIdMod(root) { return mod(root, 'run-id.js'); }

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

/** 造 run：spec = { rows, blobs: {rel: text|Buffer} } */
function mkRun(root, spec) {
  const runId = runIdMod(root).generateRunId();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-r4-'));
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
    fs.writeFileSync(p, content);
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
        out.push({ rel: (base ? base + '/' : '') + path.relative(dir, p).replace(/\\/g, '/'), text, abs: p });
      }
    }
  };
  walk(dir);
  return out;
}

function allText(dir) {
  return allFiles(dir).filter((f) => f.text != null).map((f) => f.text).join('\n');
}

/** 明文落点：secret → [相对文件] */
function whereLeaks(dir, secrets) {
  const files = allFiles(dir).filter((f) => f.text != null);
  const res = {};
  for (const s of secrets) res[s] = files.filter((f) => f.text.includes(s)).map((f) => f.rel);
  return res;
}

function treeHashes(dir) {
  const m = {};
  for (const f of allFiles(dir)) {
    m[f.rel] = crypto.createHash('sha256').update(fs.readFileSync(f.abs)).digest('hex');
  }
  return m;
}

function sameTree(a, b) {
  const ka = Object.keys(a).sort(); const kb = Object.keys(b).sort();
  if (JSON.stringify(ka) !== JSON.stringify(kb)) return false;
  return ka.every((k) => a[k] === b[k]);
}

/** 生产入口 runOrganize（每次清缓存，避免跨 root 污染）。 */
function organize(root, runDir, opts) {
  clearCache(root);
  return organizeCli(root).runOrganize(runDir, opts);
}

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}
function readText(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

/** 断言收集器：不想用 node:test 时用它汇总 PASS/FAIL。 */
function checker(label) {
  const rows = [];
  return {
    label,
    ok(cond, msg) { rows.push({ pass: !!cond, msg }); return !!cond; },
    eq(a, b, msg) { const p = JSON.stringify(a) === JSON.stringify(b); rows.push({ pass: p, msg: msg + (p ? '' : `  [got=${JSON.stringify(a)} want=${JSON.stringify(b)}]`) }); return p; },
    dump() { return { label, rows, pass: rows.every((r) => r.pass), fails: rows.filter((r) => !r.pass) }; },
  };
}

function printCheck(c) {
  const d = c.dump();
  for (const r of d.rows) console.log(`  ${r.pass ? 'PASS' : 'FAIL'}  ${r.msg}`);
  return d.pass;
}

module.exports = { MAIN, HEAD, OLD, BASE_TS, sha8, fp, mod, redaction, organizeCli, manifestMod, runIdMod, clearCache, newEngine, mkRun, allFiles, allText, whereLeaks, treeHashes, sameTree, organize, readJson, readText, checker, printCheck };
