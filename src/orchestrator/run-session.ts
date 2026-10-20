/**
 * run-session.ts — 编排进程（工单01 一键链路「总指挥」，spec §Implementation Decisions 1 / 21 定案）
 *
 * 进程模型：编排进程依次拉起**三个独立子进程**（崩溃隔离 + 各步可独立重跑补救）：
 *   ① 采集子进程 capture-child  → ② 整理子进程 organize-cli  → ③ 出包子进程 export-bundle
 * 任一子进程失败不影响前一步已落盘产物（A 类 raw / B 类 analysis 完好），并在终端给出补救命令。
 *
 * 启动形态：start.cmd 双击 或 `npm start --url <目标>`；demo 路径 `npm run demo`（自动起本地靶场并驱动）。
 * 硬编码纪律：框架不针对 fixture 写选择器/URL；仅当用户未给 --url 时，出于便利默认拉起本地靶场作为
 * 被操作对象（靶场 URL 由其自身导出，非选择器假设）。
 */
import { spawn, SpawnOptions } from 'child_process';
import fs from 'fs';
import path from 'path';
import { generateRunId } from '../run-id';
import { resolveOutRoot, repoRoot } from '../paths';
import { parseArgs, argValue, hasFlag, resolveTargetUrl } from '../cli-args';
import { scanAndRepairAll } from '../timeline/repair';

const STEP = { capture: 1, organize: 2, exportBundle: 3, done: 4 } as const;

function resolveRunDirFallback(argv: string[]): string | undefined {
  const i = argv.findIndex((a) => a === '--run-dir');
  if (i >= 0 && argv[i + 1]) return argv[i + 1];
  return undefined;
}

