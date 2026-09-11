/**
 * capture-child.ts — 采集子进程（工单01 最小端到端闭环）
 *
 * 职责（spec §Implementation Decisions 1 / 14 / §2.1）：
 *  - 受控 Chromium（headful、持久化用户目录）打开目标站点；
 *  - 创建 run 目录、写 `meta.session` 首行、采集最小操作集、收尾写 `meta.seal` 末行；
 *  - 三入口（float-stop / context-close / stdin-enter）**同路 finalize**（只走 requestFinalize）；
 *  - demo 驱动路径：--demo <driver> 由 Node 侧用 Playwright 驱动页面执行操作（属「demo 驱动」不是
 *    「采集器接管输入」——采集器本身仍只观察；真人路径下采集器完全不碰输入）。
 *
 * 本票不做（留给后续票，接缝已预留）：
 *  - net.* / sn行动外的 action.* 12 kind 其余 / 快照(snap.mark) / 结构(struct) / 视频 / console / storage /
 *    download / capture-time 秘密阻断（setRowSanitizer 接缝留于 timeline/writer.ts）。
 *
 * 硬约束：manifest 任何写入不携带宿主绝对路径（会被复制进外发包）；采集器不接管输入；
 * 框架代码（本文件与 inject-script）不针对 fixture 硬编码选择器/URL。
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { chromium, BrowserContext, Page } from 'playwright';
import { TimelineWriter } from '../timeline/writer';
import { createManifest, updateManifest } from '../manifest';
import { generateRunId } from '../run-id';
import { resolveOutRoot, repoRoot } from '../paths';
import { CAPTURE_TOOL_VERSION, nodeVersion, playwrightVersion } from '../version';
import { parseArgs, argValue, hasFlag, resolveTargetUrl } from '../cli-args';
import { INJECT_SCRIPT } from './inject-script';

interface ParsedCli {
  runDir: string;
  url: string;
  mode: 'human' | 'demo';
  demoDriver?: string;
  demoStop: string;
}

function parseCli(): ParsedCli {
  const args = parseArgs(process.argv.slice(2));
  const runDir = argValue(args, 'run-dir');
  if (!runDir) {
    throw new Error('采集子进程必须收到 --run-dir <abs>');
  }
  const url = argValue(args, 'url') || '';
  const mode: 'human' | 'demo' = hasFlag(args, 'demo') ? 'demo' : 'human';
  const demoDriver = mode === 'demo' ? argValue(args, 'demo') : undefined;
  const demoStop = argValue(args, 'demo-stop') || 'float';
  return { runDir, url, mode, demoDriver, demoStop };
}

// ---------------------------------------------------------------- 主流程
async function run(opts: ParsedCli): Promise<void> {
  const runDir = opts.runDir;
  const rawDir = path.join(runDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });
  // 持久化用户目录：每次正式 run 用全新 profile，避免残留下载设置等干扰（复用于调试可保留）
  const profileDir = path.join(repoRoot(), 'profile', path.basename(runDir));
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });

  const writer = new TimelineWriter(rawDir);
  let finalizing = false;
  let finalized = false;
  let stopResolve: (() => void) | null = null;
  let ctx: BrowserContext | null = null;

  // manifest（启动即创建；不含任何宿主绝对路径）
  createManifest(runDir, {
    startedAt: Date.now(),
    targetUrl: opts.url || '',
    mode: opts.mode,
    tool: {
      capture: CAPTURE_TOOL_VERSION,
      playwright: playwrightVersion(),
      node: nodeVersion(),
    },
    capture: { status: 'running', mode: opts.mode, stopMode: opts.demoStop, ready: true },
  });

  function log(...a: unknown[]): void {
    console.log('[采集]', ...a);
  }

  // ---------------------------------------------------- finalize（三入口同路）
  async function requestFinalize(reason: string): Promise<void> {
    if (finalizing) return;
    finalizing = true;
    log('收到结束信号：' + reason + '，正在收尾…');
    try {
      if (ctx) {
        try { await ctx.close(); } catch { /* 关闭失败不阻塞 */ }
      }
    } catch { /* ignore */ }

    // 写 meta.seal 末行（含 reason 与 count）。writer.seal 之后任何写入都被丢弃（保证末行契约）。
    writer.seal(reason);
    updateManifest(runDir, {
      capture: {
        status: 'sealed',
        sealReason: reason,
        events: writer.count,
        sealedAt: Date.now(),
        channels: {
          action: true,
          // 本票最小集未启用的通道——如实标注（降级声明的雏形，完整 degrade[] 词表归工单18）
          network: false,
          snapshot: false,
          video: false,
          console: false,
          storage: false,
        },
      },
    });
    log('共捕获 ' + writer.count + ' 条事件 → ' + writer.timelineFile);
    finalized = true;
    if (stopResolve) stopResolve();
  }

  // ---------------------------------------------------- 桥：页内事件 → 时间线
  function handleRecord(rec: Record<string, unknown>): void {
    if (finalizing) return;
    if (!rec || typeof rec.kind !== 'string') return;
    if (rec.kind === 'meta.stop') {
      void requestFinalize('float-stop');
      return;
    }
    writer.write(rec as never);
  }

  // ---------------------------------------------------- 浏览器
  // 默认使用 Playwright 托管的浏览器；若本机网络无法拉取对应版本（如离线/内网），可设
  // AC_CHROMIUM_EXECUTABLE 指向已安装的 chrome.exe 作为开发期兜底（不改变框架默认行为与产物契约）。
  const launchOpts: Parameters<typeof chromium.launchPersistentContext>[1] = {
    headless: false, // 工单01：headful（受控浏览器）
    viewport: null,
    args: ['--start-maximized', '--disable-blink-features=AutomationControlled'],
    acceptDownloads: true,
  };
  const chromiumExe = process.env.AC_CHROMIUM_EXECUTABLE || '';
  if (chromiumExe) {
    (launchOpts as { executablePath?: string }).executablePath = chromiumExe;
    log('使用 AC_CHROMIUM_EXECUTABLE 指定的浏览器：' + chromiumExe);
  }
  const context = await chromium.launchPersistentContext(profileDir, launchOpts);
  ctx = context;

  // 传输层（spec §2.1）：CDP Runtime.addBinding（bridge）优先。
  // 接缝：CSP 严格站点若桥不可达，可改为 fetch collector 兜底——见 inject-script 注释，本票不实现。
  await context.exposeBinding('__acSend', (_source: unknown, payload: unknown) => {
    try {
      const arr = Array.isArray(payload) ? payload : [payload];
      for (const r of arr) handleRecord(r as Record<string, unknown>);
    } catch { /* 单条损坏不影响整体 */ }
  });
  await context.addInitScript(INJECT_SCRIPT);

  // meta.session 首行（schema F2/F3：首行 = meta.session）
  writer.write({
    kind: 'meta.session',
    ts: Date.now(),
    page: { url: opts.url || 'about:blank' },
    runId: path.basename(runDir),
    targetUrl: opts.url || '',
    startedAt: Date.now(),
    tool: {
      capture: CAPTURE_TOOL_VERSION,
      playwright: playwrightVersion(),
      node: nodeVersion(),
    },
    mode: opts.mode,
  });
  log('meta.session 已写，runId=' + path.basename(runDir));

  // ---------------------------------------------------- 页面接线
  function wirePage(page: Page): void {
    const cur = (() => { try { return page.url() || ''; } catch { return ''; } })();
    if (/^(edge|chrome|devtools|chrome-extension|edge-extension|view-source):/i.test(cur)) {
      log('忽略浏览器内置页：' + cur.slice(0, 60));
      return;
    }
    if (!finalizing) {
      writer.write({ kind: 'action.page-open', ts: Date.now(), page: { url: cur || '(new)', title: '' } });
    }
    page.on('framenavigated', (frame) => {
      if (finalizing) return;
      if (frame !== page.mainFrame()) return;
      const url = frame.url() || '';
      writer.write({ kind: 'action.nav', ts: Date.now(), page: { url, title: '' } });
    });
    page.on('close', () => {
      if (finalizing) return;
      writer.write({ kind: 'action.page-close', ts: Date.now(), page: { url: '(closed)' } });
    });
  }

  context.on('page', (page) => wirePage(page));
  context.pages().forEach(wirePage);
  context.on('close', () => {
    log('context 关闭（剩余页数=' + (ctx ? 0 : 0) + '），触发 context-close 收尾');
    if (!finalizing) void requestFinalize('context-close');
  });

  // 末行守门：关最后一个窗才 seal（context.close 已覆盖；中间窗只记 page-close）
  const mainPage = context.pages()[0] || (await context.newPage());
  if (opts.url) {
    await mainPage.goto(opts.url, { waitUntil: 'domcontentloaded' });
  }

  // ---------------------------------------------------- 结束入口：stdin 回车 / 信号
  const readline = require('readline');
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', () => { if (!finalizing) void requestFinalize('stdin-enter'); });
  process.stdin.on('data', (b: Buffer) => { if (b[0] === 3 && !finalizing) void requestFinalize('Ctrl+C'); });
  process.on('SIGINT', () => { if (!finalizing) void requestFinalize('SIGINT'); });
  process.on('SIGTERM', () => { if (!finalizing) void requestFinalize('SIGTERM'); });

  // ---------------------------------------------------- demo 驱动路径（A9 门禁：mode=demo）
  if (opts.mode === 'demo' && opts.demoDriver) {
    const driverPath = path.isAbsolute(opts.demoDriver)
      ? opts.demoDriver
      : path.resolve(repoRoot(), opts.demoDriver);
    const driver = require(driverPath) as (page: Page, d: { base: string; stopMode: string }) => Promise<void>;
    const base = opts.url ? opts.url.replace(/\/login$/, '').replace(/\/$/, '') : '';
    await driver(mainPage, { base, stopMode: opts.demoStop });
    // 驱动完成后按 --demo-stop 触发结束（三入口同路 requestFinalize）
    if (opts.demoStop === 'close') {
      await context.close(); // 触发 context-close
    } else if (opts.demoStop === 'enter') {
      // 模拟终端回车：直接走 stdin-enter 收尾（与真人回车同路 requestFinalize）
      if (!finalizing) void requestFinalize('stdin-enter');
    } else {
      // float：点真实悬浮控件「结束采集」按钮，真正走 float-stop 入口
      try {
        // 面板默认折叠，先展开（点 tab）再点真实按钮
        const tab = await mainPage.$('#ac-float .ac-tab');
        if (tab) await tab.click({ timeout: 2000 }).catch(() => {});
        await mainPage.click('#ac-float [data-act="stop"]', { timeout: 5000 });
      } catch {
        // 兜底：若悬浮控件未渲染，直接走 float-stop 收尾
        if (!finalizing) void requestFinalize('float-stop');
      }
    }
  }

  // ---------------------------------------------------- 等待收尾
  await new Promise<void>((resolve) => { stopResolve = resolve; });
  // 给写入/关闭一点缓冲
  await new Promise((r) => setTimeout(r, 200));
  if (!finalized) {
    // 极端兜底：Promise 已 resolve 但 finalize 未跑（不该发生）
    await requestFinalize('timeout');
  }
  log('采集子进程结束。');
  process.exit(0);
}

if (require.main === module) {
  (async () => {
    try {
      const opts = parseCli();
      await run(opts);
    } catch (err) {
      const msg = (err && (err as Error).message) || String(err);
      console.error('[采集] 启动失败：' + msg);
      process.exit(1);
    }
  })();
}
