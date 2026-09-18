/**
 * rev7 R8f — precise rule-path attribution: tag each KEY-OPAQUE call site with a unique id,
 * then report which layer actually covers each family vector. Also validates the 5
 * "redundant/equivalent survivor" claims of the implementation.
 * Usage: REV7_SB=<sandbox> node probe-r8f.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.js');
const RED = path.join(L.DIST, 'src/organize/redaction.js');
const ORIG = fs.readFileSync(RED).toString();
const ORIG_H = crypto.createHash('sha256').update(Buffer.from(ORIG)).digest('hex');

// tag sites by their unique surrounding expression
function tag(s) {
  const a = "if (isOpaqueKey(k))\n            return 'KEY-OPAQUE';\n        // 分段支";
  const b = "if (isOpaqueKey(k))\n            return 'KEY-OPAQUE';\n        return keySegmentRule(k, medium);";
  const c = "if (isOpaqueKey(seg))\n                return 'KEY-OPAQUE';";
  const d = "if (/^[A-Za-z0-9]+$/.test(k) && isOpaqueKey(k))\n            return 'KEY-OPAQUE';";
  const e = "if (/^[A-Za-z0-9]+$/.test(seg) && isOpaqueKey(seg))\n                return 'KEY-OPAQUE';";
  const f = "recordKeyRename(medium, where, 'KEY-OPAQUE', tok, evidence);";
  for (const [x, id] of [[a, 'KDYN'], [b, 'KNAME'], [c, 'KSEG'], [d, 'KGEN'], [e, 'KGENSEG'], [f, 'KSCRUB']]) {
    if (!s.includes(x)) throw new Error('anchor miss ' + id);
    s = s.split(x).join(x.replace("'KEY-OPAQUE'", "'" + id + "'"));
  }
  return s;
}
fs.writeFileSync(RED, tag(ORIG));
for (const k of Object.keys(require.cache)) if (/dynkey-review7/.test(k)) delete require.cache[k];

const VEC = [
  ['plain-json-key (netBody text)', '{"sessionMap":{"RqT9xK2mVpR4t":{}}}', 'RqT9xK2mVpR4t', { userDataKeys: true, fallbackMedium: 'netBody' }, 'evidence/net-ws.ndjson'],
  ['singlequote-json', "{'sessionMap':{'RqT1xK2mVpR4t':{}}}", 'RqT1xK2mVpR4t', { userDataKeys: true, fallbackMedium: 'netBody' }, 'evidence/net-ws.ndjson'],
  ['dataset-computed', "{['RqT2xK2mVpR4t']:1}", 'RqT2xK2mVpR4t', { userDataKeys: true, fallbackMedium: 'netBody' }, 'evidence/net-ws.ndjson'],
  ['xml-with-attrs', '<RqT3xK2mVpR4t attr="1">x</RqT3xK2mVpR4t>', 'RqT3xK2mVpR4t', { userDataKeys: true, fallbackMedium: 'netBody' }, 'evidence/net-ws.ndjson'],
  ['yaml-key', 'RqT4xK2mVpR4t: 1', 'RqT4xK2mVpR4t', { userDataKeys: true, fallbackMedium: 'netBody' }, 'evidence/net-ws.ndjson'],
  ['onechar-seg (prefix 配.)', '{"配.RqT5xK2mVpR4t":1}', 'RqT5xK2mVpR4t', { userDataKeys: true, fallbackMedium: 'netBody' }, 'evidence/net-ws.ndjson'],
  ['JSON pointer multi-seg', '{"$ref":"#/defs/RqT6xK2mVpR4t"}', 'RqT6xK2mVpR4t', { userDataKeys: true, fallbackMedium: 'netBody' }, 'evidence/net-ws.ndjson'],
  ['CSS path seg in path field', 'body>div#RqT7xK2mVpR4t', 'RqT7xK2mVpR4t', { fallbackMedium: 'struct' }, 'coverage.json'],
  ['single-quote VALUE-anchored (k=t)', "{'token':'RqT8xK2mVpR4t'}", 'RqT8xK2mVpR4t', { userDataKeys: true, fallbackMedium: 'netBody' }, 'evidence/net-ws.ndjson'],
];
console.log('| vector | verdict | layer(s) that fired |');
console.log('|---|---|---|');
for (const [n, text, sec, opts, file] of VEC) {
  const eng = L.engine();
  const d = { render: { payload: { text } }, path: text };
  eng.redactDoc(d, file, opts);
  const out = JSON.stringify(d).includes(sec);
  const layers = [...new Set(eng.log().map((e) => e.rule))].join('+') || '-';
  console.log(`| ${n} | ${out ? '**LEAK**' : 'clean'} | ${layers} |`);
}

// --- ablate the quoted-key rename (the layer that covers most text key forms) ---
const qk = (s) => s.replace('out = out.replace(/"((?:[^"\\\\]|\\\\.){1,120})"\\s*:/g, (m, k) => {', 'out = out.replace(/(?!x)x/g, (m, k) => {');
console.log('\n(quoted-key rename layer present: ' + ORIG.includes('out = out.replace(/"((?:[^"\\\\]|\\\\.){1,120})"\\s*:/g, (m, k) => {') + ')');

fs.writeFileSync(RED, ORIG);
console.log('\nrestore: ' + (crypto.createHash('sha256').update(fs.readFileSync(RED)).digest('hex') === ORIG_H));
