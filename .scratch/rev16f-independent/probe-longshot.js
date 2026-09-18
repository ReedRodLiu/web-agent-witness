const path = require('path');
const fs = require('fs');
const F = require(path.join(__dirname, 'fixture.js'));
const { runOrganize } = require(path.join(__dirname, '..', '..', 'dist', 'src', 'organize', 'organize-cli.js'));
const repOpts = { evidence: { shots: 'rep-important', structs: 'all' } };

function show(label, mutate, opts) {
  const { runDir, rawDir } = F.makeRun();
  mutate && mutate(runDir, rawDir);
  runOrganize(runDir, opts || repOpts);
  console.log('== ' + label + ' ==');
  for (const r of F.pageStates(runDir)) {
    console.log('  ' + r.snapshotId + ' shot=' + JSON.stringify(r.shot) + ' struct=' + JSON.stringify(r.struct) + ' longShot=' + JSON.stringify(r.longShot));
  }
}

// baseline
show('baseline (shots=rep-important, structs=all)', null);
// longShot chunk blob deleted, viewport shot present
show('longShot chunk blob deleted (viewport OK)', (rd, raw) => { fs.unlinkSync(path.join(raw, 'blobs', 'shot', 'snap-00001-full.jpg')); });
// both viewport+chunk deleted
show('longShot chunk + viewport deleted', (rd, raw) => { fs.unlinkSync(path.join(raw, 'blobs', 'shot', 'snap-00001-full.jpg')); fs.unlinkSync(path.join(raw, 'blobs', 'shot', 'snap-00001-v.png')); });
// chunk ref.file absent
show('longShot chunk ref.file absent (viewport OK)', (rd, raw) => {
  const rows = F.readTimeline(raw); rows.find((x) => x.snapshotId === 'snap-00001').longShot = { chunkCount: 1, chunks: [{ index: 0, ref: {} }] }; F.writeTimeline(raw, rows);
});
// struct envelope-unrecognized but shot OK
show('struct legacy flat envelope (shot OK)', (rd, raw) => {
  const rows = F.readTimeline(raw); rows.find((x) => x.snapshotId === 'snap-00001').struct = { file: 'blobs/struct/snap-00001.json' }; F.writeTimeline(raw, rows);
});
