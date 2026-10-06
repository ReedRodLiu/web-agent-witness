/**
 * crash-drill.js — 崩溃安全网实测驱动（**脚手架，非框架代码**；不针对 fixture 做任何选择器/URL 假设）。
 *
 * 三段实测（对应票 02 判据⑥⑦⑨ + D2 修复）：
 *
 *  Part A【真实强杀】真实 `taskkill /F /T /PID <真实 Windows PID>`（Windows 下的 `kill -9` 等价物：
 *    进程无清理机会）打断**真实 TimelineWriter** 写入中的采集进程，验证：
 *      - 强杀后时间线**全部完整行可解析**（badJsonRows=0）；
 *      - 杀点落在中后段（已落盘多行、已滚动到第 2 片及以上）；
 *      - 启动补封口 `reason=seal-repaired-crash` 且如实标注「非采集进程原笔」；
 *      - manifest 的 capture.status/sealReason 同步纠正，且与 degrade[] 不自相矛盾；
 *      - organize 只读 raw 产出非空 `analysis/index.json`（A10「analysis 非空档」判据）。
 *    实测结论（与工单21 原型 e4a 一致）：`appendFileSync` 对中小行是**单次写系统调用**，
 *    `taskkill /F` 落在两次 append 之间时，尾行是**完整行**而非半截行 —— 故 Part A 通常观测不到撕裂尾行；
 *    此现象如实记录（若恰好观测到则一并核验字节级隔离）。
 *
 *  Part B【构造用例·撕裂尾行】**人为构造**「写入被打断的半截尾行」（末尾无换行），验证：
 *      - 修复前 `badJsonRows > 0` 且末行非 seal（FAIL 路径真实存在）；
 *      - 修复把半截尾行**逐字节原样**移入 `raw/meta/torn-tail-00000N.bin`（sha256 相等）；
 *      - 原分片完整区**逐字节未动**（只砍掉半截行，历史行零改动）；
 *      - `meta/integrity.json` 如实标注；补写 seal 标注「非采集进程原笔」；manifest 纠正 + degrade 两码。
 *    用例带 `syntheticCase: true` 标记，**不得冒充真实崩溃观测**。
 *
 *  Part C【启动窗口竞态·真实进程 + 真实浏览器】真实 `capture-child` 进程 + 真实 headful Chromium：
 *      - 靶场**故意不结束文档响应**，使 `goto({waitUntil:'domcontentloaded'})` 持续挂起 → 稳定制造
 *        「启动窗口」（meta.session 尚未落盘、首步时钟校准尚未完成）；
 *      - 在该窗口内向子进程 stdin 写回车，走 **stdin-enter 入口**触发 `requestFinalize`。说明：三项结束
 *        入口（float-stop / context-close / stdin-enter）共用同一条 `requestFinalize` 门禁，drill 无 GUI
 *        句柄无法凭空「关窗」，故取可自动化的同路入口——此处如实标注，**不冒充关窗**；
 *      - 验证 D2 修复：**首行仍恒为 meta.session**（修复前此处是 meta.seal）、末行 meta.seal、
 *        seq 自 1 连续、全行可解析、无残留活动锁，且该 run 被如实标注为「启动期截断」
 *        （`meta.seal.degraded=true` + note，并传导到 organize 的降级声明）。
 *
 * 已知局限（**如实标注、不得当作已验证**）：「强杀点落在已产生多张快照与结构文件的中后段」依赖票 05
 *   （快照）/ 票 06（struct-v0.1），本票尚未实现 → 只能保证「杀点落在中后段（多行、已滚片）」；
 *   待 05/06 落地后在真实 run 上复核（见报告「坑 1」）。
 *
 * 用法：node scripts/crash-drill.js
 * 证据：<tmp>/ac-crash-drill/evidence.json
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const {
  ROOT,
  LEGACY_FIXED_RUN_NAMES,
  partARunDir,
  partBRunDir,
  partCRunDir,
  legacyFixedRunDir,
  profileDirFor,
  readDirEntryCount,
  bestEffortRemove,
} = require('./crash-drill-paths.js');

const dist = (...p) => path.join(__dirname, '..', 'dist', ...p);
const { listTimelineShards, readTimelineRows, readTimelineRowsWithBad, isRunSealed } = require(dist('src', 'timeline', 'writer.js'));
const { repairRun, scanAndRepairAll } = require(dist('src', 'timeline', 'repair.js'));
const { runOrganize } = require(dist('src', 'organize', 'organize-cli.js'));

const REPO_ROOT = path.join(__dirname, '..');
const ROW_MB = 16; // 单行内联体积（刻意放大以逼出滚动分片与「写入中途被强杀」；正常载荷应走 writeBlob 外置）
const KILL_DELAY_MS = 1500;
const taskkillExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const rel = (runDir, abs) => path.relative(runDir, abs).split(path.sep).join('/');
const safeJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };

/** 快照一个 run 的时间线现状：分片、行数、坏行、完整区与尾行字节（用于修复前后逐字节比对）。 */
function snapshotRaw(runDir) {
  const rawDir = path.join(runDir, 'raw');
  const shards = listTimelineShards(rawDir);
  const withBad = readTimelineRowsWithBad(rawDir);
  const last = shards[shards.length - 1];
  const lastBuf = last ? fs.readFileSync(last) : Buffer.alloc(0);
  const lastNl = lastBuf.lastIndexOf(0x0a);
  const completeBytes = lastNl === -1 ? 0 : lastNl + 1; // 完整区 = [0, completeBytes)
  const tail = lastBuf.subarray(completeBytes);
  return {
    shards: shards.map((f) => ({ file: rel(runDir, f), bytes: fs.statSync(f).size })),
    totalBytes: shards.reduce((n, f) => n + fs.statSync(f).size, 0),
    rows: withBad.rows.length,
    badJsonRows: withBad.badJsonRows,
    lastShard: last ? rel(runDir, last) : null,
    lastShardBytes: lastBuf.length,
    completeRegion: { bytes: completeBytes, sha256: sha256(lastBuf.subarray(0, completeBytes)) },
    tornTail: { bytes: tail.length, sha256: sha256(tail) },
    lastRowKind: withBad.rows.length ? String(withBad.rows[withBad.rows.length - 1].kind) : null,
  };
}

