/**
 * rev7 R2d — capture-time gate check: does the capture engine (src/capture/suppress.ts)
 * already block the R2 vectors before export-time? If yes → synthetic. If no → real two-stage pass-through.
 * Usage: REV7_SB=<sandbox> node probe-gate.js
 */
'use strict';
const L = require('./lib.js');
const M = L.loadModules();
const cap = require(require('path').join(L.DIST, 'src/capture/suppress.js'));

const S1 = 'Rq71xK2mVpR4t';          // percent-escape vectors
const H32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const H24 = 'f3a7b1c9d2e40586a1b2c3d4';
const U = '550e8400-e29b-41d4-a716-446655440000';

const cases = [
  ['ws text "pad=a%20b config <S>"', 'pad=a%20b config ' + S1],
  ['body form-encoded JSON with <S> key', 'data=' + encodeURIComponent(JSON.stringify({ sessionMap: { [S1]: {} } }))],
  ['32-hex bare token', H32],
  ['24-hex bare token', H24],
  ['uaid header value', U],
  ['hex element id in CSS path', 'body>div#' + H32],
  ['uuid element id in CSS path', 'body>div#' + U],
  ['textHeadSample pct-encoded', 'data=%7B%22sessionMap%22%3A%7B%22' + S1 + '%22%3A%7B%7D%7D%7D'],
];

console.log('## capture engine identifiers');
for (const k of Object.keys(cap)) if (/suppress|Engine|Text|Url/i.test(k)) console.log('   export: ' + k);

const eng = typeof cap.createSuppressEngine === 'function' ? cap.createSuppressEngine() : null;
console.log('   engine created: ' + !!eng);
console.log('');
console.log('| case | capture suppressText changed? | after capture contains secret? |');
console.log('|---|---|---|');
for (const [label, text] of cases) {
  let out = text, err = null;
  try { out = eng && eng.suppressText ? eng.suppressText(text) : (cap.suppressTextSecrets ? cap.suppressTextSecrets(text) : text); } catch (e) { err = String(e && e.message); }
  const changed = out !== text;
  const secs = [S1, H32, H24, U].filter((s) => out.includes(s));
  console.log(`| ${label} | ${err ? 'ERR ' + err : changed ? 'CHANGED' : 'pass-through'} | ${secs.length ? '**YES (' + secs.join(',') + ')**' : 'no'} |`);
}
