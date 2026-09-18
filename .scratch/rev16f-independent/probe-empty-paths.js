/** Empty-value behaviour across the three sensitive-value paths, on a given build. */
const path = require('path');
const buildDir = path.resolve(process.argv[2] || path.join(__dirname, 'mut'));
const { createRedactionEngine, loadRedactionRules } = require(path.join(buildDir, 'dist', 'src', 'organize', 'redaction.js'));
const EMPTY_FP = 'sha256:e3b0c442';
function eng() { return createRedactionEngine(loadRedactionRules({ rootDir: buildDir })); }

// path 1: leaf inside parsed JSON string (medium fallback struct)
const a = { pages: [{ title: '{"token":""}' }, { title: '{"token":"   "}' }] };
eng().redactDoc(a, 'pages.json');

// path 2: inline pair scan (non-parseable text => scanPairsLayer)
const b = { pages: [{ title: 'truncated {"token":""} tail' }] };
eng().redactDoc(b, 'pages.json');

// path 3: pair-aware {name,value} object (userDataKeys)  -- struct named control node / submit.fields
const c = { nodes: [{ name: 'token', value: '' }, { name: 'token', value: '   ' }, { name: 'sessionid', value: '' }] };
eng().redactDoc(c, 'structs/x.json', { userDataKeys: true });

console.log('build ' + buildDir);
console.log('  path1 leaf       : ' + JSON.stringify(a));
console.log('  path2 inline-pair: ' + JSON.stringify(b));
console.log('  path3 pair-aware : ' + JSON.stringify(c));
for (const [n, o] of [['path1', a], ['path2', b], ['path3', c]]) {
  console.log('  ' + n + ' contains ' + EMPTY_FP + ' = ' + JSON.stringify(o).includes(EMPTY_FP));
}
