import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';

const riskSeverityPalette = (JSON.parse(readFileSync(new URL('../../fixtures/grid-samples/palettes.json', import.meta.url), 'utf8')) as {
  riskSeverity: { label: string; color: string }[];
}).riskSeverity;
const localOrigin = 'http://127.0.0.1:4174';

function expectedRgb(hex: string): string {
  const channels = hex.replace('#', '').match(/.{2}/g)?.map((channel) => Number.parseInt(channel, 16));
  if (!channels || channels.length !== 3) throw new Error('invalid RGB token: ' + hex);
  return 'rgb(' + channels[0] + ', ' + channels[1] + ', ' + channels[2] + ')';
}

function contrastRatio(foreground: string, background: string): number {
  const channels = (color: string) => {
    const values = color.match(/[\d.]+/g)?.map(Number);
    if (!values || values.length < 3) throw new Error('unexpected computed color: ' + color);
    const rgb = values.slice(0, 3);
    return (Math.max(...rgb) <= 1 ? rgb.map((channel) => channel * 255) : rgb).map((channel) => {
      const srgb = channel / 255;
      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
  };
  const luminance = (color: string) => {
    const [red = 0, green = 0, blue = 0] = channels(color);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const values = [luminance(foreground), luminance(background)];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}

async function visitLocal(page: Page) {
  const blockedRequests: string[] = [];
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== localOrigin) {
      blockedRequests.push(url.href);
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
  await page.goto('/#/monitoring');
  await expect(page.getByRole('heading', { name: '南平·茶叶气象' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '监测预报', exact: true })).toBeVisible();
  await expect(page.locator('.app-frame')).toHaveAttribute('data-settled', 'true');
  await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
  await expect(page.locator('.five-day-temperature-chart')).toHaveAttribute('data-chart-render-state', 'ready');
  const gardenSelect = page.getByRole('combobox', { name: '选择茶园' });
  await expect(gardenSelect.locator('option').first()).toHaveText('79 · 武夷山国家气候观象台茶园');
  await expect(page.getByRole('heading', { name: /79 · 武夷山国家气候观象台茶园/ })).toBeVisible();
  await expect(page.getByRole('img', { name: 'PHOTO_UNAVAILABLE：茶园照片来源不可用' })).toBeVisible();
  await expect(page.locator('.calendar-stage')).toHaveCount(14);
  const calendar = page.getByRole('region', { name: '当前茶事' });
  await expect(calendar.getByText('晚秋茶期', { exact: true }).first()).toBeVisible();
  const calendarDisclosure = calendar.getByText('查看完整14阶段茶事日历', { exact: true });
  await expect(calendar.locator('.calendar-stage').first()).toBeHidden();
  await calendarDisclosure.click();
  await expect(calendar.locator('.calendar-stage').first()).toBeVisible();
  await calendarDisclosure.click();
  const introduction = page.getByRole('region', { name: /79 · 武夷山国家气候观象台茶园/ });
  const introductionDisclosure = introduction.getByText('查看完整茶园简介', { exact: true });
  await introductionDisclosure.click();
  await expect(introduction.locator('.garden-introduction')).toBeVisible();
  await introductionDisclosure.click();
  await expect(page.locator('.forecast-day')).toHaveCount(5);
  const hourlyRegion = page.getByRole('region', { name: '逐小时预报' });
  await expect(hourlyRegion.locator('.vxe-table--body-inner-wrapper').first().locator('.vxe-body--row')).toHaveCount(24);
  await expect(hourlyRegion.getByRole('columnheader', { name: '气温（℃）' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '灾害风险防范指南' })).toBeVisible();
  const guideRegion = page.getByRole('region', { name: '灾害风险防范指南' });
  const guideDisclosure = guideRegion.getByText('查看全部 5 项防范指南', { exact: true });
  await guideDisclosure.click();
  await expect(guideRegion.locator('.guide-item')).toHaveCount(5);
  await expect(guideRegion.locator('.guide-item').first()).toBeVisible();
  await guideDisclosure.click();
  await expect(page.locator('.index-product')).toHaveCount(2);
  await assertTemperatureChart(page);

  const rejected = await page.evaluate(async () => {
    try {
      await fetch('https://external.invalid/ticket-74-guard');
      return false;
    } catch {
      return true;
    }
  });
  expect(rejected).toBe(true);
  expect(blockedRequests).toEqual(['https://external.invalid/ticket-74-guard']);
}

async function assertTemperatureChart(page: Page) {
  const chart = page.getByRole('img', { name: '五天最高与最低气温趋势图；每日气温和天气风险详见下方列表' });
  await expect(chart).toBeVisible();
  const canvas = await chart.evaluate((root) => {
    const element = root.querySelector('canvas');
    const context = element?.getContext('2d');
    if (!element || !context) return undefined;
    const pixels = context.getImageData(0, 0, element.width, element.height).data;
    let gold = 0;
    let cyan = 0;
    let white = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const red = pixels[index] ?? 0;
      const green = pixels[index + 1] ?? 0;
      const blue = pixels[index + 2] ?? 0;
      const alpha = pixels[index + 3] ?? 0;
      if (alpha === 0) continue;
      if (red > 180 && green > 180 && blue < 100) gold += 1;
      if (red < 100 && green > 180 && blue > 180) cyan += 1;
      if (red > 235 && green > 235 && blue > 235) white += 1;
    }
    const style = getComputedStyle(root);
    return {
      width: element.width,
      height: element.height,
      gold,
      cyan,
      white,
      goldToken: style.getPropertyValue('--seed-gold').trim(),
      cyanToken: style.getPropertyValue('--seed-cyan').trim(),
      textToken: style.getPropertyValue('--color-body-text').trim(),
    };
  });
  expect(canvas).toBeDefined();
  expect(canvas?.width).toBeGreaterThan(0);
  expect(canvas?.height).toBeGreaterThan(0);
  expect(canvas?.goldToken).toBe('#fd0');
  expect(canvas?.cyanToken).toBe('#0ff');
  expect(canvas?.textToken).toBe('#fff');
  expect(canvas?.gold).toBeGreaterThan(0);
  expect(canvas?.cyan).toBeGreaterThan(0);
  expect(canvas?.white).toBeGreaterThan(0);
}

async function assertViewport(page: Page, width: number, expectTableScroll: boolean) {
  const layout = await page.evaluate(() => {
    const visible = [...document.querySelectorAll<HTMLElement>('body *')].filter((element) => {
      const style = getComputedStyle(element);
      return style.display !== 'none' && style.visibility !== 'hidden';
    });
    const fontSizes = visible.map((element) => Number.parseFloat(getComputedStyle(element).fontSize)).filter(Number.isFinite);
    const titleSizes = [...document.querySelectorAll<HTMLElement>('h1,h2,h3,h4')].map((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    const table = document.querySelector<HTMLElement>('.hourly-table .vxe-table--body-inner-wrapper');
    return {
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      smallestFont: Math.min(...fontSizes),
      smallestTitle: Math.min(...titleSizes),
      tableClientWidth: table?.clientWidth ?? 0,
      tableScrollWidth: table?.scrollWidth ?? 0,
      tableClientHeight: table?.clientHeight ?? 0,
      tableScrollHeight: table?.scrollHeight ?? 0,
      date: document.querySelector('.clock-date')?.textContent?.trim() ?? '',
      time: document.querySelector('.clock-time')?.textContent?.trim() ?? '',
    };
  });
  expect(layout.viewport).toBe(width);
  expect(layout.documentWidth).toBeLessThanOrEqual(width);
  expect(layout.bodyWidth).toBeLessThanOrEqual(width);
  expect(layout.smallestFont).toBeGreaterThanOrEqual(12);
  expect(layout.smallestTitle).toBeGreaterThanOrEqual(16);
  expect(layout.date).toMatch(/\d{4}年.*星期/);
  expect(layout.time).toMatch(/\d{2}:\d{2}:\d{2}/);
  expect(layout.tableScrollHeight).toBeGreaterThan(layout.tableClientHeight);
  if (expectTableScroll) expect(layout.tableScrollWidth).toBeGreaterThan(layout.tableClientWidth);
  else expect(layout.tableScrollWidth).toBeLessThanOrEqual(layout.tableClientWidth);
}

async function testViewport(browser: Browser, width: number, height: number, dpr: number, expectTableScroll: boolean) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  const page = await context.newPage();
  try {
    await visitLocal(page);
    await assertViewport(page, width, expectTableScroll);
    const moduleLink = page.getByRole('navigation', { name: '当前模块' }).getByRole('link', { name: '监测预报' });
    await moduleLink.focus();
    await expect(moduleLink).toBeFocused();

    const hourlyRegion = page.getByRole('region', { name: '逐小时预报' });
    const scrollBody = hourlyRegion.locator('.vxe-table--body-inner-wrapper').first();
    await scrollBody.evaluate((element) => element.scrollTo({ left: element.scrollWidth, top: element.scrollHeight }));
    if (expectTableScroll) {
      await expect.poll(() => scrollBody.evaluate((element) => [element.scrollLeft, element.scrollTop])).toEqual([
        await scrollBody.evaluate((element) => element.scrollWidth - element.clientWidth),
        await scrollBody.evaluate((element) => element.scrollHeight - element.clientHeight),
      ]);
    } else {
      await expect.poll(() => scrollBody.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    }

    await page.getByRole('combobox', { name: '选择茶园' }).selectOption('62');
    await expect(page.getByRole('heading', { name: /62 · 武夷星后山茶园/ })).toBeVisible();
    await expect(hourlyRegion.getByText('2026-10-23 00:00:00', { exact: true }).last()).toBeVisible();
    await expect(hourlyRegion.getByLabel('逐小时起报时间')).toHaveValue('2026-10-22T20:00');
    await expect(hourlyRegion.locator('.source-time')).toContainText('起报时间 2026-10-22 20:00:00');
    await expect(page.locator('.forecast-day').first()).toHaveAttribute('data-source-time', '2026-10-22 08:00:00');
    await expect(page.locator('.observation-grid')).toHaveAttribute('data-station', 'F9271');
    await expect.poll(() => scrollBody.evaluate((element) => [element.scrollLeft, element.scrollTop])).toEqual([0, 0]);
    await assertViewport(page, width, expectTableScroll);
  } finally {
    await context.close();
  }
}

test('hash entry uses only local assets and blocks external requests', async ({ page }) => {
  await visitLocal(page);
  const origins = await page.evaluate(() => [...document.querySelectorAll('img,script,link')]
    .map((element) => (element as HTMLImageElement).src || (element as HTMLLinkElement).href)
    .filter((url) => url && new URL(url, location.href).origin !== location.origin));
  expect(origins).toEqual([]);
});

test('local Leaflet map keeps real geometry, registered markers, product memory, and map view behavior', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  try {
    await visitLocal(page);
    const app = page.locator('.app-frame');
    await expect(app).toHaveAttribute('data-visual-ready', 'true');
    await expect(app).toHaveAttribute('data-visual-state', 'settled-with-render-blocks');
    for (const reason of ['radar', 'imagery', 'terrain', 'weather-grid-decoder', 'tea-index-decoder']) {
      await expect(app).toHaveAttribute('data-render-blocks', new RegExp(reason));
    }

    const map = page.locator('.local-leaflet-map');
    const mapRenderStatus = page.getByRole('status').filter({ hasText: '当前仅显示' });
    const normalRiskOne = page.locator('.risk-chip[data-risk-value="1"]').first();
    await expect(normalRiskOne).toBeVisible();
    const riskStyles = await normalRiskOne.evaluate((element) => {
      const style = getComputedStyle(element);
      return { border: style.borderTopColor, color: style.color, background: style.backgroundColor };
    });
    expect(riskStyles.border).toBe(expectedRgb(riskSeverityPalette[0]?.color ?? ''));
    expect(contrastRatio(riskStyles.color, riskStyles.background)).toBeGreaterThanOrEqual(4.5);

    const syntheticRiskStyles = await page.evaluate(() => {
      const holder = document.createElement('div');
      holder.dataset.testOnly = 'synthetic-risk-severity';
      holder.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden';
      for (const value of ['2', '3', '4', 'null']) {
        const chip = document.createElement('span');
        chip.className = 'risk-chip';
        chip.dataset.riskValue = value;
        chip.textContent = 'synthetic ' + value;
        holder.append(chip);
      }
      document.body.append(holder);
      const result = [...holder.querySelectorAll<HTMLElement>('.risk-chip')].map((element) => {
        const style = getComputedStyle(element);
        return { value: element.dataset.riskValue ?? '', border: style.borderTopColor, color: style.color, background: style.backgroundColor };
      });
      holder.remove();
      return result;
    });
    for (const [index, entry] of riskSeverityPalette.entries()) {
      const actual = index === 0 ? riskStyles : syntheticRiskStyles.find((style) => style.value === String(index + 1));
      expect(actual?.border).toBe(expectedRgb(entry.color));
      expect(contrastRatio(actual?.color ?? '', actual?.background ?? '')).toBeGreaterThanOrEqual(4.5);
    }
    const realRiskZero = page.locator('.risk-chip[data-risk-value="0"]').first();
    await expect(realRiskZero).toBeVisible();
    const zeroBorder = await realRiskZero.evaluate((element) => getComputedStyle(element).borderTopColor);
    const syntheticNull = syntheticRiskStyles.find((style) => style.value === 'null');
    expect(zeroBorder).toBe(expectedRgb('#52c41a'));
    expect(syntheticNull?.border).toBe(expectedRgb('#c0c4cc'));
    expect(syntheticNull?.border).not.toBe(zeroBorder);
    expect(syntheticNull?.color).toBe('rgb(255, 255, 255)');
    expect(contrastRatio(syntheticNull?.color ?? '', syntheticNull?.background ?? '')).toBeGreaterThanOrEqual(4.5);
    await expect(mapRenderStatus).toContainText('当前仅显示本地底图与茶园标记');
    await expect(mapRenderStatus).toContainText('天气格网：有效时段未核实');
    await expect(mapRenderStatus).toContainText('茶园指数：样本未解析');
    await expect(map).toHaveAttribute('data-map-ready', 'true');
    await expect(map).toHaveAttribute('data-map-region', 'nanping');
    await expect(map).toHaveAttribute('data-geometry-features', '142');
    await expect(map).toHaveAttribute('data-boundary-feature-count', '142');
    await expect(map).toHaveAttribute('data-marker-count', '8');
    await expect(map).toHaveAttribute('data-marker-layer-visible', 'true');
    await expect.poll(() => map.getAttribute('data-map-center')).not.toBe('');
    await expect.poll(() => map.getAttribute('data-map-zoom')).not.toBe('');
    await expect(map.locator('.garden-marker-icon')).toHaveCount(8);
    await expect(map.locator('.map-overlay-error')).toHaveCount(0);

    const hourlyRegion = page.getByRole('region', { name: '逐小时预报' });
    const hourlyBody = hourlyRegion.locator('.vxe-table--body-inner-wrapper').first();
    await hourlyBody.evaluate((element) => element.scrollTo({ left: element.scrollWidth, top: 18 }));
    const hourlyScroll = await hourlyBody.evaluate((element) => [element.scrollLeft, element.scrollTop]);
    expect(hourlyScroll[0]).toBeGreaterThan(0);

    const nanpingView = await map.evaluate((element) => [element.getAttribute('data-map-center'), element.getAttribute('data-map-zoom')]);
    await page.evaluate(() => {
      const app = document.querySelector<HTMLElement>('.app-frame');
      if (!app) throw new Error('app frame missing');
      const state = window as Window & { __visualReadyChanges?: string[]; __stopVisualReadyObserver?: () => string[] };
      state.__visualReadyChanges = [];
      const observer = new MutationObserver(() => state.__visualReadyChanges?.push(app.getAttribute('data-visual-ready') ?? ''));
      observer.observe(app, { attributes: true, attributeFilter: ['data-visual-ready'] });
      state.__stopVisualReadyObserver = () => { observer.disconnect(); return state.__visualReadyChanges ?? []; };
    });
    await page.getByLabel('地图区域').selectOption('wuyishan');
    await expect(app).toHaveAttribute('data-visual-ready', 'true');
    const readinessTransitions = await page.evaluate(() => {
      const state = window as Window & { __stopVisualReadyObserver?: () => string[] };
      return state.__stopVisualReadyObserver?.() ?? [];
    });
    expect(readinessTransitions).toContain('false');
    expect(readinessTransitions.at(-1)).toBe('true');
    await expect(map).toHaveAttribute('data-map-region', 'wuyishan');
    await expect(map).toHaveAttribute('data-boundary-feature-count', '10');
    await expect(map).toHaveAttribute('data-geometry-features', '142');
    await expect.poll(() => map.getAttribute('data-map-center')).not.toBe(nanpingView[0]);
    await expect.poll(() => hourlyBody.evaluate((element) => [element.scrollLeft, element.scrollTop])).toEqual(hourlyScroll);
    await expect(page.getByLabel('选择茶园')).toHaveValue('79');
    const wuyishanView = await map.evaluate((element) => [element.getAttribute('data-map-center'), element.getAttribute('data-map-zoom')]);
    const selectedMarker = map.getByRole('button', { name: '茶园 75 · 武夷学院实验茶园', exact: true });
    const allMarkers = map.getByRole('button', { name: /^茶园 \d+ ·/ });
    await expect(allMarkers).toHaveCount(8);
    await expect(selectedMarker).toHaveCount(1);
    await map.scrollIntoViewIfNeeded();
    await expect(selectedMarker).toBeVisible();
    await selectedMarker.focus();
    await expect(selectedMarker).toBeFocused();
    await expect(map).toHaveAttribute('data-map-center', wuyishanView[0] ?? '');
    await expect(map).toHaveAttribute('data-map-zoom', wuyishanView[1] ?? '');
    await selectedMarker.press('Enter');
    await expect(page.locator('.map-selected-garden')).toContainText('75 ·');
    await expect(page.getByRole('heading', { name: /75 ·/ })).toBeVisible();
    await expect(page.getByLabel('选择茶园')).toHaveValue('75');
    await expect(selectedMarker).toHaveAttribute('aria-pressed', 'true');
    await expect(map).toHaveAttribute('data-map-center', wuyishanView[0] ?? '');
    await expect(map).toHaveAttribute('data-map-zoom', wuyishanView[1] ?? '');

    await page.getByLabel('选择茶园').selectOption('62');
    await expect(page.getByRole('heading', { name: /62 ·/ })).toBeVisible();
    await expect(map).toHaveAttribute('data-map-center', wuyishanView[0] ?? '');
    await expect(map).toHaveAttribute('data-map-zoom', wuyishanView[1] ?? '');
    await selectedMarker.focus();
    await selectedMarker.press('Space');
    await expect(page.getByLabel('选择茶园')).toHaveValue('75');
    await expect(page.locator('.map-selected-garden')).toContainText('75 ·');
    await expect(map).toHaveAttribute('data-map-center', wuyishanView[0] ?? '');
    await expect(map).toHaveAttribute('data-map-zoom', wuyishanView[1] ?? '');
    await page.getByLabel('选择茶园').selectOption('62');

    const pointerMarker = map.getByRole('button', { name: '茶园 59 · 大安监测站', exact: true });
    await expect(pointerMarker).toHaveCount(1);
    await map.scrollIntoViewIfNeeded();
    await expect(pointerMarker).toBeVisible();
    await pointerMarker.click({ timeout: 5000 });
    await expect(page.getByLabel('选择茶园')).toHaveValue('59');
    await expect(map).toHaveAttribute('data-map-center', wuyishanView[0] ?? '');
    await expect(map).toHaveAttribute('data-map-zoom', wuyishanView[1] ?? '');
    await page.getByLabel('选择茶园').selectOption('62');

    const weatherProduct = page.getByLabel('天气格网产品');
    await expect(weatherProduct).toHaveValue('rain');
    await expect(page.getByLabel('茶园指数', { exact: true })).toHaveValue('making');
    const weatherStatus = page.locator('.map-product-status').first();
    await expect(weatherStatus).toContainText('有效窗口关系未核实');
    await expect(weatherStatus).toHaveAttribute('data-source-hash', '');
    await expect(weatherStatus).not.toHaveAttribute('data-catalog-source-hash', '');
    const weatherOriginTime = page.getByLabel('天气格网起报时间');
    await weatherOriginTime.fill('2026-10-20T08:00');
    await expect(weatherStatus).toContainText('该时次未采集（所选起报时间无样本）');
    await expect(mapRenderStatus).toContainText('天气格网：该时次未采集');
    await expect(weatherStatus).toHaveAttribute('data-source-hash', '');
    await weatherOriginTime.fill('2026-10-21T08:00');
    await expect(map).toHaveAttribute('data-grid-render-status', 'unparsed-not-rendered');
    await weatherProduct.selectOption('tmax24');
    await expect(weatherStatus).toContainText('24 小时请求窗口样本已配对；逐小时格网未核实，不着色');
    await expect(weatherStatus).not.toHaveAttribute('data-source-hash', '');
    const weatherValidTime = page.getByLabel('天气格网有效窗口起点');
    await weatherValidTime.fill('2026-10-20T08:00');
    await expect(weatherStatus).toContainText('该时次未采集');
    await expect(weatherStatus).toHaveAttribute('data-source-hash', '');
    await weatherProduct.selectOption('rh2ma24');
    await expect(weatherValidTime).toHaveValue('2026-10-21T08:00');
    await expect(weatherStatus).toContainText('截图核对了该 24 小时窗口；格网未解析，不着色');
    await expect(weatherStatus).not.toHaveAttribute('data-source-hash', '');
    await weatherProduct.selectOption('tmax24');
    await expect(weatherValidTime).toHaveValue('2026-10-20T08:00');
    const indexProduct = page.getByLabel('茶园指数', { exact: true });
    await indexProduct.selectOption('picking');
    const indexStatus = page.locator('.index-status');
    await expect(indexStatus).toContainText('24 小时指数请求窗口样本已配对；格网未解析，不绘制等级');
    await expect(indexStatus).not.toHaveAttribute('data-source-hash', '');
    const indexValidTime = page.getByLabel('茶园指数有效窗口起点');
    await indexValidTime.fill('2026-10-22T22:00');
    await expect(indexStatus).toContainText('该时次未采集');
    await expect(indexStatus).toHaveAttribute('data-source-hash', '');
    await indexProduct.selectOption('making');
    await expect(indexValidTime).toHaveValue('2026-10-22T20:00');
    await expect(indexStatus).toContainText('24 小时指数请求窗口样本已配对；格网未解析，不绘制等级');
    await expect(indexStatus).not.toHaveAttribute('data-source-hash', '');
    await indexProduct.selectOption('picking');
    await expect(indexValidTime).toHaveValue('2026-10-22T22:00');

    await page.getByRole('checkbox', { name: '智慧茶园' }).uncheck();
    await expect(map).toHaveAttribute('data-marker-count', '8');
    await expect(map).toHaveAttribute('data-marker-layer-visible', 'false');
    await expect(map.locator('.garden-marker-icon')).toHaveCount(0);
    await page.getByRole('checkbox', { name: '智慧茶园' }).check();
    await expect(map.locator('.garden-marker-icon')).toHaveCount(8);
    const localBoundaryPaths = map.locator('.leaflet-overlay-pane path.leaflet-interactive');
    await expect(page.getByRole('checkbox', { name: '本地底图（乡镇边界）' })).toBeVisible();
    await expect.poll(() => localBoundaryPaths.count()).toBeGreaterThan(0);
    await page.getByRole('checkbox', { name: '本地底图（乡镇边界）' }).uncheck();
    await expect(map).toHaveAttribute('data-boundaries-visible', 'false');
    await expect(map).toHaveAttribute('data-boundary-feature-count', '0');
    await expect(localBoundaryPaths).toHaveCount(0);
    await page.getByRole('checkbox', { name: '本地底图（乡镇边界）' }).check();
    await expect(map).toHaveAttribute('data-boundaries-visible', 'true');
    await expect(map).toHaveAttribute('data-boundary-feature-count', '10');
    await expect.poll(() => localBoundaryPaths.count()).toBeGreaterThan(0);

    for (const layer of ['雷达 · BLOCK', '影像 · BLOCK', '地形 · BLOCK']) {
      await expect(page.getByRole('button', { name: layer })).toBeDisabled();
    }
  } finally {
    await context.close();
  }
});

test('dashboard fits 1920x1080 at DPR 1 with the hourly table inside the page width', async ({ browser }) => {
  await testViewport(browser, 1920, 1080, 1, true);
});

test('dashboard fits 800x655 at DPR 2 with horizontal scrolling confined to the hourly table', async ({ browser }) => {
  await testViewport(browser, 800, 655, 2, true);
});

test('hourly time requests clear uncaptured rows, restore the real sample at the origin, and stay panel-local', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 800, height: 655 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  try {
    await visitLocal(page);
    const hourlyRegion = page.getByRole('region', { name: '逐小时预报' });
    const timeInput = hourlyRegion.getByLabel('逐小时起报时间');
    const applyButton = hourlyRegion.getByRole('button', { name: '应用时次' });
    const sampledTime = await timeInput.inputValue();
    expect(sampledTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

    const dailySourceTime = await page.locator('.forecast-day').first().getAttribute('data-source-time');
    const observationStation = await page.locator('.observation-grid').getAttribute('data-station');
    const scrollBody = hourlyRegion.locator('.vxe-table--body-inner-wrapper').first();
    await scrollBody.evaluate((element) => element.scrollTo({ left: element.scrollWidth, top: element.scrollHeight }));
    const scrolledPosition = await scrollBody.evaluate((element) => [element.scrollLeft, element.scrollTop]);
    expect(scrolledPosition[0]).toBeGreaterThan(0);
    expect(scrolledPosition[1]).toBeGreaterThan(0);

    await applyButton.click();
    await expect.poll(() => scrollBody.evaluate((element) => [element.scrollLeft, element.scrollTop])).toEqual(scrolledPosition);

    await timeInput.fill('2099-01-01T00:00');
    await applyButton.click();
    await expect(hourlyRegion.getByText('该时次未采集', { exact: true })).toBeVisible();
    await expect(hourlyRegion.locator('.hourly-table')).toHaveCount(0);
    await expect(hourlyRegion.locator('.vxe-body--row')).toHaveCount(0);
    await expect(page.locator('.forecast-day').first()).toHaveAttribute('data-source-time', dailySourceTime ?? '');
    await expect(page.locator('.observation-grid')).toHaveAttribute('data-station', observationStation ?? '');

    await timeInput.fill(sampledTime);
    await applyButton.click();
    await expect(hourlyRegion.locator('.vxe-table--body-inner-wrapper').first().locator('.vxe-body--row')).toHaveCount(24);
    const restoredBody = hourlyRegion.locator('.vxe-table--body-inner-wrapper').first();
    await expect.poll(() => restoredBody.evaluate((element) => [element.scrollLeft, element.scrollTop])).toEqual([0, 0]);
  } finally {
    await context.close();
  }
});
