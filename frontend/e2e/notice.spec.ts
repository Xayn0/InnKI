/** What everyone is told before their first question to the assistant. Here, everyone is a guest. */
import { expect, type Page } from '@playwright/test';
import { run, stubAgent } from './support/agentApi.ts';
import { openEmptyDraft, tool } from './support/app.ts';
import { circle, drawWithPen } from './support/input.ts';
import { test } from './support/test.ts';

test.use({ hasReadNotice: false });

const CENTER = { x: 420, y: 300 };

const notice = (page: Page) => page.getByRole('dialog', { name: 'Before your first question' });
const field = (page: Page) => page.getByRole('textbox', { name: 'Ask the assistant' });

test.beforeEach(async ({ page }) => {
  await openEmptyDraft(page);
  await drawWithPen(page, circle(CENTER, 60));
});

test('nothing is sent before the notice is read, and it comes only once', async ({ page }) => {
  const requests = await stubAgent(page, () => run('A circle.'));
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await field(page).fill('What is this?');
  await page.getByRole('button', { name: 'Send' }).click();
  await notice(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(notice(page)).toBeHidden();
  await expect(field(page)).toHaveValue('What is this?');
  expect(requests).toHaveLength(0);

  await field(page).press('Enter');
  await expect(notice(page).getByRole('button', { name: 'Continue' })).toBeDisabled();
  await notice(page)
    .getByRole('checkbox', { name: /I understand my canvas/ })
    .check();
  await notice(page).getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('A circle.')).toBeVisible();
  await expect(field(page)).toHaveValue('');
  expect(requests.map(({ instruction }) => instruction)).toEqual(['What is this?']);

  await page.reload();
  await field(page).fill('And now?');
  await field(page).press('Enter');
  await expect.poll(() => requests.length).toBe(2);
  await expect(notice(page)).toBeHidden();
});

test('a question about a selection survives the notice', async ({ page }) => {
  const requests = await stubAgent(page, () => run('A circle.'));
  await tool(page, 'Lasso').click();
  await drawWithPen(page, circle(CENTER, 90));
  await page.getByRole('button', { name: 'Ask AI' }).click();
  const popover = page.getByRole('dialog', { name: 'Ask about the selection' });
  await field(page).fill('What is this?');
  await field(page).press('Enter');
  await expect(notice(page)).toBeVisible();
  // The dialog library hands Escape to the upper layer only a frame or two after that layer opens.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await page.keyboard.press('Escape');
  await expect(notice(page)).toBeHidden();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('What is this?');
  expect(requests).toHaveLength(0);

  await popover.getByRole('button', { name: 'Send' }).click();
  await expect(notice(page).getByRole('button', { name: 'Continue' })).toBeDisabled();
  await notice(page)
    .getByRole('checkbox', { name: /I understand my canvas/ })
    .check();
  await notice(page).getByRole('button', { name: 'Continue' }).click();
  await expect(popover.getByText('A circle.')).toBeVisible();
  expect(requests[0]).toMatchObject({ instruction: 'What is this?' });
});