function seedCrashManifest(runDir) {
  fs.mkdirSync(path.join(runDir, 'raw'), { recursive: true });
  fs.writeFileSync(
    path.join(runDir, 'manifest.json'),
    JSON.stringify(
      {
        v: 1, kind: 'session-manifest', schema: 'docs/schema-v0.1.md §1（元数据单一落点）',
        runId: path.basename(runDir), startedAt: Date.now(),
        capture: { status: 'running', mode: 'crash-drill', events: 0 },
      }, null, 1,
    ) + '\n',
    'utf8',
  );
}

/** 修复后的公共核验：返回逐项事实（供 A/B 两段复用）。 */
function afterRepairFacts(runDir, pre, opts) {
  const rawDir = path.join(runDir, 'raw');
  // 崩溃安全网修复：Part A 走**生产入口** scanAndRepairAll（编排进程启动时调用），
  // Part B（构造用例）直接走 repairRun（scanAndRepairAll 的构造用例覆盖由单元测试保证）。
  let repair;
  let scanSummary = null;
  if (opts && opts.viaScan) {
    const before = isRunSealed(rawDir);
    const results = scanAndRepairAll(path.dirname(runDir));
    scanSummary = { scannedRepaired: results.map((r) => r.runId), targetFound: results.some((r) => r.runId === path.basename(runDir)), sealedBeforeScan: before };
    repair = results.find((r) => r.runId === path.basename(runDir));
    if (!repair) repair = repairRun(runDir); // 兜底（不应发生）
  } else {
    repair = repairRun(runDir);
  }
  const post = readTimelineRowsWithBad(rawDir);
  const shardsAfter = listTimelineShards(rawDir);
  const lastShard = shardsAfter[shardsAfter.length - 1];
  const bufAfter = lastShard ? fs.readFileSync(lastShard) : Buffer.alloc(0);
  const binAbs = path.join(rawDir, repair.tornTail ? repair.tornTail.fileRel : 'meta/__none__');
  const binExists = !!repair.tornTail && fs.existsSync(binAbs);
  const binBytes = binExists ? fs.readFileSync(binAbs) : Buffer.alloc(0);
  const completeRegionIntact =
    bufAfter.length >= pre.completeRegion.bytes &&
    sha256(bufAfter.subarray(0, pre.completeRegion.bytes)) === pre.completeRegion.sha256;
  // 完整区之后只应剩「补写的留痕行 + seal 一行」，且全部可解析；残留半截行即判失败。
  let halfLineRemoved = false;
  if (completeRegionIntact) {
    const remainder = bufAfter.subarray(pre.completeRegion.bytes).toString('utf8');
    const lines = remainder.split('\n').filter((l) => l.trim());
    try {
      const parsed = lines.map((l) => JSON.parse(l));
      halfLineRemoved =
        remainder.endsWith('\n') &&
        parsed.length >= 1 &&
        parsed.every((r) => typeof r.seq === 'number') &&
        parsed[parsed.length - 1].kind === 'meta.seal';
    } catch { halfLineRemoved = false; }
  }

  // organize 只读核验：整理前后 raw 全部分片字节一致
  const rawHashBefore = shardsAfter.map((f) => sha256(fs.readFileSync(f))).join(',');
  const organize = runOrganize(runDir);
  const rawHashAfter = listTimelineShards(rawDir).map((f) => sha256(fs.readFileSync(f))).join(',');
  const indexFile = path.join(runDir, 'analysis', 'index.json');
  const index = safeJson(indexFile);
  const manifest = safeJson(path.join(runDir, 'manifest.json'));
  const integrity = safeJson(path.join(rawDir, 'meta', 'integrity.json'));
  const sealRow = post.rows.length ? post.rows[post.rows.length - 1] : null;
  const integrityRow = post.rows.find((r) => r.kind === 'meta.integrity') || null;
  const degrade = (manifest && manifest.degrade) || [];
  const codes = degrade.map((d) => d.code);

  return {
    // 票 11 注（crash-drill 本地修复）：evidence 不再内嵌**完整行数组**——16MB×N 压力行随 I/O 速度
    // 方差可超过 Node 字符串上限（实测 33 行 = 536,875,869 字符 > 536,870,888 → JSON.stringify
    // RangeError，证据文件写入崩溃）。checks 只消费行数与 badJsonRows 计数，故此处落**摘要**；
    // 完整行仍在 run 目录磁盘上可查（runDir 随 evidence 一并登记）。
    postSummary: { rows: post.rows.length, badJsonRows: post.badJsonRows },
    repair: {
      path: opts && opts.viaScan ? 'scanAndRepairAll（生产入口）' : 'repairRun',
      scanSummary,
      sealed: repair.sealed,
      repairedSeal: repair.repairedSeal,
      badJsonRows: repair.badJsonRows,
      sealReason: repair.sealReason,
      tornTailFileRel: repair.tornTail ? repair.tornTail.fileRel : null,
      degradeCodes: repair.degradeCodes,
    },
    tornTail: repair.tornTail
      ? { fileRel: repair.tornTail.fileRel, bytes: repair.tornTail.bytes, sha256: sha256(binBytes), originalShard: repair.tornTail.originalShard }
      : null,
    tornTailByteExact: binExists && sha256(binBytes) === pre.tornTail.sha256,
    completeRegionIntact,
    halfLineRemoved,
    integrity,
    integrityRow: integrityRow
      ? { seq: integrityRow.seq, kind: integrityRow.kind, issue: integrityRow.issue, tornBytes: integrityRow.tornBytes, quarantine: integrityRow.quarantine }
      : null,
    sealRow: sealRow
      ? { v: sealRow.v, seq: sealRow.seq, kind: sealRow.kind, reason: sealRow.reason, count: sealRow.count, repaired: sealRow.repaired, repairedBy: sealRow.repairedBy, note: sealRow.note }
      : null,
    manifestAfter: {
      captureStatus: manifest && manifest.capture && manifest.capture.status,
      sealReason: manifest && manifest.capture && manifest.capture.sealReason,
      sealRepaired: manifest && manifest.capture && manifest.capture.sealRepaired,
      degrade: codes,
    },
    organize: {
      result: organize,
      indexFileWritten: fs.existsSync(indexFile),
      analysisNonEmpty: !!(index && index.overview),
      overviewDegraded: index && index.overview ? index.overview.degraded : null,
      overviewSeal: index && index.overview ? index.overview.seal : null,
      overviewIntegrity: index && index.overview ? index.overview.integrity : null,
      timelineRows: index && index.summary ? index.summary.timelineRows : null,
      rawUnchanged: rawHashBefore === rawHashAfter,
    },
  };
}

