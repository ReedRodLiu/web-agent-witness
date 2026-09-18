/** rev7 R8e — report WHICH rule covers each family vector under each ablation (rule id, not just verdict). */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');
const RED = path.join(L.DIST, 'src/organize/redaction.js');
const ORIG = fs.readFileSync(RED).toString();
const ORIG_H = crypto.createHash('sha256').update(Buffer.from(ORIG)).digest('hex');
const rep = (s, a, b) => { if (!s.includes(a)) throw new Error('anchor miss: ' + JSON.stringify(a.slice(0, 60))); return s.split(a).join(b); };

const P = {
  singleq: (s) => rep(s, "if (text.includes(\"'\")) {", 'if (false) {'),
  dataset: (s) => rep(s, "out = out.replace(/\\[\\s*'([^']{1,200})'\\s*\\]/g,", "out = out.replace(/\\[\\s*'(x{0})'\\s*\\]/g,"),
  adjacent: (s) => rep(s, 'out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\\s+[A-Za-z_:][-A-Za-z0-9_:.]*\\s*=)/g, (m, k, rest) => {\n            const r = genericNameTokenRule(k, medium);', 'out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})(\\s+[A-Za-z_:][-A-Za-z0-9_:.]*\\s*=)/g, (m, k, rest) => {\n            const r = null;'),
  xmlonly: (s) => rep(s, "out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})>/g, (m, k) => {\n            const r = genericNameTokenRule(k, medium);", "out = out.replace(/<([A-Za-z_][A-Za-z0-9_.:-]{5,200})>/g, (m, k) => {\n            const r = null;"),
  yaml: (s) => rep(s, "out = out.replace(/(^|\\n)([ \\t-]*)([A-Za-z0-9_\"'$][^\\s:=\\n]{5,200})(\\s*[:=])/g, (m, pre, indent, k, sep) => {\n            const bare = k.replace(/^[\"']|[\"']$/g, '');", "out = out.replace(/(^|\\n)([ \\t-]*)([A-Za-z0-9_\"'$][^\\s:=\\n]{5,200})(\\s*[:=])/g, (m, pre, indent, k, sep) => {\n            return m;"),
  family: (s) => rep(s, 'const genericNameTokenRule = (k, medium) => {', 'const genericNameTokenRule = (k, medium) => { return null;'),
  fallback: (s) => rep(s, "const scrubOn = medium === 'netBody' || PATH_LIKE_KEYS.has(key);", 'const scrubOn = false;'),
  quotekey: (s) => rep(s, 'out = out.replace(/"((?:[^"\\\\]|\\\\.){1,120})"\\s*:/g, (m, k) => {', 'out = out.replace(/(?!x)x/g, (m, k) => {'),
  seg1: (s) => rep(s, 'const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length > 0);', 'const segs = k.split(/[\\[\\]\\._\\-$:\\s]+/).filter((s) => s.length >= 2);'),
};

const VEC = [
  ['dataset-single-quote', "el.dataset['RqS2xK2mVpR4t']", 'RqS2xK2mVpR4t'],
  ['dataset-computed', "{['RqS2xK2mVpR4t']:1}", 'RqS2xK2mVpR4t'],
  ['xml-with-attrs', '<RqS3xK2mVpR4t attr="1">x</RqS3xK2mVpR4t>', 'RqS3xK2mVpR4t'],
  ['xml-plain-pair', '<RqS3xK2mVpR4t></RqS3xK2mVpR4t>', 'RqS3xK2mVpR4t'],
  ['yaml-key', 'RqS4xK2mVpR4t: 1', 'RqS4xK2mVpR4t'],
  ['singlequote-json', "{'sessionMap':{'RqS1xK2mVpR4t':{}}}", 'RqS1xK2mVpR4t'],
  ['onechar-seg', '{"配.RqS5xK2mVpR4t":1}', 'RqS5xK2mVpR4t'],
  ['plain-json-key', '{"sessionMap":{"RqS6xK2mVpR4t":{}}}', 'RqS6xK2mVpR4t'],
];

function run(label, patchNames) {
  let s = ORIG;
  for (const n of patchNames) s = P[n](s);
  fs.writeFileSync(RED, s);
  for (const k of Object.keys(require.cache)) if (/dynkey-review7/.test(k)) delete require.cache[k];
  const parts = [];
  for (const [n, text, sec] of VEC) {
    const eng = L.engine();
    const d = { render: { payload: { text } } };
    try {
      eng.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
      const out = JSON.stringify(d.render.payload.text);
      const rules = [...new Set(eng.log().map((e) => e.rule))].join('+') || '-';
      parts.push(n + ':' + (out.includes(sec) ? 'LEAK' : (out.includes(L.fp(sec)) ? 'proxy(' + rules + ')' : 'other(' + rules + ')')));
    } catch (e) { parts.push(n + ':ERR(' + e.message.slice(0, 20) + ')'); }
  }
  fs.writeFileSync(RED, ORIG);
  console.log('### ' + label + '\n   ' + parts.join('\n   '));
}

console.log('baseline hash ok: ' + (crypto.createHash('sha256').update(fs.readFileSync(RED)).digest('hex') === ORIG_H));
run('HEAD', []);
run('ablate dataset-quote family', ['dataset']);
run('ablate genericNameTokenRule (whole family)', ['family']);
run('ablate XML element-name rules', ['xmlonly']);
run('ablate XML adjacent (attrs) rule', ['adjacent']);
run('ablate YAML/TOML rule', ['yaml']);
run('ablate single-quote pair branch', ['singleq']);
run('ablate quoted-key rename', ['quotekey']);
run('ablate segment filter (>=2)', ['seg1']);
run('ablate fallback', ['fallback']);
run('ablate family + fallback', ['family', 'fallback']);
run('ablate ALL family-ish + fallback', ['family', 'dataset', 'xmlonly', 'adjacent', 'yaml', 'quotekey', 'singleq', 'fallback']);
console.log('final restore: ' + (crypto.createHash('sha256').update(fs.readFileSync(RED)).digest('hex') === ORIG_H));
