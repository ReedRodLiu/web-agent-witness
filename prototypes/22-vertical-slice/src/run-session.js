/**
 * run-session.js — 工单21 一键编排：采集（05 收尾流程子进程）→ 整理（09 子进程）→ 证据包 → zip
 *
 * 进程模型（Q1 定案素材）：**启动脚本拉起的编排进程 + 每阶段独立子进程**。
 *  - 采集子进程 finalize（写 seal → 关 context → exit 0）后，编排进程才拉起整理子进程；
 *  - 崩溃隔离：整理/出包崩溃不影响已封口的 A 类 raw；补救命令明确（npm run organize -- <runId>）；
 *  - 可重跑：整理与出包均为独立可重复入口。
 *
 * 业务人员视角输出（Q6）：每步一句进度提示 + 最终结果路径 + 耗时；结束时自动打开产出目录
 * （建议：默认打开，--no-open 关闭；理由见演示报告）。
 *
 * 用法：node src/run-session.js [--url <url>] [--stop float|close|enter|manual] [--demo-actions] [--no-open]
 *   --stop manual（默认）：人工结束（悬浮控件 / 关窗 / 终端回车 三入口，同 05）；
 *   --stop float/close/enter：实验驱动模式（float=子进程真实点击悬浮控件；enter=编排进程向子进程 stdin 写回车）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { scanAndRepairSeals } = require('./seal-repair.js');
const { readManifest } = require('./manifest.js');

const ROOT_OUT = 'D:/development/网页采集/out';
const HERE = __dirname;

// 【22 改】本地靶场：一键启动时若未显式给 --url，则自动拉起主靶场（startTarget）
const { startTarget } = require('../target/server.js');

// ---------------------------------------------------------------- CLI
const argv = process.argv.slice(2);
function argVal(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}
const hasFlag = (n) => argv.includes(n);
let START_URL = argVal('--url', null);
const STOP_MODE = argVal('--stop', 'manual');
const DEMO_ACTIONS = hasFlag('--demo-actions');
const DEMO_PUBLIC = hasFlag('--demo-public');   // 【22 加】辅靶场（公开站）驱动
const HEADLESS = hasFlag('--headless');
const NO_OPEN = hasFlag('--no-open');
const USE_TARGET = hasFlag('--target');   // 【22 改】--target：显式要求启动本地靶场

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtSec = (ms) => (ms / 1000).toFixed(1) + ' 秒';

async function main() {
  const t0 = Date.now();
  const timings = {};
  console.log('==============================================================');
  console.log(' 网页采集器 · 一键采集与归档（工单22 Vertical Slice 接线）');
  console.log('==============================================================');

  // ---- 兜底：启动时扫描未封口 run（kill -9 等异常退出的补救时机之一）----
  const repair = scanAndRepairSeals(ROOT_OUT);
  if (repair.repairedCount > 0) {
    const ids = repair.runs.filter((r) => r.repaired).map((r) => r.runId).join(', ');
    console.log('[兜底] 检测到 ' + repair.repairedCount + ' 个未正常收尾的历史采集，已自动封存: ' + ids);
  }

  // ---- 【22 改】靶场启动 ----
  let target = null;
  if (USE_TARGET || !START_URL) {
    target = await startTarget();
    START_URL = target.mainBase + 'login';
    console.log('[靶场] 本地模拟业务系统已启动：' + target.mainBase);
    console.log('[靶场] 登录页：' + START_URL + '　iframe 子站：' + target.iframeBase);
  }

  // ---- [1/5] 采集 ----
  const step1 = Date.now();
  console.log('\n[1/5] 正在启动浏览器与采集记录…（结束后用悬浮「结束采集」/ 关窗 / 终端回车）');
  const childArgs = [path.join(HERE, 'capture-child.js')];
  if (START_URL) childArgs.push('--url', START_URL);
  childArgs.push('--stop', STOP_MODE);
  if (DEMO_ACTIONS) childArgs.push('--demo-actions');
  if (DEMO_PUBLIC) childArgs.push('--demo-public');
  if (HEADLESS) childArgs.push('--headless');
  const preExisting = new Set(fs.existsSync(ROOT_OUT) ? fs.readdirSync(ROOT_OUT) : []);
  const child = spawn(process.execPath, childArgs, { stdio: ['pipe', 'inherit', 'inherit'] });
  const runIdPromise = new Promise((resolve) => {
    // runId 由 manifest 落盘获得：轮询「本次新出现的 run 目录」且 capture.ready=true
    const iv = setInterval(() => {
      try {
        const dirs = fs.readdirSync(ROOT_OUT).filter((d) => d.startsWith('run-') && !preExisting.has(d)).sort();
        for (const d of dirs) {
          const m = readManifest(path.join(ROOT_OUT, d));
          if (m && m.capture && m.capture.ready) { clearInterval(iv); resolve(m.runId); return; }
        }
      } catch (e) { /* ignore */ }
    }, 200);
    setTimeout(() => { clearInterval(iv); resolve(null); }, 30000);
  });
  const runId = await runIdPromise;
  if (!runId) { console.error('[编排] 未能在 30s 内确认采集就绪（manifest.capture.ready）'); child.kill(); process.exit(1); }

  if (STOP_MODE === 'enter') {
    // 等就绪 + demo 动作跑完，再模拟用户在终端按回车（子进程 stdin.write）
    await sleep(DEMO_ACTIONS ? 6000 : 2500);
    console.log('[编排] （实验驱动）向采集进程写入回车（stdin-enter）…');
    child.stdin.write('\n');
  }
  const exitCode = await new Promise((resolve) => child.on('exit', resolve));
  timings.capture = Date.now() - step1;
  console.log('[2/5] 采集已结束，原始档案已封存（seal）。耗时 ' + fmtSec(timings.capture));
  if (exitCode !== 0) {
    console.error('[编排] 采集进程异常退出（exit=' + exitCode + '），原始档案按已落盘内容封存，可尝试整理。');
  }

  // ---- [3/5] 整理 ----
  const step3 = Date.now();
  console.log('\n[3/5] 正在自动整理本次采集结果…');
  const orgExit = spawnSyncInherit(process.execPath, [path.join(HERE, 'organize-cli.js'), runId]);
  timings.organize = Date.now() - step3;
  if (orgExit !== 0) {
    console.log('[3/5] 自动整理失败。耗时 ' + fmtSec(timings.organize));
    console.log('\n--------------------------------------------------------------');
    console.log(' 您的原始采集数据已安全保存（不受整理失败影响）：');
    console.log('   ' + path.join(ROOT_OUT, runId));
    console.log(' 补救办法：在 prototypes/21-finalize-organize-wiring/ 目录执行');
    console.log('   npm run organize -- ' + runId);
    console.log('--------------------------------------------------------------');
    openDir(path.join(ROOT_OUT, runId));
    process.exit(1);
  }
  console.log('[3/5] 整理完成。耗时 ' + fmtSec(timings.organize));

  // ---- [4/5] 证据包 ----
  const step4 = Date.now();
  console.log('\n[4/5] 正在生成脱敏证据包…');
  const evExit = spawnSyncInherit(process.execPath, [path.join(HERE, 'export-bundle.js'), runId]);
  timings.export = Date.now() - step4;
  if (evExit !== 0) {
    console.log('[4/5] 证据包生成失败。整理结果（analysis/）已可用：' + path.join(ROOT_OUT, runId, 'analysis'));
    openDir(path.join(ROOT_OUT, runId));
    process.exit(1);
  }

  // ---- 汇总 ----
  const total = Date.now() - t0;
  const m = readManifest(path.join(ROOT_OUT, runId));
  const zipBytes = m && m.export && m.export.zipBytes;
  const verifyPass = m && m.export && m.export.verifyLite && m.export.verifyLite.pass;
  console.log('\n[5/5] 打包完成。');
  console.log('--------------------------------------------------------------');
  console.log(' 完成！本次采集档案：');
  console.log('   原始档案   : ' + path.join(ROOT_OUT, runId, 'raw'));
  console.log('   整理结果   : ' + path.join(ROOT_OUT, runId, 'analysis'));
  console.log('   交付压缩包 : ' + path.join(ROOT_OUT, runId, 'bundle', runId + '-bundle.zip') +
    (zipBytes != null ? '（' + (zipBytes / 1024).toFixed(0) + ' KB）' : ''));
  console.log(' 各阶段耗时 : 采集 ' + fmtSec(timings.capture) + '｜整理 ' + fmtSec(timings.organize) +
    '｜证据包+打包 ' + fmtSec(timings.export) + '｜总计 ' + fmtSec(total));
  // 决策2：包内核验未过，绝不能只打印「完成！」让业务人员误以为万事大吉。
  for (const line of verifyLiteNotice(verifyPass, runId)) console.log(line);
  console.log('--------------------------------------------------------------');

  // 【22 改】关闭本地靶场
  if (target) {
    try { target.mainServer.close(); target.iframeServer.close(); console.log('[靶场] 本地靶场已关闭。'); } catch (e) {}
  }

  openDir(path.join(ROOT_OUT, runId));
  process.exit(0);
}

