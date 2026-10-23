import { expect, test } from '@playwright/test';

const localOrigin = 'http://127.0.0.1:4174';

test('hash entry route renders locally and blocks external requests', async ({ page }) => {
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
  await expect(page.getByRole('heading', { name: '监测预报' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '当前模块' }).getByRole('link', { name: '监测预报' })).toBeVisible();

  const rejected = await page.evaluate(async () => {
    try {
      await fetch('https://external.invalid/ticket-73-guard');
      return false;
    } catch {
      return true;
    }
  });
  expect(rejected).toBe(true);
  expect(blockedRequests).toEqual(['https://external.invalid/ticket-73-guard']);
});
