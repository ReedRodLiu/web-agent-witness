const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const FILE = 'D:/development/网页采集/dist/src/organize/redaction.js';
const orig = fs.readFileSync(FILE, 'utf8');
const MUT = process.argv[2];
const KEYANCHOR = 'const keyRules = [...builtin.keyRules];';
const patches = {
  m2: (s) => s.replace("if (parsed !== undefined && parsed !== null && typeof parsed === 'object') {",
    "if (userDataKeys && parsed !== undefined && parsed !== null && typeof parsed === 'object') {"),
  m3: (s) => s.replace("if (node.trim() === '')\n                    return node;", "")
    .replace("if (valRaw.trim() === '')\n            return null;", ""),
  m6: (s) => s.replace(KEYANCHOR, KEYANCHOR +
    "\n    { for (const r of keyRules) if (r.id === 'KR03') r.pattern = String(r.pattern).replace('x-?app-?key|',''); }"),
};
const fn = patches[MUT];
const next = fn(orig);
if (next === orig) { console.error('NO-OP'); process.exit(3); }
fs.writeFileSync(FILE, next);
// probes run in a child so module cache is fresh
const probe = `
const { createRedactionEngine, loadRedactionRules } = require('${FILE.replace(/\\/g, '/')}');
const S='PROBE_SECRET_abcdef123456';
function run(label, makeDoc, file, opts){ const eng=createRedactionEngine(loadRedactionRules({env:{}})); const d=makeDoc(); eng.redactDoc(d,file,opts); const o=JSON.stringify(d); console.log((o.includes(S)?'LEAK  ':'ok    ')+label+' :: '+o.slice(0,160)); }
run('seven-list escaped-key token', ()=>({pages:[{title:'{"to\\\\u006ben":"'+S+'"}'}]}), 'pages.json');
run('seven-list plain nested token', ()=>({pages:[{title:'{"a":{"token":"'+S+'"}}'}]}), 'pages.json');
run('seven-list array-element string json', ()=>({pages:[{title:'["{\\\\"token\\\\":\\\\"'+S+'\\\\"}"]'}]}), 'pages.json');
run('empty token value', ()=>({pages:[{title:'{"token":""}'}]}), 'pages.json');
run('empty token value userDataKeys', ()=>({rows:[{token:''}]}), 'evidence/actions.ndjson', {userDataKeys:true});
run('headers x-app-key', ()=>({rows:[{headers:{'x-app-key':S}}]}), 'evidence/network.ndjson',{userDataKeys:true,headerKeys:true});
`;
const r = spawnSync(process.execPath, ['-e', probe], { encoding: 'utf8' });
console.log('=== MUT ' + MUT + ' ===');
console.log(r.stdout || '');
if (r.stderr) console.log('STDERR', r.stderr.slice(0, 800));
fs.writeFileSync(FILE, orig);
