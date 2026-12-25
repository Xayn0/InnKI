/** The assistant on a phone, used with one finger: from writing something down to the result. */
import { devices, expect } from '@playwright/test';
import { proposeCleanVersion, proposeSummary, stubAgent } from './support/agentApi.ts';
import { block, createDraft, expectInk, openEmptyDraft, tab, tool } from './support/app.ts';
import { drawWithFinger, line } from './support/input.ts';
import { test } from './support/test.ts';

const { userAgent, deviceScaleFactor } = devices['Pixel 7'];
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  userAgent,
  deviceScaleFactor,
});

const FIRST_LINE = line({ x: 60, y: 260 }, { x: 260, y: 262 });
const SECOND_LINE = line({ x: 60, y: 330 }, { x: 260, y: 332 });

test.describe('with a draft', () => {
  test.beforeEach(async ({ page }) => {
    await openEmptyDraft(page);
    // Nothing to choose or close first: a new draft takes ink at once.
    await drawWithFinger(page, FIRST_LINE);
    await drawWithFinger(page, SECOND_LINE);
    await expectInk(page, { x: 160, y: 261 });
  });

  test('handwriting is cleaned up in place with three taps', async ({ page }) => {
    const requests = await stubAgent(page, proposeCleanVersion);
    await page.getByRole('button', { name: 'Show assistant' }).tap();
    await expect(page.getByRole('button', { name: 'Looks at: Visible area' })).toBeVisible();
    await page.getByRole('button', { name: 'Clean up', exact: true }).tap();

    // The assistant steps aside, and the clean version is on screen where the writing was.
    await expect(page.getByRole('complementary', { name: 'Assistant' })).toBeHidden();
    const clean = block(page, 'Clean version');
    await expect(clean).toBeInViewport({ ratio: 1 });
    expect(requests[0]).toMatchObject({ version: 5, instruction: 'Clean up my notes.' });

    await page.getByRole('button', { name: 'Replace', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Replace', exact: true })).toBeHidden();
    await expect(clean).toBeVisible();
  });

  test('a summary is read in the assistant and becomes a new draft', async ({ page }) => {
    await stubAgent(page, proposeSummary);
    await page.getByRole('button', { name: 'Show assistant' }).tap();
    const field = page.getByRole('textbox', { name: 'Ask the assistant' });
    await field.fill('Put a summary on a new canvas');
    await page.getByRole('button', { name: 'Send' }).tap();

    const card = page.getByRole('article', { name: 'New draft: Summary' });
    await expect(card.getByText('Two lines')).toBeVisible();
    await card.getByRole('button', { name: 'Create' }).tap();

    await expect(tab(page, 'Summary')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('complementary', { name: 'Assistant' })).toBeHidden();
    await expect(block(page, 'Two lines')).toBeInViewport({ ratio: 1 });
  });

  test('the box to ask in stays above the on-screen keyboard', async ({ page }) => {
    await stubAgent(page, proposeSummary);
    await page.getByRole('button', { name: 'Show assistant' }).tap();
    const field = page.getByRole('textbox', { name: 'Ask the assistant' });
    await field.tap();
    // Chromium has no keyboard here. On Android, it makes the page smaller like this.
    await page.setViewportSize({ width: 390, height: 460 });
    await expect(field).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Send' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Hide assistant' })).toBeInViewport({ ratio: 1 });
  });
});

test('a first-time visitor can write right away, next to the example', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'See an example' }).tap();
  await expect(tab(page, 'Subsets of S')).toBeVisible();
  await expect(tool(page, 'Undo')).toBeDisabled();
  await drawWithFinger(page, line({ x: 60, y: 620 }, { x: 260, y: 622 }));
  await expectInk(page, { x: 160, y: 621 });
  await createDraft(page, 'Untitled');
  await drawWithFinger(page, FIRST_LINE);
  await expectInk(page, { x: 160, y: 261 });
});
