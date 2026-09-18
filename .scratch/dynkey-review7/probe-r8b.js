/**
 * rev7 R8b — independent recheck of the 5 "redundant / equivalent" survivors,
 * plus targeted combined mutations (family rule off + fallback off).
 * Usage: REV7_SB=<sandbox> node probe-r8b.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const L = require('./lib.js');

const RED = path.join(L.DIST, 'src/organize/redaction.js');
const ORIG = fs.readFileSync(RED);
const H = (b) => crypto.createHash('sha256').update(b).digest('hex');
const ORIG_H = H(ORIG);
const SF = (s) => s.toString();
const rep = (s, a, b) => { if (!s.includes(a)) throw new Error('anchor miss: ' + a.slice(0, 60)); return s.split(a).join(b); };

const OFF_SINGLEQ = (s) => rep(s, "if (text.includes(\"'\")) {", 'if (false) {');
const OFF_FAMILY = (s) => rep(s, 'const genericNameTokenRule = (k, medium) => {', 'const genericNameTokenRule = (k, medium) => { return null;');
const OFF_FALLBACK = (s) => rep(s, "const scrubOn = medium === 'netBody' || PATH_LIKE_KEYS.has(key);", 'const scrubOn = false;');
const OFF_Q4 = (s) => rep(s, "out = out.replace(/\\[\\s*'([^']{1,200})'\\s*\\]/g,", "out = out.replace(/\\[\\s*'(x{0})'\\s*\\]/g,");
const OFF_S6 = (s) => rep(s, 'out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\\s+[A-Za-z_:][-A-Za-z0-9_:.]*\\s*=)/g, (m, k, rest) => {\n            const r = genericNameTokenRule(k, medium);', 'out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\\s+[A-Za-z_:][-A-Za-z0-9_:.]*\\s*=)/g, (m, k, rest) => {\n            const r = null;');
const SEG2_TO_1 = (s) => rep(s, 'const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length > 0);', 'const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length >= 1);');
const SEG2_TO_2 = (s) => rep(s, 'const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length > 0);', 'const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length >= 2);');

function runSuite() {
  const r = spawnSync(process.execPath, ['--test', 'dist/tests/redaction-dynamic-key.test.js'], { cwd: L.SB, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(out.replace(/ℹ/g, '#'));
  const fails = [...new Set(out.split('\n').filter((l) => /AssertionError/.test(l)).map((l) => l.trim().slice(0, 110)))];
  return { pass: m ? +m[1] : -1, fail: m ? +m[2] : -1, fails };
}

/** run an ad-hoc vector through the engine under a given patch state */
function vectorCheck(label, patches, docs) {
  const s = patches.reduce((acc, f) => f(acc), SF(ORIG));
  fs.writeFileSync(RED, s);
  for (const k of Object.keys(require.cache)) if (k.includes('dynkey-review7')) delete require.cache[k];
  const out = [];
  for (const [name, doc, file, opts, secrets] of docs) {
    const eng = L.engine();
    eng.redactDoc(doc, file, opts);
    const txt = JSON.stringify(doc);
    out.push(`${name}=${secrets.some((x) => txt.includes(x)) ? 'LEAK' : 'clean'}`);
  }
  fs.writeFileSync(RED, ORIG);
  return { label, out: out.join(' ') };
}

const mk = (v) => ({ render: { payload: { text: v } } });

console.log('== state: byte restore == ' + (H(fs.readFileSync(RED)) === ORIG_H));

const VECTORS = [
  ['single-quote pseudo JSON', mk("{'sessionMap':{'RqS1xK2mVpR4t':{}}}"), 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, ['RqS1xK2mVpR4t']],
  ['dataset [\'x\']', mk("el.dataset['RqS2xK2mVpR4t']"), 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, ['RqS2xK2mVpR4t']],
  ['XML element name', mk('<RqS3xK2mVpR4t attr="1"></RqS3xK2mVpR4t>'), 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, ['RqS3xK2mVpR4t']],
  ['YAML key', mk('RqS4xK2mVpR4t: 1'), 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, ['RqS4xK2mVpR4t']],
  ['single-char prefix segment', mk('{"配.RqS5xK2mVpR4t":1}'), 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' }, ['RqS5xK2mVpR4t']],
];

console.log('\n== single layers ==');
console.log(JSON.stringify(vectorCheck('HEAD', [], VECTORS)));
console.log(JSON.stringify(vectorCheck('m3 single-quote off only', [OFF_SINGLEQ], VECTORS)));
console.log(JSON.stringify(vectorCheck('r4 syntax-family off only', [OFF_FAMILY], VECTORS)));
console.log(JSON.stringify(vectorCheck('q4 dataset-family off only', [OFF_Q4], VECTORS)));
console.log(JSON.stringify(vectorCheck('s6 adjacent-family off only', [OFF_S6], VECTORS)));
console.log(JSON.stringify(vectorCheck('t1 fallback off only', [OFF_FALLBACK], VECTORS)));

console.log('\n== combined (family + fallback; the real redundancy question) ==');
console.log(JSON.stringify(vectorCheck('m3 + t1', [OFF_SINGLEQ, OFF_FALLBACK], VECTORS)));
console.log(JSON.stringify(vectorCheck('r4 + t1', [OFF_FAMILY, OFF_FALLBACK], VECTORS)));
console.log(JSON.stringify(vectorCheck('q4 + t1', [OFF_Q4, OFF_FALLBACK], VECTORS)));
console.log(JSON.stringify(vectorCheck('s6 + t1', [OFF_S6, OFF_FALLBACK], VECTORS)));
console.log(JSON.stringify(vectorCheck('r4 + q4 + s6 + t1', [OFF_FAMILY, OFF_Q4, OFF_S6, OFF_FALLBACK], VECTORS)));

console.log('\n== s5 equivalence (segment filter >=2 vs >=1) ==');
fs.writeFileSync(RED, SEG2_TO_1(SF(ORIG)));
let r1 = runSuite();
fs.writeFileSync(RED, SEG2_TO_2(SF(ORIG)));
let r2 = runSuite();
fs.writeFileSync(RED, ORIG);
console.log('filter>=1: pass=' + r1.pass + ' fail=' + r1.fail + ' | filter>=2: pass=' + r2.pass + ' fail=' + r2.fail);
console.log('restore: ' + (H(fs.readFileSync(RED)) === ORIG_H));