// ============================================================ Part A：真实强杀
function partA(done) {
  const runDir = partARunDir();
  fs.mkdirSync(runDir, { recursive: true });
  seedCrashManifest(runDir);

  const child = spawn(process.execPath, [path.join(__dirname, 'stress-capture.js'), runDir], {
    stdio: 'ignore',
    detached: true,
    env: Object.assign({}, process.env, { STRESS_ROW_MB: String(ROW_MB) }),
  });
  const pid = child.pid;
  child.on('error', (e) => { console.error('[drill] 压力子进程启动失败：' + e.message); process.exit(1); });

  setTimeout(() => {
    let kill = { method: 'taskkill /F /T /PID ' + pid, ok: false, output: '', error: '' };
    try {
      kill.output = String(execFileSync(taskkillExe, ['/F', '/T', '/PID', String(pid)], { encoding: 'utf8' }));
      kill.ok = true;
    } catch (e) {
      kill.error = String((e && e.stdout) || (e && e.message) || e);
      try { child.kill('SIGKILL'); } catch (_) { /* 兜底 */ }
    }
    setTimeout(() => {
      const pre = snapshotRaw(runDir);
      console.log(
        '[drill][A] pid=' + pid + ' kill=' + (kill.ok ? 'ok' : 'fallback') + ' shards=' + pre.shards.length +
        ' bytes=' + pre.totalBytes + ' rows=' + pre.rows + ' badJsonRows=' + pre.badJsonRows +
        ' last=' + pre.lastRowKind + ' tornTail=' + pre.tornTail.bytes + 'B',
      );
      const after = afterRepairFacts(runDir, pre, { viaScan: true });
      done({ pid, kill, runDir, pre, after });
    }, 500);
  }, KILL_DELAY_MS);
}

