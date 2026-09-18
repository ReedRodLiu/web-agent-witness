/* rev7 probe lib — independent (round 7). Own implementation, no reuse of prior rounds' scripts. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const SB = process.env.REV7_SB || 'D:/development/dynkey-review7';
const DIST = path.join(SB, 'dist');

function loadModules() {
  return {
    organize: require(path.join(DIST, 'src/organize/organize-cli.js')),
    redaction: require(path.join(DIST, 'src/organize/redaction.js')),
    evidence: require(path.join(DIST, 'src/organize/evidence.js')),
    manifest: require(path.join(DIST, 'src/manifest.js')),
    runId: require(path.join(DIST, 'src/run-id.js')),
    export: require(path.join(DIST, 'src/export/export-bundle.js')),
    verify: require(path.join(DIST, 'src/verify/evidence-reachability.js')),
  };
}

function fp(v) {
  return 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);
}

/**
 * Build a synthetic raw run.
 *  rows: complete timeline rows (objects). blobs: rel path under raw/ -> content.
 */
function makeRun(name, { rows, blobs = {}, manifest = {}, baseTs = 1788416000000, timelineName = 'timeline.ndjson' }) {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r7-' + name + '-')), 'run-2026-01-01T000000-abcd');
  const rawDir = path.join(runDir, 'raw');
  for (const d of ['blobs', 'blobs/struct', 'blobs/shot', 'blobs/video']) fs.mkdirSync(path.join(rawDir, d), { recursive: true });
  const mods = loadModules();
  mods.manifest.createManifest(runDir, Object.assign({
    mode: 'demo', startedAt: baseTs, targetUrl: 'https://fixture.local/',
    tool: { capture: 'v0.1.0' }, capture: { status: 'sealed', sealReason: 'float-stop' },
  }, manifest));
  for (const [rel, content] of Object.entries(blobs)) {
    const p = path.join(rawDir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  fs.writeFileSync(path.join(rawDir, timelineName), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

function organize(runDir, opts) { return loadModules().organize.runOrganize(runDir, opts); }
function bundle(runDir) { return loadModules().export.exportBundle(runDir); }

function allText(dir) {
  const out = [];
  const walk = (d) => {
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { try { out.push([path.relative(dir, p).split(path.sep).join('/'), fs.readFileSync(p, 'utf8')]); } catch {} }
    }
  };
  walk(dir);
  return out;
}

/** Scan all text under dir for secrets. Returns [{file, secret}]. */
function scan(dir, secrets) {
  const hits = [];
  for (const [rel, text] of allText(dir)) {
    for (const s of secrets) {
      if (s && s.length > 0 && text.includes(s)) hits.push({ file: rel, secret: s });
    }
  }
  return hits;
}

/** Scan object by JSON-walking strings (catches escaped forms too). */
function scanJsonDeep(obj, secrets, whereList = [], out = []) {
  const hit = (s, w) => { for (const sec of secrets) if (s.includes(sec)) out.push({ where: w, secret: sec, sample: s.slice(0, 200) }); };
  if (typeof obj === 'string') hit(obj, whereList.join('/'));
  else if (Array.isArray(obj)) obj.forEach((x, i) => scanJsonDeep(x, secrets, [...whereList, String(i)], out));
  else if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) scanJsonDeep(v, secrets, [...whereList, k], out);
  return out;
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
function readNdjson(p) { return fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)); }

/** engine-level helper: fresh engine from the sandbox's default rules. */
function engine(override) {
  const r = loadModules().redaction;
  return r.createRedactionEngine(r.loadRedactionRules(override ? { overrideJson: override } : {}));
}

module.exports = { SB, DIST, loadModules, fp, makeRun, organize, bundle, allText, scan, scanJsonDeep, treeHashes, readJson, readNdjson, engine };
