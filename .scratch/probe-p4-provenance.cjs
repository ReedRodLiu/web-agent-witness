/* 探针6 (v2)：P4 三字段 provenance 运行时验证
 * 目的：不只读源码，用真实生产 run 校验 ——
 *  1) pages[].title 是否等于目标页 document.title（用户/目标系统内容）
 *  2) endpoints[].action 是否为 kind[actionName] 混合形态（枚举 + 目标页控件名）
 *  3) index.overview.note 是否恒为程序静态模板
 *
 * v2 修正：note 判据从「前缀白名单」改为「**模板骨架**比对」——
 *  白名单法会漏掉未登记的字面量（如启动期截断文案），产生假违例。
 *  v2 做法：把每个 note 的已知可变插值位（runId / 计数）归一后，
 *  与「源码字面量集合 + 模板归一形态」比对，并额外输出未命中样本原文，
 *  使证据可人工复核而非依赖我自己的枚举完备性。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

function findRuns(root, out = [], depth = 0) {
  if (depth > 4) return out;
  let ents;
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) {
      if (fs.existsSync(path.join(p, 'analysis', 'index.json'))) out.push(p);
      else findRuns(p, out, depth + 1);
    }
  }
  return out;
}

const roots = ['.scratch', path.join(os.tmpdir())];
const runs = [];
for (const r of roots) runs.push(...findRuns(r));
console.log('发现 run 数:', runs.length);

// ── 源码字面量（organize-cli.ts:704-725 + timeline/repair.ts）──
// 判据：note 必须是「纯静态字面量」或「静态字面量 + 已知程序变量（runId/计数）」
const STATIC_FRAGMENTS = [
  '时间线由崩溃安全网补写封口',
  '时间线被采集进程如实标注为降级',
  '时间线没有 meta.seal 末行',
  '启动窗口内收到结束信号',
];

// 归一化：抹掉程序变量位（runId 形态、纯数字计数），只留模板骨架
// 若归一后仍不等于任何已知字面量 → 真的出现了解释不了的文本
const norm = (s) =>
  s
    .replace(/run-[\w:.-]+/g, '<RUNID>')
    .replace(/\d+/g, '<N>')
    .trim();

function isStaticTemplate(n) {
  const hit = STATIC_FRAGMENTS.some((f) => n.includes(f));
  if (!hit) return false;
  // 额外断言：整串必须由「已知字面量 + 标点 + 程序变量」构成，
  // 不允许出现任何未被已知字面量覆盖的中文连续片段（≥2 汉字）
  const stripped = STATIC_FRAGMENTS.reduce((acc, f) => acc.split(f).join(''), n);
  const unknownCjkRuns = stripped.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  return unknownCjkRuns.length === 0;
}

let titleSamples = [];
let actionSamples = [];
let noteViolations = [];
let noteAll = [];

for (const run of runs.slice(0, 400)) {
  const A = path.join(run, 'analysis');
  try {
    const pages = JSON.parse(fs.readFileSync(path.join(A, 'pages.json'), 'utf8'));
    for (const p of pages.pages ?? []) if (p.title) titleSamples.push(p.title);
  } catch {}
  try {
    const eps = JSON.parse(fs.readFileSync(path.join(A, 'endpoints.json'), 'utf8'));
    for (const e of eps.endpoints ?? []) {
      for (const t of e.triggeredBy ?? []) if (t.action) actionSamples.push(t.action);
    }
  } catch {}
  try {
    const idx = JSON.parse(fs.readFileSync(path.join(A, 'index.json'), 'utf8'));
    const n = idx?.overview?.seal?.note;
    if (typeof n === 'string' && n) {
      noteAll.push(n);
      if (!isStaticTemplate(n)) noteViolations.push(n);
    }
  } catch {}
}

const uniq = (a) => [...new Set(a)];

console.log('\n=== [1] pages[].title 实测样本 ===');
console.log(uniq(titleSamples).slice(0, 8));
console.log('去重后:', uniq(titleSamples).length, '| 总出现:', titleSamples.length);
console.log('判据：含中文业务词 = 目标页 <title> 内容（非程序枚举）→',
  uniq(titleSamples).some((s) => /[\u4e00-\u9fa5]/.test(s)));

console.log('\n=== [2] endpoints[].action 实测样本 ===');
console.log(uniq(actionSamples).slice(0, 12));
console.log('去重后:', uniq(actionSamples).length, '| 总出现:', actionSamples.length);
const bracketed = uniq(actionSamples).filter((s) => /\[.+\]/.test(s));
console.log('含 [ ] 方括号包裹段（=kind[actionName] 混合形态）:', bracketed.length, '/', uniq(actionSamples).length);
console.log('其中方括号内含中文（=目标页控件可见名，非程序枚举）:',
  bracketed.filter((s) => /\[[^\]]*[\u4e00-\u9fa5]/.test(s)).length);

console.log('\n=== [3] index.overview.seal.note ===');
console.log('总样本:', noteAll.length, '| 去重样本:', uniq(noteAll).length);
console.log('非静态模板违例数:', noteViolations.length);
if (noteViolations.length) {
  console.log('违例原文（前 5）:');
  for (const v of uniq(noteViolations).slice(0, 5)) console.log('  -', JSON.stringify(v));
} else {
  console.log('全部 note 均可由「已知静态字面量 + 程序变量」构成 → STRUCTURAL 成立');
  console.log('归一后去重形态（应为有限集合）:');
  for (const n of uniq(noteAll.map(norm)).slice(0, 6)) console.log('  ·', JSON.stringify(n));
}
