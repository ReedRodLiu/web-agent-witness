/** rev7 trace — instrument the compiled engine to reveal the actual execution order for a JWT leaf. */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const RED = path.join(L.DIST, 'src/organize/redaction.js');
const ORIG = fs.readFileSync(RED).toString();
const crypto = require('crypto');
const ORIG_H = crypto.createHash('sha256').update(Buffer.from(ORIG)).digest('hex');

let s = ORIG;
s = s.replace('const pairScanned = scanInlineJsonPairs(node, medium, where, evidence);',
  'const pairScanned = scanInlineJsonPairs(node, medium, where, evidence); console.error("TRACE afterPairScan:", JSON.stringify(pairScanned));');
s = s.replace('const valued = applyValueRules(pairScanned, medium, where, evidence);',
  'const valued = applyValueRules(pairScanned, medium, where, evidence); console.error("TRACE afterValueRules:", JSON.stringify(valued));');
s = s.replace('const scrubOn = medium === \'netBody\' || PATH_LIKE_KEYS.has(key);',
  'const scrubOn = medium === \'netBody\' || PATH_LIKE_KEYS.has(key); console.error("TRACE scrubOn=" + scrubOn + " medium=" + medium + " key=" + key);');
if (s === ORIG) throw new Error('no trace injected');
fs.writeFileSync(RED, s);
for (const k of Object.keys(require.cache)) if (/dynkey-review7/.test(k)) delete require.cache[k];

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
const eng = L.engine();
const d = { x: JWT };
eng.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
console.error('RESULT', JSON.stringify(d.x), JSON.stringify(eng.log().map((e) => e.rule + ':' + e.valueFp)));

fs.writeFileSync(RED, ORIG);
console.error('restore: ' + (crypto.createHash('sha256').update(fs.readFileSync(RED)).digest('hex') === ORIG_H));
