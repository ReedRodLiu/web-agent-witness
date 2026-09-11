/**
 * capture-transport.test.ts — 票 03「语义层与传输层分离」两条传输路径的真实浏览器实证
 *
 * checklist⑥：传输层走 **CDP `Runtime.addBinding` 优先、fetch collector 回退**。
 *   - 主通道（binding）：`context.exposeBinding('__acSend')` → 页内 `window.__acSend(rec)`，
 *     与生产路径 capture-child.ts 的接法一致（CSP / PNA 免疫）。
 *   - 回退通道（collector）：不装 binding，注入脚本 `fetch(keepalive)` → `capture/transport.ts`
 *     的本地 collector（127.0.0.1 随机端口 + `/ac`）。
 *
 * 断言对象是**两条通道各自的到达计数与内容**（外部可观察外部行为），不 mock 被测模块内部。
 * 反向 fixture：主通道可用时回退通道必须收到 **0** 条（若优先级失效、两条都发，断言即 FAIL）；
 *            回退路径下也不得出现解析失败（badPayloads 必须为 0）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, Browser, BrowserContext } from 'playwright';
import { buildInjectScript } from '../src/capture/inject-script';
import { startCollector, CollectorHandle } from '../src/capture/transport';
import { startSite } from './harness';

const PAGE = '<!doctype html><html><head><meta charset="utf-8"><title>transport</title></head><body><button id="b">点我</button></body></html>';

test('票03 传输层：CDP binding 优先（collector 收 0 条）', async () => {
  const site = await startSite({ '/p': PAGE });
  const collected: Array<Record<string, unknown>> = [];
  const collector: CollectorHandle = await startCollector((rec) => collected.push(rec as Record<string, unknown>));
  const bindingRecs: Array<Record<string, unknown>> = [];
  const browser: Browser = await chromium.launch({ headless: true });
  const context: BrowserContext = await browser.newContext();
  try {
    await context.exposeBinding('__acSend', (_source, payload: unknown) => {
      const arr = Array.isArray(payload) ? payload : [payload];
      for (const r of arr) bindingRecs.push(r as Record<string, unknown>);
    });
    // 回退端点也交给注入脚本（两条路径都「可达」）——用于证明**优先级**而非「只有一条能用」
    await context.addInitScript(buildInjectScript({ collectorUrl: collector.url }));

    const page = await context.newPage();
    await page.goto(site.base + '/p', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#ac-float', { timeout: 5000 });
    await page.click('#b');
    await page.waitForTimeout(600);

    const clicks = bindingRecs.filter((r) => r.kind === 'action.click');
    assert.ok(clicks.length >= 1, '主通道（binding）必须收到点击：' + JSON.stringify(bindingRecs.map((r) => r.kind)));
    assert.equal(clicks[0].target && (clicks[0].target as Record<string, unknown>).path, 'button#b', '主通道记录内容应正确');
    // 反向 fixture：主通道可用时，回退通道必须收 0 条
    assert.equal(
      collector.received(),
      0,
      'binding 可用时不得再走 fetch 回退（回退收到 ' + collector.received() + ' 条，内容=' + JSON.stringify(collected.map((r) => r.kind)) + '）',
    );
    console.log('[传输层] 主通道 binding 到达=' + bindingRecs.length + '；回退 collector 到达=' + collector.received());
  } finally {
    await context.close();
    await browser.close();
    collector.close();
    site.close();
  }
});

test('票03 传输层回退：无 binding 时 fetch collector 接管，事件仍到达且无坏包', async () => {
  const site = await startSite({ '/p': PAGE });
  const collected: Array<Record<string, unknown>> = [];
  const collector: CollectorHandle = await startCollector((rec) => collected.push(rec as Record<string, unknown>));
  const browser: Browser = await chromium.launch({ headless: true });
  const context: BrowserContext = await browser.newContext();
  try {
    // 刻意**不** exposeBinding：页内 `window.__acSend` 为 undefined → 注入脚本走 fetch 回退
    await context.addInitScript(buildInjectScript({ collectorUrl: collector.url }));

    const page = await context.newPage();
    await page.goto(site.base + '/p', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#ac-float', { timeout: 5000 });
    const hasBinding = await page.evaluate(() => typeof (globalThis as unknown as { __acSend?: unknown }).__acSend);
    assert.equal(hasBinding, 'undefined', '本用例前提：页内不得存在 __acSend（否则不是回退路径）');

    await page.click('#b');
    await page.waitForTimeout(800);

    const clicks = collected.filter((r) => r.kind === 'action.click');
    assert.ok(collector.received() > 0, '回退通道必须收到记录（实际 ' + collector.received() + '）');
    assert.ok(clicks.length >= 1, '回退通道必须收到点击：' + JSON.stringify(collected.map((r) => r.kind)));
    assert.equal(clicks[0].target && (clicks[0].target as Record<string, unknown>).path, 'button#b', '回退记录内容应与主通道同构');
    assert.equal(collector.badPayloads(), 0, '回退通道不得出现解析失败（badPayloads=' + collector.badPayloads() + '）');
    console.log('[传输层] 回退 collector 到达=' + collector.received() + '（点击 ' + clicks.length + ' 条，badPayloads=0）');
  } finally {
    await context.close();
    await browser.close();
    collector.close();
    site.close();
  }
});