function spawnSyncInherit(cmd, args) {
  // 同步拉起子进程、输出直通终端（业务人员全程可见）
  const { spawnSync } = require('child_process');
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  return r.status;
}

/**
 * 包内核验（verify-lite）结果提示（决策2）：失败时用中文告警并在汇总里标注，
 * 绝不让业务人员在「完成！」的错觉下把未过核验的包发出去。抽成纯函数便于单测。
 * @returns {string[]}
 */
function verifyLiteNotice(verifyPass, runId) {
  if (verifyPass === undefined || verifyPass === null) {
    // 【21 修复·三轮复测 NOTE】manifest 缺 verifyLite 记录时不能当「通过」处理——
    // 没核验 ≠ 核验通过，如实说「未能确认」，提醒人工看一眼包内报告。
    return [
      '--------------------------------------------------------------',
      ' ⚠️ 提示：本次未能确认包内核验结果（记录缺失，可能来自旧版产物或异常中断）。',
      '    • 请打开包内 verify-report.json 人工确认后再外发；',
      '    • 如需重做整理/出包：在原型目录下执行  npm run organize -- ' + runId,
    ];
  }
  if (verifyPass === false) {
    return [
      '--------------------------------------------------------------',
      ' ⚠️ 重要提示：外发包内的「核验报告（verify-lite）」未通过！',
      '    • 包里已附 verify-report.json，写明具体哪一项没过；',
      '    • 在把这份包发给同事或交给 AI 分析之前，请先打开它确认风险；',
      '    • 核验未通过通常意味着包里仍残留指向原始档案的路径或脱敏遗漏，本工具原型阶段不自动拦截。',
      '    • 如需重做整理/出包：在原型目录下执行  npm run organize -- ' + runId,
    ];
  }
  return [' 包内核验（verify-lite）：通过 ✅'];
}

