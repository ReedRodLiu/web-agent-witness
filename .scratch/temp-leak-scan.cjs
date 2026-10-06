#!/usr/bin/env node
/**
 * temp-leak-scan.cjs — 批量筛查：哪些测试文件泄漏 mkdtempSync 夹具目录
 *
 * 逐个跑太慢（每个文件 spawn 一次 node --test）。这里直接静态+动态结合：
 *   静态：parse 源文件，统计 mkdtempSync 出现次数 vs rmSync/rmdirSync 出现次数；
 *         mkdtempSync 附近 30 行内没有 rmSync ⇒ 高风险候选。
 *   动态：对高风险候选逐个跑（隔离 TEMP），确认是否真泄漏。
 *
 * 用途：Phase 1 的反馈回路需要「能稳定变红」；先定位红在哪。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SRC = 'tests';
const PREFIX = /^ac-[a-z]+-/;

function listTests() {
  return fs.readdirSync(SRC).filter((f) => f.endsWith('.test.ts')).sort();
}

/** 静态启发：mkdtempSync 的调用点是否在 try/finally 或其后有清理 */
function staticScan(file) {
  const text = fs.readFileSync(path.join(SRC, file), 'utf8');
  const lines = text.split(/\r?\n/);
  const makes = [];
  lines.forEach((ln, i) => {
    const m = /mkdtempSync\(\s*path\.join\(\s*os\.tmpdir\(\)\s*,\s*'([^']+)'/.exec(ln);
    if (m) makes.push({ line: i, idx: i + 1, prefix: m[1] });
  });
  if (makes.length === 0) return { file, makes: [], risky: [] };
  // 每个 mkdtemp 后 25 行内是否出现 rmSync 且带 force
  const risky = makes.filter((mk) => {
    const win = lines.slice(mk.idx, mk.idx + 25).join('\n');
    return !/rmSync\([^)]*recursive:\s*true[^)]*force:\s*true/.test(win);
  });
  return { file, makes, risky };
}

function dynamicCheck(distFile) {
  const iso = path.resolve('.scratch', 'tls-' + process.pid);
  fs.rmSync(iso, { recursive: true, force: true });
  fs.mkdirSync(iso, { recursive: true });
  const before = new Set(fs.readdirSync(iso));
  const r = spawnSync(process.execPath, ['--test', distFile], {
    encoding: 'utf8',
    env: Object.assign({}, process.env, { TEMP: iso, TMP: iso }),
    timeout: 120000,
  });
  const after = fs.readdirSync(iso, { withFileTypes: true })
    .filter((e) => e.isDirectory() && PREFIX.test(e.name) && !before.has(e.name))
    .map((e) => e.name);
  const text = (r.stdout || '') + (r.stderr || '');
  const counts = text.match(/^# (pass|fail) \d+$/gm) || [];
  fs.rmSync(iso, { recursive: true, force: true });
  return { leaked: after, testCounts: counts };
}

const results = [];
for (const f of listTests()) {
  const s = staticScan(f);
  if (s.makes.length === 0) continue;
  results.push(s);
}

console.log('=== 静态筛查：mkdtempSync 调用点 vs 25 行内是否有 force rmSync ===\n');
let totalMakes = 0, totalRisky = 0;
for (const r of results) {
  totalMakes += r.makes.length;
  totalRisky += r.risky.length;
  const flag = r.risky.length ? 'RISK' : ' ok ';
  console.log('[' + flag + '] ' + r.file.padEnd(46) +
    ' mkdtemp=' + String(r.makes.length).padStart(2) +
    ' 无清理点=' + r.risky.length);
  for (const mk of r.risky) {
    console.log('        L' + mk.line + "  prefix='" + mk.prefix + "'");
  }
}
console.log('\n合计：mkdtempSync 调用点 ' + totalMakes + ' 个，其中无就近 force 清理 ' + totalRisky + ' 个');

if (process.argv[2] === '--dynamic') {
  console.log('\n=== 动态确认（隔离 TEMP 逐个跑高风险文件）===\n');
  for (const r of results.filter((x) => x.risky.length)) {
    const dist = path.join('dist', 'tests', r.file.replace(/\.test\.ts$/, '.test.js'));
    if (!fs.existsSync(dist)) { console.log('  ' + r.file + '  (无 dist 产物，跳过)'); continue; }
    const d = dynamicCheck(dist);
    console.log((d.leaked.length ? 'RED  ' : 'GREEN') + ' ' + r.file.padEnd(46) +
      ' 遗留=' + String(d.leaked.length).padStart(3) + '  ' + d.testCounts.join(' '));
    if (d.leaked.length) {
      const by = {};
      for (const n of d.leaked) { const m = /^(ac-[a-z]+)-/.exec(n); if (m) by[m[1]] = (by[m[1]] || 0) + 1; }
      console.log('        泄漏前缀: ' + JSON.stringify(by));
    }
  }
}
