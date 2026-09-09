'use strict';
const fs = require('fs');
const path = require('path');
const cd = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/23-resultunobserved-09-linkage/out/compare/';
const expDir = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/19-result-snapshot-protection/out/experiments/runs';
const runsDir = 'D:/development/网页采集/.scratch/v1-roadmap/prototypes/19-result-snapshot-protection/out';
const idx = {};
for (const f of fs.readdirSync(expDir).filter((x) => x.endsWith('.json'))) {
  const m = JSON.parse(fs.readFileSync(path.join(expDir, f), 'utf8'));
  idx[m.runId] = m;
}
const rows = [];
const changed = [];
function reasonOf(r) {
  if (!r.changed) return '无变化';
  const ev = r.changeList[0] && r.changeList[0].evidence;
  return ev ? ev.via : '?';
}
const knownRunIds = new Set(Object.keys(idx).concat(['run-2026-09-05T11-04-04-a9ce', 'run-2026-09-06T00-20-57-211e', 'run-2026-09-05T05-56-39-7ed0']));
for (const f of fs.readdirSync(cd).filter((x) => x.endsWith('.json') && x !== 'summary.json' && x !== 'window-measurement.json')) {
  const r = JSON.parse(fs.readFileSync(cd + f, 'utf8'));
  if (!knownRunIds.has(r.runId)) continue; // 跳过 stale/无效对照文件
  const meta = idx[r.runId] || {};
  const tlCandidates = [path.join(runsDir, r.runId, 'raw', 'timeline.ndjson'), path.join('D:/development/网页采集/out', r.runId, 'raw', 'timeline.ndjson')];
  const tlPath = tlCandidates.find((p) => fs.existsSync(p));
  const lines = fs.readFileSync(tlPath, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  const hasAnchor = lines.some((x) => x.kind === 'snap.mark' && x.result && typeof x.result.bySubmitSeq === 'number');
  const hasDom = lines.some((x) => x.kind === 'snap.mark' && (x.why === 'dom-change' || x.why === 'after-response'));
  rows.push({ runId: r.runId, label: r.label, mech: meta.mech ? JSON.stringify(meta.mech) : '-', hasSubmit: r.hasSubmit, frozen: r.frozenResultUnobserved, ext: r.extendedResultUnobserved, changed: r.changed, reason: reasonOf(r), hasAnchor, hasDom });
  if (r.changed) changed.push(r.runId);
}
fs.writeFileSync(cd + '_report_rows.json', JSON.stringify(rows, null, 1));
console.log('总计', rows.length, '变化', changed.length);
console.log('变化 run 清单:', changed.join(', '));
const noChangeButAnchor = rows.filter((x) => !x.changed && x.hasAnchor);
console.log('含锚点但无变化(应无):', noChangeButAnchor.map((x) => x.runId).join(', ') || '无');
console.log('\n变化明细:');
for (const r of rows.filter((x) => x.changed)) console.log(r.runId, '|', r.label, '| mech', r.mech, '| f', r.frozen, '->e', r.ext, '| via', r.reason);
console.log('\n无变化但有 submit 的 run(真漏拍/无证据):');
for (const r of rows.filter((x) => x.hasSubmit && !x.changed)) console.log(r.runId, '|', r.label, '| mech', r.mech, '| f', r.frozen, '| anchor', r.hasAnchor, '| dom', r.hasDom);
