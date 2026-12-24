/** The side panels: their buttons, and that opening and closing them does not disturb the canvas. */
import { expect, type Locator, type Page } from '@playwright/test';
import { run, stubAgent } from './support/agentApi.ts';
import { expectInk, openEmptyDraft, tool } from './support/app.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

// Both panels fit next to each other.
test.use({ viewport: { width: 1600, height: 900 } });

const STROKE = line({ x: 600, y: 400 }, { x: 750, y: 400 });
const STROKE_START = { x: 602, y: 400 };
const BEFORE_STROKE = { x: 580, y: 400 };

const panel = (page: Page, name: 'Sidebar' | 'Assistant') =>
  page.getByRole('complementary', { name });

async function leftOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('It is not on the page.');
  return box.x;
}

async function canvasWidth(page: Page): Promise<number> {
  return page
    .getByRole('application', { name: 'Canvas' })
    .evaluate((canvas) => canvas.getBoundingClientRect().width);
}

/** Draws the stroke with the left edge of the paper out of view. There, a panel moves nothing. */
async function drawAwayFromEdge(page: Page): Promise<void> {
  await openEmptyDraft(page);
  await drawWithPen(page, line({ x: 900, y: 200 }, { x: 1000, y: 200 }));
  await page.mouse.move(STROKE_START.x, STROKE_START.y);
  await page.mouse.wheel(300, 0);
  await expectInk(page, { x: 650, y: 200 });
  await drawWithPen(page, STROKE);
}

test('ink stays in place and both buttons keep theirs, whatever the panels do', async ({
  page,
}) => {
  await drawAwayFromEdge(page);
  const sidebarButton = page.getByRole('button', { name: /^(Show|Hide) sidebar$/ });
  const assistantButton = page.getByRole('button', { name: /^(Show|Hide) assistant$/ });
  const places = [await leftOf(sidebarButton), await leftOf(assistantButton)];

  const expectSteady = async (width: number) => {
    await expect.poll(() => canvasWidth(page)).toBe(width);
    await expectInk(page, STROKE_START);
    await expectInk(page, BEFORE_STROKE, false);
    expect([await leftOf(sidebarButton), await leftOf(assistantButton)]).toEqual(places);
  };

  await expectSteady(1000);
  await sidebarButton.click();
  await expect(panel(page, 'Sidebar')).toBeHidden();
  await expectSteady(1248);
  await assistantButton.click();
  await expect(panel(page, 'Assistant')).toBeHidden();
  await expectSteady(1600);
  await sidebarButton.click();
  await expectSteady(1352);
  await assistantButton.click();
  await expectSteady(1000);
});

test('the page goes along with a panel at its edge', async ({ page }) => {
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect.poll(() => canvasWidth(page)).toBe(1248);
  await expectInk(page, { x: STROKE_START.x - 248, y: STROKE_START.y });
  await expectInk(page, { x: BEFORE_STROKE.x - 248, y: BEFORE_STROKE.y }, false);
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await expect.poll(() => canvasWidth(page)).toBe(1000);
  await expectInk(page, STROKE_START);
  await expectInk(page, BEFORE_STROKE, false);
});

test('the app cannot be scrolled over to a panel that waits beside it', async ({ page }) => {
  await openEmptyDraft(page);
  await page.getByRole('button', { name: 'Hide assistant' }).click();
  const closed = page.getByRole('complementary', { name: 'Assistant', includeHidden: true });
  await expect(closed).toBeHidden();
  const canvas = page.getByRole('application', { name: 'Canvas' });
  const before = await canvas.boundingBox();
  // As a browser does on its own to show something there, and Playwright's WebKit before a click.
  await closed.evaluate((panel) => panel.scrollIntoView({ inline: 'end' }));
  expect(await canvas.boundingBox()).toEqual(before);
});

test('a panel that is toggled while it slides ends up as asked last', async ({ page }) => {
  await drawAwayFromEdge(page);
  for (let press = 0; press < 5; press += 1) await page.keyboard.press('Control+b');
  await expect(panel(page, 'Sidebar')).toBeHidden();
  await expect.poll(() => canvasWidth(page)).toBe(1248);
  await expectInk(page, STROKE_START);
  await expectInk(page, BEFORE_STROKE, false);
  // The toolbar is back in the middle of the canvas.
  const bar = await page.getByRole('toolbar', { name: 'Drawing tools' }).boundingBox();
  expect(bar && bar.x + bar.width / 2).toBeCloseTo(1248 / 2, 0);
});

test('the assistant has a shortcut, also from its text field, and the old one still works', async ({
  page,
}) => {
  await openEmptyDraft(page);
  await page.getByRole('textbox', { name: 'Ask the assistant' }).click();
  await page.keyboard.press('Control+Alt+b');
  await expect(panel(page, 'Assistant')).toBeHidden();
  await page.keyboard.press('Control+j');
  await expect(panel(page, 'Assistant')).toBeVisible();
});

test('a dot on the button says that changes are waiting', async ({ page }) => {
  await stubAgent(page, ({ canvas }) =>
    run('', {
      id: 'note',
      kind: 'write',
      style: 'typed',
      markdown: 'A line',
      anchor: { regionId: canvas.regions[0]?.id },
      placement: 'below',
      width: 'narrow',
    }),
  );
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await page.getByRole('textbox', { name: 'Ask the assistant' }).fill('What is this?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('button', { name: 'Accept', exact: true }).first()).toBeVisible();

  const dot = page.getByRole('status', { name: 'Changes are waiting' });
  await expect(dot).toHaveCount(0);
  await page.getByRole('button', { name: 'Hide assistant' }).click();
  await expect(dot).toBeVisible();
  await page.getByRole('button', { name: 'Reject', exact: true }).first().click();
  await expect(dot).toHaveCount(0);
});

test('a split starts in the middle, and its divider stays put when a panel closes', async ({
  page,
}) => {
  await openEmptyDraft(page);
  await page.getByRole('button', { name: 'Split right' }).click();
  const divider = page.getByRole('separator', { name: 'Resize editor groups' });
  const middle = 248 + 1000 / 2;
  await expect.poll(() => leftOf(divider)).toBeGreaterThan(middle - 12);
  const before = await leftOf(divider);
  expect(before).toBeLessThan(middle + 4);
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(panel(page, 'Sidebar')).toBeHidden();
  expect(await leftOf(divider)).toBe(before);
});

test('the settings show what the pen reports', async ({ page }) => {
  await openEmptyDraft(page);
  await expect(tool(page, 'Pen')).toBeVisible();
  await page.keyboard.press('Control+,');
  await page.getByRole('tab', { name: 'Pen and touch' }).click();
  const box = await page.getByLabel('Box to test the pen in').boundingBox();
  if (!box) throw new Error('There is no box.');
  await drawWithPen(
    page,
    line({ x: box.x + 30, y: box.y + 40 }, { x: box.x + 150, y: box.y + 60 }),
  );
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByRole('definition').filter({ hasText: /^Pen$/ })).toBeVisible();
  // The pen of these tests always presses equally hard, like one with a broken driver.
  await expect(settings.getByText('No change in pressure so far')).toBeVisible();
});
