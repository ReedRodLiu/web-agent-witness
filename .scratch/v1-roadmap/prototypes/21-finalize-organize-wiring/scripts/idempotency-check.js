/**
 * idempotency-check.js — 幂等性判定脚本（工单21 Q2）
 *
 * 判定的业务含义：**同一份原始记录整理两次，必须得到同样的结论。**
 * 判定口径（方案甲）：B 类七份产物**字节完全一致**。不设「排除字段白名单」——
 * 一旦出现任何差异就算失败，并把逐字段 diff 打出来，不允许用「这个字段本来就会变」蒙过去。
 *
 * 用法：node scripts/idempotency-check.js <runId|runDir> [--rounds 2] [--json <落盘文件>]
 * 退出码：0 = 幂等；1 = 不幂等（并打印逐字段 diff）；2 = 参数/环境问题。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { diffFiles } = require('./deep-diff.js');
const { ARCHIVE_FILES, hashArchive } = require('../src/determinism.js');

const HERE = __dirname;
const ROOT_OUT = 'D:/development/网页采集/out';

function resolveRunDir(arg) {
  if (!arg) return null;
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  const p = path.join(ROOT_OUT, arg);
  return fs.existsSync(p) ? p : null;
}

function main() {
  const args = process.argv.slice(2);
  const runDir = resolveRunDir(args[0]);
  if (!runDir) {
    console.error('用法: node scripts/idempotency-check.js <runId|runDir> [--rounds 2] [--json <file>]');
    process.exit(2);
  }
  const rounds = Math.max(2, Number((args.includes('--rounds') && args[args.indexOf('--rounds') + 1]) || 2));
  const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
  const runId = path.basename(runDir);
  const analysisDir = path.join(runDir, 'analysis');

  console.log('== 幂等性判定 ==');
  console.log('判定口径: B 类七份产物字节完全一致（不排除任何字段）');
  console.log('run     : ' + runId);
  console.log('轮次    : ' + rounds);
  console.log('');

  const snapDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'p21-idem-'));
  const perRound = [];

  for (let i = 1; i <= rounds; i++) {
    // 每轮之前删掉 analysis/，保证是「从零整理」而不是「覆盖写」
    fs.rmSync(analysisDir, { recursive: true, force: true });
    const r = spawnSync(process.execPath, [path.join(HERE, '..', 'src', 'organize-cli.js'), runDir], { encoding: 'utf8' });
    if (r.status !== 0) {
      console.error('第 ' + i + ' 轮 organize 失败（exit=' + r.status + '）:');
      console.error(r.stdout || '');
      console.error(r.stderr || '');
      process.exit(2);
    }
    const dst = path.join(snapDir, 'round' + i);
    fs.mkdirSync(dst, { recursive: true });
    for (const n of ARCHIVE_FILES) fs.copyFileSync(path.join(analysisDir, n), path.join(dst, n));
    const h = hashArchive(dst);
    perRound.push({ round: i, dir: dst, hashes: h.perFile, fingerprint: h.fingerprint });
    console.log('第 ' + i + ' 轮 结论指纹 = ' + h.fingerprint);
    // 两轮之间隔开 1.1s：若产物仍带墙上时钟，一定会体现出来（不让时间戳巧合相同蒙混过关）
    if (i < rounds) spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},1100)']);
  }

  // ---- 比对 ----
  console.log('');
  console.log('逐文件比对（第 1 轮 vs 各后续轮）：');
  const base = perRound[0];
  let allSame = true;
  const diffs = [];
  for (let i = 1; i < perRound.length; i++) {
    const cur = perRound[i];
    for (const n of ARCHIVE_FILES) {
      const same = base.hashes[n] === cur.hashes[n];
      if (!same) allSame = false;
      console.log('  ' + (same ? 'SAME' : 'DIFF') + '  R1 vs R' + cur.round + '  ' + n.padEnd(18) +
        base.hashes[n] + '  ' + cur.hashes[n]);
      if (!same) {
        const d = diffFiles(path.join(base.dir, n), path.join(cur.dir, n));
        diffs.push({ file: n, round: cur.round, diff: d });
      }
    }
  }

  if (diffs.length) {
    console.log('');
    console.log('差异明细（逐字段）：');
    for (const d of diffs) {
      console.log('  [' + d.file + '] R1 vs R' + d.round + ' 共 ' + d.diff.length + ' 处');
      for (const one of d.diff) console.log('    ' + one.type + ' ' + one.path + '\n      A: ' + one.a + '\n      B: ' + one.b);
    }
  }

  console.log('');
  console.log('结论: ' + (allSame
    ? '幂等 —— 同一份原始记录整理 ' + rounds + ' 次，七份产物字节完全一致，结论指纹恒为 ' + base.fingerprint
    : '不幂等 —— 存在字节差异，见上方逐字段明细'));

  const report = {
    v: 1, kind: 'p21-idempotency-report', runId,
    criterion: 'B 类七份产物字节完全一致（不排除任何字段）',
    rounds, pass: allSame,
    fingerprints: perRound.map((r) => ({ round: r.round, fingerprint: r.fingerprint })),
    perFileHashes: perRound.map((r) => ({ round: r.round, hashes: r.hashes })),
    diffs,
    snapshotDir: snapDir,
  };
  if (jsonOut) {
    fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
    fs.writeFileSync(jsonOut, JSON.stringify(report, null, 1), 'utf8');
    console.log('报告已落盘: ' + jsonOut);
  }
  process.exit(allSame ? 0 : 1);
}

main();
