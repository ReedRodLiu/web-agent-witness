import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

const baseOrigin = 'http://127.0.0.1:4174';
const gardenOrder = [79, 77, 76, 75, 74, 73, 62, 59] as const;
const runDirectory = process.env.TICKET76_RUN_DIR;
const sourceScreenshotPath = process.env.TICKET76_APPROVED_SOURCE_SCREENSHOT
  ? path.resolve(process.env.TICKET76_APPROVED_SOURCE_SCREENSHOT)
  : path.resolve('..', '..', '茶叶网页', '.local', 'native-gapfill-20261022', '03-making.png');
const expectedSourceScreenshotHash = '80ae364a18f2fad17528ce8fc9821ee1d0ac43fc3aac1715179032654e76e95b';

type Attempt = { protocol: 'http' | 'websocket'; origin: string; disposition: 'blocked' };
type RawFixture = { httpStatus: number; body: { data: { attrs: Record<string, string>; datas: Record<string, unknown>[] } } };

function writeEvidence(name: string, value: unknown) {
  if (!runDirectory) throw new Error('TICKET76_RUN_DIR must point to a fresh evidence run directory.');
  mkdirSync(runDirectory, { recursive: true });
  writeFileSync(path.join(runDirectory, name), JSON.stringify(value, null, 2) + '\n');
}

function localJSON<T>(relativePath: string): T {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`../../fixtures/${relativePath}`, import.meta.url)), 'utf8')) as T;
}

function localFixture(relativePath: string): RawFixture {
  return localJSON<RawFixture>(relativePath);
}

function namedMapCanvas(page: Page) {
  return page.getByRole('region', { name: /本地茶园地图$/ });
}

function fixtureFileHashes(directory: string): { file: string; sha256: string }[] {
  const files: string[] = [];
  const collect = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) collect(absolute);
      else files.push(absolute);
    }
  };
  collect(directory);
  return files.sort().map((absolute) => ({
    file: path.relative(path.resolve('.'), absolute),
    sha256: createHash('sha256').update(readFileSync(absolute)).digest('hex'),
  }));
}

function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

async function assertDailyPanelOwnsGarden(page: Page, gardenId: number) {
  const fixture = localFixture(`forecasts/${gardenId}-daily.json`);
  const attrs = fixture.body.data.attrs;
  const point = fixture.body.data.datas[0];
  if (!point) throw new Error(`Daily fixture for garden ${gardenId} has no point.`);
  const panel = page.getByRole('region', { name: '五天预报与天气风险' });
  await expect(panel.locator('.source-time')).toContainText(`起报时间 ${attrs.predictionTime}`);
  const rows = await panel.locator('.forecast-day').evaluateAll((elements) => elements.map((element) => ({
    sourceTime: (element as HTMLElement).dataset.sourceTime,
    values: [...element.querySelectorAll('.day-values strong')].map((value) => value.textContent?.trim() ?? ''),
  })));
  const expectedTime = plusHours(attrs.beginTime ?? '', 0);
  const expectedValues = [
    `${fieldValue((point.airtemp_min_24h_value as unknown[])[0])} / ${fieldValue((point.airtemp_max_24h_value as unknown[])[0])} ℃`,
    `${fieldValue((point['10uv24_speed_value'] as unknown[])[0])} m/s / ${fieldValue((point['10uv24_power_value'] as unknown[])[0])}`,
    `${fieldValue((point['10uv24_dir_desc_value'] as unknown[])[0])} / ${fieldValue((point['10uv24_dir_value'] as unknown[])[0])}`,
  ];
  expect(rows).toHaveLength(5);
  expect(rows[0]).toEqual({ sourceTime: expectedTime, values: expectedValues });
  return { gardenId, predictionTime: attrs.predictionTime, rowCount: rows.length, firstRow: rows[0], expectedFirstRow: { sourceTime: expectedTime, values: expectedValues } };
}

async function assertHourlyPanelOwnsGarden(page: Page, gardenId: number) {
  const fixture = localFixture(`forecasts/${gardenId}-hourly.json`);
  const attrs = fixture.body.data.attrs;
  const point = fixture.body.data.datas[0];
  if (!point) throw new Error(`Hourly fixture for garden ${gardenId} has no point.`);
  const panel = page.getByRole('region', { name: '逐小时预报' });
  const tableRegion = page.getByRole('region', { name: '逐小时预报表，可横向和纵向滚动' });
  await expect(panel.locator('.source-time')).toContainText(`起报时间 ${attrs.predictionTime}`);
  const paneRows = await tableRegion.evaluate((root) => [...root.querySelectorAll<HTMLElement>('.vxe-table--body-inner-wrapper')].map((wrapper) => [...wrapper.querySelectorAll('.vxe-body--row')].map((element) => [...element.querySelectorAll('td')].map((cell) => cell.innerText.trim()))));
  const expectedTimes = Array.from({ length: 24 }, (_, index) => plusHours(attrs.beginTime ?? '', index));
  const expectedFirst = [
    expectedTimes[0],
    String((point.weatherdesc_current_value as unknown[])[0]),
    fieldValue((point.t2m_value as unknown[])[0]),
    fieldValue((point.rh2m_value as unknown[])[0]),
    fieldValue((point.vis_value as unknown[])[0]),
    fieldValue((point['10uv_speed_value'] as unknown[])[0]),
    `${fieldValue((point['10uv_dir_value'] as unknown[])[0])} · ${fieldValue((point['10uv_dir_desc_value'] as unknown[])[0])}`,
    fieldValue((point['10uv_power_value'] as unknown[])[0]),
    fieldValue((point.rain_value as unknown[])[0]),
  ];
  const timeRows = paneRows.find((rows) => rows[0]?.[0]?.startsWith('20'));
  const valueRows = paneRows.find((rows) => (rows[0]?.length ?? 0) >= 8 && !rows[0]?.[0]?.startsWith('20'));
  expect(paneRows).toHaveLength(2);
  expect(timeRows).toHaveLength(24);
  expect(valueRows).toHaveLength(24);
  expect(timeRows?.map((row) => row[0])).toEqual(expectedTimes);
  expect(valueRows?.[0]).toHaveLength(expectedFirst.length + 1);
  expect(valueRows?.[0]?.slice(1, -1)).toEqual(expectedFirst.slice(1));
  return { gardenId, predictionTime: attrs.predictionTime, rowCount: timeRows?.length ?? 0, valuePaneRowCount: valueRows?.length ?? 0, firstTimeRow: timeRows?.[0], firstValueRow: valueRows?.[0], expectedFirstRow: expectedFirst, sourceTimes: expectedTimes };
}

async function assertObservationPanelOwnsGarden(page: Page, gardenId: number) {
  const registry = localJSON<{ body: { data: { Rows: { id: number; stationcode: string }[] } } }>('registry.json').body.data.Rows;
  const stationCode = registry.find((garden) => garden.id === gardenId)?.stationcode;
  if (!stationCode) throw new Error(`Registry does not contain garden ${gardenId}.`);
  const source = localJSON<{ body: { data: { fieldNames: string[]; fieldValues: (string | number | null)[][] } } }>(`observations/${stationCode}.json`).body.data;
  const fields = source.fieldNames;
  const values = source.fieldValues[0];
  if (!values) throw new Error(`Observation fixture for ${stationCode} has no row.`);
  const grid = page.locator('.observation-grid');
  await expect(grid).toHaveAttribute('data-station', stationCode);
  const actual = await grid.locator('[data-source-field]').evaluateAll((elements) => elements.map((element) => ({
    field: (element as HTMLElement).dataset.sourceField,
    value: element.childNodes[0]?.textContent?.trim() ?? '',
    isNull: (element as HTMLElement).dataset.sourceNull === 'true',
    time: element.parentElement?.querySelector('small')?.textContent?.trim() ?? '',
  })));
  const measuredFields = ['airtemp_current_value', 'rh_current_value', 'vis_min_1h_value', 'wind_current_dir_value', 'wind_current_speed_value', 'wind_current_power_value', 'rain_sum_1h_value'];
  const expected = measuredFields.map((field) => {
    const index = fields.indexOf(field);
    const timeField = field === 'airtemp_current_value' ? 'airtemp_current_happenTime'
      : field === 'rh_current_value' ? 'rh_current_happenTime'
        : field === 'vis_min_1h_value' ? 'vis_min_1h_happenTime'
          : field.startsWith('wind_') ? 'wind_current_happenTime'
            : 'rain_sum_1h_beginTime';
    const timeValue = values[fields.indexOf(timeField)];
    const time = field === 'rain_sum_1h_value'
      ? [values[fields.indexOf('rain_sum_1h_beginTime')], values[fields.indexOf('rain_sum_1h_endTime')]].every((value) => value !== null && value !== undefined && value !== '')
        ? `${String(values[fields.indexOf('rain_sum_1h_beginTime')])} — ${String(values[fields.indexOf('rain_sum_1h_endTime')])}`
        : '源时次未提供'
      : timeValue === null || timeValue === undefined || timeValue === '' ? '源时次未提供' : String(timeValue);
    return { field, value: fieldValue(values[index]), isNull: values[index] === null, time };
  });
  expect(actual).toEqual(expected);
  return { gardenId, stationCode, metrics: actual };
}

async function guardContext(context: BrowserContext): Promise<Attempt[]> {
  const attempts: Attempt[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (!(url.hostname === '127.0.0.1' && url.port === '4174' && (url.protocol === 'http:' || url.protocol === 'ws:'))) {
      attempts.push({ protocol: 'http', origin: url.origin, disposition: 'blocked' });
      await route.abort('blockedbyclient');
    } else await route.continue();
  });
  await context.routeWebSocket('**/*', (socket) => {
    const url = new URL(socket.url());
    if (!(url.hostname === '127.0.0.1' && url.port === '4174' && (url.protocol === 'http:' || url.protocol === 'ws:'))) {
      attempts.push({ protocol: 'websocket', origin: url.origin, disposition: 'blocked' });
      void socket.close({ code: 1008, reason: 'external origin blocked by acceptance guard' });
    } else socket.connectToServer();
  });
  return attempts;
}

async function openApp(browser: Browser, options: { width?: number; height?: number; dpr?: number; scenario?: string } = {}) {
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1920, height: options.height ?? 1080 },
    deviceScaleFactor: options.dpr ?? 1,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  const attempts = await guardContext(context);
  const page = await context.newPage();
  const pathAndQuery = options.scenario
    ? `/tests/visual/harness.html?scenario=${encodeURIComponent(options.scenario)}#/monitoring`
    : '/#/monitoring';
  await page.goto(pathAndQuery);
  await expect(page.getByRole('heading', { name: '南平·茶叶气象' })).toBeVisible();
  await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
  await expect(page.locator('.local-leaflet-map')).toHaveAttribute('data-map-ready', 'true');
  return { context, page, attempts };
}

function fieldValue(value: unknown): string {
  return value === null ? '—' : String(value);
}

function hourLabel(sourceTime: string): string {
  return sourceTime.slice(11, 16) + ' 起';
}

function plusHours(sourceTime: string, hours: number): string {
  const date = new Date(sourceTime.replace(' ', 'T') + 'Z');
  date.setUTCHours(date.getUTCHours() + hours);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')} ${String(date.getUTCHours()).padStart(2, '0')}:00:00`;
}

