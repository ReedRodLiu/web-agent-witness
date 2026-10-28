import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import type { Garden } from '../../src/types';

const BASE_URL = 'http://127.0.0.1:4174';
const FROZEN_CLOCK_ISO = '2026-10-28T02:00:00.000Z';
const RUN_DIRECTORY = process.env.TICKET79_RUN_DIR ?? process.env.TICKET76_RUN_DIR;
const SCREENSHOTS_DIRECTORY = RUN_DIRECTORY ? path.join(RUN_DIRECTORY, 'workbench-screenshots') : undefined;
const CASE_DIRECTORY = RUN_DIRECTORY ? path.join(RUN_DIRECTORY, 'workbench-cases') : undefined;
const GARDEN_ORDER = [79, 77, 76, 75, 74, 73, 62, 59] as const;
const DEMO_PROVENANCE = '离线演示 · 固定数据 · 非实时预报';
const DEMO_RUN_TIMES = ['2026-10-28T08:00', '2026-10-28T20:00'] as const;
const DEMO_MAP_PRODUCTS = [
  { id: 'rain', label: '降水回波', unit: 'mm/h', category: 'weather' },
  { id: 'tmax24', label: '最高气温', unit: '℃', category: 'weather' },
  { id: 'tmin24', label: '最低气温', unit: '℃', category: 'weather' },
  { id: '10uv24', label: '风速', unit: 'm/s', category: 'weather' },
  { id: 'rh2ma24', label: '相对湿度', unit: '%', category: 'weather' },
  { id: 'picking', label: '采摘适宜度', unit: '分', category: 'index' },
  { id: 'making', label: '制茶适宜度', unit: '分', category: 'index' },
] as const;
const gardenRegistry = JSON.parse(readFileSync(fileURLToPath(new URL('../../fixtures/registry.json', import.meta.url)), 'utf8')) as {
  body: { data: { Rows: { id: number; stationname: string; stationcode: string; Lon: string; Lat: string }[] } };
};
const fixtureHash = createHash('sha256')
  .update(readFileSync(fileURLToPath(new URL('../../fixtures/manifest.json', import.meta.url))))
  .digest('hex');
const modelHash = createHash('sha256')
  .update(readFileSync(fileURLToPath(new URL('../../src/demo-model.ts', import.meta.url))))
  .digest('hex');

type NetworkAttempt = { protocol: 'http' | 'websocket'; origin: string; disposition: 'blocked' };
type CaseEvidence = Record<string, unknown>;

let networkAttempts: NetworkAttempt[] = [];
let pageErrors: string[] = [];
let localMapResponses: { status: number; url: string }[] = [];
let caseEvidence: CaseEvidence = {};

function writeJson(filePath: string, value: unknown) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(value, null, 2) + '\n');
}

function currentCaseId(testInfo: TestInfo): string {
  return testInfo.title.match(/AUT-[A-Z0-9-]+/)?.[0] ?? 'AUT-UNKNOWN';
}

function gardenById(id: number): Garden {
  const row = gardenRegistry.body.data.Rows.find((item) => item.id === id);
  if (!row) throw new Error(`Approved registry does not contain garden ${id}.`);
  return {
    id: row.id as Garden['id'],
    name: row.stationname,
    stationCode: row.stationcode,
    longitude: Number(row.Lon),
    latitude: Number(row.Lat),
  };
}

async function installExternalGuard(context: BrowserContext): Promise<NetworkAttempt[]> {
  const attempts: NetworkAttempt[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (!(url.hostname === '127.0.0.1' && url.port === '4174' && url.protocol === 'http:')) {
      attempts.push({ protocol: 'http', origin: url.origin, disposition: 'blocked' });
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
  await context.routeWebSocket('**/*', (socket) => {
    const url = new URL(socket.url());
    if (!(url.hostname === '127.0.0.1' && url.port === '4174' && url.protocol === 'ws:')) {
      attempts.push({ protocol: 'websocket', origin: url.origin, disposition: 'blocked' });
      void socket.close({ code: 1008, reason: 'external origin blocked by acceptance guard' });
      return;
    }
    socket.connectToServer();
  });
  return attempts;
}

function mapRegion(page: Page) {
  return page.getByRole('region', { name: '南平茶园本地边界地图与离线演示气象场' });
}

async function waitWorkbenchReady(page: Page, includeChart = true) {
  await expect(page.locator('.workbench-shell')).toHaveAttribute('data-settled', 'true');
  await expect(page.locator('.workbench-shell')).toHaveAttribute('data-visual-ready', 'true');
  await expect(mapRegion(page)).toHaveAttribute('data-map-state', 'ready');
  await expect(mapRegion(page)).toHaveAttribute('data-visual-ready', 'true');
  await expect(mapRegion(page)).toHaveAttribute('data-map-zoom', /\d/);
  await expect(mapRegion(page).locator('canvas.demo-field-canvas')).toHaveCount(1);
  if (includeChart) await expect(page.locator('.five-day-temperature-chart')).toHaveAttribute('data-chart-render-state', 'ready');
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
}

async function newWorkbenchPage(browser: Browser, viewport: { width: number; height: number }, dpr: number) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  const attempts = await installExternalGuard(context);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await waitWorkbenchReady(page);
  return { context, page, attempts, errors };
}

async function setGarden(page: Page, id: number) {
  await page.getByRole('radio', { name: new RegExp(`^${id}\\b`) }).check();
  await waitWorkbenchReady(page);
}

async function selectMapProduct(page: Page, label: string) {
  await page.getByRole('group', { name: '地图天气与指数产品' }).getByRole('button', { name: label, exact: true }).click();
  await waitWorkbenchReady(page);
}

function demoValidTime(run: string, hour: number): string {
  const date = new Date(Date.parse(`${run}:00Z`) + hour * 60 * 60 * 1000);
  return `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 19)}`;
}

async function currentMapValue(page: Page) {
  const map = mapRegion(page);
  const product = await map.getAttribute('data-field-product');
  const run = await map.getAttribute('data-field-origin');
  const hour = Number(await map.getAttribute('data-field-hour'));
  const selectedId = Number(await page.locator('input[name="selected-garden"]:checked').inputValue());
  if (!product || !run || !Number.isInteger(hour)) throw new Error('The actual map selection is not ready.');
  const definition = DEMO_MAP_PRODUCTS.find((item) => item.id === product);
  expect(definition, 'selected map product has an explicit label and unit').toBeDefined();
  expect(DEMO_RUN_TIMES).toContain(run);
  const expectedTime = demoValidTime(run, hour);
  const visible = (await page.locator('.selected-map-sample').innerText()).match(/当前茶园\s+([\d.-]+)\s+(\S+)\s+·\s+(.+)$/);
  expect(visible, 'current map value is visible alongside units and validity time').not.toBeNull();
  expect(Number.isFinite(Number(visible?.[1]))).toBe(true);
  expect(visible?.[2]).toBe(definition?.unit);
  expect(visible?.[3]).toBe(expectedTime);
  return { value: Number(visible?.[1]), unit: visible?.[2], validTime: visible?.[3], product, run, hour, selectedId, displayed: visible?.[0] };
}

async function mapPaint(page: Page) {
  const map = mapRegion(page);
  const attrs = await map.evaluate((element) => ({
    product: element.getAttribute('data-field-product'),
    origin: element.getAttribute('data-field-origin'),
    hour: element.getAttribute('data-field-hour'),
  }));
  const canvas = map.locator('canvas.demo-field-canvas');
  const canvasState = await canvas.evaluate((element) => {
    const canvasElement = element as HTMLCanvasElement;
    const context = canvasElement.getContext('2d');
    if (!context) return { width: canvasElement.width, height: canvasElement.height, sampleCount: 0, paintedPixels: 0, pixelHash: '00000000', png: '' };
    const pixels = context.getImageData(0, 0, canvasElement.width, canvasElement.height).data;
    let sampleCount = 0;
    let paintedPixels = 0;
    let hash = 2166136261;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      if ((pixels[offset + 3] ?? 0) > 0) paintedPixels += 1;
      if (offset % 64 !== 0) continue;
      sampleCount += 1;
      for (let channel = 0; channel < 4; channel += 1) hash = Math.imul(hash ^ (pixels[offset + channel] ?? 0), 16777619);
    }
    return { width: canvasElement.width, height: canvasElement.height, sampleCount, paintedPixels, pixelHash: (hash >>> 0).toString(16).padStart(8, '0'), png: canvasElement.toDataURL('image/png') };
  });
  expect(canvasState.width).toBeGreaterThan(0);
  expect(canvasState.height).toBeGreaterThan(0);
  expect(canvasState.paintedPixels).toBeGreaterThan(0);
  return {
    ...attrs,
    ...canvasState,
    pngHash: createHash('sha256').update(Buffer.from(canvasState.png.split(',')[1] ?? '', 'base64')).digest('hex'),
  };
}

