/**
 * Dual-engine same-raw comparison: run organize on a *copy* of a legacy run twice,
 * once with the 30cd06f build (rev-16d/dist) and once with the a28d982 build (current dist),
 * then diff the resulting analysis/ trees.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OLD_DIST = 'D:/development/wb-wt/rev-16d/dist';
const NEW_DIST = 'D:/development/网页采集/dist';
const SRC_RUN = process.argv[2];
const OUT = path.join(__dirname, 'dual');

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(s, d); else fs.copyFileSync(s, d);
  }
}

function runWith(dist, runDir, cwd) {
  // invoke the compiled organize-cli via node, pointing at the run dir through AC_OUT-less absolute path
  const cli = path.join(dist, 'src', 'organize', 'organize-cli.js');
  const out = execFileSync(process.execPath, [cli, path.basename(runDir)], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, AC_OUT: path.dirname(runDir) },
  });
  return out;
}

function snapshot(dir) {
  const m = new Map();
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(p, r); else m.set(r, fs.readFileSync(p));
    }
  };
  walk(dir, '');
  return m;
}

const base = fs.mkdtempSync(path.join(require('os').tmpdir(), 'dual-'));
const A = path.join(base, 'a', path.basename(SRC_RUN));
const B = path.join(base, 'b', path.basename(SRC_RUN));
copyTree(SRC_RUN, A);
copyTree(SRC_RUN, B);
// strip any existing analysis to force fresh organize
for (const d of [A, B]) { const a = path.join(d, 'analysis'); if (fs.existsSync(a)) fs.rmSync(a, { recursive: true, force: true }); }

console.log('running OLD (30cd06f) ...');
console.log(runWith(OLD_DIST, A, path.dirname(OLD_DIST)));
console.log('running NEW (a28d982) ...');
console.log(runWith(NEW_DIST, B, 'D:/development/网页采集'));

const sa = snapshot(path.join(A, 'analysis'));
const sb = snapshot(path.join(B, 'analysis'));
const keys = [...new Set([...sa.keys(), ...sb.keys()])].sort();
let diffs = 0;
for (const k of keys) {
  const x = sa.get(k), y = sb.get(k);
  if (!x) { console.log('ONLY-NEW ' + k); diffs++; continue; }
  if (!y) { console.log('ONLY-OLD ' + k); diffs++; continue; }
  if (!x.equals(y)) { console.log('DIFF     ' + k + '  (' + x.length + ' vs ' + y.length + ' bytes)'); diffs++; }
}
console.log('\ntotal files compared=' + keys.length + '  differing=' + diffs);
fs.writeFileSync(path.join(__dirname, 'dual-paths.txt'), A + '\n' + B + '\n');