// ============================================================ Part B：构造用例（撕裂尾行）
function partB() {
  const runDir = partBRunDir();
  fs.mkdirSync(runDir, { recursive: true });
  seedCrashManifest(runDir);

  const row = (seq, kind) =>
    JSON.stringify({ v: 1, seq, kind, ts: 1788416000000 + seq, recv: 1788416000000 + seq, page: { url: 'https://crash-drill.local/p' + (seq % 3), title: 't' } }) + '\n';
  // 「中后段」：已落盘 12 条完整行（多页面/多 kind），第 13 行写到一半被强杀（末尾无换行，JSON 未闭合）
  let text = '';
  for (let i = 1; i <= 12; i++) text += row(i, i === 1 ? 'meta.session' : i % 4 === 0 ? 'action.nav' : 'action.click');
  const halfLine = '{"v":1,"seq":13,"kind":"action.click","ts":1788416000013,"page":{"url":"https://crash-drill.local/p1","ti';
  text += halfLine;
  fs.writeFileSync(path.join(runDir, 'raw', 'timeline-000001.ndjson'), text, 'utf8');

  const pre = snapshotRaw(runDir);
  console.log('[drill][B] 构造 run：完整行=' + pre.rows + ' badJsonRows=' + pre.badJsonRows + ' last=' + pre.lastRowKind + ' 半截尾行=' + pre.tornTail.bytes + 'B');
  const after = afterRepairFacts(runDir, pre);
  return { runDir, pre, after, halfLine };
}

// ============================================================ Part C：启动窗口竞态（D2）
/**
 * 极慢靶场：故意**不结束**文档响应（chunked 写一半就挂着），使
 * `goto({waitUntil:'domcontentloaded'})` 永不返回 → 稳定制造「启动窗口」。
 */
