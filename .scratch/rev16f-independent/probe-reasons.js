const path = require('path');
const fs = require('fs');
const F = require(path.join(__dirname, 'fixture.js'));
const { runOrganize } = require(path.join(__dirname, '..', '..', 'dist', 'src', 'organize', 'organize-cli.js'));

function summarize(label, runDir) {
  const ps = F.pageStates(runDir);
  const out = ps.map((r) => {
    const o = {};
    o.sid = r.snapshotId;
    for (const k of ['shot', 'struct', 'longShot']) {
      const v = r[k];
      if (v === undefined) { o[k] = '<absent>'; continue; }
      if (v.ref) o[k] = 'ref:' + v.ref.split('/').pop();
      else o[k] = 'omit(policy=' + v.policy + ',reason=' + v.reason + ')';
    }
    return o;
  });
  console.log('== ' + label + ' ==');
  for (const o of out) console.log('  ' + JSON.stringify(o));
  return out;
}

function run(label, mutate, opts) {
  const { runDir, rawDir } = F.makeRun();
  mutate && mutate(runDir, rawDir);
  runOrganize(runDir, opts);
  return summarize(label, runDir);
}

const repOpts = { evidence: { shots: 'rep-important', structs: 'all' } };

// --- A) baseline: snap-00003 not rep/important -> shot crop-policy; struct all copied
run('A baseline (shots=rep-important, structs=all)', null, repOpts);

// --- B) structs=reps -> non-rep structs must be crop-policy
run('B structs=reps', null, { evidence: { shots: 'rep-important', structs: 'reps' } });

// --- C) legacy flat struct envelope ({file}) on an important snapshot -> envelope-unrecognized
run('C struct legacy flat envelope (snap-00001)', (runDir, rawDir) => {
  const rows = F.readTimeline(rawDir);
  const r = rows.find((x) => x.snapshotId === 'snap-00001');
  r.struct = { file: 'blobs/struct/snap-00001.json', size: 1, format: 'struct-v0.1' };
  F.writeTimeline(rawDir, rows);
}, repOpts);

// --- D) struct.ref present but file missing -> blob-missing
run('D struct blob-missing (snap-00001)', (runDir, rawDir) => {
  const rows = F.readTimeline(rawDir);
  rows.find((x) => x.snapshotId === 'snap-00001').struct = { ref: { file: 'blobs/struct/NOPE.json', sha256: 'x', size: 1 } };
  F.writeTimeline(rawDir, rows);
}, repOpts);

// --- E) struct.ref.file null -> envelope-unrecognized
run('E struct ref.file=null (snap-00001)', (runDir, rawDir) => {
  const rows = F.readTimeline(rawDir);
  rows.find((x) => x.snapshotId === 'snap-00001').struct = { ref: { file: null }, format: 'struct-v0.1' };
  F.writeTimeline(rawDir, rows);
}, repOpts);

// --- F) shot legacy flat envelope on important snapshot -> envelope-unrecognized
run('F shot legacy flat envelope (snap-00001)', (runDir, rawDir) => {
  const rows = F.readTimeline(rawDir);
  rows.find((x) => x.snapshotId === 'snap-00001').shot = { file: 'blobs/shot/snap-00001-v.png', size: 1 };
  F.writeTimeline(rawDir, rows);
}, repOpts);

// --- G) shot ref.file -> directory (exists, not a file) -> blob-missing
run('G shot path is a directory (snap-00001)', (runDir, rawDir) => {
  const rows = F.readTimeline(rawDir);
  rows.find((x) => x.snapshotId === 'snap-00001').shot = { ref: { file: 'blobs/shot', sha256: 'x', size: 1 } };
  F.writeTimeline(rawDir, rows);
}, repOpts);

// --- H) shot ref missing entirely on important snapshot -> envelope-unrecognized
run('H shot blob missing file (snap-00001)', (runDir, rawDir) => {
  fs.unlinkSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'));
}, repOpts);

// --- I) longShot chunk blob missing while viewport shot OK
run('I longShot chunk missing (snap-00001, viewport OK)', (runDir, rawDir) => {
  fs.unlinkSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-full.jpg'));
}, repOpts);

// --- J) longShot chunk missing AND viewport shot missing
run('J longShot chunk missing + viewport missing (snap-00001)', (runDir, rawDir) => {
  fs.unlinkSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-full.jpg'));
  fs.unlinkSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-v.png'));
}, repOpts);

// --- K) longShot legacy flat envelope (ref.file absent)
run('K longShot ref.file absent (snap-00001, viewport OK)', (runDir, rawDir) => {
  const rows = F.readTimeline(rawDir);
  rows.find((x) => x.snapshotId === 'snap-00001').longShot = { chunkCount: 1, chunks: [{ index: 0, ref: {} }] };
  F.writeTimeline(rawDir, rows);
}, repOpts);

// --- L) both struct and shot absent field
run('L struct+shot fields absent (snap-00001)', (runDir, rawDir) => {
  const rows = F.readTimeline(rawDir);
  const r = rows.find((x) => x.snapshotId === 'snap-00001');
  delete r.struct; delete r.shot; delete r.longShot;
  F.writeTimeline(rawDir, rows);
}, repOpts);
