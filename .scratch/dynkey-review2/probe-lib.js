/**
 * probe-lib.js — 第二轮独立复审：自写探针库（reviewer 所有；零引用实现方 probe）。
 *
 * 用法：const L = require('./probe-lib.js'); L.engine('<沙箱根>')
 * 一切以实测为准：本库只提供「造 run / 扫明文 / 跑引擎 / 跑 organize」四件事。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MAIN = 'D:/development/网页采集';
const BASE_TS = 1788416000000;

function sha8(s) {
  return crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);
}
function fp(v) {
  return 'sha256:' + sha8(String(v));
}

/** 从指定沙箱构建载入 redaction 模块（必须已 tsc 编译）。 */
function redaction(root) {
  return require(path.join(root, 'dist/src/organize/redaction.js'));
}
/** 从指定沙箱载入 organize-cli。 */
function organizeCli(root) {
  return require(path.join(root, 'dist/src/organize/organize-cli.js'));
}
/** 从指定沙箱载入 manifest / run-id。 */
function manifestMod(root) {
  return require(path.join(root, 'dist/src/manifest.js'));
}
function runIdMod(root) {
  return require(path.join(root, 'dist/src/run-id.js'));
}
function reachability(root) {
  return require(path.join(root, 'dist/src/verify/evidence-reachability.js'));
}

function newEngine(root, overrideJson) {
  const R = redaction(root);
  const loaded = R.loadRedactionRules(overrideJson ? { env: {}, overrideJson } : { env: {} });
  return { R, loaded, eng: R.createRedactionEngine(loaded) };
}

/**
 * 造一个最小可用 run：manifest + raw/timeline.ndjson + 可选 blob。
 * spec = { rows, blobs: {rel: string}, structs: { sid: {url,title,tree,extra} } }
 */
function mkRun(root, spec) {
  const runId = runIdMod(root).generateRunId();
  const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-r2-'));
  const finalDir = path.join(runDir, runId);
  const rawDir = path.join(finalDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  manifestMod(root).createManifest(finalDir, {
    mode: 'demo', startedAt: BASE_TS, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  });
  for (const [rel, content] of Object.entries(spec.blobs || {})) {
    const p = path.join(rawDir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content, 'utf8');
  }
  for (const [sid, s] of Object.entries(spec.structs || {})) {
    const p = path.join(rawDir, 'blobs', 'struct', sid + '.json');
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const doc = {
      format: 'struct-v0.1', v: 1, capturedAt: BASE_TS, url: s.url || 'https://fixture.local/',
      title: s.title || '', viewport: null, guardrails: {}, legend: {},
      tree: s.tree || { tag: 'body', path: 'body', kids: [] },
      landmarks: [], dialogOpen: 0, frames: [],
      meta: { visited: 1, nodes: 1, textChars: 1, hidden: 0, budgetHit: 0, budgetReason: null, overVisit: 0 },
      ...(s.extra || {}),
    };
    fs.writeFileSync(p, JSON.stringify(doc), 'utf8');
    // 截图占位（snap.mark 引用的 shot 文件不存在也无妨；为确定起见写一个）
  }
  const rows = spec.rows || [];
  fs.writeFileSync(path.join(rawDir, 'timeline.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return finalDir;
}

/** 递归收集目录下全部文件文本（utf8）。 */
function allText(dir) {
  const out = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        try { out.push({ rel: path.relative(dir, p).replace(/\\/g, '/'), text: fs.readFileSync(p, 'utf8') }); }
        catch { /* binary */ }
      }
    }
  };
  walk(dir);
  return out;
}

/** 扫秘密：返回 {secret: [文件列表]} 仅含命中项。 */
function scanSecrets(dir, secrets) {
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
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, z) => (a.name < z.name ? -1 : 1))) {
      const relPath = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), relPath);
      else m.set(relPath, crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex'));
    }
  };
  walk(dir, '');
  return m;
}

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

/** 读证据包某行。 */
function ndjson(dir, rel) {
  return fs.readFileSync(path.join(dir, 'analysis', rel), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

/** 引擎级：doc 过 pass 后取文本。 */
function passText(eng, doc, file, opts) {
  eng.redactDoc(doc, file, opts);
  return JSON.stringify(doc);
}

const results = [];
function rec(group, label, ok, detail) {
  results.push({ group, label, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  const mark = ok === true ? 'PASS' : ok === false ? 'FAIL' : 'INFO';
  console.log(`[${mark}] ${group} :: ${label}${detail !== undefined ? ' :: ' + detail : ''}`);
  return ok;
}
function summary() {
  const fails = results.filter((r) => r.ok === false);
  console.log(`\n=== ${results.length} checks, ${fails.length} FAIL-ish (see BLOCK marking per group) ===`);
  return results;
}

module.exports = {
  MAIN, BASE_TS, sha8, fp, redaction, organizeCli, manifestMod, runIdMod, reachability,
  newEngine, mkRun, allText, scanSecrets, treeHashes, readJson, ndjson, passText, rec, summary, results,
};
