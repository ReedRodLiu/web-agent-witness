/**
 * Per-subcase replay of 复核锁⑫ / ⑬ against an arbitrary build dir (to identify
 * WHICH subcase a mutation actually breaks).
 * usage: node probe-lock12.js <buildDir>   (buildDir contains src/ and config/)
 */
const path = require('path');
const fs = require('fs');

const buildDir = path.resolve(process.argv[2] || path.join(__dirname, 'mut'));
const { createRedactionEngine, loadRedactionRules } = require(path.join(buildDir, 'dist', 'src', 'organize', 'redaction.js'));

const S = 'ESCKEY_' + 'g'.repeat(16);
function eng() { return createRedactionEngine(loadRedactionRules({ rootDir: buildDir })); }

function sub(label, build) {
  const d = build();
  eng().redactDoc(d, 'pages.json');
  const s = JSON.stringify(d);
  console.log((s.includes(S) ? '  LEAK  ' : '  ok    ') + label + '  -> ' + s);
}

console.log('build: ' + buildDir);
sub('⑫① escaped key ({"to\\u006ben":S})', () => ({ pages: [{ title: '{"to\\u006ben":"' + S + '"}' }] }));
sub('⑫② array-of-string JSON', () => ({ pages: [{ title: '["' + JSON.stringify({ token: S }).replace(/"/g, '\\"') + '"]' }] }));
sub('⑫③ object-in-string JSON', () => ({ pages: [{ title: JSON.stringify({ a: JSON.stringify({ token: S }) }) }] }));

// ⑬ empty/whitespace
const d13 = { pages: [{ title: '{"token":""}' }, { title: '{"token":"   "}' }] };
eng().redactDoc(d13, 'pages.json');
console.log('  ⑬ out = ' + JSON.stringify(d13));
console.log('  ⑬ has sha256:e3b0c442 (sha of empty) = ' + JSON.stringify(d13).includes('sha256:e3b0c442'));

// extra: pair-aware path (submit.fields) for ⑬ pair guard
const d14 = { rows: [{ fields: [{ name: 'password', value: '' }, { name: 'password', value: '   ' }] }] };
eng().redactDoc(d14, 'evidence/actions.ndjson', { userDataKeys: true });
console.log('  ⑬-pair out = ' + JSON.stringify(d14));
