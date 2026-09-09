#!/usr/bin/env node
// 离线统计脚本（只读 out/，不写任何 out/ 内容）
// 目的：对仓库既有 run 产物逐通道算体积分布（P50/P95）+ 样本量，供工单18 Q1 用。
// 统计口径（可在报告中复算）：
//   - 体积 = 文件字节数（fs.statSync.size），单位 B / KB / MB。
//   - P50 = 中位数（最近秩法）；P95 = 第95百分位（ceil(0.95*n) 秩）。
//   - 样本量 = 纳入统计的文件数。
// 通道映射（依据 schema-v0.1 §1 目录树）：
//   - 视口截图 = raw/blobs/shot/*.png  （schema: snap-<id>-v.png）
//   - 长图     = raw/blobs/shot/*-full.jpg / *.jpg
//   - struct   = raw/blobs/struct/*.json
//   - body     = raw/blobs/body/*  （本仓库实测为 0）
//   - video    = raw/blobs/video/*.webm （本仓库实测为 0）
const fs = require('fs');
const path = require('path');

const OUT = path.resolve(__dirname, '../../../../../out'); // D:/development/网页采集/out
const DATA_DIR = path.resolve(__dirname, '../data');

function pct(sortedBytes, p) {
  if (sortedBytes.length === 0) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * sortedBytes.length));
  return sortedBytes[Math.min(rank, sortedBytes.length) - 1];
}
function summarize(sizesB) {
  if (sizesB.length === 0) return { n: 0 };
  const s = [...sizesB].sort((a, b) => a - b);
  const sum = s.reduce((a, b) => a + b, 0);
  return {
    n: s.length,
    min: s[0],
    p50: pct(s, 50),
    p95: pct(s, 95),
    max: s[s.length - 1],
    mean: Math.round(sum / s.length),
    total: sum,
    totalMB: +(sum / 1024 / 1024).toFixed(3),
  };
}
const KB = b => +(b / 1024).toFixed(2);

// 收集各通道文件
const channels = {
  shotPng: [],   // 视口截图 png
  shotLong: [],  // 长图 jpg
  struct: [],    // struct json
  body: [],      // body blob
  video: [],     // video webm
};
const perRunRaw = {}; // runId -> {png, struct, jpg, body, video, timelineBytes, nNetReq, nSnap, nWs}

function walk(dir) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (e.isFile()) classify(full);
  }
}
function classify(full) {
  const rel = full.split(/[\\/]/).join('/');
  // 只统计 raw/ 下的原始产物（排除 B 类 bundle/analysis）
  if (!/raw\/blobs\//.test(rel)) {
    if (/timeline\.ndjson$/.test(rel)) recordTimeline(full);
    return;
  }
  const st = fs.statSync(full);
  const m = rel.match(/raw\/blobs\/(\w+)\/[^/]+$/);
  if (/\/shot\/.*\.png$/.test(rel)) channels.shotPng.push(st.size);
  else if (/\/shot\/.*-full\.jpg$/.test(rel) || /\/shot\/.*\.jpg$/.test(rel)) channels.shotLong.push(st.size);
  else if (/\/struct\/.*\.json$/.test(rel)) channels.struct.push(st.size);
  else if (/\/body\//.test(rel)) channels.body.push(st.size);
  else if (/\/video\/.*\.webm$/.test(rel)) channels.video.push(st.size);

  // per-run 聚合
  const runMatch = rel.match(/out\/(run-[^/]+)\//);
  if (runMatch) {
    const rid = runMatch[1];
    perRunRaw[rid] = perRunRaw[rid] || { png: 0, struct: 0, jpg: 0, body: 0, video: 0 };
    if (/\/shot\/.*\.png$/.test(rel)) perRunRaw[rid].png += st.size;
    else if (/\/shot\/.*\.jpg$/.test(rel)) perRunRaw[rid].jpg += st.size;
    else if (/\/struct\//.test(rel)) perRunRaw[rid].struct += st.size;
    else if (/\/body\//.test(rel)) perRunRaw[rid].body += st.size;
    else if (/\/video\//.test(rel)) perRunRaw[rid].video += st.size;
  }
}
function recordTimeline(full) {
  const st = fs.statSync(full);
  const runMatch = full.split(/[\\/]/).join('/').match(/out\/(run-[^/]+)\//);
  if (!runMatch) return;
  const rid = runMatch[1];
  perRunRaw[rid] = perRunRaw[rid] || { png: 0, struct: 0, jpg: 0, body: 0, video: 0 };
  perRunRaw[rid].timelineBytes = (perRunRaw[rid].timelineBytes || 0) + st.size;
  try {
    const txt = fs.readFileSync(full, 'utf8');
    let nr = 0, ns = 0, nw = 0;
    for (const line of txt.split('\n')) {
      if (!line.trim()) continue;
      if (line.includes('"kind":"net.request"')) nr++;
      else if (line.includes('"kind":"snap.mark"')) ns++;
      else if (line.includes('"kind":"net.ws.frame"')) nw++;
    }
    perRunRaw[rid].nNetReq = (perRunRaw[rid].nNetReq || 0) + nr;
    perRunRaw[rid].nSnap = (perRunRaw[rid].nSnap || 0) + ns;
    perRunRaw[rid].nWs = (perRunRaw[rid].nWs || 0) + nw;
  } catch {}
}

console.log('walking out/ (read-only)...');
walk(OUT);
console.log('done walking.');

const result = {
  generatedAt: new Date().toISOString(),
  source: 'D:/development/网页采集/out (read-only offline statistics)',
  method: 'file byte size; P50=median, P95=ceil(0.95*n) rank; sample n = file count',
  channels: {
    shotViewportPng: summarize(channels.shotPng),
    shotLongJpg: summarize(channels.shotLong),
    structJson: summarize(channels.struct),
    bodyBlob: summarize(channels.body),
    videoWebm: summarize(channels.video),
  },
  perRunCount: Object.keys(perRunRaw).length,
  perRunSample: Object.entries(perRunRaw)
    .filter(([, v]) => v.png || v.struct || v.jpg || v.body || v.video || v.timelineBytes)
    .slice(0, 40)
    .map(([rid, v]) => ({
      runId: rid,
      rawShotPngMB: +(v.png / 1024 / 1024).toFixed(3),
      rawStructMB: +(v.struct / 1024 / 1024).toFixed(3),
      rawLongJpgMB: +(v.jpg / 1024 / 1024).toFixed(3),
      timelineMB: v.timelineBytes ? +(v.timelineBytes / 1024 / 1024).toFixed(3) : 0,
      nNetReq: v.nNetReq || 0,
      nSnap: v.nSnap || 0,
      nWs: v.nWs || 0,
    }))
    .sort((a, b) => (b.rawShotPngMB + b.rawStructMB) - (a.rawShotPngMB + a.rawStructMB)),
};

// 关键结论（KB 表达，便于报告）
for (const [k, v] of Object.entries(result.channels)) {
  if (v.n) {
    console.log(`${k}: n=${v.n} p50=${KB(v.p50)}KB p95=${KB(v.p95)}KB max=${KB(v.max)}KB total=${v.totalMB}MB`);
  } else {
    console.log(`${k}: n=0 (仓库无产物)`);
  }
}

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'stats-offline.json'), JSON.stringify(result, null, 2));
console.log('\nwrote', path.join(DATA_DIR, 'stats-offline.json'));
