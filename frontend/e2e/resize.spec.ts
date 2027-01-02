import { expect } from '@playwright/test';
import { block, expectSavedElements, openEmptyDraft, tool } from './support/app.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

test('user can resize selected stroke and text with corner handles, toolbar buttons, and undo', async ({
  page,
}) => {
  await openEmptyDraft(page);

  await drawWithPen(page, line({ x: 320, y: 260 }, { x: 480, y: 260 }));
  await drawWithPen(page, line({ x: 320, y: 340 }, { x: 480, y: 340 }));
  await tool(page, 'Text').click();
  await page.mouse.click(340, 290);
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('$$x^2 + 1$$');
  await page.keyboard.press('Escape');
  await expectSavedElements(page, 3);

  const textNode = block(page, 'x');
  await expect(textNode).toBeVisible();
  await expect(textNode).not.toContainText('$$');
  const initialTextBox = await textNode.boundingBox();
  if (!initialTextBox) throw new Error('Missing text box');

  await page.keyboard.press('Control+a');
  const toolbar = page.getByRole('toolbar', { name: 'Selection' });
  await expect(toolbar).toBeVisible();
  const seHandle = page.locator('[data-resize-handle="se"]');
  await expect(seHandle).toBeVisible();

  const handleBox = await seHandle.boundingBox();
  if (!handleBox) throw new Error('Missing SE resize handle box');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 120, startY + 80, { steps: 6 });
  await page.mouse.up();

  await expect
    .poll(async () => (await textNode.boundingBox())?.width ?? 0)
    .toBeGreaterThan(initialTextBox.width * 1.3);

  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => Math.round((await textNode.boundingBox())?.width ?? 0))
    .toBeCloseTo(Math.round(initialTextBox.width), -1);

  const larger = toolbar.getByRole('button', { name: 'Make larger' });
  const smaller = toolbar.getByRole('button', { name: 'Make smaller' });
  await larger.click();
  await larger.click();
  await expect
    .poll(async () => (await textNode.boundingBox())?.width ?? 0)
    .toBeGreaterThan(initialTextBox.width * 1.25);

  await smaller.click();
  await expect
    .poll(async () => (await textNode.boundingBox())?.width ?? 0)
    .toBeLessThan(initialTextBox.width * 1.35);

  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => Math.round((await textNode.boundingBox())?.width ?? 0))
    .toBeCloseTo(Math.round(initialTextBox.width), -1);
});
