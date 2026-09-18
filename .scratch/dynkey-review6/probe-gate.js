/* R2g: capture-time gating test — apply the real capture-time suppression to each candidate
   vector BEFORE the export-time pass, to kill false positives. */
'use strict';
const path = require('path');
const L = require('./lib.js');
const C = require(path.join(L.SB, 'dist/src/capture/suppress.js'));
const { redaction } = L.loadModules();
const fp = L.fp;
const eng = () => redaction.createRedactionEngine(redaction.loadRedactionRules({ env: {} }));

const engine = C.createSuppressEngine();
const S = 'Zq7xK2mVpR4t';

const V = {
  escKey:       { s: S, text: '42{"jses\\u0073ionid":"' + S + '"}', how: 'wsFrame' },
  escKeyCJK:    { s: S, text: '42{"\\u5bc6\\u94a5":"' + S + '"}', how: 'wsFrame' },
  escKeyHex:    { s: S, text: '{"\\x6a\\x73\\x65\\x73\\x73\\x69\\x6f\\x6e\\x69\\x64":"' + S + '"}', how: 'wsFrame' },
  iniSection:   { s: S, text: '[' + S + ']\nuser = sa', how: 'wsFrame' },
  tomlQuoted:   { s: S, text: '"' + S + '" = 1', how: 'wsFrame' },
  ptrMulti:     { s: S, text: '{"$ref":"#/defs/' + S + '"}', how: 'wsFrame' },
  nameStar:     { s: S, text: "Content-Disposition: form-data; name*=UTF-8''" + S, how: 'wsFrame' },
  nestedTwice:  { s: S, text: 'https://f.local/redir?u=' + encodeURIComponent(encodeURIComponent('https://i.local/a?' + S + '=1')), how: 'wsFrame' },
  hdrSession:   { s: S, text: 'Set-Cookie: jsessionid=' + S + '; Path=/', how: 'wsFrame' },
  hdrCookie:    { s: S, text: 'Cookie: jsessionid=' + S, how: 'wsFrame' },
  hdrApiKey:    { s: S, text: 'x-api-key: ' + S, how: 'wsFrame' },
  cfgSecret:    { s: S, text: 'cfg secret=' + S, how: 'wsFrame' },
  b64Val:       { s: S, text: 'token=Ab+/CdEf12=', how: 'wsFrame' },
  urlPathSeg:   { s: S, text: '', how: 'url', url: 'https://fixture.local/detail/' + S },
  urlPathQuery: { s: S, text: '', how: 'url', url: 'https://fixture.local/detail/' + S + '?a=1' },
  dlFilename:   { s: S, text: '', how: 'filename', name: S + '.zip' },
};

console.log('=== 生产链路两段门控：capture-time 阻断 → export-time 脱敏 ===');
console.log('vector'.padEnd(14), 'capture-time'.padEnd(14), 'export-only(HEAD)'.padEnd(20), 'production verdict');
const out = [];
for (const [name, v] of Object.entries(V)) {
  let afterCapture = v.text;
  let capBlocked = false;
  if (v.how === 'wsFrame') {
    afterCapture = engine.suppressText(v.text);
    capBlocked = !afterCapture.includes(v.s);
  } else if (v.how === 'url') {
    afterCapture = engine.suppressUrl(v.url);
    capBlocked = !afterCapture.includes(v.s);
  } else if (v.how === 'filename') {
    // capture-side preview redaction (download.ts previewRedactedFilename) — approximate via suppressText
    afterCapture = engine.suppressText(v.name);
    capBlocked = !afterCapture.includes(v.s);
  }
  // export-time pass on the post-capture text
  const e = eng();
  const doc = { rows: [{ payload: { text: afterCapture } }] };
  e.redactDoc(doc, 'evidence/net-ws.ndjson', { userDataKeys: true, fallbackMedium: 'netBody' });
  const afterExport = doc.rows[0].payload.text;
  const exportLeak = afterExport.includes(v.s);
  const verdict = capBlocked ? 'neutralized@capture' : (exportLeak ? 'LEAK (production-reachable)' : 'clean@export');
  out.push({ name, capBlocked, exportLeak, verdict });
  console.log(name.padEnd(14), (capBlocked ? 'BLOCKED' : 'pass-through').padEnd(14), (exportLeak ? 'LEAK' : 'clean').padEnd(20), verdict);
}

console.log('\n=== 真实生产可达清单（capture 放过 + export 放过）===');
for (const r of out.filter((x) => x.exportLeak && !x.capBlocked)) console.log('  * ' + r.name);

// also check digests.sample / declarative path (no capture-time involvement: raw body blob is scan-gated)
console.log('\n=== 注：raw body blob 的 capture 门控（suppressBlob，128KB cap + MIME）===');
{
  const buf = Buffer.from('{"data":{"sessionMap":{"' + S + '":{"sid":1}}}}', 'utf8');
  const r = engine.suppressBlob(buf, { prefix: 'body', ext: 'json', mime: 'application/json' });
  console.log('  body blob 含秘密:', r.toString().includes(S), '→', r.toString().slice(0, 120));
}