function openDir(dir) {
  if (NO_OPEN) return;
  try { execFileSync('explorer.exe', [dir], { stdio: 'ignore' }); } catch (e) { /* 打开失败不阻塞 */ }
}

module.exports = { verifyLiteNotice };
if (require.main === module) {
  main().catch((e) => {
    // 【21 修复·复测 NOTE】顶层出错不再向业务人员终端漏英文堆栈：
    // 终端只打中文提示 + 补救办法；完整技术细节（英文堆栈）追加写入内网诊断日志。
    const stack = (e && e.stack) || String(e);
    const logFile = path.join('D:/development/网页采集/out', 'p21-diagnostic.log');
    try {
      fs.appendFileSync(logFile, '\n==== ' + new Date().toISOString() + ' 一键会话出错 ====\n' + stack + '\n');
    } catch (e2) { /* 日志写不进去也不阻塞退出 */ }
    console.error('');
    console.error(' ❌ 本次采集会话未能完成：' + ((e && e.message) || String(e)));
    console.error('    • 已经录到的原始数据不会丢（按已落盘内容留存，可单独补救整理）；');
    console.error('    • 补救：在原型目录执行  npm run organize -- <runId>  重新整理；');
    console.error('    • 技术细节（给开发看）已记录到：' + logFile);
    process.exit(1);
  });
}
