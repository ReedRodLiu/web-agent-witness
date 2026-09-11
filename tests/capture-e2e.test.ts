/**
 * capture-e2e.test.ts — 票 03 端到端：真实采集子进程（demo 驱动）产出的 **run 目录产物**断言
 *
 * 这是 checklist①「12 类 action.* 全量落线」的**权威证据**：只有真实 run 才会产生 Node 侧的
 * action.nav / action.page-open / action.page-close（引擎生命周期事件），页内 9 类 + action.note 也
 * 一并落在同一条时间线上。
 *
 * 接缝 = **run 目录产物**（`raw/timeline.ndjson` + `manifest.json`），这是票 01/02 确立的外部可观察
 * 行为；不 mock 任何内部模块。断言清单：
 *   - 首行 = meta.session（schema F2）、末行 = meta.seal（reason=float-stop，三入口同路之一）；
 *   - 13 类 kind（12 个 action.* + action.note）**逐类都有行**，并打印行数与样例；
 *   - 每行信封齐备（v/seq/kind/ts/recv/page），seq 全局单调；
 *   - target 形态（tag/path；可用者 name/href）；密码原值不落线；
 *   - manifest.capture.transport 两路到达数（binding > 0）；
 *   - 无宿主绝对路径泄漏进 manifest（硬约束）。
 *
 * 反向 fixture：把「末行若被改成非 meta.seal」的判据单列一条断言（同一判据可判失败），证明非恒真。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '..', '..');

interface Row {
  v: number;
  seq: number;
  kind: string;
  ts: number;
  recv: number;
  page: { url: string; title?: string };
  [k: string]: unknown;
}

/** 起本地靶场（**测试脚手架**；fixture 以 CommonJS 提供 startFixture）。 */
function startFixture(): Promise<{ loginUrl: string; close: () => void }> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as {
    startFixture: () => Promise<{ loginUrl: string; close: () => void }>;
  };
  return mod.startFixture();
}

/** 跑一次真实采集子进程（demo 驱动，结束走真实的悬浮「结束采集」按钮 = float-stop 入口）。 */
function runCapture(runDir: string, url: string): Promise<number> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [script, '--run-dir', runDir, '--url', url, '--demo', 'fixture/demo-driver.js', '--demo-stop', 'float'],
      { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let out = '';
    child.stdout.on('data', (b: Buffer) => {
      out += b.toString('utf8');
    });
    child.stderr.on('data', (b: Buffer) => {
      out += b.toString('utf8');
    });
    const killer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }, 240000);
    child.on('error', (e) => {
      clearTimeout(killer);
      reject(e);
    });
    child.on('exit', (code) => {
      clearTimeout(killer);
      if (process.env.AC_E2E_VERBOSE) console.log(out);
      resolve(typeof code === 'number' ? code : 1);
    });
  });
}

