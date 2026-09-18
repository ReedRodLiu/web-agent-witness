const path = require('path');
const fs = require('fs');
const F = require(path.join(__dirname, 'fixture.js'));
const { runOrganize } = require(path.join(__dirname, '..', '..', 'dist', 'src', 'organize', 'organize-cli.js'));

function show(label, mutate, opts) {
  const { runDir, rawDir } = F.makeRun();
  mutate && mutate(runDir, rawDir);
  runOrganize(runDir, opts);
  console.log('== ' + label + ' ==');
  for (const r of F.pageStates(runDir)) {
    console.log('  ' + r.snapshotId + ' shot=' + JSON.stringify(r.shot) + ' longShot=' + JSON.stringify(r.longShot) + ' struct=' + JSON.stringify(r.struct));
  }
}

// shots=all => every snapshot's shot is within policy, so any omit is NOT a policy crop.
show('shots=all: delete longShot chunk blob only (policy would keep it)', (rd, raw) => {
  fs.unlinkSync(path.join(raw, 'blobs', 'shot', 'snap-00001-full.jpg'));
}, { evidence: { shots: 'all', structs: 'all' } });

show('shots=all: delete viewport shot blob only', (rd, raw) => {
  fs.unlinkSync(path.join(raw, 'blobs', 'shot', 'snap-00001-v.png'));
}, { evidence: { shots: 'all', structs: 'all' } });

// renamed shot basename: file copied under a different name; page-states reference check is <sid>-v.png
show('renamed shot basename (file exists, name != <sid>-v.png)', (rd, raw) => {
  fs.writeFileSync(path.join(raw, 'blobs', 'shot', 'renamed.png'), 'PNG-RENAMED', 'utf8');
  const rows = F.readTimeline(raw);
  rows.find((x) => x.snapshotId === 'snap-00001').shot = { ref: { file: 'blobs/shot/renamed.png', sha256: 'a', size: 3 } };
  F.writeTimeline(raw, rows);
}, { evidence: { shots: 'all', structs: 'all' } });
