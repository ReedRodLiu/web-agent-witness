/**
 * shadow-dom.test.ts — 票 03 修复项：shadow DOM（Web Components）内的操作**不得被静默漏采或错误归属**
 *
 * 缺陷（审核已独立实证）：注入脚本用 `e.target` 取操作对象。事件从 document 视角被**重定向**
 * （retargeting）到宿主元素，于是：
 *   - shadow root 内的 `<input>` 上真实聚焦并键入 → 0 条 `action.input` / `action.focus`（被注入脚本自己丢）；
 *   - 点击 shadow root 内的 `<button>` → 记成宿主自定义元素（`target.tag='x-card'`），点的是哪个控件丢失。
 *
 * 修复（通用机制，硬约束③）：取操作对象一律经 `event.composedPath()[0]`（光 DOM 下与 `e.target` 等价）；
 * 另补 `attachShadow` 补丁**逐 shadow root 挂监听**——因为有一类事件到不了 document：① `composed:false`
 * 事件（`submit`/`change`/`blur`）不跨 shadow 边界；② 实测 Chromium：焦点在**同一 shadow root 内**移动时
 * `focusin`（composed:true）也不冒泡到 document。两条监听用同一 `once()`（同一 Event 只处理一次）去重，
 * document 捕获先于 shadow 捕获 → composed:true 的 click/input 仍**恰好一条**（不重复计数）。
 *
 * 接缝 = 注入脚本的外部可观察输出（Node 侧 `__acSend` CDP binding 桩，与生产路径同构）。
 * 反向 fixture（必须真的会 FAIL，禁恒真断言）：
 *   ① 浏览器侧探针证明「retargeting 真实存在」——document 视角 `e.target === 宿主`，而 composedPath()[0]
 *      是内层控件；若该前提不成立，本文件对 target 的判据即无意义，故先断言前提。
 *   ② `composed:true` 的 click/input/focus 必须**恰好一条**（若 document 层与 shadow 层重复处理即 FAIL）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { buildInjectScript } from '../src/capture/inject-script';
import { startSite, attachNodeSink, shadowLabHtml, FrameRecord } from './harness';

const SHADOW_VALUE = 'SHADOW-VALUE-1';

interface RetargetProbe {
  targetTag: string;
  targetIsHost: boolean;
  path0Id: string;
  path0IsInner: boolean;
}

test('票03 shadow DOM：取内层控件（非宿主）、shadow 内 input/submit/change 落线、composed:true 不重复、光 DOM 无回归', async () => {
  const site = await startSite({
    '/shadow': shadowLabHtml(),
    '/shadow-submit': '<!doctype html><html><head><title>submitted</title></head><body>ok</body></html>',
  });
  const browser: Browser = await chromium.launch({ headless: true });
  const context: BrowserContext = await browser.newContext();
  const allRecs: FrameRecord[] = [];
  try {
    await attachNodeSink(context, allRecs);
    await context.addInitScript(buildInjectScript());

    const page: Page = await context.newPage();
    await page.goto(site.base + '/shadow', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#ac-float', { timeout: 5000 });
    // 前提：宿主已升级、shadow root 已挂（custom element 构造完成）
    await page.waitForFunction(
      () => {
        const g = globalThis as unknown as {
          document: { getElementById: (id: string) => { shadowRoot: { getElementById: (id: string) => unknown } | null } | null };
        };
        const host = g.document.getElementById('host-card');
        return !!(host && host.shadowRoot && host.shadowRoot.getElementById('shadow-btn'));
      },
      undefined,
      { timeout: 5000 },
    );

    // ---------------- 反向前提探针：证明 retargeting 真实存在（判据非真空）----------------
    const probe = await page.evaluate((): RetargetProbe | null => {
      const g = globalThis as unknown as {
        document: {
          getElementById: (id: string) => unknown;
          addEventListener: (t: string, h: (e: unknown) => void, c: boolean) => void;
          removeEventListener: (t: string, h: (e: unknown) => void, c: boolean) => void;
        };
      };
      const host = g.document.getElementById('host-card') as { shadowRoot: { getElementById: (id: string) => unknown } | null };
      const inner = host.shadowRoot!.getElementById('shadow-btn') as { id: string; click: () => void };
      let seen: RetargetProbe | null = null;
      const h = (e: unknown): void => {
        const ev = e as { target: unknown; composedPath: () => unknown[] };
        const innerEl = ev.composedPath()[0] as { id: string };
        seen = {
          targetTag: (ev.target as { tagName: string }).tagName,
          targetIsHost: ev.target === host,
          path0Id: innerEl.id,
          path0IsInner: innerEl === inner,
        };
      };
      g.document.addEventListener('click', h, true);
      inner.click(); // 合成点击仅供本探针（不经采集器；采集器只记 isTrusted）
      g.document.removeEventListener('click', h, true);
      return seen as RetargetProbe | null;
    });
    assert.ok(probe, '前提探针应观测到 click');
    const p = probe as RetargetProbe;
    assert.equal(p.targetIsHost, true, '前提：document 视角事件被重定向到宿主（retargeting 真实存在）');
    assert.equal(p.targetTag, 'X-CARD', '前提：e.target 是宿主自定义元素（旧实现的取值口径）');
    assert.equal(p.path0Id, 'shadow-btn', '前提：composedPath()[0] 是内层控件 id');
    assert.equal(p.path0IsInner, true, '前提：composedPath()[0] 是内层控件本体');

    // ---------------- 驱动真实操作序列 ----------------
    await page.click('#light-btn'); //                              光 DOM click（无回归对照）
    await page.click('#shadow-btn'); //                            shadow 内 click（composed:true → 必须取内层）
    await page.click('#shadow-input'); //                          shadow 内 focus（focusin）
    await page.fill('#shadow-input', SHADOW_VALUE); //             shadow 内 input
    await page.click('#light-btn'); //                             失焦 → 提交 input 缓冲
    await page.focus('#shadow-select');
    await page.keyboard.press('ArrowDown'); //                     shadow 内 change（select）
    await page.waitForTimeout(200);
    await page.click('#shadow-submit'); //                         shadow 内 submit（composed:false）
    await page.waitForTimeout(500);

    // ---------------- closed shadow root：composed:true 归因必须落到内层控件 ----------------
    // closed root 外部 shadowRoot 恒为 null，内层控件无法用选择器定位 → 用脚手架暴露的坐标**真实点击**。
    await page.waitForFunction(
      () => {
        const g = globalThis as unknown as { document: { getElementById: (id: string) => { __btn?: unknown } | null } };
        const host = g.document.getElementById('host-closed');
        return !!(host && host.__btn);
      },
      undefined,
      { timeout: 5000 },
    );

    // 前提探针：观测 closed 内点击从 **document 视角**的取值（证明截断真实存在、判据非真空）。
    await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { getElementById: (id: string) => unknown; addEventListener: (t: string, h: (e: unknown) => void, c: boolean) => void };
      };
      const host = g.document.getElementById('host-closed') as object;
      (globalThis as unknown as { __closedProbe: unknown }).__closedProbe = null;
      g.document.addEventListener('click', (e: unknown): void => {
        const ev = e as { target: unknown; composedPath: () => unknown[] };
        const cp0 = ev.composedPath()[0] as { tagName?: string };
        if (ev.target === host || cp0 === host) {
          (globalThis as unknown as { __closedProbe: unknown }).__closedProbe = {
            targetIsHost: ev.target === host,
            cp0IsHost: cp0 === host,
            cp0Tag: cp0.tagName,
          };
        }
      }, true);
    });
    const closedBox = await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { getElementById: (id: string) => { __btn: { getBoundingClientRect: () => { x: number; y: number; width: number; height: number } } } | null };
      };
      const r = g.document.getElementById('host-closed')!.__btn.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await page.mouse.click(closedBox.x, closedBox.y); // 真实点击 → isTrusted=true
    await page.waitForTimeout(300);

    const closedProbe = (await page.evaluate(
      () => (globalThis as unknown as { __closedProbe: unknown }).__closedProbe,
    )) as { targetIsHost: boolean; cp0IsHost: boolean; cp0Tag: string } | null;
    const innerCp0Id = await page.evaluate(() => {
      const g = globalThis as unknown as { document: { getElementById: (id: string) => { __innerCp0?: { id?: string } } | null } };
      const host = g.document.getElementById('host-closed');
      return host && host.__innerCp0 ? host.__innerCp0.id ?? '' : '';
    });

    const recs: FrameRecord[] = allRecs.slice();
    const dump = (k: string): string => JSON.stringify(recs.filter((r) => r.kind === k));

    assertShadowRecords(recs, dump);

    // ---------------- closed shadow root：composed:true 归因到内层控件、恰好 1 条 ----------------
    assert.ok(closedProbe, 'closed 前提探针应观测到点击（真实点击 closed 内控件）');
    assert.equal(closedProbe!.targetIsHost, true, '前提：closed 内点击从 document 视角 e.target 被截断为宿主');
    assert.equal(closedProbe!.cp0IsHost, true, '前提：closed 内点击从 document 视角 composedPath()[0] 亦被截断为宿主（区别于 open，故 document 层无法归因）');
    assert.equal(innerCp0Id, 'closed-btn', '对照：closed root 内部视角 composedPath()[0] 才是内层控件（归因权应交给内层监听）');

    const closedClicks = recs.filter((r) => r.kind === 'action.click' && String(r.target?.path || '').includes('closed-btn'));
    assert.equal(closedClicks.length, 1, 'closed shadow 内点击必须恰好记录 1 条（不得 0 条、不得 2 条）：' + dump('action.click'));
    assert.equal(closedClicks[0].target?.tag, 'button', 'closed shadow 内点击的 target 必须是内层 button，绝不能是宿主 x-closed：' + JSON.stringify(closedClicks[0].target));
    assert.equal(closedClicks[0].target?.name, '封闭按钮提示', 'closed shadow 内点击应取内层控件 title 作 name：' + JSON.stringify(closedClicks[0].target));
    const closedHostTargeted = recs.filter((r) => String(r.target?.tag || '') === 'x-closed');
    assert.equal(closedHostTargeted.length, 0, '任何行都不得把 closed 宿主自定义元素当作 target：' + JSON.stringify(closedHostTargeted));

    // ---------------- 光 DOM 无回归 ----------------
    const lightClick = recs.find((r) => r.kind === 'action.click' && r.target?.path === 'button#light-btn');
    assert.ok(lightClick, '光 DOM 按钮点击必须照常落线（无回归）：' + dump('action.click'));
    assert.equal(lightClick!.target?.tag, 'button', '光 DOM 点击 target.tag 应为 button');
    assert.equal(lightClick!.target?.name, '光 DOM 按钮', '光 DOM 点击 target.name 应取按钮文本：' + JSON.stringify(lightClick!.target));
    assert.equal(lightClick!.frameDepth, 0, '光 DOM 行应为顶层 frame');
  } finally {
    await context.close();
    await browser.close();
    site.close();
  }
});

/**
 * 保底路径反向用例：**closed root 内层监听因故未生效**时，document / 外层监听不得「两边都不记」——
 * 必须由延迟兜底**按宿主补记恰好 1 条**（最坏按宿主归属），绝不静默丢失整条操作。
 *
 * 故障注入：在注入脚本之后破坏 `ShadowRoot.prototype.addEventListener`，使此后创建的 shadow root
 * 内的补挂监听失败（`installCapture` 的 try/catch 吞掉异常 → 监听未挂上，但宿主已入 closed 弱集合）。
 * 断言非恒真：若删除兜底逻辑（只「放弃归因」不兜底），本用例记录数将变为 0 → FAIL。
 */
