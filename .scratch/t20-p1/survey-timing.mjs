// .scratch/t20-p1/survey-timing.mjs — 量化 policy-completeness.test.ts 的 survey() 扫描成本
// 逐行复刻 tests/policy-completeness.test.ts 的 findRuns（depth ≤ 5），分别对
//   roots = ['.scratch', os.tmpdir()]
// 计时，并统计「被 findRuns 命中的 run 目录数」与「访问过的目录条目数」。
// 只读；不删任何东西。用法: node .scratch/t20-p1/survey-timing.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';

let dirsVisited = 0;
let entriesVisited = 0;

function findRuns(root, out = [], depth = 0) {
  if (depth > 5) return out;
  let ents;
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  dirsVisited++;
  entriesVisited += ents.length;
  for (const e of ents) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) {
      if (fs.existsSync(path.join(p, 'analysis', 'index.json'))) out.push(p);
      else findRuns(p, out, depth + 1);
    }
  }
  return out;
}

for (const root of ['.scratch', os.tmpdir()]) {
  const t0 = Date.now();
  const runs = findRuns(root);
  const ms = Date.now() - t0;
  // 抽样统计：这些 run 里有多少是「现行 schema」（有 analysis/index.json 且 kind=b-archive.index 且有非空 overview）
  let current = 0;
  for (const r of runs.slice(0, 300)) {
    try {
      const idx = JSON.parse(fs.readFileSync(path.join(r, 'analysis', 'index.json'), 'utf8'));
      if (idx.kind === 'b-archive.index' && idx.overview && Object.keys(idx.overview).length > 0) current++;
    } catch { /* skip */ }
  }
  console.log(JSON.stringify({
    root, scanMs: ms, runsFound: runs.length, currentSchemaRuns: current,
    dirsVisitedSoFar: dirsVisited, entriesVisitedSoFar: entriesVisited,
  }));
}
