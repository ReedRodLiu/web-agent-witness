/**
 * stress-capture.js — 崩溃实测用的真实 writer 压力子进程（脚手架，非框架代码）。
 *
 * 用途（仅用于 crash-drill 真实强杀实测）：用**真实 TimelineWriter** 在紧循环中持续写行，
 * 每行内联一个 2MB 大字段（仅用于逼出「写入被强杀打断的半截行」——正常载荷应外置 blobs，
 * 此处刻意放大单次 appendFileSync 的系统调用体积以复现撕裂尾行），随后由 drill 用 taskkill 强杀，
 * 验证 repair 把撕裂尾行原样隔离、全行可解析。
 *
 * 直接运行：node scripts/stress-capture.js <runDir>
 */
'use strict';
const path = require('path');
const { TimelineWriter } = require(path.join(__dirname, '..', 'dist', 'src', 'timeline', 'writer.js'));

const runDir = process.argv[2];
if (!runDir) {
  console.error('用法: node scripts/stress-capture.js <runDir>');
  process.exit(2);
}
const rawDir = path.join(runDir, 'raw');
const w = new TimelineWriter(rawDir);
// 内联大字段仅为逼出撕裂尾行（写入被强杀打断的半截行）；正常路径下应走 writeBlob 外置。
// 单次 appendFileSync 体积越大，强杀越可能落在写入系统调用中途 → 越容易复现撕裂尾行。
const rowMb = parseInt(process.env.STRESS_ROW_MB || '', 10);
const bigBytes = Number.isFinite(rowMb) && rowMb > 0 ? rowMb * 1024 * 1024 : 2 * 1024 * 1024;
const big = 'x'.repeat(bigBytes);
let i = 0;
while (true) {
  w.write({ kind: 'action.click', ts: Date.now(), page: { url: 'https://stress.local/' + (i % 10) }, n: i, data: big });
  i++;
}