async function boundaryPaint(page: Page) {
  return mapRegion(page).locator('canvas.leaflet-zoom-animated').evaluateAll((elements) => elements.map((element) => {
    const canvas = element as HTMLCanvasElement;
    const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
    let paintedPixels = 0;
    let hash = 2166136261;
    if (pixels) {
      for (let offset = 0; offset < pixels.length; offset += 4) {
        if ((pixels[offset + 3] ?? 0) > 0) paintedPixels += 1;
        for (let channel = 0; channel < 4; channel += 1) hash = Math.imul(hash ^ (pixels[offset + channel] ?? 0), 16777619);
      }
    }
    return { width: canvas.width, height: canvas.height, paintedPixels, pixelHash: (hash >>> 0).toString(16).padStart(8, '0') };
  }));
}

async function setMapRegion(page: Page, name: '武夷山市' | '南平全市') {
  const target = page.getByRole('radio', { name });
  if (await target.isChecked()) return;
  const sourceName = name === '南平全市' ? '武夷山市' : '南平全市';
  await page.getByRole('radio', { name: sourceName }).press(name === '南平全市' ? 'ArrowRight' : 'ArrowLeft');
  await expect(target).toBeChecked();
}

async function setBasemap(page: Page, name: '地形示意' | '浅色' | '深色') {
  const target = page.getByRole('radio', { name });
  if (await target.isChecked()) return;
  await page.locator('input[name="basemap-style"]:checked').press('ArrowRight');
  await expect(target).toBeChecked();
}

