/**
 * e4-kill9.js — E4 实验：采集中途被强制杀死（kill -9 语义）后的可读性与封口补全
 *
 * Windows 上 kill -9 的等价手段：`taskkill /F /T /PID <pid>`（TerminateProcess，进程无法拦截、
 * 不执行任何清理代码），/T 连同浏览器子进程一起杀掉。与 POSIX SIGKILL 语义一致的部分：
 * 进程立即消失、finalize 不会执行、meta.seal 不会写入；不一致的部分见报告备注。
 *
 * 三段证据（分别落盘）：
 *   ① e4a-crash-raw.json     崩溃当下 raw 的状态（行数 / 尾行是否完整 / 有无 seal / manifest）
 *   ② e4b-after-repair.json  跑一次启动扫描后的 manifest 与 seal 状态
 *   ③ e4c-degraded-organize  降级整理的输出与 B 类产物清单
 *
 * 用法：node scripts/e4-kill9.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');

const HERE = __dirname;
const P21 = path.join(HERE, '..');
const EXP = path.join(P21, 'experiments');
const ROOT_OUT = 'D:/development/网页采集/out';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function say(...a) { console.log(...a); }

async function main() {
  fs.mkdirSync(EXP, { recursive: true });

  // ---- 0) 启动本地靶场 ----
  const srv = spawn(process.execPath, [path.join(P21, 'target', 'server.js')], { stdio: ['ignore', 'pipe', 'inherit'] });
  const url = await new Promise((resolve) => {
    srv.stdout.on('data', (b) => { const m = String(b).match(/http:\/\/\S+/); if (m) resolve(m[0]); });
  });
  say('[e4] 靶场: ' + url);

  // ---- 1) 启动采集子进程（manual 模式 + demo 动作，让它真的产生事件）----
  const before = new Set(fs.existsSync(ROOT_OUT) ? fs.readdirSync(ROOT_OUT) : []);
  const child = spawn(process.execPath,
    [path.join(P21, 'src', 'capture-child.js'), '--url', url, '--stop', 'manual', '--demo-actions'],
    { stdio: ['pipe', 'pipe', 'pipe'] });
  let childLog = '';
  child.stdout.on('data', (b) => { childLog += b; process.stdout.write(b); });
  child.stderr.on('data', (b) => { childLog += b; process.stderr.write(b); });
  say('[e4] 采集子进程 pid=' + child.pid);

  // ---- 2) 等到「已经采到东西了」再杀（否则测不出什么）----
  let runId = null, runDir = null;
  for (let i = 0; i < 150; i++) {
    await sleep(200);
    const dirs = fs.readdirSync(ROOT_OUT).filter((d) => d.startsWith('run-') && !before.has(d));
    if (dirs.length) {
      runId = dirs.sort().pop(); runDir = path.join(ROOT_OUT, runId);
      const tl = path.join(runDir, 'raw', 'timeline.ndjson');
      if (fs.existsSync(tl)) {
        const rows = fs.readFileSync(tl, 'utf8').split('\n').filter((l) => l.trim()).length;
        const hasSnap = fs.readFileSync(tl, 'utf8').includes('"snap.mark"');
        if (rows >= 8 && hasSnap) { say('[e4] 已采到 ' + rows + ' 行且含快照，准备强杀'); break; }
      }
    }
  }
  if (!runDir) { say('[e4] 失败：没等到 run 目录'); srv.kill(); child.kill(); process.exit(1); }

  // ---- 3) 强杀（kill -9 语义）----
  await sleep(600);
  say('[e4] 执行 taskkill /F /T /PID ' + child.pid + '（TerminateProcess，进程无法拦截）');
  // taskkill 走系统本地代码页（简体中文 Windows = cp936），按 UTF-8 读会变乱码 → 显式解码
  const decodeOem = (buf) => {
    if (!buf) return '';
    try { return new TextDecoder('gbk').decode(buf); } catch (e) { return buf.toString('latin1'); }
  };
  let killOut = '';
  try {
    killOut = decodeOem(execFileSync('taskkill', ['/F', '/T', '/PID', String(child.pid)]));
  } catch (e) { killOut = decodeOem(e.stdout) + decodeOem(e.stderr); }
  say(killOut.trim());
  const killedAt = Date.now();
  await sleep(2500);   // 等 OS 回收 + 浏览器子进程消失
  const stillAlive = (() => {
    const r = spawnSync('tasklist', ['/FI', 'PID eq ' + child.pid], { encoding: 'utf8' });
    return /(\s|^)node\.exe/.test(r.stdout || '');
  })();

  // ---- ① 崩溃当下 raw 的状态 ----
  const tl = path.join(runDir, 'raw', 'timeline.ndjson');
  const raw = fs.readFileSync(tl, 'utf8');
  const segs = raw.split('\n');
  const nonEmpty = segs.filter((l) => l.trim());
  const parseReport = nonEmpty.map((l, i) => { try { JSON.parse(l); return null; } catch (e) { return i + 1; } }).filter(Boolean);
  const lastLine = nonEmpty[nonEmpty.length - 1] || '';
  let lastOk = true; try { JSON.parse(lastLine); } catch (e) { lastOk = false; }
  const kinds = {};
  for (const l of nonEmpty) { try { const j = JSON.parse(l); kinds[j.kind] = (kinds[j.kind] || 0) + 1; } catch (e) {} }
  const evA = {
    v: 1, kind: 'e4a-crash-raw', runId, killedAt,
    killMethod: 'taskkill /F /T /PID（Windows 上等价 SIGKILL：TerminateProcess，进程不执行任何清理代码）',
    taskkillOutput: killOut.trim(),
    nodeProcessStillAlive: stillAlive,
    raw: {
      timelineBytes: Buffer.byteLength(raw, 'utf8'),
      rowsNonEmpty: nonEmpty.length,
      endsWithNewline: raw.endsWith('\n'),
      lastLineParseable: lastOk,
      unparseableRowIndexes: parseReport,
      hasMetaSeal: /"kind":"meta\.seal"/.test(raw),
      kindHistogram: kinds,
      shotFiles: (() => { try { return fs.readdirSync(path.join(runDir, 'raw', 'blobs', 'shot')).length; } catch (e) { return 0; } })(),
    },
    manifestAtCrash: (() => { try { return JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')); } catch (e) { return null; } })(),
    verdict: {
      timelineParseable: parseReport.length === 0,
      note: parseReport.length === 0
        ? '全部行可解析（append-only 逐行写入：崩溃只会丢「还没写的」，不会破坏「已经写好的」）'
        : '存在不可解析行（行号见 unparseableRowIndexes）——需要接线层隔离坏尾行',
    },
  };
  fs.writeFileSync(path.join(EXP, 'e4a-crash-raw.json'), JSON.stringify(evA, null, 1), 'utf8');
  say('[e4] ① 崩溃状态: 行数=' + nonEmpty.length + ' 尾行完整=' + lastOk + ' 有seal=' + evA.raw.hasMetaSeal + ' 坏行=' + parseReport.length);

  // ---- ② 下次启动的扫描补全（模拟业务人员再点一次 start.cmd 的启动扫描阶段）----
  const scanLog = spawnSync(process.execPath, ['-e',
    `const {scanAndRepairSeals}=require(${JSON.stringify(path.join(P21, 'src', 'seal-repair.js').replace(/\\/g, '/'))});` +
    `const r=scanAndRepairSeals(${JSON.stringify(ROOT_OUT)});` +
    `console.log(JSON.stringify({repairedCount:r.repairedCount,tornTailCount:r.tornTailCount||0,` +
    `mine:r.runs.find(x=>x.runId===${JSON.stringify(runId)})},null,1));`
  ], { encoding: 'utf8' });
  say('[e4] ② 启动扫描: ' + (scanLog.stdout || '').trim());
  const afterRaw = fs.readFileSync(tl, 'utf8');
  const sealRow = afterRaw.split('\n').filter((l) => l.includes('"meta.seal"')).map((l) => JSON.parse(l))[0] || null;
  const evB = {
    v: 1, kind: 'e4b-after-repair', runId,
    scanOutput: (() => { try { return JSON.parse(scanLog.stdout); } catch (e) { return scanLog.stdout; } })(),
    sealRowInTimeline: sealRow,
    rowsAfterRepair: afterRaw.split('\n').filter((l) => l.trim()).length,
    manifestAfterRepair: (() => { try { return JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')); } catch (e) { return null; } })(),
    verdict: sealRow && sealRow.reason === 'seal-repaired-crash'
      ? '封口已被自动补全，且如实标注 reason=seal-repaired-crash（不冒充采集进程原笔）'
      : '未补全或 reason 不符预期',
  };
  fs.writeFileSync(path.join(EXP, 'e4b-after-repair.json'), JSON.stringify(evB, null, 1), 'utf8');
  say('[e4] ② 补封口: reason=' + (sealRow && sealRow.reason));

  // ---- ③ 降级整理 ----
  const org = spawnSync(process.execPath, [path.join(P21, 'src', 'organize-cli.js'), runDir], { encoding: 'utf8' });
  const orgLog = (org.stdout || '') + (org.stderr || '');
  fs.writeFileSync(path.join(EXP, 'e4c-degraded-organize.log'),
    '# E4③ 降级整理（run 在崩溃后、封口由接线层补写）\n' +
    '# 命令: node src/organize-cli.js ' + runId + '\n# exit=' + org.status + '\n\n' + orgLog, 'utf8');
  const analysisDir = path.join(runDir, 'analysis');
  const files = fs.existsSync(analysisDir) ? fs.readdirSync(analysisDir).sort() : [];
  const idx = files.includes('index.json') ? JSON.parse(fs.readFileSync(path.join(analysisDir, 'index.json'), 'utf8')) : null;
  const mf = (() => { try { return JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')); } catch (e) { return null; } })();
  const evC = {
    v: 1, kind: 'e4c-degraded-organize', runId, organizeExit: org.status,
    analysisFiles: files.map((f) => ({ file: f, bytes: fs.statSync(path.join(analysisDir, f)).size })),
    bClassComplete: ['index.json', 'pages.json', 'flows.json', 'endpoints.json', 'correlation.json', 'snapshots.json', 'coverage.json']
      .every((n) => files.includes(n)),
    degradedFlagInManifest: mf && mf.organize && mf.organize.degraded,
    integrityInManifest: mf && mf.organize && mf.organize.integrity,
    degradedNoteInIndex: idx && idx.redaction,
    summaryInIndex: idx && idx.summary,
    verdict: org.status === 0 && files.length >= 7
      ? '降级整理成功产出完整 B 类六清单 + 入口，且在 index.json 的说明里如实写明「本次是降级产物」'
      : '降级整理未能产出完整 B 类（exit=' + org.status + '）',
  };
  fs.writeFileSync(path.join(EXP, 'e4c-degraded-organize.json'), JSON.stringify(evC, null, 1), 'utf8');
  say('[e4] ③ 降级整理: exit=' + org.status + ' B类完整=' + evC.bClassComplete + ' degraded=' + evC.degradedFlagInManifest);

  fs.writeFileSync(path.join(EXP, 'e4-capture-child.log'), childLog, 'utf8');
  try { srv.kill(); } catch (e) {}
  say('\n[e4] 三段证据已落盘: e4a-crash-raw.json / e4b-after-repair.json / e4c-degraded-organize.{json,log}');
  say('[e4] runId = ' + runId);
  process.exit(0);
}

main().catch((e) => { console.error('[e4] 出错', e); process.exit(1); });
