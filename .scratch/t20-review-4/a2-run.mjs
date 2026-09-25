// .scratch/t20-review-4/a2-run.mjs — 第四轮复审 P-1 真实站复现 runner（自研，不复用 t20-p1 目录）
// 用法: node .scratch/t20-review-4/a2-run.mjs <label> <runs> [--url <url>] [--stop enter|float]
// 每次 run = 直跑 dist/src/capture/capture-child.js + noop 驱动 + 真实站点（真浏览器路径）
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const repo = process.cwd();
const label = process.argv[2] || 'run';
const runs = Number(process.argv[3] || 3);
const urlIdx = process.argv.indexOf('--url');
const url = urlIdx >= 0 ? process.argv[urlIdx + 1] : 'https://www.saucedemo.com/';
const stopIdx = process.argv.indexOf('--stop');
const stop = stopIdx >= 0 ? process.argv[stopIdx + 1] : 'enter';

const base = path.join(repo, '.scratch', 't20-review-4');
const logsDir = path.join(base, 'logs');
fs.mkdirSync(logsDir, { recursive: true });
const jsonl = path.join(logsDir, label + '.jsonl');
fs.writeFileSync(jsonl, '');

function runOnce(args, outDir, logFile) {
  return new Promise((resolve) => {
    const out = fs.createWriteStream(logFile, { flags: 'w' });
    const t0 = Date.now();
    const child = spawn(process.execPath, args, {
      cwd: repo,
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.pipe(out);
    child.stderr.pipe(out);
    child.on('exit', (code) => out.end(() => resolve({ code, ms: Date.now() - t0 })));
    child.on('error', (e) => { out.write('\n[runner] spawn error ' + e.message + '\n'); out.end(() => resolve({ code: -1, ms: Date.now() - t0 })); });
  });
}

function analyze(runDir) {
  return new Promise((resolve) => {
    const a = spawn(process.execPath, [path.join(base, 'a2-analyze.mjs'), runDir], { cwd: repo });
    let buf = '';
    a.stdout.on('data', (d) => (buf += d));
    a.on('exit', () => { try { resolve(JSON.parse(buf.trim().split('\n').pop())); } catch { resolve({ error: 'analyze-failed', raw: buf.slice(0, 300) }); } });
  });
}

const summary = [];
for (let i = 1; i <= runs; i++) {
  const tag = label + '-' + String(i).padStart(2, '0');
  const outRoot = path.join(base, 'out', tag);
  const runId = 'run-' + tag;
  const runDir = path.join(outRoot, runId);
  fs.mkdirSync(runDir, { recursive: true });
  const logFile = path.join(logsDir, tag + '.log');
  const args = ['dist/src/capture/capture-child.js', '--run-dir', runDir, '--url', url,
    '--demo', '.scratch/t20-p1/drivers/noop-driver.js', '--demo-stop', stop];
  const res = await runOnce(args, outRoot, logFile);
  const a = await analyze(runDir);
  const rec = { ...a, exit: res.code, ms: res.ms, log: logFile };
  fs.appendFileSync(jsonl, JSON.stringify(rec) + '\n');
  console.log(tag, 'exit=' + res.code, 'marks=' + a.snapMarks, 'dangling=' + a.danglingRefs,
    'kept=' + a.ledgerKept, 'fail=' + a.ledgerFail, 'shots=' + (a.shotFiles || []).length, 'win=' + a.startupWindowMs + 'ms');
  summary.push(rec);
}
const TALLY = {
  runs: summary.length,
  exitCodes: summary.map((s) => s.exit),
  danglingRuns: summary.filter((s) => (s.danglingRefs || 0) > 0).length,
  totalDanglingRefs: summary.reduce((x, s) => x + (s.danglingRefs || 0), 0),
  totalMarks: summary.reduce((x, s) => x + (s.snapMarks || 0), 0),
  totalKept: summary.reduce((x, s) => x + (s.ledgerKept || 0), 0),
  totalFail: summary.reduce((x, s) => x + (s.ledgerFail || 0), 0),
  shotsPerRun: summary.map((s) => (s.shotFiles || []).length),
  contradictions: summary.reduce((x, s) => x + (s.contradictions || []).length, 0),
  windowsMs: summary.map((s) => s.startupWindowMs),
};
fs.appendFileSync(jsonl, JSON.stringify({ TALLY }) + '\n');
console.log('TALLY ' + JSON.stringify(TALLY));
void fileURLToPath;
