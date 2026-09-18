/* R2f: capture-time targetUrl handling + escaped-key reachability realism check */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');
const fp = L.fp;
const TOK = 'Zq7xK2mVpR4t';

// ---- 1) capture-time suppressRow on meta.session row (targetUrl field)
const { suppressRow, createSuppressEngine } = require(path.join(L.SB, 'dist/src/capture/suppress.js'));
const engine = createSuppressEngine();
const row = { v: 1, seq: 1, kind: 'meta.session', ts: 1, recv: 1, page: { url: 'https://x/login?token=' + TOK }, runId: 'r', targetUrl: 'https://x/login?token=' + TOK, startedAt: 1, tool: {}, mode: 'demo' };
suppressRow(row, engine);
console.log('=== capture-time suppressRow ===');
console.log('  page.url  =', row.page.url);
console.log('  targetUrl =', row.targetUrl, row.targetUrl.includes(TOK) ? '  <-- 未阻断' : '  (blocked)');

// ---- 2) escaped-key realism: object path vs text path for escaped ASCII + non-ASCII keys
const { redaction } = L.loadModules();
const eng = () => redaction.createRedactionEngine(redaction.loadRedactionRules({ env: {} }));
function textCase(text) {
  const e = eng(); const d = { rows: [{ payload: { text } }] };
  e.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  return d.rows[0].payload.text;
}
console.log('\n=== escaped forms in TEXT path ===');
const cases = [
  ['plain ASCII key (control)', '42{"jsessionid":"' + TOK + '"}'],
  ['\\u-escaped ASCII key', '42{"jses\\u0073ionid":"' + TOK + '"}'],
  ['\\u-escaped CJK key (PHP ensure_ascii default)', '42{"\\u5bc6\\u94a5":"' + TOK + '"}'],
  ['\\u-escaped valued item of plain key', '42{"jsessionid":"\\u5bc6\\u94a5' + '"}'],
  ['object control: escaped CJK key parsed', null],
];
for (const [label, text] of cases) {
  if (text == null) continue;
  const r = textCase(text);
  console.log((r.includes(TOK) ? 'LEAK' : 'ok  ') + ' | ' + label + '  →  ' + r.slice(0, 120));
}
{
  const e = eng();
  const d = { rows: [{ payload: { text: JSON.stringify({ '\u5bc6\u94a5': TOK }) } }] };
  e.redactDoc(d, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  console.log('  (object control with parsed CJK key 密钥):', d.rows[0].payload.text.includes(TOK) ? 'LEAK (key not in English wordlist)' : 'ok');
}
fs.writeFileSync(path.join(__dirname, 'r2f.out'), 'done');
