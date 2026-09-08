#!/usr/bin/env node
/**
 * measure-size.js — 证据包体积实测（throwaway）
 * 用法：node measure-size.js <analysisDir>
 * 输出：按介质分组的字节占比表（JSON + 控制台）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

function dirSize(p) {
  let total = 0, files = 0;
  if (!fs.existsSync(p)) return { bytes: 0, files: 0 };
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    const fp = path.join(p, e.name);
    if (e.isDirectory()) { const r = dirSize(fp); total += r.bytes; files += r.files; }
    else { total += fs.statSync(fp).size; files++; }
  }
  return { bytes: total, files };
}

function measure(analysisDir) {
  const groups = {};
  const top = ['index.json', 'pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'snapshots.json', 'coverage.json'];
  for (const f of top) {
    const fp = path.join(analysisDir, f);
    if (fs.existsSync(fp)) groups[f] = fs.statSync(fp).size;
  }
  const ev = path.join(analysisDir, 'evidence');
  if (fs.existsSync(ev)) {
    for (const e of fs.readdirSync(ev, { withFileTypes: true })) {
      const fp = path.join(ev, e.name);
      const key = e.isDirectory() ? `evidence/${e.name}/` : `evidence/${e.name}`;
      groups[key] = e.isDirectory() ? dirSize(fp).bytes : fs.statSync(fp).size;
    }
  }
  const rd = path.join(analysisDir, 'redaction');
  if (fs.existsSync(rd)) groups['redaction/'] = dirSize(rd).bytes;
  const total = Object.values(groups).reduce((a, b) => a + b, 0);
  const rows = Object.entries(groups).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ part: k, bytes: v, pct: +(v * 100 / total).toFixed(1) }));
  return { analysisDir, totalBytes: total, totalKB: +(total / 1024).toFixed(0), rows };
}

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) { console.error('用法: node measure-size.js <analysisDir>'); process.exit(1); }
  const r = measure(dir);
  console.log(`总字节: ${r.totalBytes} (${r.totalKB} KB ≈ ${(r.totalBytes / 1048576).toFixed(2)} MB)`);
  console.log('占比:');
  for (const row of r.rows) console.log(`  ${String(row.bytes).padStart(9)}  ${String(row.pct).padStart(5)}%  ${row.part}`);
}

module.exports = { measure, dirSize };