function startSlowServer() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Transfer-Encoding': 'chunked' });
    res.write('<!doctype html><html><head><title>slow-boot</title></head><body><p>slow</p>');
    req.on('close', () => { /* 客户端断开不处理 */ });
    // 刻意不 res.end()：domcontentloaded 不触发 → capture-child 的 goto 一直挂起
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ url: 'http://127.0.0.1:' + server.address().port + '/slow', close: () => server.close() });
    });
  });
}

const C_IN_WINDOW_TRIGGER_MS = 1500; // 启动窗口内触发结束（浏览器启动 + goto 挂起期间）
const C_CHILD_TIMEOUT_MS = 45000;

function partC(cb) {
  // ⚠️ 一次性 run 名（2026-10-06 RC closure 修复）。曾硬编码 `ROOT/boot-race`，
  // 而 capture-child 的 profile 目录按 `basename(runDir)` 派生 ⇒ 每轮复用同一 profile
  // 并在启动第一步递归删除它 ⇒ 既继承上一轮状态，又触发宿主批量删除闸门，
  // 使子进程在采集代码一行未跑之前退出（rows:0 / exitCode:1），被误读为「产品启动挂起」。
  // 唯一 run 名 ⇒ profile 目录全新 ⇒ rmSync 作用在不存在的路径上（force:true，零删除）。
  const runDir = partCRunDir();
  const profileDir = profileDirFor(REPO_ROOT, runDir);
  // 被测条件的前置事实：profile 目录此刻必须**不存在**（否则说明命名退化，历史状态会渗入）。
  const profileEntriesBefore = readDirEntryCount(profileDir);
  fs.mkdirSync(runDir, { recursive: true });

  startSlowServer().then((site) => {
    const child = spawn(process.execPath, [dist('src', 'capture', 'capture-child.js'), '--run-dir', runDir, '--url', site.url], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (d) => { output += String(d); });
    child.stderr.on('data', (d) => { output += String(d); });

    const triggers = { stdoutNewline: false, atMs: null, exitCode: null, timedOut: false };
    const t0 = Date.now();
    setTimeout(() => {
      try { child.stdin.write('\n'); triggers.stdoutNewline = true; triggers.atMs = Date.now() - t0; } catch { /* ignore */ }
    }, C_IN_WINDOW_TRIGGER_MS);
    const hardStop = setTimeout(() => { triggers.timedOut = true; try { child.kill('SIGKILL'); } catch { /* ignore */ } }, C_CHILD_TIMEOUT_MS);

    child.on('error', (e) => {
      clearTimeout(hardStop);
      try { site.close(); } catch { /* ignore */ }
      const cleanup = bestEffortRemove(profileDir);
      cb({ runDir, profileDir, profileEntriesBefore, profileEntriesAfter: null, profileCleanup: cleanup, url: site.url, spawnError: e.message, triggers });
    });
    child.on('exit', (code) => {
      clearTimeout(hardStop);
      triggers.exitCode = code;
      try { site.close(); } catch { /* ignore */ }

      const rawDir = path.join(runDir, 'raw');
      const post = readTimelineRowsWithBad(rawDir);
      const rows = post.rows;
      const first = rows[0] || null;
      const last = rows[rows.length - 1] || null;
      const session = rows.find((r) => r.kind === 'meta.session') || null;
      const seal = last && last.kind === 'meta.seal' ? last : rows.find((r) => r.kind === 'meta.seal') || null;
      const seqContinuous = rows.length > 0 && rows.every((r, i) => typeof r.seq === 'number' && r.seq === i + 1);

      // organize 只读核验：降级标注是否传导到 B 类入口（失败不掩盖时间线事实）
      let organizeIndex = null;
      let organizeError = null;
      try {
        runOrganize(runDir);
        organizeIndex = safeJson(path.join(runDir, 'analysis', 'index.json'));
      } catch (e) { organizeError = String((e && e.message) || e); }

      // 收尾：profile 目录是 drill 自己派生的（按 basename(runDir)），清理责任在 drill。
      // 只删这一个路径，绝不遍历 profile/；失败如实记录但**不让 drill 判 FAIL**（清理非被测条件）。
      const profileEntriesAfter = readDirEntryCount(profileDir);
      const profileCleanup = bestEffortRemove(profileDir);

      cb({
        runDir,
        profileDir,
        profileEntriesBefore,
        profileEntriesAfter,
        profileCleanup,
        url: site.url,
        triggers,
        outputTail: output.slice(-1500),
        beforeRepair: {
          rows: rows.length,
          badJsonRows: post.badJsonRows,
          firstRowKind: first ? String(first.kind) : null,
          lastRowKind: last ? String(last.kind) : null,
          sessionClock: session ? (session.clock === undefined ? undefined : session.clock) : null,
          sealDegraded: seal ? seal.degraded === true : null,
          sealNote: seal ? (seal.note === undefined ? null : seal.note) : null,
          seqContinuous,
          lockLeftBehind: fs.existsSync(path.join(rawDir, 'meta', '.capture.lock')),
        },
        organize: {
          error: organizeError,
          degraded: organizeIndex && organizeIndex.overview ? organizeIndex.overview.degraded : null,
          sealDegraded: organizeIndex && organizeIndex.overview && organizeIndex.overview.seal ? organizeIndex.overview.seal.degraded : null,
        },
      });
    });
  });
}

