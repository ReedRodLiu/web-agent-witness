import { expect, test, type Browser, type Page } from '@playwright/test';

const localOrigin = 'http://127.0.0.1:4174';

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

test('dashboard fits 1920x1080 at DPR 1 with the hourly table inside the page width', async ({ browser }) => {
  await testViewport(browser, 1920, 1080, 1, false);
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
