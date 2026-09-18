/* R9b：兜底幂等性（生产产物 vs 同 pass 重放）——按「同 file 同 opts 应用两次」严格判定。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { SB } = require('./lib.js');
const redaction = require(path.join(SB, 'dist/src/organize/redaction.js'));

// 取最近一个 R9 run（含 HEAD 产物）
const tmp = os.tmpdir();
const cands = fs.readdirSync(tmp).filter((d) => d.startsWith('ac-r9-')).map((d) => path.join(tmp, d)).sort();
const runDir = cands.length ? path.join(cands[cands.length - 1], fs.readdirSync(cands[cands.length - 1])[0]) : null;
if (!runDir) { console.log('no run found'); process.exit(1); }
const analysisDir = path.join(runDir, 'analysis');

const files = [];
const walk = (d, rel) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walk(p, r);
    else files.push(r);
  }
};
walk(analysisDir, '');
let changed = 0, entries = 0;
for (const rel of files) {
  if (!/\.(json|ndjson)$/.test(rel)) continue;
  const text = fs.readFileSync(path.join(analysisDir, rel), 'utf8');
  const isNd = rel.endsWith('.ndjson');
  const doc = isNd ? { rows: text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)) } : JSON.parse(text);
  const eng = redaction.createRedactionEngine(redaction.loadRedactionRules({ env: {} }));
  // 按生产实际 opts（逐文件核 evidence.ts: pending 的 fallbackMedium 与调用点）
  let opts = {};
  if (rel === 'evidence/body-digests.ndjson' || rel === 'evidence/net-ws.ndjson' || rel === 'evidence/downloads.ndjson') {
    opts = { userDataKeys: true, headerKeys: true, fallbackMedium: 'netBody' };
  } else if (rel === 'evidence/actions.ndjson' || rel === 'evidence/network.ndjson' || rel === 'evidence/page-states.ndjson') {
    opts = { userDataKeys: true, headerKeys: true };   // fallbackMedium 缺省 → struct
  } else if (/^evidence\/structs\//.test(rel)) {
    opts = { userDataKeys: true, headerKeys: false };  // fallbackMedium 缺省 → struct
  }
  eng.redactDoc(doc, rel, opts);
  const after = isNd ? JSON.stringify(doc.rows) : JSON.stringify(doc);
  const before = isNd ? JSON.stringify(JSON.parse('[' + text.split('\n').filter((l) => l.trim()).join(',') + ']')) : JSON.stringify(JSON.parse(text));
  if (after !== before) { changed++; console.log('  CHANGED:', rel, '| log=' + eng.log().length); }
  entries += eng.log().length;
}
console.log('重放（同 opts）变更文件数 =', changed, '| 重放台账条目 =', entries);
