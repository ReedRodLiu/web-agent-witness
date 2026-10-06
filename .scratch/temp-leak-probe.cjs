#!/usr/bin/env node
/**
 * temp-leak-probe.cjs — 反馈回路（ diagnosing-bugs Phase 1）
 *
 * 判据：跑完目标测试后，**隔离 TEMP** 里残留的 ac-* 目录数 > 0 ⇒ 该测试泄漏。
 *
 * ⚠️ 实现约束（踩过的坑，必读）：
 *   本机上 `child_process.spawnSync/execFileSync` 跑 node 会返回 **EBUSY**
 *   （pid=0、status=null、stdout=undefined）——**不抛异常、不报错，静默失败**。
 *   探针 v1 用 spawnSync 收集结果，因此对 20 个文件全部报 GREEN，是**假信号**。
 *   ⇒ 本版改为：**Node 只负责准备/收尾，测试由 shell 用 `>` 重定向落盘**，
 *     再从落盘文件读结果。这是对策，不是风格选择。
 *
 * 用法：
 *   node .scratch/temp-leak-probe.cjs measure
 *   node .scratch/temp-leak-probe.cjs check <dist/tests/x.test.js> [隔离目录]
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

// 前缀口径（2026-10-06 修正）：
//   原口径 /^ac-[a-z]+-/ **漏检**含数字或大写的前缀 —— 实测漏掉 ac-m12-/ac-m16*/ac-dynA- 等，
//   在迁移前全量基线中真实 530 个目录只数到 224（漏检 306）。
//   正确口径 = 前缀以 ac- 开头即可（mkdtempSync 的第二个参数就是约定前缀，其余部分是随机后缀）。
const PREFIX = /^ac-/;
const mode = process.argv[2] || 'measure';

function snapshot(dir) {
  const out = [];
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) if (e.isDirectory() && PREFIX.test(e.name)) out.push(e.name);
  return out;
}

function byPrefix(names) {
  const c = {};
  for (const n of names) { const m = /^(ac-[a-z]+)-/.exec(n); if (m) c[m[1]] = (c[m[1]] || 0) + 1; }
  return c;
}

if (mode === 'measure') {
  const d = os.tmpdir();
  const snap = snapshot(d);
  console.log('TEMP      = ' + d);
  console.log('ac-* 目录 = ' + snap.length);
  const top = Object.entries(byPrefix(snap)).sort((a, b) => b[1] - a[1]).slice(0, 10);
  for (const [p, n] of top) console.log('  ' + p.padEnd(16) + n);
  process.exit(0);
}

if (mode === 'check') {
  const target = process.argv[3];
  if (!target) { console.error('用法: check <dist/tests/x.test.js> [isoDir]'); process.exit(2); }
  const iso = path.resolve(process.argv[4] || path.join('.scratch', 'tlp-run'));
  fs.rmSync(iso, { recursive: true, force: true });
  fs.mkdirSync(iso, { recursive: true });

  // 落盘由 shell 完成（本进程不 spawn —— 见文件头 EBUSY 说明）
  fs.writeFileSync(path.join(iso, '.target'), target);
  fs.writeFileSync(path.join(iso, '.isopath'), iso);
  console.log('隔离目录 = ' + iso);
  console.log('目标测试 = ' + target);
  console.log('结果文件 = ' + path.join(iso, 'result.txt'));
  console.log('判定     = 跑完后目录内残留 ac-* > 0 ⇒ RED');
  process.exit(0);
}

if (mode === 'verify') {
  const iso = path.resolve(process.argv[3] || path.join('.scratch', 'tlp-run'));
  const leaked = snapshot(iso).filter((n) => n !== '.probe-meta');
  const resPath = path.join(iso, 'result.txt');
  let counts = '(无结果文件)';
  if (fs.existsSync(resPath)) {
    const t = fs.readFileSync(resPath, 'utf8');
    const m = t.match(/^# (pass|fail) \d+$/gm);
    if (m) counts = m.join(' ');
  }
  console.log('测试结果 : ' + counts);
  console.log('遗留目录 : ' + leaked.length);
  if (leaked.length) {
    for (const [p, n] of Object.entries(byPrefix(leaked)).sort((a, b) => b[1] - a[1])) {
      console.log('  ' + p.padEnd(16) + n);
    }
  }
  const verdict = leaked.length ? 'RED' : 'GREEN';
  console.log('\n判据: ' + verdict + ' —— ' +
    (leaked.length ? leaked.length + ' 个夹具目录未清理（泄漏成立）' : '无泄漏'));
  process.exit(leaked.length ? 1 : 0);
}

console.error('模式: measure | check | verify');
process.exit(2);
