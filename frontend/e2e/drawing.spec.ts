import { expect } from '@playwright/test';
import { expectInk, expectSavedElements, openEmptyDraft, tool } from './support/app.ts';
import { circle, drawWithPen, line, tapWithFingers } from './support/input.ts';
import { test } from './support/test.ts';

const UPPER = line({ x: 400, y: 250 }, { x: 600, y: 250 });
const LOWER = line({ x: 400, y: 450 }, { x: 600, y: 450 });
const ON_UPPER = { x: 500, y: 250 };
const ON_LOWER = { x: 500, y: 450 };

test.beforeEach(async ({ page }) => {
  await openEmptyDraft(page);
  await drawWithPen(page, UPPER);
  await drawWithPen(page, LOWER);
  await expectInk(page, ON_LOWER);
});

test('a two-finger tap undoes, and the button brings the stroke back', async ({ page }) => {
  await tapWithFingers(page, [
    { x: 700, y: 600 },
    { x: 780, y: 600 },
  ]);
  await expectInk(page, ON_LOWER, false);
  await expectInk(page, ON_UPPER);

  await tool(page, 'Redo').click();
  await expectInk(page, ON_LOWER);
});

test('the eraser removes the strokes it touches', async ({ page }) => {
  await tool(page, 'Eraser').click();
  await drawWithPen(page, line({ x: 500, y: 200 }, { x: 500, y: 300 }));
  await expectInk(page, { x: 550, y: 250 }, false);
  await expectInk(page, ON_LOWER);
});

test('the lasso selects ink, moves it and deletes it', async ({ page }) => {
  await tool(page, 'Lasso').click();
  await drawWithPen(page, circle(ON_UPPER, 130));
  const selection = page.getByRole('toolbar', { name: 'Selection' });
  await expect(selection).toBeVisible();

  await drawWithPen(page, line(ON_UPPER, { x: 500, y: 330 }));
  await expectInk(page, { x: 450, y: 330 });
  await expectInk(page, { x: 450, y: 250 }, false);

  await selection.getByRole('button', { name: 'Delete' }).click();
  await expect(selection).toBeHidden();
  await expectInk(page, { x: 450, y: 330 }, false);
  await expectInk(page, ON_LOWER);
});

test('a color picked for selected ink changes it and keeps it selected', async ({ page }) => {
  await page.keyboard.press('Control+a');
  await tool(page, 'Blue').click();
  // The buttons show what the selection looks like.
  await expect(tool(page, 'Blue')).toHaveAttribute('aria-pressed', 'true');
  await expect(tool(page, 'Lasso')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible();

  await page.keyboard.press('Control+z');
  await expect(tool(page, 'Black')).toHaveAttribute('aria-pressed', 'true');
});

test('there is a way back from empty paper to the notes', async ({ page }) => {
  const back = page.getByRole('button', { name: 'Back to your notes' });
  await page.mouse.move(500, 500);
  await page.mouse.wheel(0, 3000);
  await expect(back).toBeVisible();
  await expectSavedElements(page, 2);
  await page.reload();
  await back.click();
  await expect(back).toBeHidden();

  // Both lines are where they were relative to each other, in the middle of the canvas.
  const canvas = await page.getByRole('application', { name: 'Canvas' }).boundingBox();
  if (!canvas) throw new Error('The canvas is not on the page.');
  const center = canvas.x + canvas.width / 2;
  await expectInk(page, { x: center, y: canvas.y + (76 + canvas.height - 32) / 2 - 100 });
});
