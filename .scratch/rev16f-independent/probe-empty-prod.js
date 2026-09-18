/** N4 residual: empty value on pair-aware {name,value} path through production organize. */
const path = require('path');
const fs = require('fs');
const F = require(path.join(__dirname, 'fixture.js'));
const { runOrganize } = require(path.join(__dirname, '..', '..', 'dist', 'src', 'organize', 'organize-cli.js'));

const { runDir, rawDir } = F.makeRun();
const rows = F.readTimeline(rawDir);
rows.push({
  v: 1, seq: 30, kind: 'action.submit', ts: F.BASE + 3000, recv: F.BASE + 3001, page: { url: F.LIST, title: '' }, url: F.LIST,
  fields: [
    { name: 'password', type: 'password', value: '' },
    { name: 'sessionid', type: 'text', value: '' },
    { name: 'token', type: 'text', value: '   ' },
    { name: 'username', type: 'text', value: 'zhangsan' },
  ],
});
F.writeTimeline(rawDir, rows);
runOrganize(runDir);

const acts = fs.readFileSync(path.join(runDir, 'analysis', 'evidence', 'actions.ndjson'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const sub = acts.find((r) => r.kind === 'action.submit');
console.log('actions.ndjson submit.fields = ' + JSON.stringify(sub.fields));
console.log('EMPTY-FP present = ' + JSON.stringify(sub.fields).includes('sha256:e3b0c442'));
const log = JSON.parse(fs.readFileSync(path.join(runDir, 'analysis', 'redaction', 'log.json'), 'utf8'));
const hits = (log.entries || log.log || []).filter((e) => /e3b0c442/.test(JSON.stringify(e)));
console.log('log entries claiming empty-value hit = ' + hits.length);
console.log(JSON.stringify(hits.slice(0, 4)));
