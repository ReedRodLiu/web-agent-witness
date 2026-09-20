// stale-lock impact probe —— 判定 Case A（可恢复）还是 Case B（USER-RECOVERY BLOCKER）。
//
// 纪律（用户指示）：
//   * 不修 root cause
//   * 不预先删除 lock 再测 —— 必须测**实际产品行为**
//   * 用「一次能够产生 .capture.lock 遗留的失败状态」作为输入
//
// 步骤：
//   1. 构造真实的失败状态：慢靶场（永不结束文档响应）+ capture-child + 启动窗口内硬杀
//      （与 crash-drill Part C 失败时的产物形态一致：锁残留 + 零时间线行）
//   2. 断言该状态：.capture.lock 存在、零时间线分片
//   3. 跑**真实正常启动入口** run-session --demo（含其启动扫描 scanAndRepairAll）
//   4. 观察：锁是否被清、manifest 是否纠偏、新 run 是否正常完成
//   5. 再跑一次 scanAndRepairAll → 幂等性（是否仍被反复命中）
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.resolve('.');
const dist = (...p) => path.join(ROOT, 'dist', ...p);
const { scanAndRepairAll } = require(dist('src', 'timeline', 'repair.js'));

const PROBE_ROOT = path.join(process.env.TEMP || '.', 'ac-stalelock-probe');
const RUN_DIR = path.join(PROBE_ROOT, 'run-stale');
const LOCK = path.join(RUN_DIR, 'raw', 'meta', '.capture.lock');

function log(s) { console.log(s); }
function hr(t) { console.log('\n' + '='.repeat(70) + '\n' + t + '\n' + '='.repeat(70)); }

function startSlowServer() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Transfer-Encoding': 'chunked' });
    res.write('<!doctype html><html><head><title>slow-boot</title></head><body><p>slow</p>');
    req.on('close', () => {});
    // 刻意不 res.end()：domcontentloaded 永不触发
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ url: 'http://127.0.0.1:' + server.address().port + '/slow', close: () => server.close() }));
  });
}

function timelineShards() {
  const raw = path.join(RUN_DIR, 'raw');
  if (!fs.existsSync(raw)) return [];
  return fs.readdirSync(raw).filter((f) => /^timeline.*\.ndjson$/.test(f));
}

function state(label) {
  const raw = path.join(RUN_DIR, 'raw');
  const shards = timelineShards();
  let rows = 0, firstKind = null, lastKind = null;
  if (shards.length) {
    const txt = fs.readFileSync(path.join(raw, shards[0]), 'utf8');
    const lines = txt.split('\n').filter((l) => l.trim());
    rows = lines.length;
    try { firstKind = JSON.parse(lines[0]).kind; } catch {}
    try { lastKind = JSON.parse(lines[lines.length - 1]).kind; } catch {}
  }
  const mf = path.join(RUN_DIR, 'manifest.json');
  const manifest = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, 'utf8')) : null;
  const st = {
    label,
    lockExists: fs.existsSync(LOCK),
    lockContent: fs.existsSync(LOCK) ? fs.readFileSync(LOCK, 'utf8').trim() : null,
    timelineShards: shards,
    rows, firstKind, lastKind,
    hasSnapshotsJson: fs.existsSync(path.join(raw, 'meta', 'snapshots.json')),
    manifestExists: !!manifest,
    captureStatus: manifest && manifest.capture ? manifest.capture.status : null,
    captureNote: manifest && manifest.capture ? manifest.capture.note : null,
    dirEntries: fs.existsSync(RUN_DIR) ? fs.readdirSync(RUN_DIR) : [],
  };
  log('[' + label + '] ' + JSON.stringify(st, null, 1));
  return st;
}

