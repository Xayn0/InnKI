import { expect } from '@playwright/test';
import { API_URL } from './support/agentApi.ts';
import {
  block,
  createDraft,
  expectInk,
  expectSavedElements,
  openEmptyDraft,
} from './support/app.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

test.use({ serviceWorkers: 'allow' });

const STROKE = line({ x: 400, y: 400 }, { x: 550, y: 400 });
const ON_STROKE = { x: 470, y: 400 };
/** Strokes and answer of the example draft, which stays next to the new one. */
const EXAMPLE_ELEMENTS = 20;

test('the installed app starts and saves without a network', async ({ page, context }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'See an example' }).click();
  await expect(block(page, 'All subsets of S')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);

  await context.setOffline(true);
  await page.reload();
  await expect(block(page, 'All subsets of S').locator('.katex').first()).toBeVisible();

  await createDraft(page, 'Untitled');
  await drawWithPen(page, STROKE);
  await expectInk(page, ON_STROKE);
  await expectSavedElements(page, EXAMPLE_ELEMENTS + 1);
  await page.reload();
  await expectInk(page, ON_STROKE);

  // The service worker answers with this page and not with the app.
  await page.goto('./privacy.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
});

test('answers of the API are never stored', async ({ page }) => {
  await openEmptyDraft(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate((url) => fetch(url).catch(() => {}), `${API_URL}/api/models`);

  const stored = await page.evaluate(async () => {
    const requests = await Promise.all(
      (await caches.keys()).map(async (name) => (await caches.open(name)).keys()),
    );
    return requests.flat().map(({ url }) => new URL(url).origin);
  });
  expect(stored.length).toBeGreaterThan(0);
  expect(new Set(stored)).toEqual(new Set([new URL(page.url()).origin]));
});

test('describes itself to the device for installation', async ({ page, request, baseURL }) => {
  await page.goto('./');
  const link = await page.locator('link[rel=manifest]').getAttribute('href');
  const manifest = await (await request.get(new URL(link ?? '', baseURL).href)).json();
  expect(manifest).toMatchObject({
    name: 'InnKI',
    display: 'standalone',
    orientation: 'any',
    start_url: '/InnKI/',
    scope: '/InnKI/',
  });
  for (const { src } of manifest.icons) {
    expect((await request.get(new URL(src, baseURL).href)).headers()['content-type']).toBe(
      'image/png',
    );
  }
});
