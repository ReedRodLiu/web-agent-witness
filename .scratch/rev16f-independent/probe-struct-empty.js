/** Production path: struct named control with empty value -> pair-aware {name,value} route. */
const path = require('path');
const fs = require('fs');
const F = require(path.join(__dirname, 'fixture.js'));
const { runOrganize } = require(path.join(__dirname, '..', '..', 'dist', 'src', 'organize', 'organize-cli.js'));

const tree = {
  tag: 'body', path: 'body',
  kids: [
    { tag: 'input', path: 'input#a', name: 'token', value: '' },
    { tag: 'input', path: 'input#b', name: 'sessionid', value: '' },
    { tag: 'input', path: 'input#c', name: 'password', value: '' },
    { tag: 'input', path: 'input#d', name: 'username', value: 'zhangsan' },
  ],
};

const { runDir, rawDir } = F.makeRun();
// overwrite each struct blob with our tree (including its legend-less doc)
for (const sid of ['snap-00001', 'snap-00002', 'snap-00003']) {
  const p = path.join(rawDir, 'blobs', 'struct', sid + '.json');
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  d.tree = tree;
  fs.writeFileSync(p, JSON.stringify(d), 'utf8');
}
runOrganize(runDir);
const sdir = path.join(runDir, 'analysis', 'evidence', 'structs');
for (const f of fs.readdirSync(sdir)) {
  const txt = fs.readFileSync(path.join(sdir, f), 'utf8');
  const d = JSON.parse(txt);
  console.log(f + ' kids=' + JSON.stringify(d.tree.kids));
  console.log('   contains empty-fingerprint sha256:e3b0c442 = ' + txt.includes('sha256:e3b0c442'));
}
