const path = require('path');
const fs = require('fs');
const F = require(path.join(__dirname, 'fixture.js'));
const { runOrganize } = require(path.join(__dirname, '..', '..', 'dist', 'src', 'organize', 'organize-cli.js'));

// combined: viewport shot legacy flat envelope + longShot chunk blob deleted
const { runDir, rawDir } = F.makeRun();
fs.unlinkSync(path.join(rawDir, 'blobs', 'shot', 'snap-00001-full.jpg'));
const rows = F.readTimeline(rawDir);
rows.find((x) => x.snapshotId === 'snap-00001').shot = { file: 'blobs/shot/snap-00001-v.png', size: 1 };
F.writeTimeline(rawDir, rows);
runOrganize(runDir);
for (const r of F.pageStates(runDir)) if (r.snapshotId === 'snap-00001') console.log('COMBINED snap-00001 shot=' + JSON.stringify(r.shot) + ' longShot=' + JSON.stringify(r.longShot));

// renamed basename: is the blob physically copied under the renamed name?
const r2 = F.makeRun();
fs.writeFileSync(path.join(r2.rawDir, 'blobs', 'shot', 'renamed.png'), 'PNG-RENAMED', 'utf8');
const rows2 = F.readTimeline(r2.rawDir);
rows2.find((x) => x.snapshotId === 'snap-00001').shot = { ref: { file: 'blobs/shot/renamed.png', sha256: 'a', size: 3 } };
F.writeTimeline(r2.rawDir, rows2);
runOrganize(r2.runDir, { evidence: { shots: 'all', structs: 'all' } });
console.log('RENAMED evidence/screenshots = ' + JSON.stringify(fs.readdirSync(path.join(r2.runDir, 'analysis', 'evidence', 'screenshots'))));
for (const r of F.pageStates(r2.runDir)) if (r.snapshotId === 'snap-00001') console.log('RENAMED snap-00001 shot=' + JSON.stringify(r.shot));