function openDir(dir: string): void {
  try {
    if (process.platform === 'win32') {
      spawn('explorer.exe', [dir], { stdio: 'ignore', detached: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [dir], { stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [dir], { stdio: 'ignore' }).unref();
    }
  } catch { /* 打开失败不阻塞主流程 */ }
}

function spawnInherit(scriptRel: string, args: string[], label: string): Promise<number> {
  return new Promise((resolve) => {
    const scriptPath = path.join(repoRoot(), 'dist', 'src', scriptRel);
    const child = spawn(process.execPath, [scriptPath, ...args], { stdio: 'inherit' } as SpawnOptions);
    child.on('exit', (code) => resolve(typeof code === 'number' ? code : 1));
    child.on('error', (e) => {
      console.error('[' + label + '] 启动失败：' + (e as Error).message);
      resolve(1);
    });
  });
}

/**
 * 构造 capture-child 的参数（纯函数，供编排与测试共用）。
 * 票 #65：`--also-dom-bundle`（以及既有 `--also-dom`）必须透传到采集子进程，
 * 否则 `npm start -- --also-dom-bundle` 只在编排进程被解析、实际 run 不会产 DOM 骨架。
 */
export function buildCaptureArgs(argv: string[], runDir: string, startUrl: string): string[] {
  const args = parseArgs(argv);
  const capArgs = ['--run-dir', runDir, '--url', startUrl];
  if (hasFlag(args, 'edge-shared-profile')) capArgs.push('--edge-shared-profile');
  if (hasFlag(args, 'also-dom')) capArgs.push('--also-dom');
  if (hasFlag(args, 'also-dom-bundle')) capArgs.push('--also-dom-bundle');
  const demoDriver = hasFlag(args, 'demo') ? argValue(args, 'demo') : undefined;
  const demoStop = argValue(args, 'demo-stop') || 'float';
  if (demoDriver) {
    capArgs.push('--demo', demoDriver);
    capArgs.push('--demo-stop', demoStop);
  }
  return capArgs;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const outRoot = resolveOutRoot(argValue(args, 'out'));
  // 启动时扫描未封口 run 并补写 seal-repaired-crash（崩溃恢复第三道安全网，spec §2.14）。
  // 在生成本次 run 目录之前执行，避免误伤正要创建的 run。
  try {
    const repaired = scanAndRepairAll(outRoot);
    if (repaired.length > 0) {
      console.log('[编排] 已为 ' + repaired.length + ' 个未封口 run 补写崩溃封口（seal-repaired-crash）。');
    }
  } catch (e) {
    console.error('[编排] 启动扫描补封口失败（不阻断本次采集）：' + ((e as Error)?.message ?? e));
  }
  const targetUrl = resolveTargetUrl(args);

  const t0 = Date.now();
  console.log('==============================================================');
  console.log(' 网页采集器 · 一键采集与归档（工单01 工程骨架 · 最小端到端闭环）');
  console.log('==============================================================');

  // ---- 解析目标（未给 --url 时默认起本地靶场，便于双击/无参启动）----
  let startUrl = targetUrl || '';
  let fixtureClose: (() => void) | null = null;
  if (!startUrl) {
    try {
      const { startFixture } = require(path.join(repoRoot(), 'fixture', 'server.js')) as {
        startFixture: () => { mainBase: string; loginUrl: string; close: () => void };
      };
      const f = await startFixture();
      fixtureClose = f.close;
      startUrl = f.loginUrl;
      console.log('[靶场] 未指定 --url，已默认启动本地最小靶场：' + f.mainBase);
      console.log('[靶场] 登录页：' + startUrl + '（采集真实站点请用：npm start --url <站点>）');
    } catch (e) {
      console.error('[编排] 未指定 --url 且无法启动本地靶场：' + (e as Error).message);
      console.error('[编排] 用法：npm start --url https://你的站点  或  npm run demo');
      process.exit(2);
    }
  }

  // ---- 生成 run 目录（run-<UTC紧凑>-<4hex>）----
  const runId = generateRunId();
  const runDir = path.join(outRoot, runId);
  fs.mkdirSync(runDir, { recursive: true });
  console.log('[编排] run 目录：' + runDir);

  // ---- [1] 采集 ----
  const tCaptureStart = Date.now();
  console.log('\n[' + STEP.capture + '/3] 正在启动受控浏览器与采集记录…（结束后用悬浮「结束采集」/ 关窗 / 终端回车）');
  const capArgs = buildCaptureArgs(process.argv.slice(2), runDir, startUrl);
  const capExit = await spawnInherit('capture/capture-child.js', capArgs, '采集');
  const capMs = Date.now() - tCaptureStart;
  console.log('[' + STEP.capture + '/3] 采集结束（原始采集数据已封存）。耗时 ' + (capMs / 1000).toFixed(1) + ' 秒，退出码=' + capExit);
  if (capExit !== 0) {
    console.error('[编排] 采集子进程异常退出（exit=' + capExit + '），原始采集数据按已落盘内容留存，可单独补救整理。');
  }

  // ---- [2] 整理 ----
  const tOrgStart = Date.now();
  console.log('\n[' + STEP.organize + '/3] 正在自动整理本次采集结果…');
  const orgExit = await spawnInherit('organize/organize-cli.js', [runDir], '整理');
  const orgMs = Date.now() - tOrgStart;
  if (orgExit !== 0) {
    console.error('[编排] 自动整理失败（exit=' + orgExit + '，耗时 ' + (orgMs / 1000).toFixed(1) + ' 秒）。原始采集数据已安全保存：');
    console.error('    ' + path.join(runDir, 'raw'));
    console.error('   补救：npm run organize -- ' + runId);
    if (fixtureClose) try { fixtureClose(); } catch { /* ignore */ }
    openDir(runDir);
    process.exit(1);
  }
  console.log('[' + STEP.organize + '/3] 整理完成（耗时 ' + (orgMs / 1000).toFixed(1) + ' 秒）。');

  // ---- [3] 出包 ----
  const tExpStart = Date.now();
  console.log('\n[' + STEP.exportBundle + '/3] 正在生成外发包目录…');
  const expExit = await spawnInherit('export/export-bundle.js', [runDir], '出包');
  const expMs = Date.now() - tExpStart;
  if (expExit !== 0) {
    console.error('[编排] 外发包生成失败（exit=' + expExit + '，耗时 ' + (expMs / 1000).toFixed(1) + ' 秒），整理结果（analysis/）已可用：');
    console.error('    ' + path.join(runDir, 'analysis'));
    if (fixtureClose) try { fixtureClose(); } catch { /* ignore */ }
    openDir(runDir);
    process.exit(1);
  }
  console.log('[' + STEP.exportBundle + '/3] 出包完成（耗时 ' + (expMs / 1000).toFixed(1) + ' 秒）。');

  // ---- 汇总 ----
  const total = Date.now() - t0;
  // 出包后 manifest 的 export 段已回写体积 / 降级 / 洁净扫描结果（由出包子进程写入），在此读取并如实展示。
  let degraded = false;
  let bundleBytes = 0;
  let zipBytes = 0;
  try {
    const m = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    const ex = (m.export as Record<string, unknown>) || {};
    degraded = ex.degraded === true;
    bundleBytes = (ex.bundleBytes as number) || 0;
    zipBytes = (ex.zipBytes as number) || 0;
  } catch { /* 读取失败不阻塞；降级与否照常按捕获值展示 */ }

  console.log('\n[' + STEP.done + '/3] 全部完成。');
  console.log('--------------------------------------------------------------');
  console.log(' 原始采集数据 : ' + path.join(runDir, 'raw'));
  console.log(' 归档分析目录 : ' + path.join(runDir, 'analysis'));
  console.log(' 外发包目录   : ' + path.join(runDir, 'bundle'));
  console.log(' 外发压缩包   : ' + path.join(runDir, 'bundle.zip'));
  console.log(' 产物体积     : 外发包 ' + fmtSize(bundleBytes) + '，压缩包 ' + fmtSize(zipBytes));
  console.log(' 各阶段耗时   : 采集 ' + (capMs / 1000).toFixed(1) + ' 秒 / 整理 ' + (orgMs / 1000).toFixed(1) +
    ' 秒 / 出包 ' + (expMs / 1000).toFixed(1) + ' 秒 / 总计 ' + (total / 1000).toFixed(1) + ' 秒');
  if (degraded) {
    console.log(' 状态         : ⚠ 本次为「降级产物」——采集过程曾中断，包内仅反映已落盘的记录，不代表完整操作过程；');
    console.log('                如须完整归档，请重新执行采集后再出包。');
  }
  console.log('--------------------------------------------------------------');

  if (fixtureClose) {
    try { fixtureClose(); console.log('[靶场] 本地靶场已关闭。'); } catch { /* ignore */ }
  }
  // 产出文件夹由出包子进程负责打开（checklist ⑥）；编排进程不再重复打开。
  process.exit(0);
}

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return bytes + ' 字节';
}

if (require.main === module) {
  main().catch((e) => {
    console.error('[编排] 会话出错：' + ((e && (e as Error).message) || String(e)));
    process.exit(1);
  });
}
