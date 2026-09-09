'use strict';
/*
 * aggregate-real.js — 从既有真实 run 离线提取三组参数校准所需证据（只读统计）
 *
 * 输入（只读）：D:\development\网页采集\out\run-* 下有 raw/timeline.ndjson 与 raw/blobs/struct 的真实会话。
 * 输出：
 *   out/real-settle.json        —— 所有 snap.mark 的稳定判据+相似度决策（Q1 真实样本、Q2 复算可溯源）
 *   out/real-struct-snaps.json  —— 带 struct 的快照指纹清单（Q3 IDENT_TH 校准原料）
 * 纪律：不改任何 out/ 既有 run；仅读取。每条记录带 run/seq 溯源。
 */
const fs = require('fs');
const path = require('path');
const { structFingerprint } = require('./struct-fingerprint');

const OUT = 'D:/development/网页采集/out';
const PROTO = path.resolve(__dirname, '..');
const OUTDIR = path.join(PROTO, 'out');
fs.mkdirSync(OUTDIR, { recursive: true });

function listRuns() {
  const names = fs.readdirSync(OUT);
  return names
    .filter((n) => /^run-2026-\d/.test(n))
    .map((n) => path.join(OUT, n))
    .filter((p) => fs.existsSync(path.join(p, 'raw', 'timeline.ndjson')));
}

function pathnameOf(u) {
  try { return new URL(u).pathname; } catch (e) { return u || ''; }
}

function main() {
  const runs = listRuns();
  const settle = [];
  const structSnaps = [];
  let totalSnap = 0, withStruct = 0;

  for (const runDir of runs) {
    const run = path.basename(runDir);
    const tl = path.join(runDir, 'raw', 'timeline.ndjson');
    const lines = fs.readFileSync(tl, 'utf8').split('\n').filter(Boolean);
    for (const ln of lines) {
      let row;
      try { row = JSON.parse(ln); } catch (e) { continue; }
      if (row.kind !== 'snap.mark') continue;
      totalSnap++;
      const st = row.stable || {};
      const sim = row.sim || {};
      settle.push({
        run, seq: row.seq, why: row.why,
        important: row.important ? 1 : 0,
        url: row.page && row.page.url,
        path: pathnameOf(row.page && row.page.url),
        waitMs: st.waitMs ?? null,
        quietSig: st.quietSig ?? null,
        quietAny: st.quietAny ?? null,
        longQuiet: st.longQuiet ?? null,
        netInflight: st.netInflight ?? null,
        readyState: st.readyState ?? null,
        simScore: (typeof sim.score === 'number') ? sim.score : null,
        simDecision: sim.decision ?? null,
        simThreshold: sim.threshold ?? null
      });
      // struct 指纹
      const sf = row.struct && row.struct.file;
      if (sf) {
        const fpPath = path.join(runDir, sf);
        if (fs.existsSync(fpPath)) {
          let s;
          try { s = JSON.parse(fs.readFileSync(fpPath, 'utf8')); } catch (e) { continue; }
          const fp = structFingerprint(s, row.page && row.page.url);
          withStruct++;
          structSnaps.push({
            run, seq: row.seq, why: row.why,
            important: row.important ? 1 : 0,
            url: row.page && row.page.url,
            path: fp.path, title: fp.title, dialogOpen: fp.dialogOpen ? 1 : 0,
            nodes: fp.nodes, textLen: fp.textLen,
            tags: fp.tags,
            structFile: sf
          });
        }
      }
    }
  }

  fs.writeFileSync(path.join(OUTDIR, 'real-settle.json'), JSON.stringify(settle, null, 0));
  fs.writeFileSync(path.join(OUTDIR, 'real-struct-snaps.json'), JSON.stringify(structSnaps, null, 0));

  // 汇总口径
  const runsN = runs.length;
  const settleWithWait = settle.filter((x) => x.waitMs != null);
  const waits = settleWithWait.map((x) => x.waitMs).sort((a, b) => a - b);
  const pct = (arr, p) => arr.length ? arr[Math.min(arr.length - 1, Math.floor(p * arr.length))] : null;
  const sims = settle.filter((x) => typeof x.simScore === 'number').map((x) => x.simScore);
  const simsByDecision = {};
  for (const x of settle) {
    if (typeof x.simScore !== 'number') continue;
    (simsByDecision[x.simDecision] = simsByDecision[x.simDecision] || []).push(x.simScore);
  }
  const stats = {
    runsCount: runsN,
    snapMarkTotal: totalSnap,
    withStruct,
    settleWaitN: waits.length,
    waitMs: { min: waits[0], p50: pct(waits, 0.5), p95: pct(waits, 0.95), max: waits[waits.length - 1], mean: Math.round(waits.reduce((a, b) => a + b, 0) / (waits.length || 1)) },
    simScoreN: sims.length,
    simsByDecision: Object.fromEntries(Object.entries(simsByDecision).map(([k, v]) => [k, { n: v.length, min: Math.min(...v), max: Math.max(...v), mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(3) }])),
    structSnaps: structSnaps.length
  };
  console.log(JSON.stringify(stats, null, 2));
  console.log('wrote out/real-settle.json (' + settle.length + ' rows), out/real-struct-snaps.json (' + structSnaps.length + ' rows)');
}

main();
