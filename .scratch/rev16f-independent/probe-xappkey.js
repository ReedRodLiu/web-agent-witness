/** x-app-key header leakage: OLD (30cd06f) vs NEW (a28d982) engine, through redactDoc headerKeys path. */
const path = require('path');
const S = 'XAPPKEY_' + 'f'.repeat(16);
const builds = {
  OLD: 'D:/development/wb-wt/rev-16d/dist',
  NEW: 'D:/development/网页采集/dist',
};
for (const [label, dist] of Object.entries(builds)) {
  const { createRedactionEngine, loadRedactionRules } = require(path.join(dist, 'src', 'organize', 'redaction.js'));
  const rootDir = dist.replace(/[\\/]dist$/, '');
  const eng = createRedactionEngine(loadRedactionRules({ rootDir }));
  const doc = { rows: [{ headers: { 'x-app-key': S, 'x-custom': 'ok' } }] };
  eng.redactDoc(doc, 'evidence/network.ndjson', { userDataKeys: true, headerKeys: true });
  const h = doc.rows[0].headers;
  console.log(label + '  x-app-key=' + h['x-app-key'] + '  x-custom=' + h['x-custom'] + '  leak=' + JSON.stringify(doc).includes(S));
}