test('票03 shadow DOM 保底：closed 内层监听未生效时按宿主补记，恰好 1 条（不静默丢失）', async () => {
  const site = await startSite({ '/shadow': shadowLabHtml() });
  const browser: Browser = await chromium.launch({ headless: true });
  const context: BrowserContext = await browser.newContext();
  const allRecs: FrameRecord[] = [];
  try {
    await attachNodeSink(context, allRecs);
    await context.addInitScript(buildInjectScript());
    await context.addInitScript(() => {
      const g = globalThis as unknown as {
        document: { createElement: (t: string) => { attachShadow: (o: { mode: string }) => object } };
      };
      let sr: object | null = null;
      try {
        sr = g.document.createElement('div').attachShadow({ mode: 'closed' });
      } catch (e) {
        sr = null;
      }
      if (sr) {
        (Object.getPrototypeOf(sr) as { addEventListener: unknown }).addEventListener = function () {
          throw new Error('blocked-addEventListener');
        };
      }
    });

    const page: Page = await context.newPage();
    await page.goto(site.base + '/shadow', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => {
        const g = globalThis as unknown as { document: { getElementById: (id: string) => { __btn?: unknown } | null } };
        const host = g.document.getElementById('host-closed');
        return !!(host && host.__btn);
      },
      undefined,
      { timeout: 5000 },
    );
    const box = await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { getElementById: (id: string) => { __btn: { getBoundingClientRect: () => { x: number; y: number; width: number; height: number } } } | null };
      };
      const r = g.document.getElementById('host-closed')!.__btn.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await page.mouse.click(box.x, box.y); // 真实点击 → isTrusted=true
    await page.waitForTimeout(400);

    const allClicks = allRecs.filter((r) => r.kind === 'action.click');
    assert.equal(allClicks.length, 1, 'closed 内点击保底必须恰好记录 1 条（不得 0 条静默丢失、不得 2 条）：' + JSON.stringify(allClicks.map((r) => r.target)));
    assert.equal(allClicks[0].target?.tag, 'x-closed', '内层监听未生效时按**宿主**保底归属：' + JSON.stringify(allClicks[0].target));
    assert.equal(allClicks[0].target?.path, 'x-closed#host-closed', '保底归属路径为宿主 path：' + JSON.stringify(allClicks[0].target));
  } finally {
    await context.close();
    await browser.close();
    site.close();
  }
});