async function settleTwoFrames(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
}

async function settleMapView(page: Page) {
  const map = namedMapCanvas(page);
  await expect(map).toHaveAttribute('data-map-motion', 'false');
  await page.evaluate(async () => {
    const app = document.querySelector<HTMLElement>('.app-frame');
    const mapElement = document.querySelector<HTMLElement>('.local-leaflet-map');
    if (!app || !mapElement) throw new Error('Application or Leaflet map is missing.');
    await new Promise<void>((resolve) => {
      let previous = '';
      let stableFrames = 0;
      const check = () => {
        const state = [mapElement.dataset.mapRegion, mapElement.dataset.mapCenter, mapElement.dataset.mapZoom].join('|');
        const ready = app.dataset.visualReady === 'true' && mapElement.dataset.mapMotion === 'false';
        stableFrames = ready && state === previous ? stableFrames + 1 : 0;
        previous = state;
        if (stableFrames >= 2) resolve();
        else requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    });
  });
  await settleTwoFrames(page);
}

test('all eight approved daily fixtures render 40 exact five-day slots and 80 paired 12-hour slots', async ({ browser }) => {
  const { context, page, attempts } = await openApp(browser);
  try {
    const records: Record<string, unknown>[] = [];
    const gardenSelector = page.getByRole('combobox', { name: '选择茶园' });
    const registry = localJSON<{ body: { data: { Rows: { id: number; stationname: string; Lon: string; Lat: string }[] } } }>('registry.json').body.data.Rows;
    for (const gardenId of gardenOrder) {
      if (gardenId !== 79) {
        await gardenSelector.selectOption(String(gardenId));
        await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
      }
      const daily = localFixture(`forecasts/${gardenId}-daily.json`);
      const twelve = localFixture(`forecasts/${gardenId}-twelve-hour.json`);
      const hourly = localFixture(`forecasts/${gardenId}-hourly.json`);
      const dailyPoint = daily.body.data.datas[0];
      const twelvePoint = twelve.body.data.datas[0];
      const hourlyPoint = hourly.body.data.datas[0];
      const dailyAttributes = daily.body.data.attrs;
      const hourlyAttributes = hourly.body.data.attrs;
      const twelveAttributes = twelve.body.data.attrs;
      const gardenSource = registry.find((item) => item.id === gardenId);
      const hourlyPredictionTime = hourlyAttributes.predictionTime;
      if (!gardenSource || !dailyPoint || !hourlyPoint || !twelvePoint || !hourlyPredictionTime) throw new Error(`Garden ${gardenId} is missing an approved source identity or hourly prediction time.`);
      const expectedCoordinate = `${Number(gardenSource.Lon)}, ${Number(gardenSource.Lat)}`;
      await expect(gardenSelector).toHaveValue(String(gardenId));
      await expect(page.getByRole('heading', { name: `${gardenId} · ${gardenSource.stationname.trim()}` })).toBeVisible();
      const coordinate = await page.locator('.garden-coordinates strong').innerText();
      expect(coordinate).toBe(expectedCoordinate);
      expect(Number(dailyPoint.lon)).toBe(Number(gardenSource.Lon));
      expect(Number(dailyPoint.lat)).toBe(Number(gardenSource.Lat));
      expect(Number(hourlyPoint.lon)).toBe(Number(gardenSource.Lon));
      expect(Number(hourlyPoint.lat)).toBe(Number(gardenSource.Lat));
      const forecastPanel = page.getByRole('region', { name: '五天预报与天气风险' });
      const hourlyPanel = page.getByRole('region', { name: '逐小时预报' });
      const dailySourceLine = await forecastPanel.locator('.source-time').innerText();
      const hourlySourceLine = await hourlyPanel.locator('.source-time').innerText();
      expect(dailySourceLine).toContain(`起报时间 ${dailyAttributes.predictionTime}`);
      expect(hourlySourceLine).toContain(`起报时间 ${hourlyAttributes.predictionTime}`);
      await expect(hourlyPanel.getByLabel('逐小时起报时间')).toHaveValue(hourlyPredictionTime.replace(' ', 'T').slice(0, 16));
      expect(twelveAttributes.predictionTime).toBe(dailyAttributes.predictionTime);
      expect(twelveAttributes.beginTime).toBe(dailyAttributes.beginTime);
      expect(twelveAttributes.endTime).toBe(dailyAttributes.endTime);
      const actual = await page.locator('.forecast-day').evaluateAll((elements) => elements.map((element) => ({
        sourceIndex: Number((element as HTMLElement).dataset.sourceIndex),
        sourceTime: (element as HTMLElement).dataset.sourceTime,
        values: [...element.querySelectorAll('.day-values strong')].map((value) => value.textContent?.trim() ?? ''),
        risks: [...element.querySelectorAll<HTMLElement>('.risk-chip')].map((chip) => ({ id: chip.dataset.risk, value: chip.dataset.riskValue })),
        weatherSlots: [...element.querySelectorAll<HTMLElement>('.day-weather-slots [data-source-index]')].map((slot) => ({
          sourceIndex: Number(slot.dataset.sourceIndex), sourceTime: slot.dataset.sourceTime, label: slot.textContent?.trim() ?? '',
        })),
      })));
      expect(actual).toHaveLength(5);
      const riskFields = [
        ['freeze', 'tea_freeze24_value'],
        ['drought', 'tea_drought24_value'],
        ['highTemp', 'tea_hightemp24_value'],
        ['rainy', 'tea_rainy24_value'],
      ] as const;
      const slots = [];
      const weatherPairs = [];
      for (let index = 0; index < 5; index += 1) {
        const day = actual[index];
        if (!day || !dailyPoint) throw new Error(`Garden ${gardenId} daily fixture has no point at index ${index}.`);
        const sourceTime = plusHours(dailyAttributes.beginTime ?? '', index * 24);
        const expectedValues = [
          `${fieldValue((dailyPoint.airtemp_min_24h_value as unknown[])[index])} / ${fieldValue((dailyPoint.airtemp_max_24h_value as unknown[])[index])} ℃`,
          `${fieldValue((dailyPoint['10uv24_speed_value'] as unknown[])[index])} m/s / ${fieldValue((dailyPoint['10uv24_power_value'] as unknown[])[index])}`,
          `${fieldValue((dailyPoint['10uv24_dir_desc_value'] as unknown[])[index])} / ${fieldValue((dailyPoint['10uv24_dir_value'] as unknown[])[index])}`,
        ];
        const expectedRisks = riskFields.map(([id, field]) => ({
          id,
          value: (dailyPoint[field] as unknown[])[index] === null ? 'null' : String((dailyPoint[field] as unknown[])[index]),
        }));
        expect(day.sourceIndex).toBe(index);
        expect(day.sourceTime).toBe(sourceTime);
        expect(day.values).toEqual(expectedValues);
        expect(day.risks).toEqual(expectedRisks);
        slots.push({ gardenId, index, sourceTime, expectedValues, renderedValues: day.values, expectedRisks, renderedRisks: day.risks, matched: true });

        const expectedWeather = [0, 1].map((half) => {
          const sourceIndex = index * 2 + half;
          const slotTime = plusHours(dailyAttributes.beginTime ?? '', sourceIndex * 12);
          return { sourceIndex, sourceTime: slotTime, label: `${hourLabel(slotTime)} ${String((twelvePoint?.weatherdesc_max_12h_value as unknown[])[sourceIndex])}` };
        });
        expect(day.weatherSlots).toEqual(expectedWeather);
        weatherPairs.push({ gardenId, dayIndex: index, expected: expectedWeather, rendered: day.weatherSlots, matched: true });
      }
      records.push({
        gardenId,
        sourceIdentity: { registryId: gardenSource.id, registryName: gardenSource.stationname.trim(), registryCoordinate: expectedCoordinate, dailyForecastCoordinate: [dailyPoint.lon, dailyPoint.lat], hourlyForecastCoordinate: [hourlyPoint.lon, hourlyPoint.lat] },
        renderedGardenCoordinate: coordinate,
        predictionTime: dailyAttributes.predictionTime,
        renderedDailySourceLine: dailySourceLine,
        renderedHourlySourceLine: hourlySourceLine,
        expectedHourlyInput: hourlyPredictionTime.replace(' ', 'T').slice(0, 16),
        twelveHourAttributes: twelveAttributes,
        dailyFixtureSHA256: sha256(fileURLToPath(new URL(`../../fixtures/forecasts/${gardenId}-daily.json`, import.meta.url))),
        hourlyFixtureSHA256: sha256(fileURLToPath(new URL(`../../fixtures/forecasts/${gardenId}-hourly.json`, import.meta.url))),
        twelveHourFixtureSHA256: sha256(fileURLToPath(new URL(`../../fixtures/forecasts/${gardenId}-twelve-hour.json`, import.meta.url))),
        hourlyPointCount: (hourly.body.data.datas[0]?.t2m_value as unknown[]).length,
        dailySlots: slots,
        twelveHourPairs: weatherPairs,
      });
    }
    expect(records).toHaveLength(8);
    expect(records.flatMap((garden) => garden.dailySlots as unknown[])).toHaveLength(40);
    expect(records.flatMap((garden) => garden.twelveHourPairs as unknown[])).toHaveLength(40);
    writeEvidence('daily-forecast-source-vs-rendered.json', {
      evidenceType: 'browser source-vs-rendered exact comparison',
      verificationType: 'headless Chromium browser DOM vs approved local fixture source; not unit or SSR evidence',
      gardens: records,
      dailySlotCount: 40,
      twelveHourPairCount: 80,
      note: 'Every garden identity, displayed registry coordinate, forecast point coordinate, daily source-time line, hourly source-time line and hourly time input were compared with the corresponding approved per-garden fixture attributes; every rendered five-day row was compared field-by-field, and 12-hour slot labels/source-times were paired to the fixture. One normal hourly forecast sample exists per garden; the second normal same-garden time subcase was not created.',
    });
    expect(attempts).toEqual([]);
  } finally {
    await context.close();
  }
});

test('first unique visible reachable registered marker is selected by ordinary input without map movement', async ({ browser }) => {
  const { context, page, attempts } = await openApp(browser);
  try {
    await page.getByRole('combobox', { name: '地图区域' }).selectOption('wuyishan');
    const map = namedMapCanvas(page);
    const mapBounds = await map.boundingBox();
    if (!mapBounds) throw new Error('Map viewport is missing.');
    const viewBefore = await map.evaluate((element) => ({ center: element.getAttribute('data-map-center'), zoom: element.getAttribute('data-map-zoom') }));
    const gardenSelector = page.getByRole('combobox', { name: '选择茶园' });
    const selectedId = Number(await gardenSelector.inputValue());
    const optionLabels = await gardenSelector.locator('option').evaluateAll((elements) => elements.map((element) => ({
      id: Number((element as HTMLOptionElement).value), name: element.textContent?.trim() ?? '',
    })));
    const candidates = [];
    let chosen: { id: number; name: string; method: 'pointer' | 'keyboard'; pointerTrial: string } | undefined;
    for (const id of gardenOrder) {
      if (id === selectedId) { candidates.push({ id, decision: 'skip-current-garden' }); continue; }
      const marker = map.getByRole('button', { name: new RegExp(`^茶园 ${id} ·`) });
      const count = await marker.count();
      if (count !== 1) { candidates.push({ id, count, decision: 'skip-not-unique' }); continue; }
      const box = await marker.boundingBox();
      if (!box || box.x + box.width <= mapBounds.x || box.x >= mapBounds.x + mapBounds.width
        || box.y + box.height <= mapBounds.y || box.y >= mapBounds.y + mapBounds.height) {
        candidates.push({ id, decision: 'skip-outside-current-map-viewport' });
        continue;
      }
      const name = await marker.getAttribute('aria-label') ?? '';
      let pointerTrial = 'receives-pointer-events';
      try {
        await marker.click({ trial: true, timeout: 1500 });
        await marker.click({ timeout: 3000 });
        chosen = { id, name, method: 'pointer', pointerTrial };
      } catch (error) {
        pointerTrial = error instanceof Error ? error.message.split('\n')[0] ?? 'pointer-trial-failed' : 'pointer-trial-failed';
        await marker.focus();
        await expect(marker).toBeFocused();
        await marker.press('Enter');
        chosen = { id, name, method: 'keyboard', pointerTrial };
      }
      candidates.push({ id, count, withinCurrentMapViewport: true, pointerTrial, method: chosen.method, decision: 'selected-first-unique-reachable' });
      break;
    }
    expect(chosen).toBeDefined();
    if (!chosen) throw new Error('No unique visible marker could be activated through ordinary pointer or keyboard input.');
    await expect(gardenSelector).toHaveValue(String(chosen.id));
    await expect(page.getByRole('heading', { name: new RegExp(`^${chosen.id} ·`) })).toBeVisible();
    await expect(map.getByRole('button', { name: chosen.name, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(map).toHaveAttribute('data-map-center', viewBefore.center ?? '');
    await expect(map).toHaveAttribute('data-map-zoom', viewBefore.zoom ?? '');
    const after = await page.evaluate(() => ({
      gardenId: Number((document.querySelector('#garden-select') as HTMLSelectElement).value),
      panelTitle: document.querySelector('#garden-title')?.textContent?.trim() ?? '',
      coordinate: document.querySelector('.garden-coordinates strong')?.textContent?.trim() ?? '',
      mapCenter: document.querySelector('.local-leaflet-map')?.getAttribute('data-map-center') ?? '',
      mapZoom: document.querySelector('.local-leaflet-map')?.getAttribute('data-map-zoom') ?? '',
    }));
    const selectedOption = optionLabels.find((option) => option.id === chosen?.id);
    expect(selectedOption).toBeDefined();
    writeEvidence('marker-interaction.json', {
      selectedId: chosen.id,
      selectedAccessibleName: chosen.name,
      selectedOption: selectedOption?.name,
      inputMethod: chosen.method,
      pointerTrial: chosen.pointerTrial,
      candidateSelectionProcess: candidates,
      panelTitle: after.panelTitle,
      registeredCoordinates: after.coordinate,
      currentGardenSelector: after.gardenId,
      mapViewBefore: viewBefore,
      mapViewAfter: { center: after.mapCenter, zoom: after.mapZoom },
      syntheticDataUsed: false,
    });
    expect(attempts).toEqual([]);
  } finally {
    await context.close();
  }
});

test('typed synthetic adapter parser errors and operator-released late responses stay panel-local', async ({ browser }) => {
  const result: Record<string, unknown>[] = [];
  for (const scenario of ['http-error', 'business-error', 'invalid-source', 'empty', 'timeout'] as const) {
    const { context, page, attempts } = await openApp(browser, { scenario });
    try {
      if (scenario === 'empty') {
        await expect(page.locator('.observation-panel .state-empty')).toContainText('暂无数据');
        await expect(page.locator('.hourly-panel .state-empty')).toContainText('暂无数据');
        const unaffectedDaily = await assertDailyPanelOwnsGarden(page, 79);
        result.push({ scenario, syntheticClonedFixture: true, observed: ['observation:empty', 'hourly:empty'], adapterParserUsed: true, unaffectedPanelStillOwnsGarden: unaffectedDaily });
      } else {
        await page.getByRole('combobox', { name: '选择茶园' }).selectOption('62');
        await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
        if (scenario === 'http-error') await expect(page.locator('.hourly-panel .state-error')).toContainText('HTTP 503');
        if (scenario === 'business-error') await expect(page.locator('.hourly-panel .state-error')).toContainText('业务接口返回代码 E1');
        if (scenario === 'invalid-source') await expect(page.locator('.five-day-panel .state-invalid-source')).toContainText('源数据格式无效');
        if (scenario === 'timeout') {
          await expect(page.locator('.hourly-panel .state-timeout')).toContainText('请求超时');
          await expect(page.locator('.observation-panel .state-timeout')).toContainText('请求超时');
        }
        const panelOwnership = {
          daily: scenario === 'invalid-source' ? { status: 'invalid-source' } : await assertDailyPanelOwnsGarden(page, 62),
          hourly: scenario === 'http-error' || scenario === 'business-error' || scenario === 'timeout' ? { status: scenario } : await assertHourlyPanelOwnsGarden(page, 62),
          observation: scenario === 'timeout' ? { status: 'timeout' } : await assertObservationPanelOwnsGarden(page, 62),
        };
        result.push({ scenario, gardenId: 62, renderedPanelStatus: scenario, panelOwnership, syntheticClonedFixture: true, adapterParserUsed: scenario !== 'timeout', readiness: await page.locator('.app-frame').getAttribute('data-visual-ready') });
      }
      expect(attempts).toEqual([]);
    } finally {
      await context.close();
    }
  }

  for (const scenario of ['late-success', 'late-failure'] as const) {
    const { context, page, attempts } = await openApp(browser, { scenario });
    try {
      await page.getByRole('combobox', { name: '选择茶园' }).selectOption('77');
      const status = page.locator('[data-test-harness-state="true"]');
      await expect(status).toHaveAttribute('data-pending-count', '3');
      const pendingBeforeSwitch = await status.getAttribute('data-timeline');
      await page.getByRole('combobox', { name: '选择茶园' }).selectOption('62');
      await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
      const currentBeforeRelease = {
        selectedId: await page.getByRole('combobox', { name: '选择茶园' }).inputValue(),
        daily: await assertDailyPanelOwnsGarden(page, 62),
        hourly: await assertHourlyPanelOwnsGarden(page, 62),
        observation: await assertObservationPanelOwnsGarden(page, 62),
      };
      await expect(page.getByRole('region', { name: '五天预报与天气风险' }).locator('.source-time')).toContainText('2026-10-22 08:00:00');
      await expect(page.getByRole('region', { name: '逐小时预报' }).locator('.source-time')).toContainText('2026-10-22 20:00:00');
      await page.getByRole('button', { name: scenario === 'late-success' ? '释放77迟到成功' : '释放77迟到失败' }).click();
      await expect(status).toHaveAttribute('data-pending-count', '0');
      await expect(status).toHaveAttribute('data-completed-count', '3');
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const currentAfterRelease = {
        selectedId: await page.getByRole('combobox', { name: '选择茶园' }).inputValue(),
        daily: await assertDailyPanelOwnsGarden(page, 62),
        hourly: await assertHourlyPanelOwnsGarden(page, 62),
        observation: await assertObservationPanelOwnsGarden(page, 62),
      };
      expect(currentAfterRelease).toEqual(currentBeforeRelease);
      result.push({ scenario, timelineBeforeRelease: pendingBeforeSwitch, timelineAfterRelease: await status.getAttribute('data-timeline'), currentBeforeRelease, currentAfterRelease, staleCommitObserved: false, releaseWasOperatorControlled: true });
      expect(attempts).toEqual([]);
    } finally {
      await context.close();
    }
  }
  writeEvidence('request-and-commit-timeline.json', result);
});

test('all eight selectors, marker identities, repeated selection, and F9271 observations stay garden-owned', async ({ browser }) => {
  const { context, page, attempts } = await openApp(browser);
  try {
    const sourceRegistry = localJSON<{ body: { data: { Rows: { id: number; stationname: string; stationcode: string; Lon: string; Lat: string }[] } } }>('registry.json').body.data.Rows;
    const fixedContent = localJSON<{
      introductions: { id: number; stationname: string; text: string }[];
      teaCalendar: { id: number; TeaGrowingPeriod: string; Period: string; TeaAffair: string; WeatherCharacteristics: string; SolarTerms: string; BeginTime: string; EndTime: string }[];
      activeTeaStageId: number;
      riskGuides: { id: number; disaster: string; text: string }[];
    }>('content/fixed-content.json');
    const gardenSelector = page.getByRole('combobox', { name: '选择茶园' });
    const selectorOptions = await gardenSelector.getByRole('option').evaluateAll((options) => options.map((option) => ({
      id: Number((option as HTMLOptionElement).value), name: option.textContent?.trim() ?? '',
    })));
    expect(selectorOptions.map((option) => option.id)).toEqual([...gardenOrder]);
    expect(selectorOptions.map((option) => option.name)).toEqual(sourceRegistry.map((garden) => `${garden.id} · ${garden.stationname.trim()}`));
    const map = namedMapCanvas(page);
    const markerIdentity = await map.getByRole('button', { name: /^茶园 \d+ ·/ }).evaluateAll((elements) => elements.map((element) => ({
      id: Number((element as HTMLElement).dataset.gardenId), accessibleName: element.getAttribute('aria-label'),
    })).sort((left, right) => left.id - right.id));
    expect(markerIdentity.map((marker) => marker.id).sort((left, right) => gardenOrder.indexOf(left as typeof gardenOrder[number]) - gardenOrder.indexOf(right as typeof gardenOrder[number]))).toEqual([...gardenOrder]);
    expect(markerIdentity.map((marker) => marker.accessibleName ?? '').sort((left, right) => {
      const leftId = Number(left.match(/^茶园 (\d+)/)?.[1]);
      const rightId = Number(right.match(/^茶园 (\d+)/)?.[1]);
      return gardenOrder.indexOf(leftId as typeof gardenOrder[number]) - gardenOrder.indexOf(rightId as typeof gardenOrder[number]);
    })).toEqual(sourceRegistry.map((garden) => `茶园 ${garden.id} · ${garden.stationname.trim()}`).sort((left, right) => {
      const leftId = Number(left.match(/^茶园 (\d+)/)?.[1]);
      const rightId = Number(right.match(/^茶园 (\d+)/)?.[1]);
      return gardenOrder.indexOf(leftId as typeof gardenOrder[number]) - gardenOrder.indexOf(rightId as typeof gardenOrder[number]);
    }));
    const duplicateStation = sourceRegistry.filter((garden) => garden.stationcode === 'F9271').map((garden) => garden.id);
    expect(duplicateStation).toEqual([75, 62]);

    const guideRegion = page.getByRole('region', { name: '灾害风险防范指南' });
    await guideRegion.getByRole('button', { name: '查看全部 5 项防范指南', exact: true }).click();
    const readGuides = () => guideRegion.locator('.guide-item').evaluateAll((elements) => elements.map((element) => ({
      disaster: element.querySelector('h4')?.textContent?.trim() ?? '',
      text: element.querySelector('p')?.textContent?.trim() ?? '',
    })));
    const expectedGuides = fixedContent.riskGuides.map(({ disaster, text }) => ({ disaster, text }));
    expect(await readGuides()).toEqual(expectedGuides);

    const calendarRegion = page.getByRole('region', { name: '当前茶事' });
    await calendarRegion.getByRole('button', { name: '查看完整14阶段茶事日历', exact: true }).click();
    const readCalendar = () => calendarRegion.locator('.calendar-stage').evaluateAll((elements) => elements.map((element) => {
      const paragraphs = [...element.querySelectorAll('p')].map((paragraph) => paragraph.textContent?.trim() ?? '');
      return {
        id: Number((element as HTMLElement).dataset.stageId),
        teaGrowingPeriod: element.querySelector('.stage-title strong')?.textContent?.trim() ?? '',
        period: element.querySelector('.stage-title span')?.textContent?.trim() ?? '',
        teaAffair: paragraphs[0]?.replace(/^农事/, '') ?? '',
        weatherCharacteristics: paragraphs[1]?.replace(/^天气/, '') ?? '',
        solarTerms: paragraphs[2]?.replace(/^节气/, '') ?? '',
        dateRange: element.querySelector('small')?.textContent?.trim() ?? '',
      };
    }));
    const expectedCalendar = fixedContent.teaCalendar.map((stage) => ({
      id: stage.id, teaGrowingPeriod: stage.TeaGrowingPeriod, period: stage.Period,
      teaAffair: stage.TeaAffair, weatherCharacteristics: stage.WeatherCharacteristics, solarTerms: stage.SolarTerms,
      dateRange: `${stage.BeginTime} — ${stage.EndTime}`,
    }));
    expect(await readCalendar()).toEqual(expectedCalendar);
    const calendarDate = await page.evaluate(() => { const now = new Date(); const month = now.getMonth() + 1; const day = month === 2 && now.getDate() === 29 ? 28 : now.getDate(); return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`; });
    const expectedStage = fixedContent.teaCalendar.find((stage) => stage.BeginTime.slice(0, 5) <= calendarDate && calendarDate <= stage.EndTime.slice(0, 5));
    expect(await calendarRegion.locator('.current-stage-card').getAttribute('data-stage-id')).toBe(String(expectedStage?.id));

    const mapViewBeforeSelections = await map.evaluate((element) => [element.getAttribute('data-map-center'), element.getAttribute('data-map-zoom')]);
    const gardenStates: Record<string, unknown>[] = [];
    for (const gardenId of gardenOrder) {
      const source = sourceRegistry.find((garden) => garden.id === gardenId);
      if (!source) throw new Error(`Garden ${gardenId} is absent from the registry fixture.`);
      await gardenSelector.selectOption(String(gardenId));
      await expect(gardenSelector).toHaveValue(String(gardenId));
      await expect(page.getByRole('heading', { name: `${gardenId} · ${source.stationname.trim()}` })).toBeVisible();
      const coordinate = await page.locator('.garden-coordinates strong').innerText();
      expect(coordinate).toBe(`${Number(source.Lon)}, ${Number(source.Lat)}`);
      const introductionSource = fixedContent.introductions.find((item) => item.id === gardenId);
      if (!introductionSource) throw new Error(`Fixed content does not include garden ${gardenId}.`);
      const introductionRegion = page.getByRole('region', { name: `${gardenId} · ${introductionSource.stationname.trim()}`, exact: true });
      const introductionDisclosure = introductionRegion.getByRole('button', { name: '查看完整茶园简介', exact: true });
      await introductionDisclosure.click();
      const introductionText = await introductionRegion.locator('.garden-introduction').innerText();
      expect(introductionText).toBe(introductionSource.text);
      await introductionDisclosure.click();
      expect(await readGuides()).toEqual(expectedGuides);
      expect(await readCalendar()).toEqual(expectedCalendar);
      await expect(page.getByRole('img', { name: 'PHOTO_UNAVAILABLE：茶园照片来源不可用' })).toBeVisible();
      await expect(map).toHaveAttribute('data-map-center', mapViewBeforeSelections[0] ?? '');
      await expect(map).toHaveAttribute('data-map-zoom', mapViewBeforeSelections[1] ?? '');
      gardenStates.push({ id: gardenId, name: source.stationname.trim(), coordinate, introductionText, selectedOption: await gardenSelector.inputValue(), markerCount: await map.getByRole('button', { name: /^茶园 \d+ ·/ }).count(), fixedRiskGuideUnchanged: true, fixedTeaCalendarUnchanged: true });

      if (gardenId === 75 || gardenId === 62) {
        const expected = localJSON<{ body: { data: { fieldNames: string[]; fieldValues: (string | number | null)[][] } } }>(`observations/${source.stationcode}.json`).body.data;
        const values = expected.fieldValues[0];
        if (!values) throw new Error(`Observation fixture ${source.stationcode} has no row.`);
        const sourceFields = new Map(expected.fieldNames.map((field, index) => [field, values[index]]));
        const observation = page.getByRole('region', { name: '实况监测' });
        await expect(observation.locator('.observation-grid')).toHaveAttribute('data-station', source.stationcode);
        const rendered = await observation.locator('.observation-metric').evaluateAll((metrics) => metrics.map((metric) => ({
          field: metric.querySelector<HTMLElement>('strong')?.dataset.sourceField ?? '',
          value: metric.querySelector<HTMLElement>('strong')?.firstChild?.textContent?.trim() ?? '',
          time: metric.querySelector('small')?.textContent?.trim() ?? '',
        })));
        const bindings = [
          ['airtemp_current_value', 'airtemp_current_happenTime'],
          ['rh_current_value', 'rh_current_happenTime'],
          ['vis_min_1h_value', 'vis_min_1h_happenTime'],
          ['wind_current_dir_value', 'wind_current_happenTime'],
          ['wind_current_speed_value', 'wind_current_happenTime'],
          ['wind_current_power_value', 'wind_current_happenTime'],
          ['rain_sum_1h_value', 'rain_sum_1h_beginTime'],
        ] as const;
        const expectedRendered = bindings.map(([field, timeField]) => {
          const value = sourceFields.get(field);
          const time = field === 'rain_sum_1h_value'
            ? (sourceFields.get('rain_sum_1h_beginTime') && sourceFields.get('rain_sum_1h_endTime') ? `${sourceFields.get('rain_sum_1h_beginTime')} — ${sourceFields.get('rain_sum_1h_endTime')}` : null)
            : sourceFields.get(timeField);
          return { field, value: value === null ? '—' : String(value), time: time === null || time === undefined || time === '' ? '源时次未提供' : String(time) };
        });
        expect(rendered).toEqual(expectedRendered);
        gardenStates[gardenStates.length - 1] = { ...(gardenStates[gardenStates.length - 1] as Record<string, unknown>), observationFixture: `observations/${source.stationcode}.json`, observationRows: rendered, allMatched: true };
      }
    }

    await gardenSelector.selectOption('75');
    const beforeRepeated = {
      selectedId: await gardenSelector.inputValue(),
      title: await page.getByRole('heading', { name: /^75 ·/ }).innerText(),
      coordinate: await page.locator('.garden-coordinates strong').innerText(),
      sourceTime: await page.getByRole('region', { name: '五天预报与天气风险' }).locator('.source-time').innerText(),
      mapView: await map.evaluate((element) => [element.getAttribute('data-map-center'), element.getAttribute('data-map-zoom')]),
    };
    await gardenSelector.selectOption('75');
    const afterRepeated = {
      selectedId: await gardenSelector.inputValue(),
      title: await page.getByRole('heading', { name: /^75 ·/ }).innerText(),
      coordinate: await page.locator('.garden-coordinates strong').innerText(),
      sourceTime: await page.getByRole('region', { name: '五天预报与天气风险' }).locator('.source-time').innerText(),
      mapView: await map.evaluate((element) => [element.getAttribute('data-map-center'), element.getAttribute('data-map-zoom')]),
    };
    expect(afterRepeated).toEqual(beforeRepeated);
    writeEvidence('selector-and-observation-identity.json', {
      verificationType: 'headless Chromium DOM and application interaction vs approved registry/observation fixtures',
      selectorOptions, markerIdentity, duplicateStationCode: { stationCode: 'F9271', distinctGardenIds: duplicateStation },
      fixedContentIdentity: { sourceFile: 'fixtures/content/fixed-content.json', riskGuides: expectedGuides, calendarRows: expectedCalendar.length, calendarMatchesSource: true, activeTeaStageId: fixedContent.activeTeaStageId },
      gardenStates, repeatedId75: { before: beforeRepeated, after: afterRepeated }, syntheticDataUsed: false,
    });
    expect(attempts).toEqual([]);
  } finally {
    await context.close();
  }
});

test('default, reload, and new-tab state do not restore a prior garden or unpaired rain time', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const attempts = await guardContext(context);
  const page = await context.newPage();
  try {
    await page.goto('/#/monitoring');
    await expect(page.getByRole('heading', { name: '南平·茶叶气象' })).toBeVisible();
    await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
    const mapPanel = page.getByRole('region', { name: '茶园监测地图' });
    const gardenSelector = page.getByRole('combobox', { name: '选择茶园' });
    const regionSelector = page.getByRole('combobox', { name: '地图区域' });
    const weatherProduct = page.getByRole('combobox', { name: '天气格网产品' });
    const indexProduct = page.getByRole('combobox', { name: '茶园指数' });
    const initialTimes = {
      rainOrigin: await mapPanel.getByRole('group', { name: '地图产品时间控件' }).getByLabel('天气格网起报时间').inputValue(),
      rainValid: await mapPanel.getByRole('group', { name: '地图产品时间控件' }).getByLabel('天气格网有效窗口起点').inputValue(),
      rainStatus: await mapPanel.locator('.map-product-status:not(.index-status)').evaluate((element) => element.textContent?.trim() ?? ''),
      rainSourceHash: await mapPanel.getAttribute('data-source-hash'),
      rainTimeStatus: await mapPanel.getAttribute('data-time-status'),
    };
    await expect(gardenSelector).toHaveValue('79');
    await expect(regionSelector).toHaveValue('nanping');
    await expect(weatherProduct).toHaveValue('rain');
    await expect(indexProduct).toHaveValue('making');
    await expect(mapPanel.locator('.map-product-status:not(.index-status)')).toContainText('有效窗口关系未核实');
    expect(initialTimes.rainSourceHash).toBe('');

    await gardenSelector.selectOption('62');
    await regionSelector.selectOption('wuyishan');
    await weatherProduct.selectOption('tmax24');
    await mapPanel.getByRole('group', { name: '地图产品时间控件' }).getByLabel('天气格网有效窗口起点').fill('2099-01-01T00:00');
    const beforeReload = {
      garden: await gardenSelector.inputValue(), region: await regionSelector.inputValue(), weatherProduct: await weatherProduct.inputValue(),
      indexProduct: await indexProduct.inputValue(), originTime: await mapPanel.getByLabel('天气格网起报时间').inputValue(),
      validTime: await mapPanel.getByLabel('天气格网有效窗口起点').inputValue(),
    };
    const tableRegionBeforeReturn = page.getByRole('region', { name: '逐小时预报表，可横向和纵向滚动' });
    await tableRegionBeforeReturn.scrollIntoViewIfNeeded();
    const tableBounds = await tableRegionBeforeReturn.boundingBox();
    if (!tableBounds) throw new Error('Hourly table scroll region is not visible before returning to garden 79.');
    await page.mouse.move(tableBounds.x + Math.min(30, tableBounds.width / 2), tableBounds.y + Math.min(30, tableBounds.height / 2));
    await page.mouse.wheel(1200, 1200);
    const readTableScroll = () => tableRegionBeforeReturn.evaluate((root) => [...root.querySelectorAll<HTMLElement>('.vxe-table--body-inner-wrapper')].map((element) => ({
      left: element.scrollLeft, top: element.scrollTop,
    })));
    await expect.poll(async () => (await readTableScroll()).some((position) => position.left > 0 && position.top > 0)).toBe(true);
    const beforeGardenReturnScroll = await readTableScroll();
    await gardenSelector.selectOption('79');
    await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
    const selectedDefaultGardenPanels = {
      selectedId: await gardenSelector.inputValue(),
      daily: await assertDailyPanelOwnsGarden(page, 79),
      hourly: await assertHourlyPanelOwnsGarden(page, 79),
      observation: await assertObservationPanelOwnsGarden(page, 79),
      scroll: await readTableScroll(),
    };
    expect(selectedDefaultGardenPanels.selectedId).toBe('79');
    expect(selectedDefaultGardenPanels.scroll.every((position) => position.left === 0 && position.top === 0)).toBe(true);
    await page.reload();
    await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
    await expect(gardenSelector).toHaveValue('79');
    await expect(regionSelector).toHaveValue('nanping');
    await expect(weatherProduct).toHaveValue('rain');
    await expect(indexProduct).toHaveValue('making');
    const scrollRegion = page.getByRole('region', { name: '逐小时预报表，可横向和纵向滚动' });
    const reloadScroll = await scrollRegion.evaluate((root) => [...root.querySelectorAll<HTMLElement>('.vxe-table--body-inner-wrapper')].map((element) => [element.scrollLeft, element.scrollTop]));
    expect(reloadScroll.every(([left, top]) => left === 0 && top === 0)).toBe(true);

    const newTab = await context.newPage();
    await newTab.goto('/#/monitoring');
    await expect(newTab.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
    await expect(newTab.getByRole('combobox', { name: '选择茶园' })).toHaveValue('79');
    await expect(newTab.getByRole('combobox', { name: '地图区域' })).toHaveValue('nanping');
    const storage = await newTab.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }));
    expect(storage.local).not.toContain('selectedGardenId');
    expect(storage.session).not.toContain('selectedGardenId');
    writeEvidence('initial-reload-new-tab.json', {
      initialDefault: { gardenId: 79, region: 'nanping', weatherProduct: 'rain', indexProduct: 'making', mapTimes: initialTimes,
        fullDefaultStartAndPairedValidTime: 'BLOCK_no_approved_rain_validWindow_pair', visualReady: true },
      preReloadChangedState: beforeReload,
      beforeReloadTableScroll: beforeGardenReturnScroll,
      selectedDefaultGardenPanels,
      afterReload: { gardenId: await gardenSelector.inputValue(), region: await regionSelector.inputValue(), weatherProduct: await weatherProduct.inputValue(), indexProduct: await indexProduct.inputValue(), tableScroll: reloadScroll },
      afterNewTab: { gardenId: await newTab.getByRole('combobox', { name: '选择茶园' }).inputValue(), region: await newTab.getByRole('combobox', { name: '地图区域' }).inputValue(), storage },
      priorGardenRestored: false, syntheticDataUsed: false,
    });
    expect(attempts).toEqual([]);
  } finally {
    await context.close();
  }
});

test('page clock advances independently while approved sample values and source times remain fixed', async ({ browser }) => {
  const { context, page, attempts } = await openApp(browser);
  try {
    const capture = async () => ({
      clockDate: await page.locator('.clock-date').innerText(),
      clockTime: await page.locator('.clock-time').innerText(),
      daily: await page.getByRole('region', { name: '五天预报与天气风险' }).innerText(),
      hourly: await page.getByRole('region', { name: '逐小时预报', exact: true }).innerText(),
      observation: await page.locator('.observation-grid').innerText(),
      mapProducts: await page.getByRole('region', { name: '茶园监测地图' }).evaluate((element) => ({
        weatherProduct: element.getAttribute('data-weather-product'),
        weatherOrigin: element.getAttribute('data-origin-time'),
        weatherValid: element.getAttribute('data-valid-time'),
        indexProduct: element.getAttribute('data-index-product'),
        indexOrigin: element.getAttribute('data-index-origin-time'),
        indexValid: element.getAttribute('data-index-valid-time'),
      })),
    });
    const before = await capture();
    await expect.poll(() => page.locator('.clock-time').innerText(), { timeout: 4_000 }).not.toBe(before.clockTime);
    const after = await capture();
    expect(after.clockTime).not.toBe(before.clockTime);
    expect({ daily: after.daily, hourly: after.hourly, observation: after.observation, mapProducts: after.mapProducts })
      .toEqual({ daily: before.daily, hourly: before.hourly, observation: before.observation, mapProducts: before.mapProducts });
    const currentPanelText = await page.locator('.app-frame').innerText();
    expect(currentPanelText).not.toMatch(/实时更新|最新数据|刚刚更新/);
    writeEvidence('clock-independent-static-samples.json', {
      verificationType: 'headless Chromium live-clock browser comparison across a real clock tick',
      before, after,
      clockAdvancedIndependently: true,
      sampledValuesAndSourceTimesUnchanged: true,
      freshnessClaimShown: false,
      appOutboundCount: attempts.length,
      syntheticDataUsed: false,
    });
    expect(attempts).toEqual([]);
  } finally {
    await context.close();
  }
});

test('keyboard Tab, Enter, arrows, and Space record application control outcomes', async ({ browser }) => {
  const { context, page, attempts } = await openApp(browser);
  try {
    const keyboardTrace: { control: string; key: string; value: string | null; focused: boolean }[] = [];
    const recordKey = async (control: string, key: string, target: Locator) => {
      await page.keyboard.press(key);
      keyboardTrace.push({ control, key, value: await target.inputValue(), focused: await target.evaluate((element) => element === document.activeElement) });
    };
    const recordTypeahead = async (control: string, text: string, target: Locator) => {
      await page.keyboard.type(text);
      keyboardTrace.push({ control, key: `typeahead:${text}`, value: await target.inputValue(), focused: await target.evaluate((element) => element === document.activeElement) });
    };
    await page.keyboard.press('Tab');
    const moduleLink = page.getByRole('navigation', { name: '当前模块' }).getByRole('link', { name: '监测预报', exact: true });
    await expect(moduleLink).toBeFocused();
    const moduleEntryBefore = {
      href: await moduleLink.getAttribute('href'),
      route: new URL(page.url()).hash,
      gardenId: await page.getByRole('combobox', { name: '选择茶园' }).inputValue(),
    };
    await page.keyboard.press('Enter');
    await expect(moduleLink).toBeFocused();
    await expect(page.getByRole('heading', { name: '南平·茶叶气象' })).toBeVisible();
    const moduleEntryAfter = {
      href: await moduleLink.getAttribute('href'),
      route: new URL(page.url()).hash,
      gardenId: await page.getByRole('combobox', { name: '选择茶园' }).inputValue(),
    };
    expect(moduleEntryAfter).toEqual(moduleEntryBefore);
    keyboardTrace.push({ control: 'current module link', key: 'Enter', value: moduleEntryAfter.route, focused: await moduleLink.evaluate((element) => element === document.activeElement) });
    await page.keyboard.press('Tab');
    const gardenSelector = page.getByRole('combobox', { name: '选择茶园' });
    await expect(gardenSelector).toBeFocused();
    await recordKey('garden selector', 'Space', gardenSelector);
    await recordKey('garden selector', 'ArrowDown', gardenSelector);
    await recordKey('garden selector', 'Enter', gardenSelector);
    if (await gardenSelector.inputValue() !== '77') {
      await recordTypeahead('garden selector', '7', gardenSelector);
      await recordKey('garden selector', 'Enter', gardenSelector);
    }
    writeEvidence('keyboard-selector-trace-diagnostic.json', keyboardTrace);
    await expect(gardenSelector).toHaveValue('77');
    await expect(page.getByRole('heading', { name: /^77 · 南源岭仙茗茶园$/ })).toBeVisible();
    const gardenAfterTypeahead = await gardenSelector.inputValue();

    await page.keyboard.press('Tab');
    const introDisclosure = page.getByRole('region', { name: /^77 · 南源岭仙茗茶园$/ }).getByRole('button', { name: '查看完整茶园简介', exact: true });
    await expect(introDisclosure).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.getByRole('region', { name: /^77 · 南源岭仙茗茶园$/ }).locator('.garden-introduction')).toBeVisible();
    await page.keyboard.press('Tab');
    const calendarDisclosure = page.getByRole('region', { name: '当前茶事' }).getByRole('button', { name: '查看完整14阶段茶事日历', exact: true });
    await expect(calendarDisclosure).toBeFocused();
    await page.keyboard.press('Tab');
    const regionSelector = page.getByRole('combobox', { name: '地图区域' });
    await expect(regionSelector).toBeFocused();
    await expect(gardenSelector).toHaveValue('77');
    const regionBeforeKeyboard = await regionSelector.inputValue();
    await recordKey('region selector', 'ArrowDown', regionSelector);
    await recordKey('region selector', 'Enter', regionSelector);
    const regionAfterKeyboard = await regionSelector.inputValue();
    if (regionAfterKeyboard !== regionBeforeKeyboard) await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');

    await page.keyboard.press('Tab');
    const weatherProduct = page.getByRole('combobox', { name: '天气格网产品' });
    await expect(weatherProduct).toBeFocused();
    const weatherBeforeKeyboard = await weatherProduct.inputValue();
    await recordKey('weather product selector', 'ArrowDown', weatherProduct);
    await recordKey('weather product selector', 'Enter', weatherProduct);
    const weatherAfterKeyboard = await weatherProduct.inputValue();
    if (weatherAfterKeyboard !== weatherBeforeKeyboard) await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
    await page.keyboard.press('Tab');
    const indexProduct = page.getByRole('combobox', { name: '茶园指数' });
    await expect(indexProduct).toBeFocused();
    const indexBeforeKeyboard = await indexProduct.inputValue();
    await recordKey('tea index selector', 'ArrowDown', indexProduct);
    await recordKey('tea index selector', 'Enter', indexProduct);
    const indexAfterKeyboard = await indexProduct.inputValue();
    if (indexAfterKeyboard !== indexBeforeKeyboard) await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');

    await page.keyboard.press('Tab');
    const smartGarden = page.getByRole('checkbox', { name: '智慧茶园' });
    await expect(smartGarden).toBeFocused();
    await page.keyboard.press('Space');
    const map = namedMapCanvas(page);
    await expect(map).toHaveAttribute('data-marker-layer-visible', 'false');
    await page.keyboard.press('Tab');
    const basemap = page.getByRole('checkbox', { name: '本地底图（乡镇边界）' });
    await expect(basemap).toBeFocused();
    await page.keyboard.press('Space');
    await expect(map).toHaveAttribute('data-boundaries-visible', 'false');
    await smartGarden.focus();
    await page.keyboard.press('Space');
    await expect(map.getByRole('button', { name: /^茶园 \d+ ·/ })).toHaveCount(8);

    const registry = localJSON<{ body: { data: { Rows: { id: number; stationname: string }[] } } }>('registry.json').body.data.Rows;
    const garden79 = map.getByRole('button', { name: `茶园 79 · ${registry.find((garden) => garden.id === 79)?.stationname.trim() ?? ''}`, exact: true });
    await garden79.focus();
    await expect(garden79).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(gardenSelector).toHaveValue('79');
    await expect(page.getByRole('heading', { name: /^79 · 武夷山国家气候观象台茶园$/ })).toBeVisible();

    const mapLegend = page.getByRole('group', { name: '地图图例' });
    const legendDisclosure = mapLegend.getByRole('button', { name: /^查看 \d+ 段天气格网色标$/ });
    await expect(legendDisclosure).toHaveCount(1);
    await legendDisclosure.focus();
    await page.keyboard.press('Space');
    await expect(mapLegend.locator('.legend-ranges li')).toHaveCount(6);
    for (const blockedLayer of ['雷达 · BLOCK', '影像 · BLOCK', '地形 · BLOCK']) await expect(page.getByRole('button', { name: blockedLayer, exact: true })).toBeDisabled();

    writeEvidence('keyboard-control-flow.json', {
      verificationType: 'headless Chromium browser keyboard navigation and application-state changes',
      tabOrderChecks: ['module link', 'garden selector', 'garden introduction summary', 'calendar summary', 'map region selector', 'weather product selector', 'index product selector', 'smart garden checkbox', 'basemap checkbox'],
      moduleEntry: { key: 'Enter', before: moduleEntryBefore, after: moduleEntryAfter, currentViewPreserved: true },
      nativeSelectKeyboardOperations: {
        region: { before: regionBeforeKeyboard, keys: ['ArrowDown', 'Enter'], after: regionAfterKeyboard, changed: regionAfterKeyboard !== regionBeforeKeyboard },
        weatherProduct: { before: weatherBeforeKeyboard, keys: ['ArrowDown', 'Enter'], after: weatherAfterKeyboard, changed: weatherAfterKeyboard !== weatherBeforeKeyboard },
        indexProduct: { before: indexBeforeKeyboard, keys: ['ArrowDown', 'Enter'], after: indexAfterKeyboard, changed: indexAfterKeyboard !== indexBeforeKeyboard },
        browserAutomationOutcome: 'Observed values unchanged after ArrowDown+Enter in headless Chromium; additional headed Chromium and isolated Edge diagnostics also did not verify state changes. This does not establish a production control defect.',
        nativeOSInputOutcome: 'BLOCK: CUA offered no standalone Chromium app; the available Edge window contained unrelated user tabs and was not accessed.',
        formalStatus: 'BLOCK_keyboard_state_change_not_verified_for_region_weather_and_index_selects',
      },
      keyboardChanges: { gardenIdTypeahead: gardenAfterTypeahead, region: regionAfterKeyboard, weatherProduct: weatherAfterKeyboard, indexProduct: indexAfterKeyboard, markerLayerToggledOffAndOn: true, basemapToggledOff: true, markerActivatedByEnter: 79, legendExpanded: true, legendRanges: 6 },
      keyboardTrace,
      disabledUnavailableLayers: ['radar', 'imagery', 'terrain'],
      syntheticDataUsed: false,
    });
    expect(attempts).toEqual([]);
  } finally {
    await context.close();
  }
});

test('Leaflet motion clears capture readiness until the settled map has painted', async ({ browser }) => {
  const { context, page, attempts } = await openApp(browser);
  try {
    const map = namedMapCanvas(page);
    const app = page.locator('.app-frame');
    await expect(app).toHaveAttribute('data-visual-ready', 'true');
    const centerBefore = await map.getAttribute('data-map-center');
    await map.focus();
    await expect(map).toBeFocused();
    await map.press('ArrowLeft');
    await expect(map).toHaveAttribute('data-map-motion', 'true');
    await expect(app).toHaveAttribute('data-map-motion', 'true');
    await expect(app).toHaveAttribute('data-visual-ready', 'false');
    await expect(map).toHaveAttribute('data-map-motion', 'false');
    await expect(app).toHaveAttribute('data-visual-ready', 'true');
    const centerAfter = await map.getAttribute('data-map-center');
    expect(centerAfter).not.toBe(centerBefore);
    writeEvidence('map-motion-readiness.json', {
      verificationType: 'headless Chromium browser Leaflet keyboard pan and live app readiness state',
      centerBefore, centerAfter,
      observedSequence: [
        { mapMotion: true, appMapMotion: true, visualReady: false },
        { mapMotion: false, visualReady: true, settledCenter: centerAfter },
      ],
      settledBy: 'Leaflet moveend/zoomend followed by two requestAnimationFrame callbacks before the parent app starts its own paint readiness frames',
      syntheticDataUsed: false,
    });
    expect(attempts).toEqual([]);
  } finally {
    await context.close();
  }
});

test('keyboard map pan makes an approved garden marker outside the viewport while the full selector remains usable', async ({ browser }) => {
  const { context, page, attempts } = await openApp(browser);
  try {
    const regionSelector = page.getByRole('combobox', { name: '地图区域' });
    const gardenSelector = page.getByRole('combobox', { name: '选择茶园' });
    await regionSelector.selectOption('wuyishan');
    const map = namedMapCanvas(page);
    const mapBox = await map.boundingBox();
    if (!mapBox) throw new Error('Named map region has no visible bounds.');
    const viewBeforePan = await map.evaluate((element) => ({ center: element.getAttribute('data-map-center'), zoom: element.getAttribute('data-map-zoom') }));
    let markerStates: { id: number; outsideCurrentViewport: boolean }[] = [];
    for (let step = 0; step < 64; step += 1) {
      await map.focus();
      await expect(map).toBeFocused();
      const centerBeforeStep = await map.getAttribute('data-map-center');
      await map.press('ArrowLeft');
      await expect.poll(() => map.getAttribute('data-map-center')).not.toBe(centerBeforeStep);
      await expect(map).toHaveAttribute('data-map-motion', 'false');
      await expect(page.locator('.app-frame')).toHaveAttribute('data-visual-ready', 'true');
      markerStates = await map.getByRole('button', { name: /^茶园 \d+ ·/ }).evaluateAll((elements) => {
        const mapRect = elements[0]?.closest<HTMLElement>('.local-leaflet-map')?.getBoundingClientRect();
        if (!mapRect) return [];
        return elements.map((element) => {
          const rect = element.getBoundingClientRect();
          return { id: Number((element as HTMLElement).dataset.gardenId), outsideCurrentViewport: rect.right <= mapRect.left || rect.left >= mapRect.right || rect.bottom <= mapRect.top || rect.top >= mapRect.bottom };
        });
      });
      if (markerStates.some((marker) => marker.id !== 79 && marker.outsideCurrentViewport)) break;
    }
    const outsideTarget = markerStates.find((marker) => marker.id !== 79 && marker.outsideCurrentViewport);
    if (!outsideTarget) writeEvidence('offviewport-selector-fallback-blocked.json', { markerStates, viewBeforePan, viewAfterPan: await map.evaluate((element) => ({ center: element.getAttribute('data-map-center'), zoom: element.getAttribute('data-map-zoom') })), reason: 'keyboard pan did not move an approved marker outside the map viewport after at most 64 ArrowLeft inputs; every key waited for center change and settled app readiness' });
    expect(outsideTarget, 'keyboard pan must make a registered marker fall outside the map viewport').toBeDefined();
    await expect(gardenSelector.getByRole('option')).toHaveCount(8);
    const mapViewAfterPan = await map.evaluate((element) => ({ center: element.getAttribute('data-map-center'), zoom: element.getAttribute('data-map-zoom') }));
    expect(mapViewAfterPan.center).not.toBe(viewBeforePan.center);
    await gardenSelector.selectOption(String(outsideTarget?.id));
    await expect(gardenSelector).toHaveValue(String(outsideTarget?.id));
    const mapViewAfterSelection = await map.evaluate((element) => ({ center: element.getAttribute('data-map-center'), zoom: element.getAttribute('data-map-zoom') }));
    expect(mapViewAfterSelection).toEqual(mapViewAfterPan);
    await expect(page.getByRole('heading', { name: new RegExp(`^${outsideTarget?.id} ·`) })).toBeVisible();
    writeEvidence('offviewport-selector-fallback.json', {
      selectedGardenId: outsideTarget?.id,
      region: await regionSelector.inputValue(),
      selectionSource: 'complete accessible garden selector',
      markerStates, viewBeforePan, viewAfterPan: mapViewAfterPan, viewAfterSelection: mapViewAfterSelection,
      interpretation: 'The selected garden marker was outside the current Leaflet viewport in the actual Wuyishan administrative region; no claim is made that it was outside the administrative boundary.',
      registeredGardenAdminRegion: 'all eight approved gardens are in Wuyishan',
      syntheticCoordinatesOrData: false,
    });
    expect(attempts).toEqual([]);
  } finally {
    await context.close();
  }
});

test('map product time controls preserve the selected global time across garden changes and report real resource bounds', async ({ browser }) => {
  const { context, page, attempts } = await openApp(browser);
  try {
    const mapPanel = page.getByRole('region', { name: '茶园监测地图' });
    const controls = mapPanel.getByRole('group', { name: '地图控件' });
    const timeControls = mapPanel.getByRole('group', { name: '地图产品时间控件' });
    const weatherProduct = controls.getByRole('combobox', { name: '天气格网产品' });
    const indexProduct = controls.getByRole('combobox', { name: '茶园指数' });
    const gridChoices = [
      { id: 'rain', label: '累计降水' }, { id: 'tmax24', label: '高温' }, { id: 'tmin24', label: '低温' },
      { id: '10uv24', label: '风' }, { id: 'rh2ma24', label: '湿度' },
    ];
    const products = [];
    for (const choice of gridChoices) {
      await weatherProduct.selectOption(choice.id);
      await expect(weatherProduct).toHaveValue(choice.id);
      const originTime = await timeControls.getByLabel('天气格网起报时间').inputValue();
      const validTime = await timeControls.getByLabel('天气格网有效窗口起点').inputValue();
      const status = await mapPanel.locator('.map-product-status:not(.index-status)').evaluate((element) => element.textContent?.trim() ?? '');
      const attrs = await mapPanel.evaluate((element) => ({
        sourceHash: element.getAttribute('data-source-hash'), outputHash: element.getAttribute('data-output-hash'),
        timeStatus: element.getAttribute('data-time-status'), origin: element.getAttribute('data-origin-time'), valid: element.getAttribute('data-valid-time'),
      }));
      expect(await mapPanel.getByRole('region', { name: /本地茶园地图$/ }).getAttribute('data-grid-render-status')).toBe('unparsed-not-rendered');
      products.push({ ...choice, originTime, validTime, status, attrs, renderStatus: 'unparsed-not-rendered' });
    }
    const gardenSelector = page.getByRole('combobox', { name: '选择茶园' });
    await weatherProduct.selectOption('rh2ma24');
    const beforeGardenChange = {
      product: await weatherProduct.inputValue(), originTime: await timeControls.getByLabel('天气格网起报时间').inputValue(),
      validTime: await timeControls.getByLabel('天气格网有效窗口起点').inputValue(),
      mapCenter: await mapPanel.getByRole('region', { name: /本地茶园地图$/ }).getAttribute('data-map-center'),
      mapZoom: await mapPanel.getByRole('region', { name: /本地茶园地图$/ }).getAttribute('data-map-zoom'),
    };
    await gardenSelector.selectOption('62');
    const afterGardenChange = {
      product: await weatherProduct.inputValue(), originTime: await timeControls.getByLabel('天气格网起报时间').inputValue(),
      validTime: await timeControls.getByLabel('天气格网有效窗口起点').inputValue(),
      mapCenter: await mapPanel.getByRole('region', { name: /本地茶园地图$/ }).getAttribute('data-map-center'),
      mapZoom: await mapPanel.getByRole('region', { name: /本地茶园地图$/ }).getAttribute('data-map-zoom'),
    };
    expect(afterGardenChange).toEqual(beforeGardenChange);
    await indexProduct.selectOption('picking');
    const pickingTime = { origin: await timeControls.getByLabel('茶园指数起报时间').inputValue(), valid: await timeControls.getByLabel('茶园指数有效窗口起点').inputValue() };
    const indexStatus = await mapPanel.locator('.index-status').innerText();
    await indexProduct.selectOption('making');
    const makingTime = { origin: await timeControls.getByLabel('茶园指数起报时间').inputValue(), valid: await timeControls.getByLabel('茶园指数有效窗口起点').inputValue() };
    const indexAfterSwitch = await mapPanel.locator('.index-status').innerText();
    expect(await mapPanel.getByRole('region', { name: /本地茶园地图$/ }).getAttribute('data-grid-render-status')).toBe('unparsed-not-rendered');
    writeEvidence('map-product-time-state.json', {
      products, timePreservedAcrossGardenChange: { beforeGardenChange, afterGardenChange },
      indexProductTimeMemory: { picking: pickingTime, pickingStatus: indexStatus, making: makingTime, makingStatus: indexAfterSwitch },
      resourceBoundaries: { rainValidWindow: 'BLOCK_no_approved_paired_validWindow', radar: 'BLOCK_no_approved_offline_payload', imagery: 'BLOCK_no_approved_offline_payload', terrain: 'BLOCK_no_approved_offline_payload', gridDecodeAndRender: 'NOT_RUN_samples_unparsed_and_not_drawn' },
      appOutboundAttempts: attempts.length,
    });
    expect(attempts).toEqual([]);
  } finally {
    await context.close();
  }
});

test('capture frozen 1920 and 800 viewports with independent S1-S7 and B1-B19 reachability evidence', async ({ browser }) => {
  const runFixtureFiles = fixtureFileHashes(path.resolve('fixtures'));
  const fixtureHash = createHash('sha256').update(JSON.stringify(runFixtureFiles)).digest('hex');
  const sourceReferenceActualHash = existsSync(sourceScreenshotPath) ? sha256(sourceScreenshotPath) : null;
  const sourceReferenceVerified = sourceReferenceActualHash === expectedSourceScreenshotHash;
  const perViewport: Record<string, unknown>[] = [];
  const viewports = [
    { name: '1920x1080-dpr1', width: 1920, height: 1080, dpr: 1 },
    { name: '800x655-dpr2', width: 800, height: 655, dpr: 2 },
  ];
  for (const viewport of viewports) {
    const { context, page, attempts } = await openApp(browser, viewport);
    try {
      const clock = page.locator('.clock-time');
      const clockBefore = (await clock.textContent())?.trim() ?? '';
      await expect.poll(async () => (await clock.textContent())?.trim()).not.toBe(clockBefore);
      const clockAfter = (await clock.textContent())?.trim() ?? '';
      await page.clock.setFixedTime(new Date('2026-10-20T02:00:00.000Z'));
      await expect.poll(async () => (await clock.textContent())?.trim()).toBe('10:00:00');
      await page.addStyleTag({ content: '*,:before,:after{animation:none!important;transition:none!important;scroll-behavior:auto!important;caret-color:transparent!important}' });
      await settleTwoFrames(page);

      const sourceRegistry = localJSON<{ body: { data: { Rows: { id: number; stationname: string }[] } } }>('registry.json').body.data.Rows;
      const introRegion = page.getByRole('region', { name: /^79 ·/ });
      const calendarRegion = page.getByRole('region', { name: '当前茶事' });
      const guideRegion = page.getByRole('region', { name: '灾害风险防范指南' });
      const mapPanel = page.getByRole('region', { name: '茶园监测地图' });
      const mapCanvas = namedMapCanvas(page);
      const legend = mapPanel.getByRole('group', { name: '地图图例' });
      const weatherForecast = page.getByRole('region', { name: '五天预报与天气风险' });
      const firstRiskArticleData = await weatherForecast.locator('.forecast-day').evaluateAll((elements) => ({ name: elements[0]?.getAttribute('aria-label') ?? '' }));
      const firstRiskArticle = weatherForecast.getByRole('article', { name: firstRiskArticleData.name, exact: true });
      const firstMarkerName = '茶园 79 · ' + (sourceRegistry.find((garden) => garden.id === 79)?.stationname.trim() ?? '');
      const clockGroup = page.getByRole('group', { name: '本地独立时钟' });
      const banner = page.getByRole('banner');
      const main = page.getByRole('main');
      const shellCoverage = [
        { id: 'S1', description: 'Green branding/title is visible and legible.', role: 'heading', name: '南平·茶叶气象', target: page.getByRole('heading', { name: '南平·茶叶气象', exact: true }) },
        { id: 'S2', description: 'Current module identifier is keyboard-operable and selected.', role: 'link', name: '监测预报', target: page.getByRole('navigation', { name: '当前模块' }).getByRole('link', { name: '监测预报', exact: true }) },
        { id: 'S3', description: 'Date and weekday are visible and legible.', role: 'group', name: '本地独立时钟', target: clockGroup },
        { id: 'S4', description: 'Independent HH:mm:ss clock visibly advances.', role: 'group', name: '本地独立时钟', target: clockGroup },
        { id: 'S5', description: 'Green background and light-effect language are present.', role: 'banner', name: '', target: banner },
        { id: 'S6', description: 'PAG CSS/static substitute and status are present.', role: 'img', name: '装饰动画使用 CSS 扫光静态降级', target: page.getByRole('img', { name: '装饰动画使用 CSS 扫光静态降级', exact: true }) },
        { id: 'S7', description: 'Shell remains visible or reachable without clipping required content.', role: 'banner', name: '', target: banner },
      ];
      const bodyCoverage = [
        { id: 'B1', description: 'Current garden identity and full eight-garden selector.', role: 'combobox', name: '选择茶园', target: page.getByRole('combobox', { name: '选择茶园', exact: true }) },
        { id: 'B2', description: 'Nanping/Wuyishan region control and current region.', role: 'combobox', name: '地图区域', target: mapPanel.getByRole('combobox', { name: '地图区域', exact: true }) },
        { id: 'B3', description: 'Garden overview and description.', role: 'region', name: '79 · garden introduction', target: introRegion },
        { id: 'B4', description: 'Risk-prevention guide.', role: 'region', name: '灾害风险防范指南', target: guideRegion },
        { id: 'B5', description: 'Tea calendar.', role: 'region', name: '当前茶事', target: calendarRegion },
        { id: 'B6', description: 'Weather-risk result.', role: 'group', name: '分项风险值', target: firstRiskArticle.getByRole('group', { name: '分项风险值', exact: true }) },
        { id: 'B7', description: 'Picking index.', role: 'article', name: '采摘指数', target: page.getByRole('article', { name: '采摘指数', exact: true }) },
        { id: 'B8', description: 'Tea-making index.', role: 'article', name: '制茶指数', target: page.getByRole('article', { name: '制茶指数', exact: true }) },
        { id: 'B9', description: 'Current weather observations.', role: 'region', name: '实况监测', target: page.getByRole('region', { name: '实况监测', exact: true }) },
        { id: 'B10', description: 'Five-day forecast panel.', role: 'region', name: '五天预报与天气风险', target: weatherForecast },
        { id: 'B11', description: 'Hourly forecast long table.', role: 'region', name: '逐小时预报表，可横向和纵向滚动', target: page.getByRole('region', { name: '逐小时预报表，可横向和纵向滚动', exact: true }) },
        { id: 'B12', description: 'Map canvas and current region extent.', role: 'region', name: 'current region local map canvas', target: mapCanvas },
        { id: 'B13', description: 'Registered tea-garden map markers.', role: 'button', name: firstMarkerName, target: mapCanvas.getByRole('button', { name: firstMarkerName, exact: true }) },
        { id: 'B14', description: 'Weather grid product and map layer controls.', role: 'group', name: '地图控件', target: mapPanel.getByRole('group', { name: '地图控件', exact: true }) },
        { id: 'B15', description: 'Unavailable imagery and terrain entries.', role: 'group', name: '当前不可用图层', target: mapPanel.getByRole('group', { name: '当前不可用图层', exact: true }) },
        { id: 'B16', description: 'Basemap entry.', role: 'checkbox', name: '本地底图（乡镇边界）', target: mapPanel.getByRole('checkbox', { name: '本地底图（乡镇边界）', exact: true }) },
        { id: 'B17', description: 'Map-product start-time and valid-time controls.', role: 'group', name: '地图产品时间控件', target: mapPanel.getByRole('group', { name: '地图产品时间控件', exact: true }) },
        { id: 'B18', description: 'Legend and active product color-bar explanation.', role: 'group', name: '地图图例', target: legend },
        { id: 'B19', description: 'Collected-but-unparsed GridInt16 status and provenance.', role: 'region', name: '茶园监测地图', target: mapPanel },
      ];

      const defaultDisclosureState = await page.locator('details').evaluateAll((elements) => elements.map((element) => ({
        summary: element.querySelector('summary')?.textContent?.trim() ?? '', expanded: (element as HTMLDetailsElement).open,
      })));
      expect(defaultDisclosureState.every((item) => !item.expanded)).toBe(true);
      const shellMetrics = await page.evaluate(() => {
        const header = document.querySelector<HTMLElement>('.app-header');
        const children = [...document.querySelectorAll<HTMLElement>('.app-header .brand-block, .app-header nav, .app-header .pag-fallback, .app-header .header-clock')];
        const pag = document.querySelector<HTMLElement>('.pag-fallback');
        return {
          headerClientWidth: header?.clientWidth ?? 0,
          headerScrollWidth: header?.scrollWidth ?? 0,
          headerBackground: header ? getComputedStyle(header).backgroundImage : '',
          pagBackground: pag ? getComputedStyle(pag).backgroundImage : '',
          childBounds: children.map((element) => {
            const rect = element.getBoundingClientRect();
            return { name: element.className || element.tagName, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
          }),
          pageScrollWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
        };
      });
      writeEvidence(`shell-metrics-${viewport.name}.json`, shellMetrics);
      expect(shellMetrics.pageScrollWidth).toBeLessThanOrEqual(viewport.width);
      expect(shellMetrics.childBounds.every((child) => child.left >= 0 && child.right <= viewport.width && child.top >= 0 && child.bottom <= viewport.height)).toBe(true);

      const tableRegion = page.getByRole('region', { name: '逐小时预报表，可横向和纵向滚动' });
      const readTableScroll = () => tableRegion.evaluate((root) => [...root.querySelectorAll<HTMLElement>('.vxe-table--body-inner-wrapper')].map((element) => ({ x: element.scrollLeft, y: element.scrollTop })));
      const readViewState = async () => {
        const mapAttributes = await mapCanvas.evaluate((element) => ({
          region: element.getAttribute('data-map-region'), center: element.getAttribute('data-map-center'), zoom: element.getAttribute('data-map-zoom'),
          weatherProduct: element.getAttribute('data-weather-product'), weatherOrigin: element.getAttribute('data-origin-time'), weatherValid: element.getAttribute('data-valid-time'),
          weatherSourceHash: element.getAttribute('data-source-hash'), indexProduct: element.getAttribute('data-index-product'),
          indexOrigin: element.getAttribute('data-index-origin-time'), indexValid: element.getAttribute('data-index-valid-time'),
          markerLayerVisible: element.getAttribute('data-marker-layer-visible'), markerCount: element.getAttribute('data-marker-count'),
          basemapVisible: element.getAttribute('data-boundaries-visible'), boundaryFeatureCount: element.getAttribute('data-boundary-feature-count'),
        }));
        const disclosures = await page.locator('details').evaluateAll((elements) => elements.map((element) => ({
          summary: element.querySelector('summary')?.textContent?.trim() ?? '', expanded: (element as HTMLDetailsElement).open,
        })));
        return {
          currentGardenId: await page.getByRole('combobox', { name: '选择茶园', exact: true }).inputValue(),
          ...mapAttributes,
          weatherSourceOrigin: await mapPanel.getAttribute('data-origin-time'),
          weatherSourceValid: await mapPanel.getAttribute('data-valid-time'),
          indexSourceOrigin: await mapPanel.getAttribute('data-index-origin-time'),
          indexSourceValid: await mapPanel.getAttribute('data-index-valid-time'),
          disclosures,
          tableScroll: await readTableScroll(),
        };
      };
      const font = await page.evaluate(() => ({ family: getComputedStyle(document.body).fontFamily, status: document.fonts.status, pingfangAvailable: document.fonts.check('14px "PingFang SC"') }));
      const shotDir = path.join(runDirectory ?? path.resolve('.local', 'acceptance', 'unassigned'), 'screenshots', viewport.name);
      mkdirSync(shotDir, { recursive: true });
      const screenshots: Record<string, unknown>[] = [];
      const takeScreenshot = async (region: 'viewport-default' | 'shell-default' | 'body-default' | 'body-expanded', outputPath: string, capture: () => Promise<void>) => {
        await settleMapView(page);
        const stateBefore = await readViewState();
        const viewBefore = { region: stateBefore.region, center: stateBefore.center, zoom: stateBefore.zoom };
        await capture();
        await settleMapView(page);
        const viewAfter = await mapCanvas.evaluate((element) => ({ region: element.getAttribute('data-map-region'), center: element.getAttribute('data-map-center'), zoom: element.getAttribute('data-map-zoom') }));
        expect(viewAfter).toEqual(viewBefore);
        screenshots.push({
          file: path.relative(runDirectory ?? path.resolve('.local', 'acceptance', 'unassigned'), outputPath),
          candidateShotHash: sha256(outputPath),
          sourceShotHash: sourceReferenceVerified ? sourceReferenceActualHash : null,
          sourceReferenceStatus: viewport.width === 1920
            ? sourceReferenceVerified ? 'approved-native-reference-hash-verified-diagnostic-only' : 'BLOCK_reference-not-hash-verified'
            : 'BLOCK_no-approved-800x655-whole-page-reference',
          viewport: { width: viewport.width, height: viewport.height },
          dpr: viewport.dpr,
          browser: browser.browserType().name() + ' ' + browser.version(),
          os: process.platform,
          locale: 'zh-CN',
          timezone: 'Asia/Shanghai',
          font,
          time: { utc: '2026-10-20T02:00:00.000Z', asiaShanghai: '2026-10-20 10:00:00', displayedClock: await clock.innerText() },
          liveClockBeforeFreeze: { before: clockBefore, after: clockAfter, advanced: clockBefore !== clockAfter },
          freezeMechanism: 'page.clock.setFixedTime; Date fixed while app interval and requestAnimationFrame remain active',
          fixtureHash,
          fixtureFileCount: runFixtureFiles.length,
          viewState: stateBefore,
          region,
          mask: [],
        });
      };

      const outputDir = runDirectory ?? path.resolve('.local', 'acceptance', 'unassigned');
      mkdirSync(outputDir, { recursive: true });
      const defaultBanner = page.getByRole('banner');
      await defaultBanner.scrollIntoViewIfNeeded();
      await takeScreenshot('viewport-default', path.join(shotDir, 'viewport-default.png'), async () => { await page.screenshot({ path: path.join(shotDir, 'viewport-default.png'), fullPage: false }); });
      await takeScreenshot('shell-default', path.join(shotDir, 'shell-default.png'), async () => { await defaultBanner.screenshot({ path: path.join(shotDir, 'shell-default.png') }); });
      await main.scrollIntoViewIfNeeded();
      await takeScreenshot('body-default', path.join(shotDir, 'body-default.png'), async () => { await main.screenshot({ path: path.join(shotDir, 'body-default.png') }); });

      await introRegion.getByRole('button', { name: '查看完整茶园简介', exact: true }).click();
      await calendarRegion.getByRole('button', { name: '查看完整14阶段茶事日历', exact: true }).click();
      await guideRegion.getByRole('button', { name: '查看全部 5 项防范指南', exact: true }).click();
      await legend.getByRole('button', { name: /天气格网色标/ }).click();
      await legend.getByRole('button', { name: '查看指数面色、茶园标记与风险等级（相互独立）', exact: true }).click();
      await mapPanel.getByRole('button', { name: '天气格网样本来源', exact: true }).click();
      await mapPanel.getByRole('button', { name: '茶园指数样本来源', exact: true }).click();

      const coverage = [] as Record<string, unknown>[];
      for (const item of shellCoverage) {
        const count = await item.target.count();
        if (count === 1) await item.target.scrollIntoViewIfNeeded();
        const visible = count === 1 && await item.target.isVisible();
        const box = visible ? await item.target.boundingBox() : null;
        const inViewport = Boolean(box && box.x < viewport.width && box.x + box.width > 0 && box.y < viewport.height && box.y + box.height > 0);
        const text = visible ? await item.target.evaluate((element) => (element.textContent ?? element.getAttribute('aria-label') ?? '').trim().slice(0, 220)) : '';
        const record = { id: item.id, section: 'shell', description: item.description, locator: { role: item.role, name: item.name }, locatorCount: count, visible, inViewport, status: count === 1 && visible && inViewport ? 'PASS' : 'FAIL', text };
        coverage.push(record);
        expect(record.status, viewport.name + ' ' + item.id + ' must be uniquely reachable by accessible role and name').toBe('PASS');
      }
      for (const item of bodyCoverage) {
        const count = await item.target.count();
        if (count === 1) await item.target.scrollIntoViewIfNeeded();
        const visible = count === 1 && await item.target.isVisible();
        const box = visible ? await item.target.boundingBox() : null;
        const inViewport = Boolean(box && box.x < viewport.width && box.x + box.width > 0 && box.y < viewport.height && box.y + box.height > 0);
        const text = visible ? await item.target.evaluate((element) => (element.textContent ?? element.getAttribute('aria-label') ?? '').trim().slice(0, 220)) : '';
        const record = { id: item.id, section: 'body', description: item.description, locator: { role: item.role, name: item.name }, locatorCount: count, visible, inViewport, status: count === 1 && visible && inViewport ? 'PASS' : 'FAIL', text };
        coverage.push(record);
        expect(record.status, viewport.name + ' ' + item.id + ' must be uniquely reachable by accessible role and name').toBe('PASS');
      }
      await defaultBanner.scrollIntoViewIfNeeded();
      await settleTwoFrames(page);
      await takeScreenshot('body-expanded', path.join(shotDir, 'body-expanded.png'), async () => { await main.screenshot({ path: path.join(shotDir, 'body-expanded.png') }); });
      const expandedState = await readViewState();
      expect(expandedState.disclosures.some((item) => item.expanded)).toBe(true);
      const accessibilitySnapshot = await page.locator('body').ariaSnapshot();
      writeFileSync(path.join(runDirectory ?? outputDir, 'visual-accessibility-' + viewport.name + '.txt'), accessibilitySnapshot + '\n');
      const expectedCoverageIds = [...shellCoverage.map((item) => item.id), ...bodyCoverage.map((item) => item.id)].sort();
      expect(coverage.map((item) => String(item.id)).sort()).toEqual(expectedCoverageIds);
      expect(coverage).toHaveLength(26);
      await writeEvidence('visual-coverage-' + viewport.name + '.json', {
        viewport: { name: viewport.name, width: viewport.width, height: viewport.height, dpr: viewport.dpr },
        shellCoverage: coverage.filter((item) => item.section === 'shell'),
        bodyCoverage: coverage.filter((item) => item.section === 'body'),
        coverageCount: coverage.length,
        shellMetrics,
        defaultDisclosureState,
        expandedDisclosureState: expandedState.disclosures,
      });
      const finalMapView = await mapCanvas.evaluate((element) => ({ region: element.getAttribute('data-map-region'), center: element.getAttribute('data-map-center'), zoom: element.getAttribute('data-map-zoom') }));
      expect(attempts).toEqual([]);
      perViewport.push({ viewport, coverage, coverageCount: coverage.length, shellMetrics, screenshots, appOutboundHTTPWebSocketAttempts: attempts.length, finalMapView });
    } finally {
      await context.close();
    }
  }
  writeEvidence('visual-capture-and-coverage.json', {
    captureTimePolicy: 'Clock visibly advanced before page.clock.setFixedTime to 2026-10-20T02:00:00Z (Shanghai 10:00); CSS motion disabled; ECharts options animation:false and tooltip.show:false; fonts and image decode awaited; data-visual-ready plus two explicit animation frames awaited; Leaflet center/zoom compared before and after each capture.',
    fixtureHash,
    viewportCount: perViewport.length,
    coverageItemCountPerViewport: 26,
    viewports: perViewport,
    reference: {
      path: sourceScreenshotPath,
      exists: existsSync(sourceScreenshotPath),
      actualSha256: sourceReferenceActualHash,
      expectedApprovedSha256: expectedSourceScreenshotHash,
      hashVerified: sourceReferenceVerified,
      dimensions: '2940x1696 native approved A screenshot including browser chrome',
      treatment: 'diagnostic only; not an exact 1920 CSS viewport, not an 800x655 reference, no global pixel gate',
      compactReference: 'BLOCK_no_approved_800x655_native_reference',
    },
    humanRubric: ['色板', '字体层级', '发光/渐变语言', '布局密度', '图标语言'],
    humanRubricStatus: 'NOT_RUN_pending_parent_visual_review',
    selfBaseline: 'NOT_RUN_no_replica_baseline_approved',
    selfRegression: 'NOT_RUN_no_replica_baseline_approved',
  });
});
