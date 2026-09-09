// Q2 长时间会话总量模型 + 配置→预期总量换算表（可复算）。
// 输入：Q1 实测量级（视口png/struct P50/P95、视频bitrate、body上限）+ 06 触发频率近似。
// 强度定义（本票建议口径，供用户拍板）：
//   轻：视频关 / 快照~10次·小时 / body少；中：视频开 / 快照~40次·小时 / body中等；重：视频开 / 快照~60次·小时 / body多
const fs = require('fs');
const path = require('path');
const off = require('../data/stats-offline.json');
const vid = require('../data/stats-video.json');

const pngP50 = off.channels.shotViewportPng.p50, pngP95 = off.channels.shotViewportPng.p95;
const stP50 = off.channels.structJson.p50, stP95 = off.channels.structJson.p95;
const vidBps = vid.bytesPerSec;

// 长图：新实测单点 ~2.79MB@20k px；按"重页面偶尔一张"估算，每小时长图张数少，仅计入上限情景
const longPerSnap = 2.8 * 1024 * 1024; // 仅长截图场景
const bodyPerReqAvg = 200 * 1024;       // 经验：单 body 平均 ~200KB（02 whitelist，多数 KB 级）
const bodyPerReqCap = 5 * 1024 * 1024;  // 实测可靠读取上限 ~5MB
const timelinePerSnapMeta = 4 * 1024;   // 网络/动作元数据文本（ndjson），估算/快照

const INTENSITY = {
  light:  { video: false, snapPerHr: 10, bodyPerHr: 5,  longFrac: 0.1 },
  medium: { video: true,  snapPerHr: 40, bodyPerHr: 40, longFrac: 0.2 },
  heavy:  { video: true,  snapPerHr: 60, bodyPerHr: 120,longFrac: 0.3 },
};

function model(intensity, useP95) {
  const I = INTENSITY[intensity];
  const png = useP95 ? pngP95 : pngP50;
  const st = useP95 ? stP95 : stP50;
  const videoMBHr = I.video ? vidBps * 3600 / 1024 / 1024 : 0;
  const shotMBHr = I.snapPerHr * (png + st + timelinePerSnapMeta) / 1024 / 1024;
  const longMBHr = I.snapPerHr * I.longFrac * longPerSnap / 1024 / 1024;
  const bodyMBHr = I.bodyPerHr * bodyPerReqAvg / 1024 / 1024;
  const totalMBHr = videoMBHr + shotMBHr + longMBHr + bodyMBHr;
  return {
    intensity, useP95,
    perHrGB: +(totalMBHr / 1024).toFixed(3),
    videoMBHr: +videoMBHr.toFixed(1), shotMBHr: +shotMBHr.toFixed(2),
    longMBHr: +longMBHr.toFixed(2), bodyMBHr: +bodyMBHr.toFixed(2),
  };
}

const rows = [];
for (const it of ['light', 'medium', 'heavy']) {
  rows.push(model(it, false)); // P50
  rows.push(model(it, true));  // P95
}

// 会话档位总表
const sessions = [];
for (const [label, min] of [['10min', 10], ['30min', 30], ['2h', 120]]) {
  for (const it of ['light', 'medium', 'heavy']) {
    const m = model(it, true); // 用 P95 作保守上界
    sessions.push({ session: label, intensity: it, video: INTENSITY[it].video,
      totalMB: +(m.perHrGB * 1024 * min / 60).toFixed(1), totalGB: +(m.perHrGB * min / 60).toFixed(3),
      mainContributor: INTENSITY[it].video ? 'video' : 'screenshot/struct/body' });
  }
}

const out = { assumptions: { pngP50KB: +(pngP50/1024).toFixed(1), pngP95KB: +(pngP95/1024).toFixed(1),
  stP50KB: +(stP50/1024).toFixed(1), stP95KB: +(stP95/1024).toFixed(1), vidMBper30min: vid.extrapolate.per30minMB,
  bodyAvgKB: 200, bodyReliableCapMB: 5, longShotMBper: 2.8 },
  intensityDef: INTENSITY, perHourRows: rows, sessionTotals: sessions };
fs.writeFileSync(path.join(__dirname, '../data/conversion.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
