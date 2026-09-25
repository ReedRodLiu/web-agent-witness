// .scratch/t20-p1/e2e.mjs — 票 20 P-1 端到端复现 runner
// 用法: node .scratch/t20-p1/e2e.mjs <mode> <runs> [--site <url>]
//   mode=demo       : npm run demo（stock 驱动 + --demo-stop float）—— B 路径基线
//   mode=demo-enter : npm start -- --demo fixture/demo-driver.js --demo-stop enter
//   mode=demo-slow  : npm start -- --demo .scratch/t20-p1/drivers/slow-driver.js --demo-stop float（慢节奏对照）
//   mode=site       : 直跑 capture-child + noop 驱动 + 真实站点（A 模式配置；--demo-stop 由 AC_P1_STOP 控制）
// 每次 run 的原始 stdout/stderr → .scratch/t20-p1/logs/<label>-NN.log；分析行 → logs/<label>.jsonl
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const repo = process.cwd();
const mode = process.argv[2] || 'demo';
const runs = Number(process.argv[3] || 3);
const siteIdx = process.argv.indexOf('--site');
const site = siteIdx >= 0 ? process.argv[siteIdx + 1] : 'https://www.saucedemo.com/';
const stop = process.env.AC_P1_STOP || 'enter';

const logsDir = path.join(repo, '.scratch', 't20-p1', 'logs');
fs.mkdirSync(logsDir, { recursive: true });
// AC_P1_LABEL：给本轮加后缀，避免复用同名 out 目录（复用会命中宿主 safe-delete 批量闸门而启动失败，
// 且会让 analyze 读到上一轮的陈旧产物 —— 2026-09-26 01:02 实测踩过）。
const label = process.env.AC_P1_LABEL || mode;
const jsonl = path.join(logsDir, label + '.jsonl');

function runOnce(cmd, args, outDir, logFile, env) {
  return new Promise((resolve) => {
    const out = fs.createWriteStream(logFile, { flags: 'w' });
    const t0 = Date.now();
    const child = spawn(cmd, args, {
      cwd: repo,
      env: { ...process.env, ...(env || {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    });
    child.stdout.pipe(out);
    child.stderr.pipe(out);
    child.on('exit', (code) => {
      out.end(() => resolve({ code, ms: Date.now() - t0 }));
    });
    child.on('error', (e) => {
      out.write('\n[runner] spawn error: ' + e.message + '\n');
      out.end(() => resolve({ code: -1, ms: Date.now() - t0 }));
    });
  });
}

function analyze(runDir) {
  return new Promise((resolve) => {
    const a = spawn(process.execPath, [path.join(repo, '.scratch', 't20-p1', 'analyze.mjs'), runDir], {
      cwd: repo, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let buf = '';
    a.stdout.on('data', (d) => (buf += d));
    a.on('exit', () => {
      try { resolve(JSON.parse(buf.trim().split('\n').pop())); } catch { resolve({ error: 'analyze-failed', raw: buf.slice(0, 300) }); }
    });
  });
}

async function main() {
  fs.writeFileSync(jsonl, '');
  const summary = [];
  for (let i = 1; i <= runs; i++) {
    const labelFull = label + '-' + String(i).padStart(2, '0');
    const outRoot = path.join(repo, '.scratch', 't20-p1', 'out', labelFull);
    fs.mkdirSync(outRoot, { recursive: true });
    const logFile = path.join(logsDir, labelFull + '.log');
    let cmd, args, env;
    if (mode === 'demo') {
      cmd = 'npm'; args = ['run', 'demo', '--', '--out', outRoot];
    } else if (mode === 'demo-enter') {
      cmd = 'npm'; args = ['start', '--', '--demo', 'fixture/demo-driver.js', '--demo-stop', 'enter', '--out', outRoot];
    } else if (mode === 'demo-slow') {
      cmd = 'npm'; args = ['start', '--', '--demo', '.scratch/t20-p1/drivers/slow-driver.js', '--demo-stop', 'float', '--out', outRoot];
      env = { AC_P1_TICK_MS: process.env.AC_P1_TICK_MS || '1200', AC_P1_TAIL_MS: process.env.AC_P1_TAIL_MS || '4000' };
    } else if (mode === 'site' || mode === 'site-float') {
      const runId = 'run-' + labelFull;
      const runDir = path.join(outRoot, runId);
      fs.mkdirSync(runDir, { recursive: true });
      const driverPath = mode === 'site'
        ? '.scratch/t20-p1/drivers/noop-driver.js'
        : '.scratch/t20-p1/drivers/float-prep-driver.js';
      const stopMode = mode === 'site' ? stop : 'float';
      cmd = process.execPath;
      args = ['dist/src/capture/capture-child.js', '--run-dir', runDir, '--url', site,
        '--demo', driverPath, '--demo-stop', stopMode];
      const res = await runOnce(cmd, args, outRoot, logFile, env);
      const a = await analyze(runDir);
      const line = JSON.stringify({ ...a, exit: res.code, ms: res.ms, log: logFile });
      fs.appendFileSync(jsonl, line + '\n');
      console.log(labelFull, 'exit=' + res.code, 'marks=' + a.snapMarks, 'dangling=' + a.danglingRefs, 'buffered=' + a.bufferedRows, 'win=' + a.startupWindowMs + 'ms');
      summary.push(a);
      continue;
    } else {
      console.error('unknown mode ' + mode); process.exit(2);
    }
    const res = await runOnce(cmd, args, outRoot, logFile, env);
    // 找到 run 目录
    const entries = fs.readdirSync(outRoot).filter((f) => f.startsWith('run-'));
    let a = { error: 'no-run-dir' };
    if (entries.length) a = await analyze(path.join(outRoot, entries[0]));
    const line = JSON.stringify({ ...a, exit: res.code, ms: res.ms, log: logFile });
    fs.appendFileSync(jsonl, line + '\n');
    console.log(labelFull, 'exit=' + res.code, 'marks=' + (a.snapMarks), 'dangling=' + (a.danglingRefs), 'kept=' + (a.ledger && a.ledger.kept), 'fail=' + (a.ledger && a.ledger.fail), 'buffered=' + (a.bufferedRows), 'win=' + (a.startupWindowMs) + 'ms');
    summary.push(a);
  }
  // 汇总
  const n = summary.length;
  const tally = {
    runs: n,
    danglingRuns: summary.filter((s) => s.danglingRefs > 0).length,
    totalDanglingRefs: summary.reduce((x, s) => x + (s.danglingRefs || 0), 0),
    totalKept: summary.reduce((x, s) => x + ((s.ledger && s.ledger.kept) || 0), 0),
    totalFail: summary.reduce((x, s) => x + ((s.ledger && s.ledger.fail) || 0), 0),
    totalMarks: summary.reduce((x, s) => x + (s.snapMarks || 0), 0),
    shotsPerRun: summary.map((s) => (s.shotFiles || []).length),
    windowsMs: summary.map((s) => s.startupWindowMs),
  };
  fs.appendFileSync(jsonl, JSON.stringify({ TALLY: tally }) + '\n');
  console.log('TALLY ' + JSON.stringify(tally));
}
main();
