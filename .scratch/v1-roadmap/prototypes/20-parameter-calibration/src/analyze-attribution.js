'use strict';
/*
 * analyze-attribution.js — Q2 归因三参数离线复算（只读 08 baidu 真实样本）
 *
 * 输入（只读）：D:\development\网页采集\out\run-2026-09-06T00-20-57-211e\raw\timeline.ndjson
 * 输出：out/q2-attribution.json
 *   1) 正向：白名单请求 byActionAgeMs 分布（验证 PRE_MS=150 够不够）
 *   2) 慢接口：白名单响应 duration 分布（验证 POST_MS=1500 是否漏掉慢响应）
 *   3) 300ms 分界：Δ≤300 候选因果 vs >300 时间邻近 计数 + 周期/埋点吸窗误判抽样
 * 纪律：不改任何既有 run；仅读取。
 */
const fs = require('fs');
const path = require('path');
const BAIDU = 'D:/development/网页采集/out/run-2026-09-06T00-20-57-211e/raw/timeline.ndjson';
const OUT = path.join(__dirname, '..', 'out', 'q2-attribution.json');
const WHITE = new Set(['xhr', 'fetch', 'document']);
const PRE_MS = 150, POST_MS = 1500, BOUNDARY = 300;

function load() {
  return fs.readFileSync(BAIDU, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
function pct(arr, p) { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }

function main() {
  const rows = load();
  const reqByRid = new Map(); // rid -> {resourceType, byActionAgeMs, seq, url}
  const respDurations = [];
  const deltas = [];
  const boundary = { le300: 0, gt300: 0, le150: 0, gt150_le300: 0, gt300_le1500: 0, gt1500: 0 };
  const misSamples = [];

  for (const r of rows) {
    if (r.kind === 'net.request') {
      reqByRid.set(r.rid, { resourceType: r.resourceType, age: r.byActionAgeMs, seq: r.seq, url: r.url || '' });
      if (WHITE.has(r.resourceType) && typeof r.byActionAgeMs === 'number') {
        const d = r.byActionAgeMs;
        deltas.push(d);
        if (d <= BOUNDARY) boundary.le300++; else boundary.gt300++;
        if (d <= PRE_MS) boundary.le150++; else if (d <= BOUNDARY) boundary.gt150_le300++; else if (d <= POST_MS) boundary.gt300_le1500++; else boundary.gt1500++;
        if (d <= BOUNDARY && /sugrec|ug\.baidu|ping|hm\.baidu|push|beacon/i.test(r.url || '')) {
          misSamples.push({ reqSeq: r.seq, delta: d, url: r.url.slice(0, 80), note: '周期/埋点请求落入候选因果窗(Δ≤300)，需人工判断真伪因果' });
        }
      }
    } else if (r.kind === 'net.response') {
      const req = reqByRid.get(r.for);
      const t = r.timing || {};
      if (req && WHITE.has(req.resourceType) && typeof t.start === 'number' && typeof t.responseEnd === 'number' && t.responseEnd >= t.start) {
        respDurations.push(t.responseEnd - t.start);
      }
    }
  }

  const summary = {
    src: BAIDU,
    whitelistReqsWithAction: deltas.length,
    deltaMs: { n: deltas.length, min: deltas.length ? Math.min(...deltas) : null, p50: pct(deltas, 0.5), p90: pct(deltas, 0.9), p95: pct(deltas, 0.95), max: deltas.length ? Math.max(...deltas) : null, mean: deltas.length ? Math.round(deltas.reduce((a, b) => a + b, 0) / deltas.length) : null },
    preMsAdequacy: { PRE_MS, le150: boundary.le150, pctLe150: deltas.length ? +(boundary.le150 / deltas.length * 100).toFixed(1) : null },
    boundary300: { le300: boundary.le300, gt300: boundary.gt300, le150: boundary.le150, gt150_le300: boundary.gt150_le300, gt300_le1500: boundary.gt300_le1500, gt1500: boundary.gt1500 },
    respDurationMs: { n: respDurations.length, min: respDurations.length ? Math.min(...respDurations) : null, p50: pct(respDurations, 0.5), p90: pct(respDurations, 0.9), p95: pct(respDurations, 0.95), max: respDurations.length ? Math.max(...respDurations) : null, gt1500: respDurations.filter((x) => x > 1500).length, gt3000: respDurations.filter((x) => x > 3000).length },
    misSamples: misSamples.slice(0, 15)
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}
main();
