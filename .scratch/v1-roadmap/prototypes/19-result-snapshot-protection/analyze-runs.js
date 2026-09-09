/**
 * analyze-runs.js — 工单19 指标**离线复算**（原始数据只读，口径可重算）
 *
 * 为什么要离线复算：run 内的 misfire 初算口径把「下一场景的 nav 快照」误计成误拍
 * （下一场景 goto 后的初始表格，其值指纹恰等于上一场景的 preFp；实测 seq 证据见报告）。
 * 采集侧原始数据（timeline.ndjson + valueFp）已完整落盘，所以指标不必重跑实验，直接复算：
 *
 *   窗口      = 该场景 meta.scenario(action-start) .. (action-end)+TAIL_MS
 *   同页约束  = 快照 URL 的 pathname 必须等于场景 URL 的 pathname（排除跨页/下一场景快照）
 *   结果覆盖  = 窗口内存在 kept 快照，其值指纹 == 场景结束时的页面值指纹(postFp)
 *   误拍(严格)= 窗口内 kept 且 非重要 且 why≠nav 且 同页 且 值指纹 == preFp（= 拍了个没变化的态）
 *   结果态张数 = 带 result{} 锚点的快照数
 *
 * 用法：node analyze-runs.js            → out/experiments/汇总表.md + 复算明细.json
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const OUT = path.join(HERE, 'out', 'experiments');
const RUNS = path.join(OUT, 'runs');
const TAIL_MS = 1500;

function pathOf(u) { try { return new URL(u).pathname; } catch (e) { return u || ''; } }
function hostOf(u) { try { return new URL(u).host; } catch (e) { return ''; } }

function recompute(runJson) {
  const dir = runJson.runRoot;
  const tl = path.join(dir, 'raw', 'timeline.ndjson');
  if (!fs.existsSync(tl)) return null;
  const lines = fs.readFileSync(tl, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const snaps = lines.filter((r) => r.kind === 'snap.mark');
  const marks = lines.filter((r) => r.kind === 'meta.scenario');
  const stats = JSON.parse(fs.readFileSync(path.join(dir, 'raw', 'meta', 'snapshots.json'), 'utf8'));

  const scen = [];
  for (const m of marks) {
    if (m.phase === 'action-start') scen.push({ name: m.scenario, t0: m.ts, preFp: m.preFp, url: m.url || null });
    else if (m.phase === 'action-end') {
      const s = scen.filter((x) => x.name === m.scenario).pop();
      if (s) { s.t1 = m.ts; s.postFp = m.postFp; }
    }
  }
  // 场景 URL：优先用 run 内 perScenario 的 url（fixture 相对路径），公开站用 meta.scenario.url
  const urlOf = (name) => {
    const p = (runJson.perScenario || []).find((x) => x.name === name);
    return p ? p.url : null;
  };

  const per = scen.map((s) => {
    const sUrl = s.url || urlOf(s.name) || '';
    const sPath = sUrl.startsWith('http') ? pathOf(sUrl) : (sUrl.split('?')[0] || '');
    const sHost = sUrl.startsWith('http') ? hostOf(sUrl) : '';
    const t1 = s.t1 || s.t0;
    const inWin = snaps.filter((r) => r.ts >= s.t0 && r.ts <= t1 + TAIL_MS);
    const samePage = inWin.filter((r) => {
      const p = pathOf(r.page.url);
      if (sHost) return hostOf(r.page.url) === sHost;                 // 公开站：同 host 即同站（SERP 换 path 属正常结果页）
      return sPath ? p === sPath : true;
    });
    const changed = s.preFp !== s.postFp;
    const hit = samePage.filter((r) => r.valueFp && r.valueFp.fp === s.postFp);
    const covered = changed ? hit.length > 0 : null;
    // 严格覆盖：排除「前置态快照」（submit-before / manual-save）。
    // 为什么要分两档：同页连续查询时，**下一次提交的前置态快照**会顺带把上一次的结果画面拍进去
    // （画面没丢，但它挂在下一次操作上、没有结果锚点，归属错位）。严格档只认非前置态快照。
    const IS_PRE = (why) => why === 'submit-before' || why === 'manual-save';
    const hitStrict = hit.filter((r) => !IS_PRE(r.why));
    const coveredStrict = changed ? hitStrict.length > 0 : null;
    const coveredBy = changed ? hit.map((r) => ({ seq: r.seq, why: r.why, isResult: r.result ? 1 : 0, exempt: r.exempt || null, simDecision: r.sim && r.sim.decision, preState: IS_PRE(r.why) ? 1 : 0 })) : [];
    const misfires = samePage.filter((r) => !r.important && r.why !== 'nav' && r.valueFp && r.valueFp.fp === s.preFp);
    const decWin = (stats.decisions || []).filter((d) => d.ts >= s.t0 && d.ts <= t1 + TAIL_MS);
    const skipBy = {};
    decWin.filter((d) => d.decision === 'skip').forEach((d) => { skipBy[d.skipReason] = (skipBy[d.skipReason] || 0) + 1; });
    return {
      name: s.name, url: sUrl, changed, preFp: s.preFp, postFp: s.postFp,
      keptInWindow: inWin.length, keptSamePage: samePage.length,
      resultSnaps: samePage.filter((r) => r.result).length,
      resultCovered: covered, resultCoveredStrict: coveredStrict, coveredBy,
      misfire: misfires.length, misfireSeqs: misfires.map((r) => ({ seq: r.seq, why: r.why })),
      whys: samePage.reduce((m, r) => { m[r.why] = (m[r.why] || 0) + 1; return m; }, {}),
      seqs: samePage.map((r) => r.seq), skipBy, durationMs: t1 - s.t0
    };
  });

  return {
    file: runJson.exp ? runJson.exp.set + '__' + runJson.exp.label : runJson.label,
    set: runJson.exp && runJson.exp.set, label: runJson.exp ? runJson.exp.label : runJson.label,
    note: runJson.exp && runJson.exp.note, runId: runJson.runId, runRoot: dir,
    mech: runJson.mech, scenario: runJson.scenario,
    totals: runJson.totals, per
  };
}

function esc(s) { return String(s).replace(/\|/g, '\\|'); }

function main() {
  const files = fs.readdirSync(RUNS).filter((f) => f.endsWith('.json')).sort();
  const all = files.map((f) => recompute(JSON.parse(fs.readFileSync(path.join(RUNS, f), 'utf8')))).filter(Boolean);
  fs.writeFileSync(path.join(OUT, '复算明细.json'), JSON.stringify(all, null, 1));

  const md = [];
  md.push('# 19 实验汇总表（离线复算口径，自动生成勿手改）\n');
  md.push('- 每行 = 一次真实浏览器 run（Edge headless，本地靶场 127.0.0.1）。');
  md.push('- **结果覆盖**：该场景「页面确有变化」（操作前后值指纹不同）时，窗口内是否存在一张 kept 快照其值指纹 == 操作结束时页面值指纹。');
  md.push('  - ✅ = 被**非前置态**快照拍到（真覆盖）；⚠️前置态顺带 = 只被「下一次提交的 submit-before」顺带拍到（画面没丢但归属错位、无结果锚点）；❌ = 没拍到（= §5.7 变化端丢失）。');
  md.push('- **误拍**：窗口内 kept、非重要态、why≠nav、同页，且值指纹仍 == 操作前值指纹的张数（= 拍了个没变化的态）。');
  md.push('- 单元格格式：`结果覆盖 / 同页kept张数 / 误拍张数`。');
  md.push('- 与 run 内初算的差异：初算未排除「下一场景 nav 快照」，会把它误计成误拍（伪影）；本表为复算口径。\n');

  const sets = [...new Set(all.map((a) => a.set))].sort();
  for (const set of sets) {
    const rows = all.filter((a) => a.set === set);
    const SET_TITLE = {
      E1: 'E1 触发侧三候选对比（去重与兜底全关，只看触发机制本身）',
      E2: 'E2 去重侧三候选对比（触发固定 B+C，兜底关，只看去重机制本身）',
      E3: 'E3 限流兜底 / 快照风暴（每秒刷新看板 60s）',
      E4: 'E4 靶场连续 3 次真实查询（结果态覆盖）',
      E5: 'E5 同 E4 且带 struct 落盘（喂 09 冻结管线算 resultUnobserved）',
      E6: 'E6 公开站（cn.bing.com，查询 → 结果列表）',
      E7: 'E7 机制交互反例（A 无条件强拍 × D3 结果窗口旁路去重；兜底开/关）',
      E8: 'E8 D1/D2 分水岭（60 行大表只变 1 项：无意义抖动 vs 业务值变化）'
    };
    md.push('## ' + (SET_TITLE[set] || set) + '\n');
    if (set === 'E3') {
      md.push('| 配置 | 说明 | 60s 窗口内 kept | 其中结果态 | 决策总数 | skip 明细 | runId |');
      md.push('|---|---|---|---|---|---|---|');
      rows.forEach((r) => {
        const s = r.per[0] || {};
        md.push('| `' + r.label + '` | ' + esc(r.note || '') + ' | **' + (s.keptSamePage || 0) + '** | ' + (s.resultSnaps || 0) + ' | ' +
          r.totals.decisions + ' | ' + esc(JSON.stringify(s.skipBy || {})) + ' | `' + r.runId + '` |');
      });
      md.push('');
      continue;
    }
    const names = [...new Set(rows.flatMap((r) => r.per.map((s) => s.name)))];
    md.push('| 配置 | 说明 | ' + names.map((n) => n).join(' | ') + ' | 快照总数 |');
    md.push('|---|---|' + names.map(() => '---').join('|') + '|---|');
    rows.forEach((r) => {
      const cells = names.map((n) => {
        const s = r.per.find((x) => x.name === n);
        if (!s) return '-';
        if (!s.changed) return '（页面无变化）/ ' + s.keptSamePage + ' / ' + s.misfire;
        const cov = s.resultCoveredStrict ? '✅' : (s.resultCovered ? '⚠️前置态顺带' : '❌');
        return cov + ' / ' + s.keptSamePage + ' / ' + s.misfire;
      });
      md.push('| `' + r.label + '` | ' + esc(r.note || '') + ' | ' + cells.join(' | ') + ' | ' + r.totals.snapMarks + ' |');
    });
    md.push('');
    // 覆盖来源明细（哪张快照救回了结果态）
    md.push('<details><summary>覆盖来源明细（哪张快照拍到了结果态 / skip 明细）</summary>\n');
    rows.forEach((r) => {
      md.push('- **' + r.label + '**');
      r.per.forEach((s) => {
        const by = s.coveredBy && s.coveredBy.length
          ? s.coveredBy.map((c) => 'seq' + c.seq + '(' + c.why + (c.preState ? '/前置态' : '') + (c.isResult ? '/结果态' : '') + (c.exempt ? '/免限流:' + c.exempt : '') + '/' + c.simDecision + ')').join(' ')
          : '（无）';
        md.push('  - ' + s.name + '：严格覆盖=' + (s.changed ? (s.resultCoveredStrict ? '是' : '否') : 'N/A') +
          '，宽松覆盖=' + (s.changed ? (s.resultCovered ? '是' : '否') : 'N/A') +
          '，救回者=' + by + '，why=' + JSON.stringify(s.whys) + '，skip=' + JSON.stringify(s.skipBy) +
          (s.misfire ? '，误拍seq=' + JSON.stringify(s.misfireSeqs) : ''));
      });
    });
    md.push('\n</details>\n');
  }
  fs.writeFileSync(path.join(OUT, '汇总表.md'), md.join('\n'));
  console.log(md.join('\n'));
  console.log('\n[落盘] ' + path.join(OUT, '汇总表.md') + ' + 复算明细.json');
}

if (require.main === module) main();
module.exports = { recompute };