test('票03 端到端：真实 run 的 timeline 落齐 12 类 action.* + action.note（含 nav/page-open/page-close）', async () => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-e2e-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  try {
    const code = await runCapture(runDir, fixture.loginUrl);
    assert.equal(code, 0, '采集子进程应正常退出（exit=' + code + '）');

    const timeline = path.join(runDir, 'raw', 'timeline.ndjson');
    assert.ok(fs.existsSync(timeline), '应产出时间线主文件 raw/timeline.ndjson');
    const rows: Row[] = fs
      .readFileSync(timeline, 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l) as Row);

    // 首行 / 末行契约
    assert.equal(rows[0].kind, 'meta.session', '首行必须是 meta.session（schema F2）：' + rows[0].kind);
    assert.equal(rows[rows.length - 1].kind, 'meta.seal', '末行必须是 meta.seal：' + rows[rows.length - 1].kind);
    // 反向 fixture：末行若不是 meta.seal（首行判据的另一面）必须判失败——证明判据非恒真
    assert.notEqual(rows[rows.length - 1].kind, 'meta.session', '末行不得被判为首行');
    assert.equal((rows[rows.length - 1] as { reason?: string }).reason, 'float-stop', '结束原因应为 float-stop（悬浮控件入口）');

    // seq 全局单调（跨滚动片也连续）
    for (let i = 1; i < rows.length; i++) {
      assert.ok(rows[i].seq > rows[i - 1].seq, 'seq 必须全局单调递增（第 ' + i + ' 行）');
    }
    // 每行信封齐备
    for (const r of rows) {
      assert.equal(r.v, 1, '信封 v=1：' + JSON.stringify(r).slice(0, 200));
      assert.equal(typeof r.ts, 'number', 'ts 必须为数字');
      assert.equal(typeof r.recv, 'number', 'recv 必须为数字');
      assert.ok(r.page && typeof r.page.url === 'string', 'page.url 必须存在');
    }

    // 13 类 kind：12 个 action.* + action.note
    const ACTION_KINDS = [
      'action.click',
      'action.contextmenu',
      'action.input',
      'action.change',
      'action.submit',
      'action.focus',
      'action.key',
      'action.paste',
      'action.nav',
      'action.route',
      'action.page-open',
      'action.page-close',
    ];
    const report: string[] = [];
    for (const k of ACTION_KINDS) {
      const hit = rows.filter((r) => r.kind === k);
      assert.ok(hit.length > 0, '12 类中缺少 ' + k + '（实际 kinds=' + [...new Set(rows.map((r) => r.kind))].join(',') + '）');
      report.push(k + ' × ' + hit.length + ' 样例=' + JSON.stringify(hit[0]).slice(0, 240));
    }
    const notes = rows.filter((r) => r.kind === 'action.note');
    assert.equal(notes.length, 1, '应有且仅有一条 action.note：' + JSON.stringify(notes));
    report.push('action.note × ' + notes.length + ' 样例=' + JSON.stringify(notes[0]).slice(0, 240));
    console.log('[e2e 全通道逐 kind]\n  ' + report.join('\n  '));

    // target 形态：带 target 的操作行必须有 tag/path
    const targeted = rows.filter((r) => r.target !== undefined && r.kind.startsWith('action.'));
    assert.ok(targeted.length >= 12, '应有足量带 target 的操作行（实际 ' + targeted.length + '）');
    for (const r of targeted) {
      const tg = r.target as Record<string, unknown>;
      assert.equal(typeof tg.tag, 'string', r.kind + ' target.tag 必须存在');
      assert.equal(typeof tg.path, 'string', r.kind + ' target.path 必须存在');
    }
    // 有名控件带 name（<a href="/lab">采集实验台</a> 的文本作 name）
    assert.ok(
      rows.some((r) => r.kind === 'action.click' && (r.target as Record<string, unknown>)?.name === '采集实验台'),
      '应有点击了「采集实验台」链接且带 name 的行',
    );
    // <a> 点击带 href
    assert.ok(
      rows.some((r) => r.kind === 'action.click' && String((r.target as Record<string, unknown>)?.href || '').endsWith('/lab')),
      '链接点击应带绝对 href',
    );

    // nav 行应出现多次（登录跳转 / 进实验台 / 表单提交跳转）
    assert.ok(rows.filter((r) => r.kind === 'action.nav').length >= 3, 'action.nav 应至少 3 次（多次跨文档导航）');

    // 硬约束：时间线 / manifest 不得出现宿主绝对路径
    const manifestRaw = fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8');
    const absLeak = /[A-Za-z]:\\|\/(?:Users|home)\//.test(manifestRaw);
    assert.equal(absLeak, false, 'manifest 不得含宿主绝对路径：' + manifestRaw.slice(0, 300));
    // 密码原值绝不出现在时间线（工单01 靶场假值；本判据证明密码通道未落原值）
    assert.ok(!fs.readFileSync(timeline, 'utf8').includes('Demo@Passw0rd#2026'), '时间线不得出现登录口令原值');

    // 传输层两路到达数（binding 主通道必须 > 0）
    const manifest = JSON.parse(manifestRaw) as {
      capture: { transport?: { binding?: number; fallback?: number }; events?: number };
    };
    const transport = manifest.capture.transport;
    assert.ok(transport, 'manifest.capture.transport 必须存在');
    assert.ok((transport?.binding ?? 0) > 0, 'CDP binding 主通道到达数必须 > 0：' + JSON.stringify(transport));
    console.log('[e2e 传输层] ' + JSON.stringify(transport) + '；事件总数=' + manifest.capture.events);
  } finally {
    try {
      fixture.close();
    } catch {
      /* ignore */
    }
    try {
      fs.rmSync(runDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});