async function visibleLayout(page: Page) {
  return page.evaluate(() => {
    const visible = [...document.querySelectorAll<HTMLElement>('body *')].filter((element) => {
      const style = getComputedStyle(element);
      return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
    });
    const fontSizes = visible.map((element) => Number.parseFloat(getComputedStyle(element).fontSize)).filter(Number.isFinite);
    const headingSizes = [...document.querySelectorAll<HTMLElement>('h1,h2,h3,h4')].filter((element) => element.getClientRects().length > 0).map((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      smallestFont: Math.min(...fontSizes),
      smallestHeading: Math.min(...headingSizes),
      fontFamily: getComputedStyle(document.body).fontFamily,
      appRootFontFamily: getComputedStyle(document.querySelector('.workbench-shell') as HTMLElement).fontFamily,
      fontStatus: document.fonts.status,
      loadedFonts: [...document.fonts].map((font) => `${font.family}:${font.status}`),
    };
  });
}

async function visibleAdvice(page: Page) {
  const scores = (await page.locator('.score-ring strong').allInnerTexts()).map(Number);
  expect(scores).toHaveLength(2);
  expect(scores.every((score) => Number.isInteger(score) && score >= 0 && score <= 100)).toBe(true);
  const risk = (await page.locator('.risk-summary').innerText()).trim();
  expect(risk.length).toBeGreaterThan(10);
  return { pickingScore: scores[0], makingScore: scores[1], risk };
}

async function freezeScreenshotClock(page: Page) {
  await page.clock.setFixedTime(new Date(FROZEN_CLOCK_ISO));
  await expect(page.locator('.shell-clock time')).toContainText('10:00:00');
  const dateNowBefore = await page.evaluate(() => Date.now());
  const animationTimeBefore = await page.evaluate(() => performance.now());
  await page.waitForTimeout(1100);
  const dateNowAfter = await page.evaluate(() => Date.now());
  const animationTimeAfter = await page.evaluate(() => performance.now());
  expect(dateNowBefore).toBe(Date.parse(FROZEN_CLOCK_ISO));
  expect(dateNowAfter).toBe(dateNowBefore);
  expect(animationTimeAfter).toBeGreaterThan(animationTimeBefore);
  return { fixedAtUTC: FROZEN_CLOCK_ISO, dateNowBefore, dateNowAfter, animationTimeBefore, animationTimeAfter, nativeTimersAndAnimationFramesRemainActive: true };
}

async function saveScreenshot(page: Page, filename: string, options: { fullPage?: boolean } = {}) {
  if (!SCREENSHOTS_DIRECTORY) throw new Error('TICKET79_RUN_DIR is required for screenshot evidence.');
  await page.evaluate(() => {
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, 0);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator('.workbench-shell')).toHaveAttribute('data-visual-ready', 'true');
  await expect(mapRegion(page)).toHaveAttribute('data-visual-ready', 'true');
  await expect(mapRegion(page)).toHaveAttribute('data-map-state', 'ready');
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  mkdirSync(SCREENSHOTS_DIRECTORY, { recursive: true });
  const target = path.join(SCREENSHOTS_DIRECTORY, filename);
  const image = await page.screenshot({ path: target, mask: [], fullPage: options.fullPage ?? false });
  return { path: target, sha256: createHash('sha256').update(image).digest('hex'), bytes: image.length, fullPage: options.fullPage ?? false, mask: [] };
}

async function screenshotMetadata(page: Page, browser: Browser, screenshot: { path: string; sha256: string; bytes: number }, viewport: { width: number; height: number }, dpr: number) {
  const map = mapRegion(page);
  const mapState = await mapPaint(page);
  const mapView = {
    center: await map.getAttribute('data-map-center'),
    zoom: Number(await map.getAttribute('data-map-zoom')),
    boundaries: await page.getByRole('checkbox', { name: '行政边界' }).isChecked(),
    markers: await page.getByRole('checkbox', { name: '茶园标记' }).isChecked(),
  };
  const selectedGarden = Number(await page.locator('input[name="selected-garden"]:checked').inputValue());
  const legend = await page.locator('.map-legend-stops > span').evaluateAll((elements) => elements.map((element) => ({
    label: element.textContent?.trim() ?? '',
    color: getComputedStyle(element.querySelector('i') as HTMLElement).backgroundColor,
  })));
  const shellClock = (await page.locator('.shell-clock time').innerText()).trim();
  return {
    viewport: { ...viewport, dpr, imagePixels: [viewport.width * dpr, viewport.height * dpr] },
    browser: { name: 'Chromium', version: browser.version(), userAgent: await page.evaluate(() => navigator.userAgent) },
    os: { platform: process.platform, release: os.release(), note: 'The Playwright DesktopChrome preset supplies a Windows user-agent string; the test runner itself is macOS, so this is not native Windows verification.' },
    fonts: await page.evaluate(() => ({ appRootFamily: getComputedStyle(document.querySelector('.workbench-shell') as HTMLElement).fontFamily, bodyFamily: getComputedStyle(document.body).fontFamily, status: document.fonts.status, faces: [...document.fonts].map((font) => `${font.family}:${font.status}`) })),
    locale: 'zh-CN',
    timezone: 'Asia/Shanghai',
    shellClock: { fixedAtUTC: FROZEN_CLOCK_ISO, visibleLocal: shellClock, dateNow: await page.evaluate(() => Date.now()) },
    fixtureHash,
    demoModelHash: modelHash,
    selection: {
      gardenId: selectedGarden,
      product: mapState.product,
      run: mapState.origin,
      hour: Number(mapState.hour),
      validTime: (await page.locator('.timeline-head time').innerText()).trim(),
      value: (await page.locator('.selected-map-sample').innerText()).trim(),
    },
    legend,
    layers: { boundaries: mapView.boundaries, markers: mapView.markers },
    map: { center: mapView.center, zoom: mapView.zoom, actualPaintSamples: mapState.sampleCount, paintedSamples: mapState.paintedPixels, paintHash: mapState.pixelHash, canvas: { width: mapState.width, height: mapState.height, sampledPaintedPixels: mapState.paintedPixels, pngHash: mapState.pngHash } },
    screenshot: { ...screenshot, mask: [] },
  };
}

async function recordTestOutcome(testInfo: TestInfo, data: CaseEvidence, status: string, error: string | undefined) {
  if (!CASE_DIRECTORY) throw new Error('TICKET79_RUN_DIR is required for persistent case evidence.');
  const record = {
    id: currentCaseId(testInfo),
    title: testInfo.title,
    status,
    source: 'replica/tests/visual/workbench.spec.ts',
    line: testInfo.line,
    browserStatus: testInfo.status,
    error: error ?? null,
    evidence: data,
  };
  writeJson(path.join(CASE_DIRECTORY, `${record.id}.json`), record);
}

test.describe('Autonomous offline workbench acceptance #79', () => {
  test.beforeEach(async ({ page }) => {
    networkAttempts = [];
    pageErrors = [];
    localMapResponses = [];
    caseEvidence = {};
    networkAttempts = await installExternalGuard(page.context());
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('response', (response) => {
      if (new URL(response.url()).pathname.endsWith('/map/nanping.town.geojson')) localMapResponses.push({ status: response.status(), url: response.url() });
    });
    await page.goto('/');
    await waitWorkbenchReady(page);
  });

  test.afterEach(async ({}, testInfo) => {
    const issues = [...pageErrors.map((message) => `pageerror: ${message}`)];
    if (networkAttempts.length) issues.push(`external requests blocked during normal app run: ${JSON.stringify(networkAttempts)}`);
    const status = testInfo.status === 'passed' && issues.length === 0 ? 'PASS' : 'FAIL';
    const combinedError = [testInfo.error?.message, ...issues].filter(Boolean).join('\n') || undefined;
    await recordTestOutcome(testInfo, caseEvidence, status, combinedError);
    if (issues.length) throw new Error(issues.join('\n'));
  });

  test('AUT-ENTRY default route opens the complete workbench and both views survive direct navigation and refresh', async ({ page }) => {
    await expect(page).toHaveURL(/#\/workbench$/);
    await expect(page.getByRole('heading', { name: '茶园气象工作台', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '南平茶园天气场', exact: true })).toBeVisible();
    await page.reload();
    await waitWorkbenchReady(page);
    await page.getByRole('navigation', { name: '页面导航' }).getByRole('link', { name: '采集档案' }).click();
    await expect(page).toHaveURL(/#\/monitoring$/);
    await expect(page.getByRole('heading', { name: '监测预报', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: '监测预报', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: '返回茶园气象工作台' })).toBeVisible();
    caseEvidence = { defaultHashRoute: 'workbench', refresh: 'workbench and monitoring both rendered', archiveReturnLink: true };
  });

  test('AUT-PROVENANCE fixed demonstration source and business date stay separate while the live shell clock advances', async ({ page }) => {
    await expect(page.getByRole('status')).toContainText(DEMO_PROVENANCE);
    await expect(page.getByText('2026 年 10 月 28 日', { exact: true })).toBeVisible();
    await expect(page.getByText('所有数据固定，不自动刷新')).toBeVisible();
    const shellClock = page.locator('.shell-clock time');
    const shellBefore = (await shellClock.innerText()).trim();
    const dateNowBefore = await page.evaluate(() => Date.now());
    const mapValueBefore = (await page.locator('.selected-map-sample').innerText()).trim();
    const observationBefore = (await page.locator('.observation-summary').innerText()).trim();
    await expect.poll(async () => (await shellClock.innerText()).trim(), { timeout: 3000 }).not.toBe(shellBefore);
    const shellAfter = (await shellClock.innerText()).trim();
    const dateNowAfter = await page.evaluate(() => Date.now());
    const mapValueAfter = (await page.locator('.selected-map-sample').innerText()).trim();
    const observationAfter = (await page.locator('.observation-summary').innerText()).trim();
    expect(dateNowAfter).toBeGreaterThan(dateNowBefore);
    expect(mapValueBefore).toContain('2026-10-28');
    expect(mapValueAfter).toBe(mapValueBefore);
    expect(observationAfter).toBe(observationBefore);
    caseEvidence = { banner: DEMO_PROVENANCE, businessDate: '2026-10-28', shellClockBefore: shellBefore, shellClockAfter: shellAfter, dateNowBefore, dateNowAfter, mapValueUnchanged: mapValueAfter, observationUnchanged: true };
  });

  test('AUT-EIGHT-GARDENS all eight registered identities map to unique reachable markers at their real coordinates', async ({ page }) => {
    const gardenRadios = page.locator('input[name="selected-garden"]');
    const markers = mapRegion(page).locator('[data-garden-id]');
    await expect(gardenRadios).toHaveCount(8);
    await expect(markers).toHaveCount(8);
    const actual = await markers.evaluateAll((elements) => elements.map((element) => ({
      id: Number((element as HTMLElement).dataset.gardenId),
      latitude: Number((element as HTMLElement).dataset.gardenLatitude),
      longitude: Number((element as HTMLElement).dataset.gardenLongitude),
      role: element.getAttribute('role'),
      label: element.getAttribute('aria-label'),
      tabindex: element.getAttribute('tabindex'),
    })).sort((left, right) => left.id - right.id));
    const expected = GARDEN_ORDER.map((id) => gardenById(id)).sort((left, right) => left.id - right.id).map((garden) => ({
      id: garden.id,
      latitude: garden.latitude,
      longitude: garden.longitude,
    }));
    expect(actual.map(({ id, latitude, longitude }) => ({ id, latitude, longitude }))).toEqual(expected);
    expect(actual.every((marker) => marker.role === 'button' && marker.label?.length && marker.tabindex === '0')).toBe(true);
    caseEvidence = { gardenOrder: GARDEN_ORDER, actualMarkers: actual };
  });

  test('AUT-F9271 gardens 75 and 62 share the F9271 demo observation while coordinate forecasts remain distinct', async ({ page }) => {
    await setGarden(page, 75);
    const obs75 = await page.locator('.observation-summary').innerText();
    const daily75 = await page.locator('.forecast-day-card').first().innerText();
    const coordinates75 = await page.locator('.garden-coordinates').innerText();
    await setGarden(page, 62);
    const obs62 = await page.locator('.observation-summary').innerText();
    const daily62 = await page.locator('.forecast-day-card').first().innerText();
    const coordinates62 = await page.locator('.garden-coordinates').innerText();
    expect(await page.locator('.station-pill').innerText()).toBe('F9271');
    expect(obs75).toBe(obs62);
    expect(daily75).not.toBe(daily62);
    expect(coordinates75).not.toBe(coordinates62);
    expect(coordinates75).toContain(`${gardenById(75).longitude}, ${gardenById(75).latitude}`);
    expect(coordinates62).toContain(`${gardenById(62).longitude}, ${gardenById(62).latitude}`);
    caseEvidence = { station: 'F9271', sharedObservation: obs75, garden75: { coordinates: coordinates75, firstDailyCard: daily75 }, garden62: { coordinates: coordinates62, firstDailyCard: daily62 } };
  });

  test('AUT-MODE-ROUNDTRIP archive fixture values and nulls stay source-backed and do not leak back into demo mode', async ({ page }) => {
    await setGarden(page, 75);
    const fixture = JSON.parse(readFileSync(fileURLToPath(new URL('../../fixtures/forecasts/75-daily.json', import.meta.url)), 'utf8')) as {
      body: { data: { attrs: { predictionTime: string }; datas: Record<string, unknown>[] } };
    };
    const expectedSourceTime = fixture.body.data.attrs.predictionTime;
    await page.getByRole('navigation', { name: '页面导航' }).getByRole('link', { name: '采集档案' }).click();
    await expect(page.getByRole('heading', { name: '监测预报', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: '五天预报与天气风险' }).locator('.source-time')).toContainText(expectedSourceTime);
    const sourceNullCount = await page.locator('.observation-grid [data-source-null="true"]').count();
    expect(sourceNullCount).toBeGreaterThan(0);
    const sourceDailyTime = await page.getByRole('region', { name: '五天预报与天气风险' }).locator('.source-time').innerText();
    await page.getByRole('link', { name: '返回茶园气象工作台' }).click();
    await waitWorkbenchReady(page);
    await expect(page.locator('.provenance-banner')).toContainText(DEMO_PROVENANCE);
    await expect(page.locator('.selected-map-sample')).toContainText('2026-10-28');
    await expect(page.locator('.station-pill')).toHaveText('F9271');
    const demoObservation = await page.locator('.observation-summary').innerText();
    expect(demoObservation).toContain('08:00');
    expect(demoObservation).not.toContain(expectedSourceTime);
    caseEvidence = { gardenId: 75, fixture: 'fixtures/forecasts/75-daily.json', actualSourceTime: expectedSourceTime, archiveSourceTime: sourceDailyTime, preservedNullFieldCount: sourceNullCount, returnedToDemoObservation: demoObservation };
  });

  test('AUT-RACE fast source garden switches and mode changes invalidate late successes and failures per panel', async ({ page }) => {
    const outcomes: Record<string, unknown>[] = [];
    for (const scenario of ['late-success', 'late-failure'] as const) {
      await page.goto(`/tests/visual/harness.html?scenario=${scenario}#/monitoring`);
      await expect(page.locator('.app-frame')).toHaveAttribute('data-settled', 'true');
      await page.getByRole('combobox', { name: '选择茶园' }).selectOption('77');
      const status = page.locator('[data-test-harness-state="true"]');
      await expect(status).toHaveAttribute('data-pending-count', '3');
      const pendingTimeline = await status.getAttribute('data-timeline');
      await page.getByRole('link', { name: '返回茶园气象工作台' }).click();
      await waitWorkbenchReady(page);
      await expect(page.locator('input[name="selected-garden"]:checked')).toHaveValue('77');
      const beforeRelease = {
        selectedGarden: await page.locator('input[name="selected-garden"]:checked').inputValue(),
        demoTime: await mapRegion(page).getAttribute('data-field-origin'),
        sample: (await page.locator('.selected-map-sample').innerText()).trim(),
        hourlyRows: await page.locator('.workbench-hourly-table .vxe-body--row').count(),
      };
      await page.getByRole('button', { name: scenario === 'late-success' ? '释放77迟到成功' : '释放77迟到失败' }).click();
      await expect(status).toHaveAttribute('data-pending-count', '0');
      await expect(status).toHaveAttribute('data-completed-count', '3');
      await waitWorkbenchReady(page);
      const afterRelease = {
        selectedGarden: await page.locator('input[name="selected-garden"]:checked').inputValue(),
        demoTime: await mapRegion(page).getAttribute('data-field-origin'),
        sample: (await page.locator('.selected-map-sample').innerText()).trim(),
        hourlyRows: await page.locator('.workbench-hourly-table .vxe-body--row').count(),
      };
      expect(afterRelease).toEqual(beforeRelease);
      expect(await page.locator('.provenance-banner').innerText()).toContain(DEMO_PROVENANCE);
      outcomes.push({ scenario, pendingTimeline, beforeRelease, afterRelease, releaseTimeline: await status.getAttribute('data-timeline') });
    }
    caseEvidence = { scenarios: outcomes, isolation: 'late source result did not replace demo panel state' };
  });

  test('AUT-MAP-RESOURCE authorized local boundary map and feature counts match the real source resources', async ({ page }) => {
    const response = localMapResponses.find((item) => item.status === 200);
    expect(response?.url).toContain('/map/nanping.town.geojson');
    const geojson = await page.evaluate(async () => await (await fetch('/map/nanping.town.geojson')).json() as { features: { properties?: Record<string, unknown> }[] });
    expect(geojson.features).toHaveLength(142);
    expect(geojson.features.filter((feature) => feature.properties?.['县'] === '武夷山市')).toHaveLength(10);
    const map = mapRegion(page);
    const renderedBoundary = await boundaryPaint(page);
    expect(renderedBoundary).toHaveLength(1);
    expect(renderedBoundary[0]?.paintedPixels).toBeGreaterThan(0);
    const shownCoords = await map.locator('[data-garden-id]').evaluateAll((elements) => elements.map((element) => ({
      id: Number((element as HTMLElement).dataset.gardenId),
      latitude: Number((element as HTMLElement).dataset.gardenLatitude),
      longitude: Number((element as HTMLElement).dataset.gardenLongitude),
    })));
    expect(shownCoords).toHaveLength(8);
    for (const marker of shownCoords) {
      const expected = gardenById(marker.id);
      expect(marker).toEqual({ id: expected.id, latitude: expected.latitude, longitude: expected.longitude });
    }
    caseEvidence = { localMapResponse: response, nanpingFeatureCount: geojson.features.length, wuyishanFeatureCount: geojson.features.filter((feature) => feature.properties?.['县'] === '武夷山市').length, renderedBoundaries: renderedBoundary, markerCoordinates: shownCoords };
  });

  test('AUT-MAP-REGION changing region refits boundaries without changing garden, product, run, or hour', async ({ page }) => {
    await setMapRegion(page, '南平全市');
    await waitWorkbenchReady(page);
    await setGarden(page, 62);
    await selectMapProduct(page, '最高气温');
    await page.getByRole('button', { name: '2026-10-28 20:00', exact: true }).click();
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('7');
    await waitWorkbenchReady(page);
    const beforeBoundaryPaint = await boundaryPaint(page);
    const before = {
      center: await mapRegion(page).getAttribute('data-map-center'),
      zoom: await mapRegion(page).getAttribute('data-map-zoom'),
      garden: await page.locator('input[name="selected-garden"]:checked').inputValue(),
      product: await mapRegion(page).getAttribute('data-field-product'),
      run: await mapRegion(page).getAttribute('data-field-origin'),
      hour: await mapRegion(page).getAttribute('data-field-hour'),
    };
    await setMapRegion(page, '武夷山市');
    await expect.poll(async () => (await boundaryPaint(page))[0]?.pixelHash, { timeout: 5000 }).not.toBe(beforeBoundaryPaint[0]?.pixelHash);
    await waitWorkbenchReady(page);
    const afterWuyishan = {
      center: await mapRegion(page).getAttribute('data-map-center'),
      zoom: await mapRegion(page).getAttribute('data-map-zoom'),
      garden: await page.locator('input[name="selected-garden"]:checked').inputValue(),
      product: await mapRegion(page).getAttribute('data-field-product'),
      run: await mapRegion(page).getAttribute('data-field-origin'),
      hour: await mapRegion(page).getAttribute('data-field-hour'),
      boundaryPaint: await boundaryPaint(page),
    };
    caseEvidence = { before, beforeBoundaryPaint, afterWuyishan };
    expect(afterWuyishan.center !== before.center || afterWuyishan.zoom !== before.zoom).toBe(true);
    expect(Number(afterWuyishan.zoom)).toBeGreaterThanOrEqual(Number(before.zoom));
    expect(afterWuyishan).toMatchObject({ garden: before.garden, product: before.product, run: before.run, hour: before.hour });
    expect(afterWuyishan.boundaryPaint[0]?.paintedPixels).toBeGreaterThan(0);
    await setMapRegion(page, '南平全市');
    await waitWorkbenchReady(page);
    const restored = { center: await mapRegion(page).getAttribute('data-map-center'), zoom: await mapRegion(page).getAttribute('data-map-zoom') };
    expect(restored).toEqual({ center: before.center, zoom: before.zoom });
    caseEvidence = { before, afterWuyishan, restored };
  });

  test('AUT-MAP-MARKER clicking one actual unique map marker selects its garden and updates linked panels', async ({ page }) => {
    const marker = mapRegion(page).getByRole('button', { name: /^茶园 59 ·/ });
    await expect(marker).toHaveCount(1);
    const centerBefore = await mapRegion(page).getAttribute('data-map-center');
    await marker.click();
    await waitWorkbenchReady(page);
    await expect(page.locator('input[name="selected-garden"]:checked')).toHaveValue('59');
    await expect(page.getByRole('heading', { name: gardenById(59).name.trim(), exact: true })).toBeVisible();
    await expect(mapRegion(page).getByRole('button', { name: /^茶园 59 ·/ })).toHaveAttribute('aria-pressed', 'true');
    expect(await mapRegion(page).getAttribute('data-map-center')).toBe(centerBefore);
    caseEvidence = { clickedMarker: await marker.getAttribute('aria-label'), selectedGarden: 59, linkedCoordinates: await page.locator('.garden-coordinates').innerText(), mapCenterPreserved: centerBefore };
  });

  test('AUT-MAP-VIEW selecting a garden preserves view, locate moves to it, and reset returns to region fit', async ({ page }) => {
    const initial = { center: await mapRegion(page).getAttribute('data-map-center'), zoom: await mapRegion(page).getAttribute('data-map-zoom') };
    await setGarden(page, 62);
    const afterGarden = { center: await mapRegion(page).getAttribute('data-map-center'), zoom: await mapRegion(page).getAttribute('data-map-zoom') };
    expect(afterGarden).toEqual(initial);
    await page.getByRole('button', { name: '定位当前茶园' }).click();
    await waitWorkbenchReady(page);
    const located = { center: await mapRegion(page).getAttribute('data-map-center'), zoom: Number(await mapRegion(page).getAttribute('data-map-zoom')) };
    expect(located.center).not.toBe(initial.center);
    expect(located.zoom).toBeGreaterThanOrEqual(10);
    await page.getByRole('button', { name: '重置地图' }).click();
    await waitWorkbenchReady(page);
    const reset = { center: await mapRegion(page).getAttribute('data-map-center'), zoom: await mapRegion(page).getAttribute('data-map-zoom') };
    expect(reset).toEqual(initial);
    caseEvidence = { initialRegionView: initial, afterSelectingGarden: afterGarden, located, reset };
  });

  test('AUT-MAP-LAYERS boundary and marker checkboxes change actual map content and expose state', async ({ page }) => {
    const map = mapRegion(page);
    const boundaries = page.getByRole('checkbox', { name: '行政边界' });
    const markers = page.getByRole('checkbox', { name: '茶园标记' });
    const before = { boundaryPaint: await boundaryPaint(page), markers: await map.locator('[data-garden-id]').count() };
    expect(before.boundaryPaint[0]?.paintedPixels).toBeGreaterThan(0);
    await boundaries.uncheck();
    await waitWorkbenchReady(page);
    const withoutBoundaries = await boundaryPaint(page);
    expect(withoutBoundaries.every((canvas) => canvas.paintedPixels === 0)).toBe(true);
    await boundaries.check();
    await waitWorkbenchReady(page);
    const restoredBoundaries = await boundaryPaint(page);
    expect(restoredBoundaries[0]?.paintedPixels).toBe(before.boundaryPaint[0]?.paintedPixels);
    expect(restoredBoundaries[0]?.pixelHash).toBe(before.boundaryPaint[0]?.pixelHash);
    await markers.uncheck();
    await expect(map.locator('[data-garden-id]')).toHaveCount(0);
    await markers.check();
    await expect(map.locator('[data-garden-id]')).toHaveCount(8);
    await waitWorkbenchReady(page);
    caseEvidence = { before, afterBoundaryOff: withoutBoundaries, afterBoundaryOn: restoredBoundaries, afterMarkerOff: 0, afterMarkerOn: await map.locator('[data-garden-id]').count(), checkedState: { boundaries: await boundaries.isChecked(), markers: await markers.isChecked() } };
  });

  test('AUT-WEATHER-FIELDS five weather products paint the actual canvas and agree with visible values and legends', async ({ page }) => {
    const hashes: Record<string, unknown>[] = [];
    for (const product of DEMO_MAP_PRODUCTS.filter((item) => item.category === 'weather')) {
      await selectMapProduct(page, product.label);
      const paint = await mapPaint(page);
      const value = await currentMapValue(page);
      const legend = await page.locator('.map-legend-panel').innerText();
      expect(paint.product).toBe(product.id);
      expect(paint.paintedPixels).toBeGreaterThan(0);
      expect(paint.pixelHash).toMatch(/^[0-9a-f]{8}$/);
      expect(legend).toContain(product.unit);
      expect(legend).toContain(product.label);
      hashes.push({ product: product.id, pixels: paint.paintedPixels, pixelHash: paint.pixelHash, pngHash: paint.pngHash, value, legend });
    }
    expect(new Set(hashes.map((entry) => entry.pngHash)).size).toBe(5);
    caseEvidence = { products: hashes, paintedCanvas: true };
  });

  test('AUT-INDEX-FIELDS picking and making index fields paint and match the same visible advice model', async ({ page }) => {
    const indexes: Record<string, unknown>[] = [];
    for (const label of ['采摘适宜度', '制茶适宜度']) {
      await selectMapProduct(page, label);
      const paint = await mapPaint(page);
      const value = await currentMapValue(page);
      const advice = await visibleAdvice(page);
      expect(value.value).toBe(label === '采摘适宜度' ? advice.pickingScore : advice.makingScore);
      indexes.push({ label, paintHash: paint.pixelHash, pngHash: paint.pngHash, mapValue: value, advice });
    }
    expect(indexes[0]?.pngHash).not.toBe(indexes[1]?.pngHash);
    caseEvidence = { indexes };
  });

  test('AUT-RAINFALL-DEMO labeled rainfall field changes on a selected valid time without claiming radar data', async ({ page }) => {
    await selectMapProduct(page, '降水回波');
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('2');
    await waitWorkbenchReady(page);
    const before = await mapPaint(page);
    const beforeValue = await currentMapValue(page);
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('3');
    await waitWorkbenchReady(page);
    const after = await mapPaint(page);
    const afterValue = await currentMapValue(page);
    await expect(mapRegion(page)).toContainText('不代表实况雷达或卫星影像');
    await expect(page.locator('.map-caption')).toContainText('不是卫星或实况雷达');
    expect(beforeValue.value).not.toBe(afterValue.value);
    expect(before.pngHash).not.toBe(after.pngHash);
    caseEvidence = { before: { value: beforeValue, pixels: before.paintedPixels, pngHash: before.pngHash }, after: { value: afterValue, pixels: after.paintedPixels, pngHash: after.pngHash }, disclaimers: true };
  });

  test('AUT-BASEMAP all three local basemap options make distinct visible changes and remain labeled as illustrative', async ({ page }) => {
    const results: Record<string, unknown>[] = [];
    for (const [label, basemap] of [['地形示意', 'terrain'], ['浅色', 'light'], ['深色', 'dark']] as const) {
      await setBasemap(page, label);
      await waitWorkbenchReady(page);
      const style = await mapRegion(page).evaluate((element) => ({
        className: element.className,
        basemap: element.getAttribute('data-basemap'),
        leafletContainer: element.classList.contains('leaflet-container'),
        backgroundColor: getComputedStyle(element).backgroundColor,
        backgroundImage: getComputedStyle(element).backgroundImage,
      }));
      expect(style.basemap).toBe(basemap);
      expect(style.leafletContainer).toBe(true);
      results.push({ label, ...style });
    }
    expect(new Set(results.map((item) => `${item.backgroundColor}|${item.backgroundImage}`)).size).toBe(3);
    await expect(page.locator('.map-caption')).toContainText('不代表真实高程');
    const map = mapRegion(page);
    const marker = map.getByRole('button', { name: /^茶园 59 ·/ });
    const mapClassesAfterThemeChanges = await map.evaluate((element) => [...element.classList]);
    expect(mapClassesAfterThemeChanges).toContain('leaflet-container');
    expect(mapClassesAfterThemeChanges).toContain('leaflet-grab');
    const centerBeforeMarker = await map.getAttribute('data-map-center');
    await marker.click();
    await waitWorkbenchReady(page);
    await expect(page.locator('input[name="selected-garden"]:checked')).toHaveValue('59');
    expect(await map.getAttribute('data-map-center')).toBe(centerBeforeMarker);
    const bounds = await map.boundingBox();
    if (!bounds) throw new Error('Leaflet map has no pointer target bounds after theme changes.');
    const start = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 100, start.y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => map.getAttribute('data-map-center')).not.toBe(centerBeforeMarker);
    await waitWorkbenchReady(page);
    const zoomBeforeWheel = Number(await map.getAttribute('data-map-zoom'));
    await map.hover();
    await page.mouse.wheel(0, -360);
    await expect.poll(async () => Number(await map.getAttribute('data-map-zoom'))).toBeGreaterThan(zoomBeforeWheel);
    await waitWorkbenchReady(page);
    expect(await map.evaluate((element) => element.classList.contains('leaflet-container'))).toBe(true);
    caseEvidence = { basemaps: results, leafletClassesAfterThemeChanges: mapClassesAfterThemeChanges, markerAfterSwitch: { selectedGarden: 59, centerBefore: centerBeforeMarker }, pointerPan: { before: centerBeforeMarker, after: await map.getAttribute('data-map-center') }, wheelZoom: { before: zoomBeforeWheel, after: Number(await map.getAttribute('data-map-zoom')) }, leafletContainerPreserved: true, terrainIsIllustrative: true };
  });

  test('AUT-ORIGINS both fixed forecast batches update map, panel, and values consistently', async ({ page }) => {
    const batchResults: Record<string, unknown>[] = [];
    for (const run of DEMO_RUN_TIMES) {
      const label = run.replace('T', ' ');
      await page.getByRole('group', { name: '选择演示起报批次' }).getByRole('button', { name: label, exact: true }).click();
      await waitWorkbenchReady(page);
      const map = mapRegion(page);
      expect(await map.getAttribute('data-field-origin')).toBe(run);
      await expect(page.locator('.forecast-source')).toContainText(label);
      await expect(page.locator('.timeline-labels')).toContainText(label);
      const value = await currentMapValue(page);
      const dailyFirst = await page.locator('.forecast-day-card').first().innerText();
      batchResults.push({ run, value, dailyFirst });
    }
    expect(batchResults[0]?.dailyFirst).not.toBe(batchResults[1]?.dailyFirst);
    caseEvidence = { batches: batchResults };
  });

  test('AUT-TIME-MEMORY map product times stay independent across products, garden changes, and region changes', async ({ page }) => {
    await setMapRegion(page, '南平全市');
    await waitWorkbenchReady(page);
    await selectMapProduct(page, '降水回波');
    await page.getByRole('button', { name: '2026-10-28 20:00', exact: true }).click();
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('11');
    await waitWorkbenchReady(page);
    const rainTime = { origin: await mapRegion(page).getAttribute('data-field-origin'), hour: await mapRegion(page).getAttribute('data-field-hour') };
    await selectMapProduct(page, '最高气温');
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('6');
    await waitWorkbenchReady(page);
    const maximumTime = { origin: await mapRegion(page).getAttribute('data-field-origin'), hour: await mapRegion(page).getAttribute('data-field-hour') };
    await setGarden(page, 62);
    await setMapRegion(page, '武夷山市');
    await waitWorkbenchReady(page);
    await selectMapProduct(page, '降水回波');
    const rainRestored = { origin: await mapRegion(page).getAttribute('data-field-origin'), hour: await mapRegion(page).getAttribute('data-field-hour') };
    expect(rainRestored).toEqual(rainTime);
    await selectMapProduct(page, '最高气温');
    const maximumRestored = { origin: await mapRegion(page).getAttribute('data-field-origin'), hour: await mapRegion(page).getAttribute('data-field-hour') };
    expect(maximumRestored).toEqual(maximumTime);
    caseEvidence = { rainTime, maximumTime, rainRestored, maximumRestored, selectedGarden: 62, region: '武夷山市' };
  });

  test('AUT-TIME-STEPS previous next and slider update actual values and enforce both valid boundaries', async ({ page }) => {
    const slider = page.getByRole('slider', { name: '有效时次滑块' });
    await slider.fill('0');
    await waitWorkbenchReady(page);
    await expect(slider).toHaveValue('0');
    await expect(page.getByRole('button', { name: '前一小时' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '后一小时' })).toBeEnabled();
    const firstValue = await currentMapValue(page);
    await page.getByRole('button', { name: '后一小时' }).click();
    await waitWorkbenchReady(page);
    await expect(slider).toHaveValue('1');
    const secondValue = await currentMapValue(page);
    expect(firstValue.validTime).not.toBe(secondValue.validTime);
    await slider.fill('23');
    await waitWorkbenchReady(page);
    await expect(slider).toHaveValue('23');
    await expect(page.getByRole('button', { name: '后一小时' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '前一小时' })).toBeEnabled();
    caseEvidence = { firstValue, secondValue, lastValue: await currentMapValue(page), sliderMin: await slider.getAttribute('min'), sliderMax: await slider.getAttribute('max'), boundaries: { previousDisabledAt0: true, nextDisabledAt23: true } };
  });

  test('AUT-PLAY active playback advances, pause stops it, end wraps to zero, and unmount clears the timer', async ({ page }) => {
    const slider = page.getByRole('slider', { name: '有效时次滑块' });
    await slider.fill('5');
    await waitWorkbenchReady(page);
    const liveDateBefore = await page.evaluate(() => Date.now());
    await page.getByRole('button', { name: /播放/ }).click();
    const play = page.getByRole('button', { name: /暂停/ });
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => Number(await slider.inputValue()), { timeout: 4500 }).toBeGreaterThan(5);
    const afterAdvance = Number(await slider.inputValue());
    await page.getByRole('button', { name: /暂停/ }).click();
    await expect(page.getByRole('button', { name: /播放/ })).toHaveAttribute('aria-pressed', 'false');
    await page.waitForTimeout(1100);
    expect(Number(await slider.inputValue())).toBe(afterAdvance);
    const liveDateAfter = await page.evaluate(() => Date.now());
    expect(liveDateAfter).toBeGreaterThan(liveDateBefore);
    await slider.fill('23');
    await waitWorkbenchReady(page);
    await page.getByRole('button', { name: /播放/ }).click();
    await expect(slider).toHaveValue('0');
    await page.getByRole('button', { name: /暂停/ }).click();
    await slider.fill('8');
    await waitWorkbenchReady(page);
    await page.getByRole('button', { name: /播放/ }).click();
    await page.getByRole('navigation', { name: '页面导航' }).getByRole('link', { name: '采集档案' }).click();
    await expect(page.getByRole('heading', { name: '监测预报', exact: true })).toBeVisible();
    await page.waitForTimeout(1100);
    await page.getByRole('link', { name: '返回茶园气象工作台' }).click();
    await waitWorkbenchReady(page);
    await expect(page.getByRole('slider', { name: '有效时次滑块' })).toHaveValue('8');
    caseEvidence = { liveDateBefore, liveDateAfter, playbackAdvancedTo: afterAdvance, pauseHeld: true, endBoundaryWrappedToZero: true, unmountedHourAfterReturn: 8 };
  });

  test('AUT-OBSERVATION all eight visible demo observations show complete values, units, station identity, and time', async ({ page }) => {
    const observations: Record<string, unknown>[] = [];
    for (const id of GARDEN_ORDER) {
      await setGarden(page, id);
      const expected = gardenById(id);
      const actual = (await page.locator('.observation-summary').innerText()).trim();
      await expect(page.locator('.station-pill')).toHaveText(expected.stationCode);
      expect(actual.match(/\d+(?:\.\d+)?/g)?.length ?? 0).toBeGreaterThanOrEqual(5);
      expect(actual).toContain('08:00');
      expect(actual).toContain('℃');
      expect(actual).toContain('% 湿度');
      expect(actual).toContain('km');
      expect(actual).toContain('m/s');
      expect(actual).toContain('mm');
      observations.push({ id, stationCode: expected.stationCode, actual });
    }
    caseEvidence = { observations };
  });

  test('AUT-DAILY five-day cards show complete daily values and actual temperature chart pixels', async ({ page }) => {
    const gardenId = 79;
    const run = DEMO_RUN_TIMES[0];
    const cards = await page.locator('.forecast-day-card').evaluateAll((elements) => elements.map((element) => ({
      text: element.textContent?.trim() ?? '',
      minimum: element.querySelector('.temperature-range span')?.textContent?.trim() ?? '',
      maximum: element.querySelector('.temperature-range strong')?.textContent?.trim() ?? '',
      risk: element.querySelector('.forecast-day-top span')?.textContent?.trim() ?? '',
    })));
    expect(cards).toHaveLength(5);
    expect(cards.every((card) => /^-?\d+(?:\.\d+)?°$/.test(card.minimum) && /^-?\d+(?:\.\d+)?°$/.test(card.maximum) && card.risk.length > 0)).toBe(true);
    const chart = page.getByRole('img', { name: '五天最高与最低气温趋势图；每日气温和天气风险详见下方列表' });
    const chartState = await chart.evaluate((element) => {
      const canvas = element.querySelector('canvas') as HTMLCanvasElement | null;
      const context = canvas?.getContext('2d');
      if (!canvas || !context) return { width: 0, height: 0, painted: 0 };
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let painted = 0;
      for (let index = 3; index < pixels.length; index += 4) if ((pixels[index] ?? 0) > 0) painted += 1;
      return { width: canvas.width, height: canvas.height, painted };
    });
    expect(chartState.width).toBeGreaterThan(0);
    expect(chartState.height).toBeGreaterThan(0);
    expect(chartState.painted).toBeGreaterThan(0);
    caseEvidence = { gardenId, run, cards, chartState, chartLifecycle: await chart.getAttribute('data-chart-render-state') };
  });

  test('AUT-HOURLY 24 actual rows carry values and preserve or reset scroll according to row set', async ({ page }) => {
    const rows = page.locator('.workbench-hourly-table .vxe-body--row');
    await expect(rows).toHaveCount(24);
    const visibleRows = await rows.evaluateAll((elements) => elements.map((element) => [...element.querySelectorAll('td')].map((cell) => cell.innerText.trim())));
    const firstRow = visibleRows[0] ?? [];
    expect(firstRow[0]).toMatch(/^2026-10-28 \d{2}:00:00$/);
    expect(Number.isFinite(Number(firstRow[2]))).toBe(true);
    expect(visibleRows.every((row) => row.length >= 8 && row.every((cell) => cell.length > 0))).toBe(true);
    const wrapper = page.locator('.workbench-hourly-table .vxe-table--body-inner-wrapper').first();
    const dimensions = await wrapper.evaluate((element) => ({ clientHeight: element.clientHeight, scrollHeight: element.scrollHeight, clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }));
    expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.clientHeight);
    await wrapper.evaluate((element) => { element.scrollTop = Math.min(180, element.scrollHeight - element.clientHeight); element.scrollLeft = Math.min(120, element.scrollWidth - element.clientWidth); });
    const scrolled = await wrapper.evaluate((element) => ({ top: element.scrollTop, left: element.scrollLeft }));
    expect(scrolled.top).toBeGreaterThan(0);
    await selectMapProduct(page, '最高气温');
    const sameRows = await wrapper.evaluate((element) => ({ top: element.scrollTop, left: element.scrollLeft }));
    expect(sameRows).toEqual(scrolled);
    await page.getByRole('button', { name: '2026-10-28 20:00', exact: true }).click();
    await waitWorkbenchReady(page);
    await expect.poll(() => wrapper.evaluate((element) => element.scrollTop)).toBe(0);
    const afterRun = await wrapper.evaluate((element) => ({ top: element.scrollTop, left: element.scrollLeft }));
    await wrapper.evaluate((element) => { element.scrollTop = Math.min(160, element.scrollHeight - element.clientHeight); });
    await setGarden(page, 62);
    await expect.poll(() => wrapper.evaluate((element) => element.scrollTop)).toBe(0);
    caseEvidence = { rowCount: await rows.count(), firstRow, dimensions, scrolled, sameRows, afterRun, afterGarden: await wrapper.evaluate((element) => ({ top: element.scrollTop, left: element.scrollLeft })) };
  });

  test('AUT-ADVICE visible suitability scores and risks track the same garden and selected valid time', async ({ page }) => {
    const first = await visibleAdvice(page);
    await setGarden(page, 62);
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('9');
    await waitWorkbenchReady(page);
    const second = await visibleAdvice(page);
    expect(first.pickingScore !== second.pickingScore || first.makingScore !== second.makingScore).toBe(true);
    await expect(page.locator('.advice-actions')).toContainText('更换园区或时次后评分与正文同步更新');
    caseEvidence = { first: { garden: 79, hour: 3, ...first }, current: { garden: 62, hour: 9, ...second } };
  });

  test('AUT-CONTENT introduction, all calendar stages, forecast cards, and all disaster guides are reachable', async ({ page }) => {
    const intro = page.locator('details.garden-intro');
    await intro.locator('summary').click();
    const introText = await intro.locator('p').innerText();
    expect(introText.trim().length).toBeGreaterThan(20);
    await page.getByRole('tab', { name: '茶事日历' }).click();
    const calendar = page.getByRole('tabpanel', { name: '茶事日历' });
    await calendar.locator('details summary').click();
    await expect(calendar.locator('.calendar-stage-grid article')).toHaveCount(14);
    const calendarText = await calendar.locator('.calendar-stage-grid').innerText();
    const calendarStages = await calendar.locator('.calendar-stage-grid article').evaluateAll((elements) => elements.map((element) => ({
      heading: element.querySelector('span')?.textContent?.trim() ?? '',
      growingPeriod: element.querySelector('strong')?.textContent?.trim() ?? '',
      affair: element.querySelector('p')?.textContent?.trim() ?? '',
      timingAndWeather: element.querySelector('small')?.textContent?.trim() ?? '',
    })));
    const stageNumbers = calendarStages.map((stage) => Number(stage.heading.match(/^阶段 (\d+) ·/)?.[1])).sort((left, right) => left - right);
    expect(stageNumbers).toEqual(Array.from({ length: 14 }, (_, index) => index + 1));
    for (const stage of calendarStages) {
      expect(stage.growingPeriod.length).toBeGreaterThan(0);
      expect(stage.affair.length).toBeGreaterThan(0);
      expect(stage.timingAndWeather).toContain('·');
    }
    const screenshotClock = await freezeScreenshotClock(page);
    const calendarScreenshot = await saveScreenshot(page, 'workbench-calendar-expanded-fullpage.png', { fullPage: true });
    await page.getByRole('tab', { name: '灾害指南' }).click();
    const guides = page.getByRole('tabpanel', { name: '灾害指南' }).locator('.guide-row');
    await expect(guides).toHaveCount(5);
    const guideTexts = await guides.allInnerTexts();
    expect(guideTexts.every((text) => text.trim().length > 20)).toBe(true);
    const guideScreenshot = await saveScreenshot(page, 'workbench-disaster-guide-fullpage.png', { fullPage: true });
    await page.getByRole('tab', { name: '五天预报' }).click();
    await expect(page.locator('.forecast-day-card')).toHaveCount(5);
    caseEvidence = { introduction: introText, calendarStageCount: 14, calendarStages, calendarText, guideCount: guideTexts.length, guideTexts, forecastCardCount: await page.locator('.forecast-day-card').count(), screenshotClock, screenshots: { calendar: calendarScreenshot, guide: guideScreenshot } };
  });

  test('AUT-SUMMARY current-context dialog opens, closes with Escape, and returns focus to its trigger', async ({ page }) => {
    await setGarden(page, 62);
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('6');
    await waitWorkbenchReady(page);
    const trigger = page.getByRole('button', { name: '生成作业建议' });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: '作业建议摘要' });
    await expect(dialog).toBeVisible();
    const closeButton = page.getByRole('button', { name: '关闭作业建议摘要' });
    await expect(closeButton).toBeFocused();
    const dialogText = await dialog.innerText();
    expect(dialogText).toContain(gardenById(62).name.trim());
    expect(dialogText).toContain('2026-10-28 14:00:00');
    expect(dialogText).toContain(DEMO_PROVENANCE);
    const screenshotClock = await freezeScreenshotClock(page);
    const dialogScreenshot = await saveScreenshot(page, 'workbench-advice-dialog-1920.png');
    await closeButton.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    caseEvidence = { dialogText, closedBy: 'Escape', focusReturned: true, screenshotClock, screenshot: dialogScreenshot };
  });

  test('AUT-CSV real CSV download includes selected garden, valid time, forecast rows, and UTF-8 demo provenance', async ({ page }) => {
    if (!RUN_DIRECTORY) throw new Error('TICKET79_RUN_DIR is required for download evidence.');
    await setGarden(page, 62);
    await page.getByRole('button', { name: '2026-10-28 20:00', exact: true }).click();
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('7');
    await waitWorkbenchReady(page);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '下载预报 CSV' }).click(),
    ]);
    const savedPath = path.join(RUN_DIRECTORY, 'downloads', download.suggestedFilename());
    mkdirSync(path.dirname(savedPath), { recursive: true });
    await download.saveAs(savedPath);
    const bytes = readFileSync(savedPath);
    const text = bytes.toString('utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('茶园编号');
    expect(text).toContain('62');
    expect(text).toContain('2026-10-28 20:00:00');
    expect(text).toContain('2026-10-29 03:00:00');
    expect(text).toContain(DEMO_PROVENANCE);
    expect(text.split(/\r?\n/).filter(Boolean)).toHaveLength(30);
    caseEvidence = { filename: download.suggestedFilename(), path: savedPath, bytes: bytes.length, utf8Bom: true, firstLines: text.split(/\r?\n/).slice(0, 3), rows: text.split(/\r?\n/).filter(Boolean).length };
  });

  test('AUT-TEXT real advice TXT download matches current garden and hour in readable UTF-8', async ({ page }) => {
    if (!RUN_DIRECTORY) throw new Error('TICKET79_RUN_DIR is required for download evidence.');
    await setGarden(page, 62);
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('6');
    await waitWorkbenchReady(page);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '下载建议 TXT' }).click(),
    ]);
    const savedPath = path.join(RUN_DIRECTORY, 'downloads', download.suggestedFilename());
    mkdirSync(path.dirname(savedPath), { recursive: true });
    await download.saveAs(savedPath);
    const text = readFileSync(savedPath, 'utf8');
    expect(text).toContain('茶园：62 ·');
    expect(text).toContain('有效时次：2026-10-28 14:00:00（第 7 小时）');
    expect(text).toContain(DEMO_PROVENANCE);
    expect(text).toContain('采摘适宜度：');
    expect(text).toContain('制茶适宜度：');
    expect(text).toContain('天气风险：');
    expect(text).toContain('不是实时预报或生产调度指令');
    caseEvidence = { filename: download.suggestedFilename(), path: savedPath, bytes: Buffer.byteLength(text, 'utf8'), gardenId: 62, hour: 6, text };
  });

  test('AUT-KEYBOARD garden, region, product, time, tab, and dialog controls work from keyboard input', async ({ page }) => {
    const garden79 = page.getByRole('radio', { name: /^79\b/ });
    await garden79.focus();
    await garden79.press('ArrowDown');
    await expect(page.locator('input[name="selected-garden"]:checked')).toHaveValue('77');
    const region = page.getByRole('radio', { name: '武夷山市' });
    await region.focus();
    await region.press('ArrowRight');
    await expect(page.getByRole('radio', { name: '南平全市' })).toBeChecked();
    const product = page.getByRole('button', { name: '最高气温', exact: true });
    await product.focus();
    await product.press('Enter');
    await expect(mapRegion(page)).toHaveAttribute('data-field-product', 'tmax24');
    const slider = page.getByRole('slider', { name: '有效时次滑块' });
    await slider.focus();
    await slider.press('Home');
    await slider.press('ArrowRight');
    await expect(slider).toHaveValue('1');
    const play = page.getByRole('button', { name: /播放/ });
    await play.focus();
    await play.press('Enter');
    const pause = page.getByRole('button', { name: /暂停/ });
    await expect(pause).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => Number(await slider.inputValue()), { timeout: 4500 }).toBeGreaterThan(1);
    const keyboardPlaybackHour = Number(await slider.inputValue());
    await pause.focus();
    await pause.press('Space');
    await expect(page.getByRole('button', { name: /播放/ })).toHaveAttribute('aria-pressed', 'false');
    await page.waitForTimeout(1100);
    expect(Number(await slider.inputValue())).toBe(keyboardPlaybackHour);
    const guide = page.getByRole('tab', { name: '灾害指南' });
    await guide.focus();
    await guide.press('Space');
    await expect(guide).toHaveAttribute('aria-selected', 'true');
    const trigger = page.getByRole('button', { name: '生成作业建议' });
    await trigger.focus();
    await trigger.press('Enter');
    const close = page.getByRole('button', { name: '关闭作业建议摘要' });
    await expect(close).toBeFocused();
    await close.press('Escape');
    await expect(trigger).toBeFocused();
    caseEvidence = { keyboardActions: ['garden arrow', 'region arrow', 'product enter', 'time home/arrow', 'play enter/pause space', 'tab space', 'dialog enter/escape'], selectedGarden: 77, region: 'nanping', product: 'tmax24', hour: 1, playbackAdvancedTo: keyboardPlaybackHour, playbackPaused: true, focusReturned: true };
  });

  test('AUT-DESKTOP final 1920x1080 DPR1 screenshot after frozen shell clock, real map paint, and live playback proof', async ({ browser }) => {
    const { context, page, attempts, errors } = await newWorkbenchPage(browser, { width: 1920, height: 1080 }, 1);
    try {
      const liveDateBefore = await page.evaluate(() => Date.now());
      const slider = page.getByRole('slider', { name: '有效时次滑块' });
      const start = Number(await slider.inputValue());
      await page.getByRole('button', { name: /播放/ }).click();
      await expect.poll(async () => Number(await slider.inputValue()), { timeout: 4500 }).toBeGreaterThan(start);
      const advanced = Number(await slider.inputValue());
      await page.getByRole('button', { name: /暂停/ }).click();
      const afterPause = Number(await slider.inputValue());
      const liveDateAfter = await page.evaluate(() => Date.now());
      expect(liveDateAfter).toBeGreaterThan(liveDateBefore);
      expect(afterPause).toBe(advanced);
      await selectMapProduct(page, '最高气温');
      const screenshotClock = await freezeScreenshotClock(page);
      const screenshot = await saveScreenshot(page, 'workbench-desktop-1920x1080-dpr1.png');
      const fullPageScreenshot = await saveScreenshot(page, 'workbench-desktop-fullpage.png', { fullPage: true });
      const metadata = await screenshotMetadata(page, browser, screenshot, { width: 1920, height: 1080 }, 1);
      expect(attempts).toEqual([]);
      expect(errors).toEqual([]);
      caseEvidence = { metadata, screenshotClock, fullPageScreenshot, liveClockProof: { liveDateBefore, liveDateAfter, start, advanced, afterPause, playbackAdvancedWhileDateWasLive: true }, layout: await visibleLayout(page) };
    } finally {
      await context.close();
    }
  });

  test('AUT-COMPACT final 800x655 DPR2 screenshot has readable type, no page overflow, and reachable sections', async ({ browser }) => {
    const { context, page, attempts, errors } = await newWorkbenchPage(browser, { width: 800, height: 655 }, 2);
    try {
      const layout = await visibleLayout(page);
      expect(layout.viewport).toEqual({ width: 800, height: 655, dpr: 2 });
      expect(layout.documentWidth).toBeLessThanOrEqual(800);
      expect(layout.bodyWidth).toBeLessThanOrEqual(800);
      expect(layout.smallestFont).toBeGreaterThanOrEqual(12);
      expect(layout.smallestHeading).toBeGreaterThanOrEqual(13);
      const reachable: string[] = [];
      for (const [name, locator] of [
        ['map', page.getByRole('heading', { name: '南平茶园天气场' })],
        ['current garden', page.getByRole('heading', { name: '当前茶园' })],
        ['suitability', page.getByRole('heading', { name: '采摘与制茶建议' })],
        ['forecast', page.getByRole('heading', { name: '预报与茶事日历' })],
        ['hourly table', page.locator('.workbench-hourly-table')],
        ['footer', page.getByRole('link', { name: '打开采集档案视图' })],
      ] as const) {
        await locator.scrollIntoViewIfNeeded();
        await expect(locator).toBeVisible();
        reachable.push(name);
      }
      expect(attempts).toEqual([]);
      expect(errors).toEqual([]);
      const screenshotClock = await freezeScreenshotClock(page);
      const screenshot = await saveScreenshot(page, 'workbench-compact-800x655-dpr2.png');
      const fullPageScreenshot = await saveScreenshot(page, 'workbench-compact-fullpage.png', { fullPage: true });
      const metadata = await screenshotMetadata(page, browser, screenshot, { width: 800, height: 655 }, 2);
      caseEvidence = { metadata, screenshotClock, fullPageScreenshot, layout, reachableSections: reachable };
    } finally {
      await context.close();
    }
  });

  test('AUT-RENDER-STABLE render readiness follows map motion and actual chart/canvas paint after two frames', async ({ page }) => {
    const map = mapRegion(page);
    await expect(page.locator('.workbench-shell')).toHaveAttribute('data-visual-state', 'settled');
    const initialPaint = await mapPaint(page);
    const initialBoundaries = await boundaryPaint(page);
    const shell = page.locator('.workbench-shell');
    const centerBeforePan = await map.getAttribute('data-map-center');
    await map.focus();
    await expect(map).toBeFocused();
    const motionStart = page.waitForFunction(() => document.querySelector('.workbench-shell')?.getAttribute('data-map-motion') === 'true');
    await map.press('ArrowRight');
    await motionStart;
    const motionState = {
      mapMotion: await shell.getAttribute('data-map-motion'),
      mapReady: await map.getAttribute('data-visual-ready'),
      appReady: await shell.getAttribute('data-visual-ready'),
    };
    expect(motionState).toEqual({ mapMotion: 'true', mapReady: 'false', appReady: 'false' });
    await expect.poll(() => map.getAttribute('data-map-center')).not.toBe(centerBeforePan);
    await expect(shell).toHaveAttribute('data-map-motion', 'false');
    await waitWorkbenchReady(page);
    const centerAfterPan = await map.getAttribute('data-map-center');
    const zoomBeforeWheel = Number(await map.getAttribute('data-map-zoom'));
    await map.hover();
    await page.mouse.wheel(0, -360);
    await expect.poll(async () => Number(await map.getAttribute('data-map-zoom'))).toBeGreaterThan(zoomBeforeWheel);
    await waitWorkbenchReady(page);
    const zoomAfterWheel = Number(await map.getAttribute('data-map-zoom'));
    const changedPaint = await mapPaint(page);
    const changedBoundaries = await boundaryPaint(page);
    await expect(page.locator('.five-day-temperature-chart')).toHaveAttribute('data-chart-render-state', 'ready');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    expect(initialPaint.paintedPixels).toBeGreaterThan(0);
    expect(changedPaint.paintedPixels).toBeGreaterThan(0);
    expect(changedBoundaries[0]?.paintedPixels).toBeGreaterThan(0);
    expect(centerAfterPan).not.toBe(centerBeforePan);
    expect(zoomAfterWheel).toBeGreaterThan(zoomBeforeWheel);
    caseEvidence = { visualState: await shell.getAttribute('data-visual-state'), mapState: await map.getAttribute('data-map-state'), mapReady: await map.getAttribute('data-visual-ready'), chartState: await page.locator('.five-day-temperature-chart').getAttribute('data-chart-render-state'), motionState, centerBeforePan, centerAfterPan, zoomBeforeWheel, zoomAfterWheel, initialPaint: { pixels: initialPaint.paintedPixels, hash: initialPaint.pngHash }, changedPaint: { pixels: changedPaint.paintedPixels, hash: changedPaint.pngHash }, initialBoundaries, changedBoundaries, fontsReady: await page.evaluate(() => document.fonts.status), imagesDecoded: await page.evaluate(() => [...document.images].every((image) => image.complete)) };
  });

  test('AUT-OFFLINE normal page makes zero external requests and a separate HTTP/WebSocket probe is blocked', async ({ browser }) => {
    const normalPageAttempts = [...networkAttempts];
    expect(normalPageAttempts).toEqual([]);
    const context = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
    const probePage = await context.newPage();
    const probeAttempts = await installExternalGuard(context);
    await probePage.goto(BASE_URL + '/');
    await waitWorkbenchReady(probePage);
    const result = await probePage.evaluate(async () => {
      let httpBlocked = false;
      try { await fetch('https://acceptance-guard.invalid/probe'); } catch { httpBlocked = true; }
      const websocketBlocked = await new Promise<boolean>((resolve) => {
        const socket = new WebSocket('wss://acceptance-guard.invalid/probe');
        const timeout = window.setTimeout(() => { socket.close(); resolve(false); }, 1500);
        socket.addEventListener('error', () => { window.clearTimeout(timeout); resolve(true); }, { once: true });
        socket.addEventListener('close', () => { window.clearTimeout(timeout); resolve(true); }, { once: true });
      });
      return { httpBlocked, websocketBlocked };
    });
    expect(result).toEqual({ httpBlocked: true, websocketBlocked: true });
    expect(probeAttempts).toEqual([
      { protocol: 'http', origin: 'https://acceptance-guard.invalid', disposition: 'blocked' },
      { protocol: 'websocket', origin: 'wss://acceptance-guard.invalid', disposition: 'blocked' },
    ]);
    await context.close();
    caseEvidence = { normalApplicationExternalAttempts: normalPageAttempts, separateProbe: { result, blockedAttempts: probeAttempts } };
  });

  test('AUT-CONTROL-INVENTORY every visible control has an accessible name and legal disabled state', async ({ page }) => {
    const inventory = await page.evaluate(() => {
      const visible = (element: HTMLElement) => {
        const style = getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
      };
      const controls = [...document.querySelectorAll<HTMLElement>('button,a,input[type="radio"],input[type="checkbox"],input[type="range"],summary,[role="tab"]')]
        .filter(visible)
        .map((element) => {
          const label = element.getAttribute('aria-label')
            ?? (element.closest('label')?.innerText.trim())
            ?? element.innerText.trim()
            ?? element.getAttribute('name')
            ?? '';
          return { tag: element.tagName.toLowerCase(), role: element.getAttribute('role'), name: label.replace(/\s+/g, ' '), disabled: (element as HTMLButtonElement).disabled === true };
        });
      return controls;
    });
    expect(inventory.length).toBeGreaterThan(35);
    expect(inventory.every((control) => control.name.length > 0)).toBe(true);
    expect(inventory.some((control) => control.name.includes('定位当前茶园'))).toBe(true);
    expect(inventory.some((control) => control.name.includes('重置地图'))).toBe(true);
    expect(inventory.some((control) => control.name.includes('生成作业建议'))).toBe(true);
    expect(inventory.some((control) => control.name.includes('下载建议 TXT'))).toBe(true);
    expect(inventory.some((control) => control.name.includes('下载预报 CSV'))).toBe(true);
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('0');
    await expect(page.getByRole('button', { name: '前一小时' })).toBeDisabled();
    await page.getByRole('slider', { name: '有效时次滑块' }).fill('23');
    await expect(page.getByRole('button', { name: '后一小时' })).toBeDisabled();
    caseEvidence = { visibleControlCount: inventory.length, inventory, legalBoundaryDisabled: ['前一小时 at 0', '后一小时 at 23'] };
  });

});
