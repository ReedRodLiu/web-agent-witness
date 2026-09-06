/**
 * load-run.js — 读取 04 布局 run 目录（只读纪律：organize 永不写 raw/）
 * 输入：<runDir>；输出 { runId, lines, structs }
 *   lines   — timeline.ndjson 全行数组（bare action kinds + net.* + snap.* + meta.*，同 06/07/08 原型口径）
 *   structs — Map(snapSeq → struct JSON)（按 snap.mark.struct.file 相对 run 根解析）
 */
'use strict';
const fs = require('fs');
const path = require('path');

function loadRun(runDir) {
  const tlPath = path.join(runDir, 'raw', 'timeline.ndjson');
  const lines = fs.readFileSync(tlPath, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  const structs = new Map();
  for (const r of lines) {
    if (r.kind === 'snap.mark' && r.struct && r.struct.file) {
      const fp = path.join(runDir, r.struct.file);
      try { structs.set(r.seq, JSON.parse(fs.readFileSync(fp, 'utf8'))); } catch (e) { /* struct 缺失容忍：指纹记 null */ }
    }
  }
  const first = lines.find((r) => r.kind === 'meta.session');
  return { runId: (first && first.runId) || path.basename(runDir), lines, structs };
}

/** kept 快照行（timeline 内的 snap.mark 都已是采集期 kept/bypass 产物） */
function keptSnaps(lines) {
  return lines.filter((r) => r.kind === 'snap.mark');
}

module.exports = { loadRun, keptSnaps };
