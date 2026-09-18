/**
 * rev7 R2e — sharpen the percent-guard finding + attribute old vs new build.
 * For each text, report: HEAD clean/LEAK, old(39c9332) clean/LEAK, secret position class.
 * Usage: REV7_SB=<sandbox> node probe-r2e.js <tag>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const TAG = process.argv[2] || 'HEAD';

const S = 'Rq91xK2mVpR4t';
const K = 'Rq92xK2mVpR4t';

const CASES = [
  // --- key-position secret, percent-encoded container (the T15 defect class) ---
  ['K1 ws text: full canonical pct-encoded JSON with secret key',
    encodeURIComponent(JSON.stringify({ sessionMap: { [S]: {} } }))],
  ['K2 ws text: prose + pct-encoded JSON with secret key (non-canonical whole string)',
    'log data=' + encodeURIComponent(JSON.stringify({ sessionMap: { [S]: {} } }))],
  ['K3 ws text: pct-encoded JSON with secret key + stray %XX (form-urlencoded flavour)',
    'data=' + encodeURIComponent(JSON.stringify({ sessionMap: { [S]: {} } })) + '&lang=zh%2DCN'],
  ['K4 ws text: plain JSON with secret key + stray %XX elsewhere in the string',
    '{"sessionMap":{"' + S + '":{}},"pad":"a%20b"}'],
  ['K5 ws text: plain JSON with secret key + stray %XX in a *different* sibling value',
    'prefix a%20b ' + JSON.stringify({ sessionMap: { [S]: {} } })],
  ['K6 ws text: JSON with secret key, no %XX (control)',
    JSON.stringify({ sessionMap: { [S]: {} } })],
  ['K7 body text: form-urlencoded bracket-keyed secret with stray %XX',
    'a=1&data[sessionMap][' + S + ']=2&x=a%20b'],
  ['K8 body text: form-urlencoded bracket-keyed secret, no %XX (control)',
    'a=1&data[sessionMap][' + S + ']=2&x=a b'],
  // --- value-position opaque token with %XX ---
  ['V1 ws text: bare opaque token + stray %XX',
    'pad=a%20b config ' + S],
  ['V2 ws text: bare opaque token, no %XX (control)',
    'pad=a b config ' + S],
  // --- INI / pointer / CSS with %XX ---
  ['I1 ws text: INI section name + stray %XX elsewhere',
    'greeting=hello%20world\n[' + S + ']\nuser = sa'],
  ['I2 ws text: JSON pointer with secret + stray %XX elsewhere',
    '{"$ref":"#/defs/' + S + '","pad":"a%20b"}'],
  ['C1 struct path: element id secret + percent sign in path',
    'body>div#' + S],
  // second secret to check cross-contamination
  ['X1 ws text: second secret, bare with %XX',
    'q=%2F path ' + K],
];

const results = [];
for (const [label, text] of CASES) {
  const doc = { x: text };
  L.engine().redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const out = JSON.stringify(doc.x);
  const leaked = [S, K].filter((s) => out.includes(s));
  results.push({ label, leak: leaked.join(','), out: out.slice(0, 130) });
}

console.log('### sandbox=' + L.SB + ' tag=' + TAG);
console.log('| case | verdict | after |');
console.log('|---|---|---|');
for (const r of results) console.log(`| ${r.label} | ${r.leak ? '**LEAK ' + r.leak + '**' : 'clean'} | \`${r.out}\` |`);

fs.writeFileSync(path.join(__dirname, 'r2e-' + TAG + '.out.txt'), results.map((r) => `${r.leak ? 'LEAK' : 'clean'}\t${r.label}\t${r.out}`).join('\n'), 'utf8');
console.log('\nLEAK count: ' + results.filter((r) => r.leak).length + '/' + results.length);
