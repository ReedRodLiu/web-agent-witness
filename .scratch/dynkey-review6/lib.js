/* rev6 probe lib — independent (round 6) */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const SB = 'D:/development/dynkey-review6';
const DIST = path.join(SB, 'dist');

function loadModules() {
  return {
    organize: require(path.join(DIST, 'src/organize/organize-cli.js')),
    redaction: require(path.join(DIST, 'src/organize/redaction.js')),
    manifest: require(path.join(DIST, 'src/manifest.js')),
    runId: require(path.join(DIST, 'src/run-id.js')),
    verify: require(path.join(DIST, 'src/verify/evidence-reachability.js')),
  };
}

function fp(v) {
  return 'sha256:' + crypto.createHash('sha256').update(v).digest('hex').slice(0, 8);
}

/** Make a raw run dir. rows = array of timeline rows (already complete). blobs: rel -> content(string|Buffer) */
function makeRun(name, { rows, blobs = {}, manifest = {}, baseTs = 1788416000000 }) {
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r6-' + name + '-')), 'run-2026-01-01T000000-abcd');
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(path.join(rawDir, 'blobs', 'struct'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'shot'), { recursive: true });
  fs.mkdirSync(path.join(rawDir, 'blobs', 'video'), { recursive: true });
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
  fs.writeFileSync(path.join(rawDir, 'timeline-000001.ndjson'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return runDir;
}

function organize(runDir, opts) {
  return loadModules().organize.runOrganize(runDir, opts);
}

function allText(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push([path.relative(dir, p), fs.readFileSync(p, 'utf8')]);
    }
  };
  walk(dir);
  return out;
}

/** 在 analysis（或任意目录）全部文本文件里搜 secrets；返回命中 {file, secret} */
function scan(dir, secrets) {
  const hits = [];
  for (const [rel, text] of allText(dir)) {
    for (const s of secrets) {
      if (s && text.includes(s)) hits.push({ file: rel, secret: s });
    }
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

module.exports = { SB, DIST, loadModules, fp, makeRun, organize, allText, scan, treeHashes, readJson };