// ============================================================ 汇总
function main() {
  // ROOT 只做「确保存在」，**不再整目录递归删除**（旧实现每轮 rmSync 整个 ROOT，
  // 在批量删除闸门下有被拦风险，且drill 产物是证据）。run目录已按唯一命名，无需清扫即不会撞名。
  fs.mkdirSync(ROOT, { recursive: true });
  console.log('[drill] Part A 真实强杀（taskkill /F /T，单行 ' + ROW_MB + 'MB，杀点 ' + KILL_DELAY_MS + 'ms）');

  partA((a) => {
    console.log('[drill] Part B 构造用例（撕裂尾行，syntheticCase=true）');
    const b = partB();
    console.log('[drill] Part C 启动窗口竞态（极慢靶场 + 启动窗口内结束，D2）');
    partC((c) => {

    // ---- Part A 断言 ----
    const aChecks = {
      'A 强杀成功（taskkill /F /T 真进程）': a.kill.ok,
      'A 生产入口 scanAndRepairAll 识别并补封口该 run': a.after.repair.scanSummary && a.after.repair.scanSummary.targetFound === true && a.after.repair.scanSummary.sealedBeforeScan === false,
      'A 杀点在中后段：已落盘多行': a.pre.rows >= 5,
      'A 杀点在中后段：已滚动多分片': a.pre.shards.length >= 2,
      'A 强杀后全部完整行可解析（badJsonRows=0）': a.pre.badJsonRows === 0,
      'A 修复前未封口（末行非 meta.seal）': a.pre.lastRowKind !== 'meta.seal',
      'A 修复后全部行可解析（badJsonRows=0）': a.after.postSummary.badJsonRows === 0,
      'A 启动补封口 reason=seal-repaired-crash 且 repaired=true': !!a.after.sealRow && a.after.sealRow.reason === 'seal-repaired-crash' && a.after.sealRow.repaired === true,
      'A seal 标注「非采集进程原笔」': !!a.after.sealRow && String(a.after.sealRow.note || '').includes('非采集进程原笔'),
      'A seal.count 与总行数自洽': !!a.after.sealRow && a.after.sealRow.count === a.after.postSummary.rows,
      'A manifest capture.status 纠正为 crash-recovered': a.after.manifestAfter.captureStatus === 'crash-recovered',
      'A manifest sealReason 纠正': a.after.manifestAfter.sealReason === 'seal-repaired-crash',
      'A degrade[] 含 session.seal-repaired': a.after.manifestAfter.degrade.includes('session.seal-repaired'),
      'A analysis 非空档（A10）': a.after.organize.analysisNonEmpty,
      'A organize 对 raw 只读': a.after.organize.rawUnchanged,
      'A 若观测到撕裂尾行则字节级隔离成立': a.pre.tornTail.bytes === 0 || a.after.tornTailByteExact,
    };

    // ---- Part B 断言 ----
    const bChecks = {
      'B 修复前 badJsonRows>0（FAIL 路径真实）': b.pre.badJsonRows > 0,
      'B 修复前末行非 meta.seal（未封口）': b.pre.lastRowKind !== 'meta.seal',
      'B 修复后 badJsonRows=0': b.after.postSummary.badJsonRows === 0,
      'B 撕裂尾行原样隔离（sha256 相等）': b.after.tornTailByteExact,
      'B 完整区逐字节未动（只砍掉半截行）': b.after.completeRegionIntact,
      'B 半截行已从原分片移除': b.after.halfLineRemoved,
      'B integrity 如实标注撕裂尾行（相对 raw/ 路径）': !!(b.after.integrity && b.after.integrity.tornTail && b.after.integrity.tornTail.fileRel && b.after.integrity.badJsonRows === 0),
      'B integrity 不含宿主绝对路径': !/[A-Za-z]:[\\/]/.test(JSON.stringify(b.after.integrity)),
      'B 补写 seal 且标注「非采集进程原笔」': !!b.after.sealRow && b.after.sealRow.repaired === true && String(b.after.sealRow.note || '').includes('非采集进程原笔'),
      'B seal.count 与总行数自洽': !!b.after.sealRow && b.after.sealRow.count === b.after.postSummary.rows,
      'B 时间线内 meta.integrity 留痕（quarantine 为相对 raw/ 路径）': !!(b.after.integrityRow && b.after.integrityRow.issue === 'torn-tail-line' && b.after.integrityRow.quarantine === b.after.tornTail.fileRel && !/[A-Za-z]:[\\/]/.test(String(b.after.integrityRow.quarantine))),
      'B manifest 纠正为 crash-recovered + sealReason': b.after.manifestAfter.captureStatus === 'crash-recovered' && b.after.manifestAfter.sealReason === 'seal-repaired-crash',
      'B degrade[] 含两码（seal-repaired + crash-recovered）': b.after.manifestAfter.degrade.includes('session.seal-repaired') && b.after.manifestAfter.degrade.includes('session.crash-recovered'),
      'B analysis 非空档且如实降级': b.after.organize.analysisNonEmpty && b.after.organize.overviewDegraded === true,
      'B analysis 暴露 integrity 与补写封口': !!(b.after.organize.overviewIntegrity && b.after.organize.overviewIntegrity.tornTail) && !!(b.after.organize.overviewSeal && b.after.organize.overviewSeal.repaired === true),
      'B organize 对 raw 只读': b.after.organize.rawUnchanged,
    };

    // ---- Part C 断言（票02 D2：启动窗口竞态）----
    const cChecks = {
      'C 启动窗口内结束：子进程正常收尾（exit=0）': c.triggers.exitCode === 0 && c.triggers.timedOut === false,
      'C 结束信号确在启动窗口内（meta.session.clock 缺席 → 首步校准被抢先）': c.beforeRepair.sessionClock === null,
      'C 首行仍恒为 meta.session（D2 核心：不出现「首行=meta.seal」的坏档）': c.beforeRepair.firstRowKind === 'meta.session',
      'C 末行 meta.seal（收尾完整）': c.beforeRepair.lastRowKind === 'meta.seal',
      'C seq 自 1 连续': c.beforeRepair.seqContinuous,
      'C 全行可解析（badJsonRows=0）': c.beforeRepair.badJsonRows === 0,
      'C 启动期截断被如实标注（seal.degraded=true + note）': c.beforeRepair.sealDegraded === true && !!c.beforeRepair.sealNote,
      'C 正常收尾删锁，无残留活动锁': c.beforeRepair.lockLeftBehind === false,
      'C 降级标注传导到 organize（B 类入口如实降级）': c.organize.degraded === true && c.organize.sealDegraded === true,
      // ---- harness 自检（2026-10-06 RC closure 新增；这三条锁的是「被测条件不被自身状态污染」）----
      'C harness：profile 目录在启动前不存在（唯一 run 名 ⇒ 历史状态零渗入）': c.profileEntriesBefore === 0,
      'C harness：run 名为「用途-UTC紧凑-随机后缀」形态（非固定名，每轮唯一）':
        /^[a-z]+(?:-[a-z]+)*-[0-9]{8}T[0-9]{6}-[0-9a-z]{4,8}$/.test(path.basename(c.runDir)),
      'C harness：runDir 不等于任何历史固定名目录':
        !LEGACY_FIXED_RUN_NAMES.some((n) => c.runDir === legacyFixedRunDir(n)),
      // 注：profile 目录的**收尾清理**只作为 evidence 事实记录（profileCleanup），
      // 不作为 PASS/FAIL 判据 —— 它是卫生动作，不是被测条件；
      // 且在带批量删除闸门的宿主上可能失败，那是环境限制，不该把环境限制读成产品缺陷。
      // 「被测条件不被自身状态污染」由上面 profileEntriesBefore === 0 与唯一 run 名保证。
    };

    const evidence = {
      summary: {
        killMethod: 'taskkill /F /T /PID <真实 Windows PID>（Windows 下 kill -9 等价物：进程无清理机会）',
        realKillObservedTornTail: a.pre.tornTail.bytes > 0,
        realKillNote:
          'appendFileSync 对中小行是单次写系统调用；taskkill 落在两次 append 之间时尾行是完整行。' +
          '与工单21 原型 e4a 观测一致（真实强杀未产生半截行），故撕裂尾行改用 Part B 显式构造用例验证。',
        bootRaceNote:
          'Part C：靶场故意不结束文档响应 → goto 挂起 → 启动窗口内由 stdin-enter 入口触发同路 ' +
          'requestFinalize（float-stop / context-close / stdin-enter 共用同一门禁；drill 无 GUI 句柄，' +
          '不冒充「关窗」）。验证首行恒为 meta.session 且启动期截断被如实标注。',
        inlineRowMb: ROW_MB, killDelayMs: KILL_DELAY_MS, bootRaceTriggerMs: C_IN_WINDOW_TRIGGER_MS,
        knownLimitation:
          '「强杀点落在已产生多张快照与结构文件的中后段」依赖票 05/06（未实现）→ 本票只验证「杀点落在中后段（多行、已滚片）」' +
          '与「analysis 非空档」；待 05/06 落地后复核，不得声称已验证。',
      },
      partA_realKill: {
        pid: a.pid, kill: a.kill, runDir: a.runDir,
        beforeRepair: a.pre, afterRepair: a.after,
      },
      partB_syntheticTornTail: {
        syntheticCase: true,
        runDir: b.runDir, halfLine: b.halfLine,
        beforeRepair: b.pre, afterRepair: b.after,
      },
      partC_bootRace: {
        syntheticTarget: true,
        entryPoint: 'stdin-enter（与关窗 context-close 同路 requestFinalize；非真实关窗，如实标注）',
        runDir: c.runDir, url: c.url, triggers: c.triggers,
        harnessIsolation: {
          note:
            '2026-10-06 RC closure 修复：Part C 曾硬编码 runDir=ROOT/boot-race ⇒ profile 目录按' +
            ' basename(runDir) 派生后被逐轮复用，且 capture-child 启动第一步递归删除它 ⇒ 既继承历史' +
            '状态又触发宿主批量删除闸门（子进程在采集代码一行未跑之前退出，rows:0/exitCode:1），' +
            '被误读为「产品启动期挂起」。现每轮用唯一 run 名，profile 目录全新。',
          profileDir: c.profileDir,
          profileEntriesBefore: c.profileEntriesBefore,
          profileEntriesAfter: c.profileEntriesAfter,
          profileCleanup: c.profileCleanup,
        },
        observed: c.beforeRepair, organize: c.organize, outputTail: c.outputTail,
      },
      checks: Object.assign({}, aChecks, bChecks, cChecks),
    };

    const evidencePath = path.join(ROOT, 'evidence.json');
    fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 1) + '\n', 'utf8');

    const failed = Object.entries(evidence.checks).filter(([, ok]) => !ok).map(([k]) => k);
    console.log('[drill] 证据落盘: ' + evidencePath);
    for (const [k, ok] of Object.entries(evidence.checks)) console.log('  ' + (ok ? '✅' : '❌') + ' ' + k);
    console.log('[drill] 结论：' + (failed.length === 0 ? 'ALL PASS' : 'FAIL → ' + failed.join(' / ')));
    process.exit(failed.length === 0 ? 0 : 1);
    });
  });
}

main();
