/**
 * float-ui.test.ts — 票 03「悬浮控件完整交互」真实**headful**浏览器断言
 *
 * 覆盖 checklist：⑥顶层 frame 门禁（含 iframe 页面只渲染 1 个悬浮控件）⑧全 frame 注入（跨域 frame 内的
 * 点击照常进时间线）⑦CSP 严格站点上悬浮控件与事件出口仍有可用路径（视觉层兜底）⑩对比度达标 + 显式样式
 * 不被宿主 `button{color:…}` 泄漏覆盖。
 *
 * 接缝 = 注入脚本的外部可观察输出。本文件用**真实 CDP 主通道**（`context.exposeBinding('__acSend')`
 * = 生产路径的 `Runtime.addBinding`）接收记录，不用测试桩——CSP 严格页上这条通道正是「事件出口仍可用」
 * 的判据本体。
 *
 * 反向 fixture（必须真的会 FAIL）：
 *  - 宿主泄漏页上，宿主自己的 `#leak-btn` 实测对比度必须 < 4.5:1 —— 证明该页确实复现了「白字落近白底」
 *    的缺陷（若宿主规则没生效，该断言 FAIL，说明 fixture 是假的）；
 *  - 修复前样本 `#ffffff on #f4f7ff` 的对比度必须 < 4.5:1 —— 证明对比度判据能区分「达标/不达标」，非恒真；
 *  - 若把注入 UI 的对比度阈值放到实测值之上，断言必须 FAIL（同一判据被用于达标元素）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { buildInjectScript } from '../src/capture/inject-script';
import {
  startSite,
  measureStyles,
  contrastRatio,
  hexToRgb,
  FLOAT_TEXT_SELECTORS,
} from './harness';

/** 单个记录（来源 frame URL 由 exposeBinding 的 source 参数标注）。 */
interface Rec {
  kind: string;
  fromFrame: string;
  target?: Record<string, unknown>;
  [k: string]: unknown;
}

const INNER = '<!doctype html><html><head><meta charset="utf-8"><title>inner</title></head><body><button id="same-inner-btn">同源 iframe 按钮</button></body></html>';
const CROSS_INNER = '<!doctype html><html><head><meta charset="utf-8"><title>cross</title></head><body><button id="cross-inner-btn">跨域 iframe 按钮</button></body></html>';

const FRAME_LAB = (crossBase: string) => `<!doctype html><html><head><meta charset="utf-8"><title>frame-lab</title>
<style>body{font:13px system-ui;margin:0;padding:16px}iframe{width:320px;height:90px;display:block;margin-top:10px;border:1px solid #ccd}</style>
</head><body>
<h2>框架页</h2>
<button id="top-btn">主框架按钮</button>
<iframe id="same-frame" src="/inner"></iframe>
<iframe id="cross-frame" src="${crossBase}/cross"></iframe>
</body></html>`;

/** 宿主样式泄漏页：button 与 html/body 的 color/background 被 !important 覆盖（复现 1.07:1 缺陷）。 */
const HOST_CSS = `<!doctype html><html><head><meta charset="utf-8"><title>host-css</title>
<style>
  html,body{color:#f4f7ff !important;background:#f4f7ff !important;font:14px system-ui;margin:0;padding:20px}
  button{color:#f4f7ff !important;background:#f4f7ff !important;border:0;padding:8px 14px;border-radius:6px}
  *{font-family:serif !important}
</style></head><body>
<h2>宿主样式泄漏页</h2>
<button id="leak-btn">宿主按钮（白字白底）</button>
</body></html>`;

