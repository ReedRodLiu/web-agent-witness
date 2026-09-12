/**
 * float-stop-fallback.test.ts — B1 收口：兜底入口与「真点悬浮按钮」必须**可区分**
 *
 * 缺陷（独立审核）：capture-child.ts 的 `--demo-stop float` 兜底 catch 与真实点击共用同一个
 * 字符串 `'float-stop'` 调 `requestFinalize`。导致 `tests/capture-e2e.test.ts` 的
 * `reason === 'float-stop'` 无法区分「真点了悬浮按钮」与「点击失败走了兜底」——A9 真人门禁薄弱面。
 *
 * 修复：兜底路径改用可区分的 sealReason `'float-stop-fallback'`（三入口同路 finalize 语义不变）。
 *
 * 接缝 = 真实 run 目录产物 `manifest.json` 的 `capture.sealReason`（与 capture-e2e 同构）。
 * 本文件用 B1 专用 demo 驱动 `fixture/demo-driver-floatfallback.js` 移除「结束采集」按钮，
 * 强制走到兜底入口；断言 sealReason 恰为 `'float-stop-fallback'`——与 capture-e2e 的
 * `'float-stop'`（真实路径）并列，证明两者可区分、判据非恒真。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '..', '..');

function startFixture(): Promise<{ loginUrl: string; close: () => void }> {
  const mod = require(path.join(REPO_ROOT, 'fixture', 'server.js')) as {
    startFixture: () => Promise<{ loginUrl: string; close: () => void }>;
  };
  return mod.startFixture();
}

function runCapture(runDir: string, url: string, demoDriver: string): Promise<number> {
  const script = path.join(REPO_ROOT, 'dist', 'src', 'capture', 'capture-child.js');
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [script, '--run-dir', runDir, '--url', url, '--demo', demoDriver, '--demo-stop', 'float'],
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

test('B1 float-stop 兜底入口可区分：点击失败走 float-stop-fallback，不与真实 float-stop 混淆', async () => {
  const fixture = await startFixture();
  const runDir = path.join(os.tmpdir(), 'ac-fallback-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6));
  fs.mkdirSync(runDir, { recursive: true });
  try {
    // 移除「结束采集」按钮 → 强制走兜底入口
    const code = await runCapture(runDir, fixture.loginUrl, 'fixture/demo-driver-floatfallback.js');
    assert.equal(code, 0, '兜底路径下采集子进程应正常退出（exit=' + code + '）');

    const manifestRaw = fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw) as { capture: { sealReason?: string } };
    const reason = manifest.capture.sealReason;
    // 反向对照：若是原实现（兜底也用 float-stop），此处会是 'float-stop' —— 证明修复有效
    assert.equal(reason, 'float-stop-fallback', '点击失败兜底入口必须为可区分的 float-stop-fallback（实际=' + reason + '）');
    assert.notEqual(reason, 'float-stop', '兜底不得与「真点悬浮按钮」的 float-stop 混淆（A9 门禁薄弱面）');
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
