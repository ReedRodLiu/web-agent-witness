/**
 * inject-script.test.ts — 票 02 3a「原始刻度随行保留」的真实浏览器断言
 *
 * 接缝 = 注入脚本的**外部可观察输出**：把 `INJECT_SCRIPT` 用真实的 `page.addInitScript` 注入真实 Chromium，
 * 在真实页面上真实点击 / 真实 pushState，断言页内送出的记录形态（`ts` 为裸 epoch 毫秒、`tPerf` 为
 * performance.now() 原值，且 timeOrigin + tPerf 与 ts 同口径）。不是字符串包含式断言，也不是手写模拟。
 *
 * 配反向断言：把 tPerf 去掉的记录必须被同一判据判失败（证明判据非恒真）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import type { AddressInfo } from 'net';
import { chromium } from 'playwright';
import { INJECT_SCRIPT } from '../src/capture/inject-script';

interface Sent {
  kind: string;
  ts: number;
  tPerf?: number;
  page?: { url?: string };
}

function startPage(html: string): Promise<{ url: string; close: () => void }> {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port;
      resolve({ url: 'http://127.0.0.1:' + port + '/p', close: () => server.close() });
    });
  });
}

/** 判据（独立于实现）：操作行必须同时有裸数字 ts 与原始刻度 tPerf，且两者同口径。 */
function hasRawTicks(rec: Sent, timeOrigin: number): boolean {
  return (
    typeof rec.ts === 'number' &&
    Number.isFinite(rec.ts) &&
    typeof rec.tPerf === 'number' &&
    Number.isFinite(rec.tPerf) &&
    rec.tPerf >= 0 &&
    rec.tPerf <= 10 * 60 * 1000 && // performance.now 是「页面内相对时刻」，不可能是 epoch 量级
    Math.abs(timeOrigin + rec.tPerf - rec.ts) < 5000 // epoch ≈ timeOrigin + perfNow（时钟校准口径）
  );
}

test('3a 注入脚本：action.click / action.route 真实浏览器实测随行保留 tPerf（F6），且 ts 仍为裸 epoch 毫秒', async () => {
  const page = await startPage('<!doctype html><html><head><title>ticks</title></head><body><button id="b" data-name="查询">查询</button></body></html>');
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    const p = await context.newPage();
    // 先装收集桩，再注入被测脚本（同一 document 世界，init script 按加入顺序执行）
    await p.addInitScript(() => {
      const w = globalThis as unknown as { __rec: unknown[]; __acSend: (r: unknown) => void };
      w.__rec = [];
      w.__acSend = (r: unknown) => { w.__rec.push(r); };
    });
    await p.addInitScript(INJECT_SCRIPT);
    await p.goto(page.url, { waitUntil: 'domcontentloaded' });

    await p.click('#b');
    await p.evaluate(() => {
      (globalThis as unknown as { history: { pushState: (d: unknown, t: string, u: string) => void } }).history.pushState({}, '', '#qa');
    });

    const sent = (await p.evaluate(() => (globalThis as unknown as { __rec: Sent[] }).__rec)) as Sent[];
    const timeOrigin = await p.evaluate(() => (globalThis as unknown as { performance: { timeOrigin: number } }).performance.timeOrigin);

    const click = sent.find((r) => r.kind === 'action.click');
    const route = sent.find((r) => r.kind === 'action.route');
    assert.ok(click, '应捕获真实 action.click（说明注入脚本真的在跑）');
    assert.ok(route, '应捕获真实 action.route（pushState 钩子）');
    assert.ok(hasRawTicks(click!, timeOrigin), 'action.click 必须随行保留 tPerf 原值且与 ts 同口径：' + JSON.stringify(click));
    assert.ok(hasRawTicks(route!, timeOrigin), 'action.route 必须随行保留 tPerf 原值且与 ts 同口径：' + JSON.stringify(route));

    // 反向 fixture：抽掉 tPerf 的记录必须被同一判据判失败（判据非恒真）
    const stripped: Sent = { kind: 'action.click', ts: timeOrigin + 12 };
    assert.equal(hasRawTicks(stripped, timeOrigin), false, '缺 tPerf 的记录应判失败');
    // 反向 fixture：把 tPerf 塞成 epoch 量级（违反「相对刻度」口径）也必须判失败
    assert.equal(hasRawTicks({ kind: 'action.click', ts: timeOrigin, tPerf: Date.now() }, timeOrigin), false, 'tPerf 若为 epoch 量级应判失败');
  } finally {
    await browser.close();
    page.close();
  }
});