/** CSP 严格页：default-src 'none'，脚本/样式/连接全禁。 */
const CSP_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>csp-lab</title></head><body>
<h2>CSP 严格页</h2><button id="csp-btn">CSP 页按钮</button>
</body></html>`;

/** 采集控件全部「承载文字」的元素，用于对比度实测。 */
const TEXT_SELECTORS = FLOAT_TEXT_SELECTORS;

test('票03 悬浮控件：iframe 门禁 / 跨域注入 / CSP 兜底 / 对比度（真实 headful 浏览器）', async (t) => {
  const partner = await startSite({ '/cross': CROSS_INNER });
  const site = await startSite({
    '/frame-lab': FRAME_LAB(partner.base),
    '/inner': INNER,
    '/host-css': HOST_CSS,
    '/csp': { body: CSP_PAGE, headers: { 'Content-Security-Policy': "default-src 'none'; script-src 'none'; style-src 'none'; img-src 'none'; connect-src 'none'" } },
  });

  const browser: Browser = await chromium.launch({ headless: false });
  const context: BrowserContext = await browser.newContext();
  const recs: Rec[] = [];
  try {
    // 真实 CDP 主通道（生产路径等价物）：Runtime.addBinding → 页内 window.__acSend
    await context.exposeBinding('__acSend', (source, payload: unknown) => {
      const fromFrame = (() => {
        try { return source.frame.url() || ''; } catch { return ''; }
      })();
      const arr = Array.isArray(payload) ? payload : [payload];
      for (const r of arr) recs.push(Object.assign({ fromFrame }, r as Record<string, unknown>) as Rec);
    });
    await context.addInitScript(buildInjectScript());

    // ---------------- ⑥⑧ 顶层门禁 + 跨域 frame 注入 ----------------
    await t.test('⑥⑧ 含 iframe 页面：顶层只渲染 1 个悬浮控件；iframe（含跨域）内点击进时间线', async () => {
      const page: Page = await context.newPage();
      await page.goto(site.base + '/frame-lab', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#ac-float', { timeout: 5000 });
      await page.waitForTimeout(300);

      // ⑥ 顶层恰好 1 个
      const topCount = await page.locator('#ac-float').count();
      assert.equal(topCount, 1, '顶层 frame 必须恰好渲染 1 个悬浮控件（实际 ' + topCount + '）');

      // ⑥ 每个 iframe 内 0 个（门禁：非顶层不渲染）
      const frameCounts: Array<[string, number]> = [];
      for (const f of page.frames()) {
        if (f === page.mainFrame()) continue;
        frameCounts.push([f.url(), await f.locator('#ac-float').count()]);
      }
      assert.equal(frameCounts.length, 2, '应有 2 个 iframe（同源 + 跨域）：' + JSON.stringify(frameCounts));
      for (const [u, n] of frameCounts) assert.equal(n, 0, 'iframe 内不得渲染悬浮控件：' + u + ' → ' + n);
      // 全页面（含所有 frame）合计仍为 1
      const globalCount = topCount + frameCounts.reduce((a, [, n]) => a + n, 0);
      assert.equal(globalCount, 1, '整页（跨全部 frame）悬浮控件总数必须为 1');

      // ⑧ 跨域 + 同源 frame 内点击都必须进流
      const sameFrame = page.frames().find((f) => f.url() === site.base + '/inner');
      const crossFrame = page.frames().find((f) => f.url() === partner.base + '/cross');
      assert.ok(sameFrame, '应能拿到同源 iframe frame');
      assert.ok(crossFrame, '应能拿到跨域 iframe frame');
      await sameFrame.click('#same-inner-btn');
      await crossFrame.click('#cross-inner-btn');
      await page.click('#top-btn'); // 顶层点击（用于「顶层 frameDepth=0」反向对照）
      await page.waitForTimeout(400);

      const innerClicks = recs.filter(
        (r) => r.kind === 'action.click' && String(r.target?.path || '').includes('inner-btn'),
      );
      const cross = innerClicks.find((r) => r.fromFrame.startsWith(partner.base));
      assert.ok(cross, '跨域 frame 内点击必须进时间线（CDP 注入跨域生效）：' + JSON.stringify(innerClicks.map((r) => r.fromFrame)));
      assert.equal(cross!.frameDepth, 1, 'iframe 内事件 frameDepth=1');
      assert.ok(String((cross!.page as Record<string, unknown>)?.url || '').startsWith(partner.base), '跨域行 page.url 应归属该 frame');
      const same = innerClicks.find((r) => r.fromFrame.startsWith(site.base));
      assert.ok(same, '同源 frame 内点击必须进时间线');
      // 反向对照：顶层点击不得带 frameDepth=1（门禁判据非恒真）
      const topClick = recs.find((r) => r.kind === 'action.click' && r.target?.path === 'button#top-btn');
      assert.equal(topClick?.frameDepth, 0, '顶层 frame 行 frameDepth=0：' + JSON.stringify(topClick));
      await page.close();
    });

    // ---------------- ⑩ 对比度 + 宿主样式泄漏 ----------------
    await t.test('⑩ 宿主 button{color:#fff!important} 泄漏页：注入 UI 实测对比度仍 ≥4.5:1（含 1.07:1 反向对照）', async () => {
      const page: Page = await context.newPage();
      await page.goto(site.base + '/host-css', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#ac-float [data-act="stop"]', { state: 'attached', timeout: 5000 });
      // 展开面板，让全部承载文字元素可见
      const opened = await page.evaluate(() => {
        const g = globalThis as unknown as { document: { querySelector: (s: string) => { style?: { display?: string } } | null } };
        const p = g.document.querySelector('#ac-float .ac-panel');
        if (p && p.style) p.style.display = 'block';
        const n = g.document.querySelector('#ac-float .ac-note');
        if (n && n.style) n.style.display = 'block';
        return true;
      });
      assert.ok(opened, '应能展开面板');
      await page.waitForTimeout(200);

      // 反向 fixture：宿主自己的按钮必须先真的被泄漏成「白字近白底」（对比度 < 4.5），否则本页不能用于验证
      const leak = (await measureStyles(page, ['#leak-btn']))[0];
      assert.ok(leak.found, '宿主按钮 #leak-btn 应存在');
      const leakContrast = contrastRatio(leak.color, leak.background);
      assert.ok(
        leakContrast < 4.5,
        '宿主泄漏页必须真的复现「白字落近白底」缺陷（实测 ' + leakContrast.toFixed(2) + ':1, ' + leak.color + ' on ' + leak.background + '）',
      );
      console.log('[对比度] 反向样本（宿主按钮被泄漏）实测=' + leakContrast.toFixed(2) + ':1  ' + leak.color + ' on ' + leak.background);

      // 正向：注入 UI 的每个承载文字元素都必须 ≥4.5:1
      const measured = await measureStyles(page, TEXT_SELECTORS);
      const report: string[] = [];
      for (const m of measured) {
        assert.ok(m.found, '注入 UI 元素应存在：' + m.selector);
        const cr = contrastRatio(m.color, m.background);
        report.push(m.selector + ' = ' + cr.toFixed(2) + ':1 (' + m.color + ' on ' + m.background + ')');
        assert.ok(
          cr >= 4.5,
          '注入 UI 对比度必须 ≥4.5:1：' + m.selector + ' 实测 ' + cr.toFixed(2) + ':1（' + m.color + ' on ' + m.background + '）',
        );
      }
      console.log('[对比度] 注入 UI 实测：\n  ' + report.join('\n  '));

      // 关键点：结束按钮（宿主 button 规则最可能命中）必须是我们的 #b3261e/#ffffff 组合，而非宿主泄漏值
      const stop = measured.find((m) => m.selector === '#ac-float [data-act="stop"]')!;
      assert.equal(stop.color, hexToRgb('#ffffff'), '结束按钮文字色应为 #ffffff（未被宿主规则覆盖）：' + stop.color);
      assert.equal(stop.background, hexToRgb('#b3261e'), '结束按钮底色应为 #b3261e（显式声明生效）：' + stop.background);

      // 反向对照 2：修复前样本 #ffffff on #f4f7ff 的对比度必须 < 4.5:1（判据能区分达标/不达标，非恒真）
      const prefix = contrastRatio(hexToRgb('#ffffff'), hexToRgb('#f4f7ff'));
      assert.ok(prefix < 4.5, '修复前样本 1.07:1 应判为不达标（实测 ' + prefix.toFixed(2) + ':1）');
      assert.ok(prefix > 1.0 && prefix < 1.2, '修复前样本应约 1.07:1（实测 ' + prefix.toFixed(3) + ':1）');
      // 同一判据用于达标元素：白字落 #2560e8 必须 ≥4.5（若阈值判据失效，此处会与上面同时失控）
      assert.ok(contrastRatio(hexToRgb('#ffffff'), hexToRgb('#2560e8')) >= 4.5, '对照：白字蓝底应达标');
      await page.close();
    });

    // ---------------- ⑦ CSP 严格页兜底 ----------------
    await t.test('⑦ CSP 严格页：悬浮控件仍渲染、样式仍生效、事件出口（CDP binding）仍可用', async () => {
      const page: Page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e && e.message ? e.message : e)));
      await page.goto(site.base + '/csp', { waitUntil: 'domcontentloaded' });
      // CSP 页注入脚本仍须渲染悬浮控件（CDP addInitScript + CSSOM 均不受 CSP style-src/script-src 限制）
      await page.waitForSelector('#ac-float', { timeout: 5000 });
      const tabStyles = (await measureStyles(page, ['#ac-float .ac-tab']))[0];
      assert.ok(tabStyles.found, 'CSP 页悬浮控件小标签应存在');
      const tabContrast = contrastRatio(tabStyles.color, tabStyles.background);
      assert.ok(
        tabContrast >= 4.5,
        'CSP 页悬浮控件样式必须生效（对比度 ' + tabContrast.toFixed(2) + ':1，' + tabStyles.color + ' on ' + tabStyles.background + '）',
      );
      assert.equal(tabStyles.background, hexToRgb('#2560e8'), 'CSSOM 显式样式在 CSP 下仍生效：' + tabStyles.background);

      // 事件出口：CSP 页上的真实点击必须经 CDP binding 到达 Node
      const before = recs.filter((r) => r.fromFrame === site.base + '/csp').length;
      await page.click('#csp-btn');
      await page.waitForTimeout(400);
      const cspRecs = recs.filter((r) => r.fromFrame === site.base + '/csp');
      assert.ok(cspRecs.length > before, 'CSP 页点击必须经 CDP binding 到达（before=' + before + ' after=' + cspRecs.length + '）');
      const click = cspRecs.find((r) => r.kind === 'action.click');
      assert.ok(click, 'CSP 页应有 action.click：' + JSON.stringify(cspRecs.map((r) => r.kind)));
      assert.equal(click!.target?.path, 'button#csp-btn', 'CSP 页点击目标应可定位：' + JSON.stringify(click!.target));
      console.log('[CSP] 悬浮控件渲染 + 样式生效 + 事件经 CDP binding 到达（记录数 ' + cspRecs.length + '）');
      assert.equal(errors.length, 0, 'CSP 页不得有注入脚本引发的未捕获错误：' + JSON.stringify(errors));
      await page.close();
    });
    // ---------------- ⑨ document-start 延迟保护 ----------------
    await t.test('⑨ 延迟保护：朴素同步触碰 DOM 会抛 TypeError（反向）；注入脚本不抛且照常渲染悬浮控件', async () => {
      // 反向 fixture：**无延迟保护**的朴素实现——document-start 直接 appendChild 到 document.body
      const naiveCtx = await browser.newContext();
      const naiveErrors: string[] = [];
      try {
        await naiveCtx.addInitScript(() => {
          const g = globalThis as unknown as {
            document: { body: { appendChild: (n: unknown) => void }; createElement: (t: string) => unknown };
          };
          // 朴素实现：不等待 body → document-start 时 body 为 null → 抛 TypeError（整个 IIFE 中止）
          g.document.body.appendChild(g.document.createElement('div'));
        });
        const np = await naiveCtx.newPage();
        np.on('pageerror', (e) => naiveErrors.push(String((e && e.message) || e)));
        await np.goto(site.base + '/frame-lab', { waitUntil: 'domcontentloaded' });
        assert.ok(
          naiveErrors.some((m) => /null/i.test(m) || /Cannot read/i.test(m)),
          '朴素同步实现必须在 document-start 抛错（否则「延迟保护」无从谈起）：' + JSON.stringify(naiveErrors),
        );
        console.log('[延迟保护] 反向样本（朴素同步 append）抛错=' + JSON.stringify(naiveErrors[0]));
      } finally {
        await naiveCtx.close();
      }

      // 正向：真实注入脚本（延迟保护）不得抛错，且悬浮控件照常渲染
      const realCtx = await browser.newContext();
      const realErrors: string[] = [];
      try {
        await realCtx.addInitScript(buildInjectScript());
        const rp = await realCtx.newPage();
        rp.on('pageerror', (e) => realErrors.push(String((e && e.message) || e)));
        await rp.goto(site.base + '/frame-lab', { waitUntil: 'domcontentloaded' });
        await rp.waitForSelector('#ac-float', { timeout: 5000 });
        assert.equal(await rp.locator('#ac-float').count(), 1, '延迟保护下悬浮控件仍应渲染');
        assert.deepEqual(realErrors, [], '注入脚本在 document-start 不得抛任何未捕获错误：' + JSON.stringify(realErrors));
        console.log('[延迟保护] 正向样本：无未捕获错误，悬浮控件已渲染');
      } finally {
        await realCtx.close();
      }
    });
  } finally {
    await context.close();
    await browser.close();
    site.close();
    partner.close();
  }
});
