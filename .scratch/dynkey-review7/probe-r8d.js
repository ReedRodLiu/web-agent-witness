/** rev7 R8d — which layer actually covers the q4/r4/s6 vectors? Focused ablation ladder. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');
const RED = path.join(L.DIST, 'src/organize/redaction.js');
const ORIG = fs.readFileSync(RED).toString();
const H = () => crypto.createHash('sha256').update(fs.readFileSync(RED)).digest('hex');
const ORIG_H = crypto.createHash('sha256').update(Buffer.from(ORIG)).digest('hex');
const rep = (s, a, b) => { if (!s.includes(a)) throw new Error('anchor miss: ' + JSON.stringify(a.slice(0, 50))); return s.split(a).join(b); };

const P = {
  dataset: (s) => rep(s, "out = out.replace(/\\[\\s*'([^']{1,200})'\\s*\\]/g,", "out = out.replace(/\\[\\s*'(x{0})'\\s*\\]/g,"),
  family: (s) => rep(s, 'const genericNameTokenRule = (k, medium) => {', 'const genericNameTokenRule = (k, medium) => { return null;'),
  fallback: (s) => rep(s, "const scrubOn = medium === 'netBody' || PATH_LIKE_KEYS.has(key);", 'const scrubOn = false;'),
  singleq: (s) => rep(s, "if (text.includes(\"'\")) {", 'if (false) {'),
  adjacent: (s) => rep(s, 'out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\\s+[A-Za-z_:][-A-Za-z0-9_:.]*\\s*=)/g, (m, k, rest) => {\n            const r = genericNameTokenRule(k, medium);', 'out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\\s+[A-Za-z_:][-A-Za-z0-9_:.]*\\s*=)/g, (m, k, rest) => {\n            const r = null;'),
  quotekey: (s) => rep(s, 'out = out.replace(/"((?:[^"\\\\]|\\\\.){1,120})"\\s*:/g, (m, k) => {', 'out = out.replace(/(?!x)x/g, (m, k) => {'),
  xmlblock: (s) => rep(s, "out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})>/g, (m, k) => {
            const r = genericNameTokenRule(k, medium);", "out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})>/g, (m, k) => {
            const r = null;"),
  yamlblock: (s) => rep(s, "out = out.replace(/(^|\\n)([ \\t-]*)([A-Za-z0-9_\"'$][^\\s:=\\n]{5,200})(\\s*[:=])/g, (m, pre, indent, k, sep) => {\n            const bare = k.replace(/^[\"']|[\"']$/g, '');", "out = out.replace(/(^|\\n)([ \\t-]*)([A-Za-z0-9_\"'$][^\\s:=\\n]{5,200})(\\s*[:=])/g, (m, pre, indent, k, sep) => {\n            return m; const bare = k.replace(/^[\"']|[\"']$/g, '');"),
  seg1: (s) => rep(s, 'const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length > 0);', 'const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length >= 2);'),
};

const VEC = [
  ['datasetsq', "el.dataset['RqS2xK2mVpR4t']", 'RqS2xK2mVpR4t'],
  ['xmlattr', '<RqS3xK2mVpR4t attr="1"></RqS3xK2mVpR4t>', 'RqS3xK2mVpR4t'],
  ['yaml', 'RqS4xK2mVpR4t: 1', 'RqS4xK2mVpR4t'],
  ['singlequote-json', "{'sessionMap':{'RqS1xK2mVpR4t':{}}}", 'RqS1xK2mVpR4t'],
  ['onechar-seg', '{"配.RqS5xK2mVpR4t":1}', 'RqS5xK2mVpR4t'],
];

function run(label, patchNames) {
  let s = ORIG;
  for (const n of patchNames) s = P[n](s);
  fs.writeFileSync(RED, s);
  for (const k of Object.keys(require.cache)) if (/dynkey-review7/.test(k)) delete require.cache[k];
  const res = [];
  for (const [n, text, sec] of VEC) {
    const eng = L.engine();
    const d = { render: { payload: { text } } };
    eng.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
    const out = JSON.stringify(d.render.payload.text);
    res.push(n + '=' + (out.includes(sec) ? 'LEAK' : (out.includes(L.fp(sec)) ? 'proxy' : 'other')));
  }
  fs.writeFileSync(RED, ORIG);
  console.log(label.padEnd(46) + res.join('  '));
}

console.log('restore baseline hash: ' + (H() === ORIG_H));
run('HEAD', []);
for (const n of ['dataset', 'family', 'adjacent', 'singleq', 'quotekey', 'xmlblock', 'yamlblock', 'seg1', 'fallback']) run('only ' + n, [n]);
run('ALL of dataset/family/adjacent/singleq/xmlblock/yamlblock', ['dataset', 'family', 'adjacent', 'singleq', 'xmlblock', 'yamlblock']);
run('  + quotekey', ['dataset', 'family', 'adjacent', 'singleq', 'xmlblock', 'yamlblock', 'quotekey']);
run('  + quotekey + fallback', ['dataset', 'family', 'adjacent', 'singleq', 'xmlblock', 'yamlblock', 'quotekey', 'fallback']);
console.log('final restore: ' + (H() === ORIG_H));
