/**
 * run-experiments.js — 工单19 实验编排（throwaway）
 *
 * 串行拉起多个 start-capture 子进程（每个 = 一种机制配置 × 一个场景），把每次 run 的 summary
 * 立即落盘到 out/experiments/runs/<set>__<label>.json（**落盘优先**：中途被打断已跑完的实验不丢），
 * 最后聚合成 out/experiments/汇总表.md + out/experiments/summary-all.json。
 *
 * 用法：node run-experiments.js [--only E1,E2] [--aggregate-only]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const NODE = process.execPath;
const HERE = __dirname;
const OUT = path.join(HERE, 'out', 'experiments');
const RUNS = path.join(OUT, 'runs');
fs.mkdirSync(RUNS, { recursive: true });

const EXPERIMENTS = [
  // ---- E1 触发侧三候选对比（去重与兜底全关 = 只看触发机制本身）----
  { set: 'E1', label: 'base', scenario: 'fixtures', trigger: 'off', dedup: 'off', guards: 'off', note: '06 冻结原样（对照组）' },
  { set: 'E1', label: 'A', scenario: 'fixtures', trigger: 'A', dedup: 'off', guards: 'off', note: '机制A：响应后强制建 after-response 候选' },
  { set: 'E1', label: 'B', scenario: 'fixtures', trigger: 'B', dedup: 'off', guards: 'off', note: '机制B：响应挂待观察标记，稳定后必拍、无变化不拍' },
  { set: 'E1', label: 'C', scenario: 'fixtures', trigger: 'C', dedup: 'off', guards: 'off', note: '机制C：submit-before 后免 min-interval' },
  { set: 'E1', label: 'BC', scenario: 'fixtures', trigger: 'BC', dedup: 'off', guards: 'off', note: '机制B+C 组合' },
  { set: 'E1', label: 'AC', scenario: 'fixtures', trigger: 'AC', dedup: 'off', guards: 'off', note: '机制A+C 组合' },
  // ---- E2 去重侧三候选对比（触发固定 BC，兜底关 = 只看去重机制本身）----
  { set: 'E2', label: 'BC-D1', scenario: 'fixtures', trigger: 'BC', dedup: 'D1', guards: 'off', note: 'D1 值指纹严格：值变即不判重' },
  { set: 'E2', label: 'BC-D2', scenario: 'fixtures', trigger: 'BC', dedup: 'D2', guards: 'off', note: 'D2 值相似度分层：值相似度<0.98 才算值变' },
  { set: 'E2', label: 'BC-D3', scenario: 'fixtures', trigger: 'BC', dedup: 'D3', guards: 'off', note: 'D3 结果窗口旁路去重' },
  // ---- E3 风暴防护（每秒刷新看板 60s）----
  { set: 'E3', label: 'storm-base', scenario: 'storm', trigger: 'off', dedup: 'off', guards: 'off', note: '06 冻结原样' },
  { set: 'E3', label: 'storm-BC-D1-g1', scenario: 'storm', trigger: 'BC', dedup: 'D1', guards: 'on', note: 'D1 + 兜底' },
  { set: 'E3', label: 'storm-BC-D2-g1', scenario: 'storm', trigger: 'BC', dedup: 'D2', guards: 'on', note: 'D2 + 兜底（推荐组合）' },
  { set: 'E3', label: 'storm-BC-D2-g0', scenario: 'storm', trigger: 'BC', dedup: 'D2', guards: 'off', note: 'D2 关兜底（证明兜底必要性）' },
  { set: 'E3', label: 'storm-BC-D3-g1', scenario: 'storm', trigger: 'BC', dedup: 'D3', guards: 'on', note: 'D3 + 兜底' },
  // ---- E4 靶场 3 次查询（结果态覆盖 + resultUnobserved 断言）----
  { set: 'E4', label: 'target3-base', scenario: 'target3', trigger: 'off', dedup: 'off', guards: 'off', note: '修复前' },
  { set: 'E4', label: 'target3-BC-D2-g1', scenario: 'target3', trigger: 'BC', dedup: 'D2', guards: 'on', note: '修复后（推荐组合）' },
  // ---- E5 同 E4 但带 struct 落盘（唯一用途：喂 09 冻结管线算 resultUnobserved；struct 不参与 19 任何决策）----
  { set: 'E5', label: 'target3-struct-base', scenario: 'target3', trigger: 'off', dedup: 'off', guards: 'off', struct: 'on', note: '修复前（带 struct）' },
  { set: 'E5', label: 'target3-struct-BC-D2-g1', scenario: 'target3', trigger: 'BC', dedup: 'D2', guards: 'on', struct: 'on', note: '修复后（带 struct）' },
  // ---- E6 公开站（沙箱可访问公网时才有意义；不可达则如实登记降级）----
  { set: 'E6', label: 'public-base', scenario: 'public', trigger: 'off', dedup: 'off', guards: 'off', url: 'https://cn.bing.com/', note: '公开站 · 修复前' },
  { set: 'E6', label: 'public-BC-D2-g1', scenario: 'public', trigger: 'BC', dedup: 'D2', guards: 'on', url: 'https://cn.bing.com/', note: '公开站 · 修复后' },
  // ---- E7 机制交互反例：A（无条件强拍）× D3（结果窗口旁路去重）是否互相放大成误拍；兜底能否救回 ----
  { set: 'E7', label: 'A-D3-g0', scenario: 'fixtures', trigger: 'A', dedup: 'D3', guards: 'off', note: 'A×D3 无兜底（预期：noop 反例误拍）' },
  { set: 'E7', label: 'A-D3-g1', scenario: 'fixtures', trigger: 'A', dedup: 'D3', guards: 'on', note: 'A×D3 加兜底（看 same-value 能否消掉误拍）' },
  { set: 'E7', label: 'B-D3-g0', scenario: 'fixtures', trigger: 'B', dedup: 'D3', guards: 'off', note: 'B×D3 无兜底（对照：B 的 no-change 前置门是否自带防线）' },
  // ---- E8 D1/D2 分水岭：大表只变 1 项（抖动 vs 业务值变化，值指纹能否区分）----
  { set: 'E8', label: 'jit-base', scenario: 'jitter', trigger: 'off', dedup: 'off', guards: 'off', note: '06 冻结原样' },
  { set: 'E8', label: 'jit-BC-D1-g1', scenario: 'jitter', trigger: 'BC', dedup: 'D1', guards: 'on', note: 'D1 值指纹严格（任何值变都不判重）' },
  { set: 'E8', label: 'jit-BC-D2-g1', scenario: 'jitter', trigger: 'BC', dedup: 'D2', guards: 'on', note: 'D2 值相似度分层（vSim<0.98 才算值变）' },
  { set: 'E8', label: 'jit-BC-D3-g1', scenario: 'jitter', trigger: 'BC', dedup: 'D3', guards: 'on', note: 'D3 结果窗口旁路' }
];

const argv = process.argv.slice(2);
function argVal(n, d) { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; }
const ONLY = (argVal('--only', '') || '').split(',').filter(Boolean);
const AGG_ONLY = argv.includes('--aggregate-only');

function runOne(e) {
  const file = path.join(RUNS, e.set + '__' + e.label + '.json');
  if (fs.existsSync(file)) { console.log('[skip 已有结果] ' + e.set + '/' + e.label); return; }
  console.log('\n=== ' + e.set + ' / ' + e.label + '  (' + e.note + ') ===');
  const args = [path.join(HERE, 'src', 'start-capture.js'),
    '--scenario', e.scenario, '--trigger', e.trigger, '--dedup', e.dedup, '--guards', e.guards, '--label', e.set + '-' + e.label];
  if (e.struct) args.push('--struct', e.struct);
  if (e.url) args.push('--url', e.url);
  const r = spawnSync(NODE, args, { cwd: HERE, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = out.match(/\[\[SUMMARY\]\](\{[\s\S]*?\})\s*$/m);
  if (!m) {
    console.log('[FAIL] 未取到 summary，exit=' + r.status);
    fs.writeFileSync(path.join(RUNS, e.set + '__' + e.label + '.FAIL.log'), out);
    return;
  }
  const sum = JSON.parse(m[1]);
  sum.exp = e;
  fs.writeFileSync(file, JSON.stringify(sum, null, 1));
  console.log('[ok] ' + e.set + '/' + e.label + ' → ' + file);
}

function pad(s, n) { s = String(s); const w = [...s].reduce((a, c) => a + (c.charCodeAt(0) > 127 ? 2 : 1), 0); return s + ' '.repeat(Math.max(0, n - w)); }

function aggregate() {
  const files = fs.readdirSync(RUNS).filter((f) => f.endsWith('.json'));
  const all = files.map((f) => JSON.parse(fs.readFileSync(path.join(RUNS, f), 'utf8')));
  fs.writeFileSync(path.join(OUT, 'summary-all.json'), JSON.stringify(all, null, 1));
  const md = [];
  md.push('# 19 实验汇总表（自动生成，勿手改）\n');
  md.push('> 每行 = 一次真实浏览器 run；`结果态覆盖` = 该场景「页面确有变化」且存在一张 kept 快照其**值指纹等于场景结束时的页面值指纹**；');
  md.push('> `误拍` = 该场景窗口内 kept 的非重要态快照里，值指纹仍等于操作前值指纹的张数（= 拍了个没变化的态）。\n');

  const sets = [...new Set(all.map((a) => a.exp.set))].sort();
  for (const set of sets) {
    const rows = all.filter((a) => a.exp.set === set);
    md.push('## ' + set + '\n');
    if (set === 'E3') {
      md.push('| 配置 | 说明 | 60s 内 kept 快照 | 其中结果态 | 决策总数 | skip 明细 | runId |');
      md.push('|---|---|---|---|---|---|---|');
      rows.forEach((r) => {
        const sc = r.perScenario[0] || {};
        md.push('| `' + r.exp.label + '` | ' + r.exp.note + ' | **' + (sc.keptTotal || 0) + '** | ' + (sc.resultSnaps || 0) + ' | ' +
          r.totals.decisions + ' | ' + JSON.stringify(r.totals.bySkipReason) + ' | ' + r.runId + ' |');
      });
      md.push('');
      continue;
    }
    const scenNames = [...new Set(rows.flatMap((r) => r.perScenario.map((s) => s.name)))];
    md.push('| 配置 | 说明 | ' + scenNames.map((n) => n + '<br>覆盖/kept/误拍').join(' | ') + ' | 快照总数 | skip 明细 |');
    md.push('|---|---|' + scenNames.map(() => '---').join('|') + '|---|---|');
    rows.forEach((r) => {
      const cells = scenNames.map((n) => {
        const s = r.perScenario.find((x) => x.name === n);
        if (!s) return '-';
        if (s.reachable === false) return '不可达（降级登记）';
        const cov = s.changed ? (s.resultCovered ? '✅' : '❌') : '（无变化）';
        return cov + ' / ' + s.keptTotal + ' / ' + s.misfire;
      });
      md.push('| `' + r.exp.label + '` | ' + r.exp.note + ' | ' + cells.join(' | ') + ' | ' + r.totals.snapMarks + ' | ' + JSON.stringify(r.totals.bySkipReason) + ' |');
    });
    md.push('');
  }
  // 注意：run 内初算的 misfire 未排除「下一场景 nav 快照」伪影，正式口径见 analyze-runs.js 复算的 汇总表.md
  fs.writeFileSync(path.join(OUT, '汇总表-run内初算.md'), md.join('\n'));
  console.log('\n[聚合完成] ' + path.join(OUT, '汇总表-run内初算.md') + '（正式口径请跑 node analyze-runs.js）');
  console.log(md.join('\n'));
}

if (!AGG_ONLY) {
  for (const e of EXPERIMENTS) {
    if (ONLY.length && !ONLY.includes(e.set)) continue;
    runOne(e);
  }
}
aggregate();
