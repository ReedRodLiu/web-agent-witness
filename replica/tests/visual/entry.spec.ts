import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

const riskSeverityPalette = (JSON.parse(readFileSync(new URL('../../fixtures/grid-samples/palettes.json', import.meta.url), 'utf8')) as {
  riskSeverity: { label: string; color: string }[];
}).riskSeverity;
const localOrigin = 'http://127.0.0.1:4174';
const runDirectory = process.env.TICKET76_RUN_DIR;

function writeEvidence(name: string, value: unknown) {
  if (!runDirectory) throw new Error('TICKET76_RUN_DIR must point to a fresh evidence run directory.');
  mkdirSync(runDirectory, { recursive: true });
  writeFileSync(path.join(runDirectory, name), JSON.stringify(value, null, 2) + '\n');
}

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

type NetworkAttempt = { protocol: 'http' | 'websocket'; origin: string; disposition: 'blocked' };

async function installExternalGuard(context: BrowserContext): Promise<NetworkAttempt[]> {
  const attempts: NetworkAttempt[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (!(url.hostname === '127.0.0.1' && url.port === '4174' && (url.protocol === 'http:' || url.protocol === 'ws:'))) {
      attempts.push({ protocol: 'http', origin: url.origin, disposition: 'blocked' });
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
  await context.routeWebSocket('**/*', (socket) => {
    const url = new URL(socket.url());
    if (!(url.hostname === '127.0.0.1' && url.port === '4174' && (url.protocol === 'http:' || url.protocol === 'ws:'))) {
      attempts.push({ protocol: 'websocket', origin: url.origin, disposition: 'blocked' });
      void socket.close({ code: 1008, reason: 'external origin blocked by acceptance guard' });
      return;
    }
    socket.connectToServer();
  });
  return attempts;
}

async function visitLocal(page: Page, path = '/#/monitoring') {
  const externalAttempts = await installExternalGuard(page.context());
  await page.goto(path);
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
  const calendarDisclosure = calendar.getByRole('button', { name: '查看完整14阶段茶事日历', exact: true });
  await expect(calendar.locator('.calendar-stage').first()).toBeHidden();
  await calendarDisclosure.click();
  await expect(calendar.locator('.calendar-stage').first()).toBeVisible();
  await calendarDisclosure.click();
  const introduction = page.getByRole('region', { name: /^79 · 武夷山国家气候观象台茶园$/ });
  const introductionDisclosure = introduction.getByRole('button', { name: '查看完整茶园简介', exact: true });
  await introductionDisclosure.click();
  await expect(introduction.locator('.garden-introduction')).toBeVisible();
  await introductionDisclosure.click();
  await expect(page.locator('.forecast-day')).toHaveCount(5);
  const hourlyRegion = page.getByRole('region', { name: '逐小时预报' });
  await expect(hourlyRegion.locator('.vxe-table--body-inner-wrapper').first().locator('.vxe-body--row')).toHaveCount(24);
  await expect(hourlyRegion.getByRole('columnheader', { name: '气温（℃）' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '灾害风险防范指南' })).toBeVisible();
  const guideRegion = page.getByRole('region', { name: '灾害风险防范指南' });
  const guideDisclosure = guideRegion.getByRole('button', { name: '查看全部 5 项防范指南', exact: true });
  await guideDisclosure.click();
  await expect(guideRegion.locator('.guide-item')).toHaveCount(5);
  await expect(guideRegion.locator('.guide-item').first()).toBeVisible();
  await guideDisclosure.click();
  await expect(page.locator('.index-product')).toHaveCount(2);
  await assertTemperatureChart(page);

  return externalAttempts;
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

async function physicalWheel(page: Page, scrollRegion: Locator, deltaX: number, deltaY: number) {
  const count = await scrollRegion.count();
  expect(count, 'physical scroll must target one accessible named region').toBe(1);
  await scrollRegion.scrollIntoViewIfNeeded();
  const bounds = await scrollRegion.boundingBox();
  if (!bounds) throw new Error('hourly VXE scroll viewport is not visible');
  await page.mouse.move(bounds.x + Math.min(30, bounds.width / 2), bounds.y + Math.min(30, bounds.height / 2));
  if (deltaX !== 0) await page.mouse.wheel(deltaX, 0);
  if (deltaY !== 0) await page.mouse.wheel(0, deltaY);
}

async function scrollPositions(scrollRegion: Locator) {
  return scrollRegion.evaluate((root) => [...root.querySelectorAll<HTMLElement>('.vxe-table--body-inner-wrapper')].map((element) => ({
    left: element.scrollLeft, top: element.scrollTop,
    maxLeft: element.scrollWidth - element.clientWidth, maxTop: element.scrollHeight - element.clientHeight,
  })));
}

async function testViewport(browser: Browser, width: number, height: number, dpr: number, expectTableScroll: boolean) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  try {
    await visitLocal(page);
    await assertViewport(page, width, expectTableScroll);
    const moduleLink = page.getByRole('navigation', { name: '当前模块' }).getByRole('link', { name: '监测预报' });
    await moduleLink.focus();
    await expect(moduleLink).toBeFocused();

    const hourlyRegion = page.getByRole('region', { name: '逐小时预报' });
    const scrollRegion = page.getByRole('region', { name: '逐小时预报表，可横向和纵向滚动' });
    await physicalWheel(page, scrollRegion, 1200, 1200);
    await expect.poll(async () => {
      const positions = await scrollPositions(scrollRegion);
      return [positions.some((position) => position.left > 0), positions.some((position) => position.top > 0)];
    }).toEqual([expectTableScroll, true]);
    const wheelPositions = await scrollPositions(scrollRegion);
    expect(wheelPositions.length).toBeGreaterThan(0);
    for (const position of wheelPositions) {
      expect(position.left).toBeGreaterThanOrEqual(0);
      expect(position.top).toBeGreaterThanOrEqual(0);
      expect(position.left).toBeLessThanOrEqual(position.maxLeft);
      expect(position.top).toBeLessThanOrEqual(position.maxTop);
    }

    await page.getByRole('combobox', { name: '选择茶园' }).selectOption('62');
    await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
    await expect(page.getByRole('heading', { name: /62 · 武夷星后山茶园/ })).toBeVisible();
    await expect(hourlyRegion.getByText('2026-10-23 00:00:00', { exact: true }).last()).toBeVisible();
    await expect(hourlyRegion.getByLabel('逐小时起报时间')).toHaveValue('2026-10-22T20:00');
    await expect(hourlyRegion.locator('.source-time')).toContainText('起报时间 2026-10-22 20:00:00');
    await expect(page.locator('.forecast-day').first()).toHaveAttribute('data-source-time', '2026-10-22 08:00:00');
    await expect(page.locator('.observation-grid')).toHaveAttribute('data-station', 'F9271');
    await expect.poll(async () => scrollPositions(scrollRegion)).toEqual(wheelPositions.map((position) => ({ ...position, left: 0, top: 0 })));
    await assertViewport(page, width, expectTableScroll);
  } finally {
    await context.close();
  }
}

test('hash entry uses only local assets and blocks external requests', async ({ page }) => {
  const externalAttempts = await visitLocal(page);
  expect(externalAttempts).toEqual([]);
  const origins = await page.evaluate(() => [...document.querySelectorAll('img,script,link')]
    .map((element) => (element as HTMLImageElement).src || (element as HTMLLinkElement).href)
    .filter((url) => url && new URL(url, location.href).origin !== location.origin));
  expect(origins).toEqual([]);
  expect(externalAttempts).toEqual([]);
  writeEvidence('network-guard-app.json', { context: 'normal application browser context', blockedUnexpectedRequests: externalAttempts, appOutboundCount: externalAttempts.length, externalAssetOrigins: origins });
});

test('external HTTP and WebSocket guards reject probes in an independent context', async ({ browser }) => {
  const context = await browser.newContext();
  try {
    const blocked = await installExternalGuard(context);
    const page = await context.newPage();
    await page.goto(localOrigin + '/#/monitoring');
    await page.evaluate(async () => {
      try { await fetch('https://external.invalid/ticket-76-guard'); } catch { /* expected guard rejection */ }
      await new Promise<void>((resolve) => {
        const socket = new WebSocket('wss://external.invalid/ticket-76-guard');
        socket.addEventListener('error', () => resolve(), { once: true });
        socket.addEventListener('close', () => resolve(), { once: true });
        window.setTimeout(resolve, 1500);
      });
    });
    const expected = [
      { protocol: 'http', origin: 'https://external.invalid', disposition: 'blocked' },
      { protocol: 'websocket', origin: 'wss://external.invalid', disposition: 'blocked' },
    ];
    expect(blocked).toEqual(expected);
    writeEvidence('network-guard-probe.json', { context: 'separate guard-probe browser context', attempts: blocked, appOutboundCount: 0 });
  } finally {
    await context.close();
  }
});

test('local Leaflet map keeps real geometry, registered markers, product memory, and map view behavior', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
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
    const scrollRegion = page.getByRole('region', { name: '逐小时预报表，可横向和纵向滚动' });
    await page.getByRole('combobox', { name: '选择茶园' }).selectOption('62');
    await expect(page.getByRole('heading', { name: '62 · 武夷星后山茶园' })).toBeVisible();
    await physicalWheel(page, scrollRegion, 1200, 1200);
    await expect.poll(async () => {
      const positions = await scrollPositions(scrollRegion);
      return positions.some((position) => position.left > 0);
    }).toBe(true);
    const hourlyScroll = await scrollPositions(scrollRegion);

    const nanpingView = await map.evaluate((element) => [element.getAttribute('data-map-center'), element.getAttribute('data-map-zoom')]);
    const mapTimesBeforeRegion = await map.evaluate((element) => ({
      weatherProduct: element.getAttribute('data-weather-product'),
      weatherOrigin: element.getAttribute('data-origin-time'),
      weatherValid: element.getAttribute('data-valid-time'),
      indexProduct: element.getAttribute('data-index-product'),
      indexOrigin: element.getAttribute('data-index-origin-time'),
      indexValid: element.getAttribute('data-index-valid-time'),
    }));
    const readinessTransitionsPromise = page.evaluate(() => {
      const app = document.querySelector<HTMLElement>('.app-frame');
      if (!app) throw new Error('app frame missing');
      return new Promise<string[]>((resolve) => {
        const transitions: string[] = [];
        const observer = new MutationObserver((records) => {
          transitions.push(...records.map((record) => record.oldValue ?? ''));
          const current = app.getAttribute('data-visual-ready') ?? '';
          transitions.push(current);
          if (transitions.includes('false') && current === 'true') {
            observer.disconnect();
            resolve(transitions);
          }
        });
        observer.observe(app, { attributes: true, attributeFilter: ['data-visual-ready'], attributeOldValue: true });
      });
    });
    await page.getByRole('combobox', { name: '地图区域' }).selectOption('wuyishan');
    await expect(app).toHaveAttribute('data-visual-ready', 'true');
    const readinessTransitions = await readinessTransitionsPromise;
    expect(readinessTransitions).toContain('false');
    expect(readinessTransitions.at(-1)).toBe('true');
    await expect(map).toHaveAttribute('data-map-region', 'wuyishan');
    await expect(map).toHaveAttribute('data-boundary-feature-count', '10');
    await expect(map).toHaveAttribute('data-geometry-features', '142');
    await expect.poll(() => map.getAttribute('data-map-center')).not.toBe(nanpingView[0]);
    await expect.poll(async () => scrollPositions(scrollRegion)).toEqual(hourlyScroll);
    await expect(page.getByLabel('选择茶园')).toHaveValue('62');
    const mapTimesAfterRegion = await map.evaluate((element) => ({
      weatherProduct: element.getAttribute('data-weather-product'),
      weatherOrigin: element.getAttribute('data-origin-time'),
      weatherValid: element.getAttribute('data-valid-time'),
      indexProduct: element.getAttribute('data-index-product'),
      indexOrigin: element.getAttribute('data-index-origin-time'),
      indexValid: element.getAttribute('data-index-valid-time'),
    }));
    expect(mapTimesAfterRegion).toEqual(mapTimesBeforeRegion);
    writeEvidence('region-transition.json', {
      selectedGardenBefore: 62,
      selectedGardenAfter: await page.getByLabel('选择茶园').inputValue(),
      regionBefore: 'nanping', regionAfter: 'wuyishan',
      mapViewBefore: nanpingView,
      mapViewAfter: await map.evaluate((element) => [element.getAttribute('data-map-center'), element.getAttribute('data-map-zoom')]),
      tableScrollBefore: hourlyScroll,
      tableScrollAfter: await scrollPositions(scrollRegion),
      mapTimesBeforeRegion, mapTimesAfterRegion,
      syntheticDataUsed: false,
    });
    const wuyishanView = await map.evaluate((element) => [element.getAttribute('data-map-center'), element.getAttribute('data-map-zoom')]);
    const selectedMarker = map.getByRole('button', { name: '茶园 75 · 武夷学院实验茶园', exact: true });
    const allMarkers = map.getByRole('button', { name: /^茶园 \d+ ·/ });
    await expect(allMarkers).toHaveCount(8);
    await expect(selectedMarker).toHaveCount(1);
    await page.getByRole('region', { name: /本地茶园地图$/ }).scrollIntoViewIfNeeded();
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
    await page.getByRole('region', { name: /本地茶园地图$/ }).scrollIntoViewIfNeeded();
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
  const context = await browser.newContext({ viewport: { width: 800, height: 655 }, deviceScaleFactor: 2, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  try {
    await visitLocal(page);
    const hourlyRegion = page.getByRole('region', { name: '逐小时预报' });
    const timeInput = hourlyRegion.getByLabel('逐小时起报时间');
    const applyButton = hourlyRegion.getByRole('button', { name: '应用时次' });
    const appFrame = page.locator('.app-frame');
    const map = page.locator('.local-leaflet-map');
    const weatherProduct = page.getByLabel('天气格网产品');
    const indexProduct = page.getByLabel('茶园指数', { exact: true });
    const weatherOriginTime = page.getByLabel('天气格网起报时间');
    const weatherValidTime = page.getByLabel('天气格网有效窗口起点');
    const indexOriginTime = page.getByLabel('茶园指数起报时间');
    const indexValidTime = page.getByLabel('茶园指数有效窗口起点');
    const waitForSettledVisualMap = async () => {
      await expect(appFrame).toHaveAttribute('data-settled', 'true');
      await expect(appFrame).toHaveAttribute('data-visual-ready', 'true');
      await expect(map).toHaveAttribute('data-map-ready', 'true');
      await expect(map).toHaveAttribute('data-map-motion', 'false');
      return {
        settled: await appFrame.getAttribute('data-settled'),
        visualReady: await appFrame.getAttribute('data-visual-ready'),
        leafletReady: await map.getAttribute('data-map-ready'),
        leafletMotion: await map.getAttribute('data-map-motion'),
      };
    };
    const readMapAndGlobalProductTimeState = async () => {
      const leaflet = await map.evaluate((element) => ({
        center: element.getAttribute('data-map-center'),
        zoom: element.getAttribute('data-map-zoom'),
        region: element.getAttribute('data-map-region'),
        motion: element.getAttribute('data-map-motion'),
        weatherProduct: element.getAttribute('data-weather-product'),
        weatherOriginTime: element.getAttribute('data-origin-time'),
        weatherValidTime: element.getAttribute('data-valid-time'),
        indexProduct: element.getAttribute('data-index-product'),
        indexOriginTime: element.getAttribute('data-index-origin-time'),
        indexValidTime: element.getAttribute('data-index-valid-time'),
      }));
      const controls = {
        weatherProduct: await weatherProduct.inputValue(),
        weatherOriginTime: await weatherOriginTime.inputValue(),
        weatherValidTime: await weatherValidTime.inputValue(),
        indexProduct: await indexProduct.inputValue(),
        indexOriginTime: await indexOriginTime.inputValue(),
        indexValidTime: await indexValidTime.inputValue(),
      };
      expect(leaflet.center).toBeTruthy();
      expect(leaflet.zoom).toBeTruthy();
      expect(leaflet.weatherProduct).toBe(controls.weatherProduct);
      expect(leaflet.weatherOriginTime).toBe(controls.weatherOriginTime);
      expect(leaflet.weatherValidTime).toBe(controls.weatherValidTime);
      expect(leaflet.indexProduct).toBe(controls.indexProduct);
      expect(leaflet.indexOriginTime).toBe(controls.indexOriginTime);
      expect(leaflet.indexValidTime).toBe(controls.indexValidTime);
      return { leaflet, controls };
    };
    const sampledTime = await timeInput.inputValue();
    expect(sampledTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

    const dailySourceTime = await page.locator('.forecast-day').first().getAttribute('data-source-time');
    const observationStation = await page.locator('.observation-grid').getAttribute('data-station');
    const scrollRegion = page.getByRole('region', { name: '逐小时预报表，可横向和纵向滚动' });
    await physicalWheel(page, scrollRegion, 1200, 1200);
    await expect.poll(async () => {
      const positions = await scrollPositions(scrollRegion);
      return positions.some((position) => position.left > 0 && position.top > 0);
    }).toBe(true);
    const scrolledPosition = await scrollPositions(scrollRegion);
    expect(scrolledPosition.some((position) => position.left > 0)).toBe(true);
    expect(scrolledPosition.some((position) => position.top > 0)).toBe(true);

    const readinessBeforeQuery = await waitForSettledVisualMap();
    await applyButton.click();
    await expect.poll(async () => scrollPositions(scrollRegion)).toEqual(scrolledPosition);

    const mapAndGlobalStateBeforeQuery = await readMapAndGlobalProductTimeState();
    await timeInput.fill('2099-01-01T00:00');
    await applyButton.click();
    await expect(hourlyRegion.getByText('该时次未采集', { exact: true })).toBeVisible();
    await expect(hourlyRegion.locator('.hourly-table')).toHaveCount(0);
    await expect(hourlyRegion.locator('.vxe-body--row')).toHaveCount(0);
    await expect(page.locator('.forecast-day').first()).toHaveAttribute('data-source-time', dailySourceTime ?? '');
    await expect(page.locator('.observation-grid')).toHaveAttribute('data-station', observationStation ?? '');
    const readinessAfterUncollectedQuery = await waitForSettledVisualMap();
    const mapAndGlobalStateAfterUncollectedQuery = await readMapAndGlobalProductTimeState();
    expect(mapAndGlobalStateAfterUncollectedQuery).toEqual(mapAndGlobalStateBeforeQuery);

    await timeInput.fill(sampledTime);
    await applyButton.click();
    await expect(hourlyRegion.locator('.vxe-table--body-inner-wrapper').first().locator('.vxe-body--row')).toHaveCount(24);
    await expect.poll(async () => scrollPositions(scrollRegion)).toEqual(scrolledPosition.map((position) => ({ ...position, left: 0, top: 0 })));
    const readinessAfterRestore = await waitForSettledVisualMap();
    const mapAndGlobalStateAfterRestore = await readMapAndGlobalProductTimeState();
    expect(mapAndGlobalStateAfterRestore).toEqual(mapAndGlobalStateBeforeQuery);
    writeEvidence('hourly-uncollected-query.json', {
      fixtureTime: sampledTime, uncollectedQuery: '2099-01-01T00:00', classification: 'test-input/uncollected-query, not synthetic business data',
      scrollAfterPhysicalWheel: scrolledPosition, sameTimeApplyPreservedScroll: true, uncollectedRows: 0, restoredRows: 24,
      restoreResetScroll: await scrollPositions(scrollRegion), dailySourceTimePreserved: dailySourceTime, observationStationPreserved: observationStation,
      mapAndGlobalState: {
        beforeQuery: mapAndGlobalStateBeforeQuery,
        afterUncollectedQuery: mapAndGlobalStateAfterUncollectedQuery,
        afterRestore: mapAndGlobalStateAfterRestore,
        preservedOnUncollectedQuery: true,
        preservedAfterRestore: true,
      },
      readiness: {
        beforeQuery: readinessBeforeQuery,
        afterUncollectedQuery: readinessAfterUncollectedQuery,
        afterRestore: readinessAfterRestore,
      },
      secondNormalSameGardenTime: 'NOT_RUN_no_second_approved_normal_sample',
    });
  } finally {
    await context.close();
  }
});