(async () => {
  hr('STEP 0 · 准备');
  fs.rmSync(PROBE_ROOT, { recursive: true, force: true });
  fs.mkdirSync(RUN_DIR, { recursive: true });
  log('probe root = ' + PROBE_ROOT);

  hr('STEP 1 · 构造失败状态（慢靶场 + 启动窗口内硬杀）');
  const site = await startSlowServer();
  log('慢靶场 = ' + site.url);
  const child = spawn(process.execPath, [dist('src', 'capture', 'capture-child.js'), '--run-dir', RUN_DIR, '--url', site.url], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += String(d); });
  child.stderr.on('data', (d) => { out += String(d); });

  await new Promise((r) => setTimeout(r, 1500));
  // 硬杀进程树（crash-drill 同款：Windows 下 kill -9 等价物，进程无清理机会）
  try {
    execFileSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'pipe' });
    log('taskkill /F /T ' + child.pid + ' → ok');
  } catch (e) { log('taskkill 失败: ' + e.message); }
  await new Promise((r) => setTimeout(r, 1200));
  try { site.close(); } catch {}
  log('子进程输出长度 = ' + out.length);
  const S1 = state('构造后');

  hr('STEP 2 · 断言输入状态是否构成「stale lock 遗留」');
  const isStaleLockState = S1.lockExists === true;
  log('锁残留 = ' + S1.lockExists + ' | 时间线分片数 = ' + S1.timelineShards.length + ' | 行数 = ' + S1.rows);
  log('构成 stale-lock 输入状态: ' + (isStaleLockState ? 'YES' : 'NO'));
  if (!isStaleLockState) {
    log('!! 未能构造出锁残留状态 —— 探针无效，需改用真实 crash-drill 失败态。');
    process.exit(3);
  }

  hr('STEP 3 · 真实正常启动（run-session --demo，含其启动扫描）');
  let startupLog = '';
  try {
    startupLog = execFileSync(process.execPath,
      [dist('src', 'orchestrator', 'run-session.js'), '--out', PROBE_ROOT, '--demo', 'fixture/demo-driver.js', '--demo-stop', 'float'],
      { cwd: ROOT, encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    startupLog = String((e.stdout || '') + (e.stderr || ''));
    log('run-session 退出异常: ' + e.message);
  }
  const tail = startupLog.split('\n').filter((l) => l.trim()).slice(-25).join('\n');
  log('--- run-session 输出尾部 ---\n' + tail);
  const startupScanLine = startupLog.split('\n').filter((l) => l.includes('补写崩溃封口') || l.includes('启动扫描')).join('\n');
  log('--- 启动扫描相关行 ---\n' + (startupScanLine || '(无)'));
  const newRunDirs = fs.readdirSync(PROBE_ROOT).filter((d) => d.startsWith('run-') && d !== 'run-stale');
  log('本次新生成的 run 目录 = ' + JSON.stringify(newRunDirs));

  const S2 = state('正常启动后');

  hr('STEP 4 · 幂等性：再跑一次 scanAndRepairAll');
  let second = [];
  try { second = scanAndRepairAll(PROBE_ROOT); } catch (e) { log('scan 抛错: ' + e.message); }
  log('第二次扫描返回条数 = ' + second.length + ' | runId = ' + JSON.stringify(second.map((r) => r.runId)));
  const S3 = state('二次扫描后');

  hr('判定');
  const lockCleanedByStartup = S1.lockExists && !S2.lockExists;
  const manifestCorrected = S2.captureStatus === 'crash-recovered';
  const startupCompleted = newRunDirs.length > 0;
  const idempotent = second.every((r) => r.runId !== 'run-stale');

  log('锁被正常启动清除          = ' + lockCleanedByStartup);
  log('manifest 纠偏 crash-recovered = ' + manifestCorrected);
  log('下一次启动正常完成并产出新 run = ' + startupCompleted);
  log('二次扫描不再命中该 run    = ' + idempotent);

  const caseA = lockCleanedByStartup && startupCompleted && idempotent;
  log('\n>>> 结论: ' + (caseA ? 'CASE A · recoverable startup failure' : 'CASE B · USER-RECOVERY BLOCKER（或探针不足）'));
  log('>>> 注: 本探针未预先删除 lock，全部为产品自身行为。');

  fs.writeFileSync(path.join(ROOT, '.scratch', 't17-reverify', 'stalelock-probe-result.json'),
    JSON.stringify({ S1, S2, S3, lockCleanedByStartup, manifestCorrected, startupCompleted, idempotent, secondScanRunIds: second.map((r) => r.runId), newRunDirs, startupScanLine, verdict: caseA ? 'CASE_A' : 'CASE_B_OR_INSUFFICIENT' }, null, 1) + '\n', 'utf8');
  process.exit(caseA ? 0 : 1);
})();