/** 子断言集（拆出仅为可读性；全部为真断言，无逃逸口）。 */
function assertShadowRecords(recs: FrameRecord[], dump: (k: string) => string): void {
  // ① shadow 内 click：target 是**内层控件**，不是宿主
  const shadowClicks = recs.filter((r) => r.kind === 'action.click' && String(r.target?.path || '').includes('shadow-btn'));
  assert.equal(shadowClicks.length, 1, 'shadow 内 click 应恰好一条（composed:true 不得被 document/shadow 重复处理）：' + dump('action.click'));
  const sc = shadowClicks[0];
  assert.equal(sc.target?.tag, 'button', 'shadow 内点击的 target 必须是内层 button，绝不能是宿主 x-card：' + JSON.stringify(sc.target));
  assert.notEqual(sc.target?.tag, 'x-card', '不得把宿主自定义元素当作操作对象');
  assert.equal(sc.target?.name, '影子按钮提示', 'shadow 内点击应取内层控件的 title 作 name：' + JSON.stringify(sc.target));
  // 反向对照：整份记录里不得出现以宿主为操作对象的行
  const hostTargeted = recs.filter((r) => String(r.target?.tag || '') === 'x-card');
  assert.equal(hostTargeted.length, 0, '任何行都不得把宿主自定义元素当作 target：' + JSON.stringify(hostTargeted));

  // ② shadow 内 input：落线且值正确（恰好一条）
  const shadowInputs = recs.filter((r) => r.kind === 'action.input' && String(r.target?.path || '').includes('shadow-input'));
  assert.equal(shadowInputs.length, 1, 'shadow 内 input 必须恰好落一条（旧实现为 0 条）：' + dump('action.input'));
  assert.equal(shadowInputs[0].target?.tag, 'input', 'shadow 内 input 的 target.tag 应为 input');
  assert.equal(shadowInputs[0].target?.value, SHADOW_VALUE, 'shadow 内 input 的值必须正确：' + JSON.stringify(shadowInputs[0].target));

  // ③ shadow 内 focus：落线（focusin 为 composed:true，但 target 曾被重定向到宿主 → 旧实现丢失）
  const shadowFocus = recs.filter((r) => r.kind === 'action.focus' && String(r.target?.path || '').includes('shadow-input'));
  assert.equal(shadowFocus.length, 1, 'shadow 内聚焦必须落一条 action.focus（旧实现为 0 条）：' + dump('action.focus'));

  // ④ shadow 内 change（composed:false → 需 attachShadow 补丁）：select 改值落线且取所选项文本
  const shadowChange = recs.filter((r) => r.kind === 'action.change' && String(r.target?.path || '').includes('shadow-select'));
  assert.equal(shadowChange.length, 1, 'shadow 内 select 改值必须落一条 action.change（composed:false，旧实现 document 层完全看不到）：' + dump('action.change'));
  assert.equal(shadowChange[0].target?.value, '乙', 'shadow 内 change 应记所选项文本：' + JSON.stringify(shadowChange[0].target));

  // ⑤ shadow 内 submit（composed:false → 需 attachShadow 补丁）：落线且字段正确
  const submits = recs.filter((r) => r.kind === 'action.submit');
  assert.equal(submits.length, 1, 'shadow 内表单提交必须落一条 action.submit（composed:false）：' + dump('action.submit'));
  const fields = submits[0].fields as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(fields), 'shadow submit 应带 fields 数组：' + JSON.stringify(submits[0]));
  assert.equal(fields.find((f) => f.name === 'sf')?.value, 'SF-1', 'shadow submit 应带内层表单字段名与值：' + JSON.stringify(fields));
  assert.equal((submits[0].target as Record<string, unknown>)?.tag, 'FORM', 'shadow submit 的 target.tag 应为 FORM');
}
