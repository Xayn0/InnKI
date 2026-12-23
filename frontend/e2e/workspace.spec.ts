import { expect } from '@playwright/test';
import { createDraft, expectInk, expectSavedElements, openEmptyDraft, tab } from './support/app.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

const STROKE = line({ x: 400, y: 400 }, { x: 550, y: 400 });
const ON_STROKE = { x: 470, y: 400 };

test('tabs, folders and drawings are still there after a reload', async ({ page }) => {
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);

  await createDraft(page, 'Untitled 2');
  await expectInk(page, ON_STROKE, false);

  await page.getByRole('button', { name: 'New folder' }).click();
  const name = page.getByRole('textbox', { name: 'Name' });
  await name.fill('Algebra');
  await name.press('Enter');
  await expect(page.getByRole('treeitem', { name: 'Algebra' })).toBeVisible();

  await tab(page, 'Untitled').click();
  await expectInk(page, ON_STROKE);
  await expectSavedElements(page, 1);

  await page.reload();
  await expect(tab(page, 'Untitled')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, 'Untitled 2')).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'Algebra' })).toBeVisible();
  await expectInk(page, ON_STROKE);
});

test('a stroke drawn right before the tab closes is not lost', async ({ page, context }) => {
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto('./');
  await expectInk(reopened, ON_STROKE);
  await expectSavedElements(reopened, 1);
});

test('Escape closes a drawer, also after a dialog that was opened from it', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await openEmptyDraft(page);
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  const drawer = page.getByRole('complementary', { name: 'Sidebar' });
  await expect(drawer).toBeVisible();

  await drawer.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(drawer).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});

test('two documents are open side by side', async ({ page }) => {
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await page.getByRole('button', { name: 'Split right' }).click();
  const right = page.getByRole('region', { name: 'Right editor' });
  await right.getByRole('button', { name: 'New draft' }).click();
  await expect(right.getByRole('tab', { name: 'Untitled 2' })).toBeVisible();

  const canvas = await right.getByRole('application', { name: 'Canvas' }).boundingBox();
  if (!canvas) throw new Error('The right editor shows no canvas.');
  const start = { x: canvas.x + 80, y: 500 };
  await drawWithPen(page, line(start, { x: start.x + 150, y: 500 }));

  // Each document keeps its own ink.
  await expectInk(page, { x: start.x + 70, y: 500 });
  await expectInk(page, { x: start.x + 70, y: 400 }, false);
  await expectInk(page, ON_STROKE);
  await expectSavedElements(page, 2);
});

test('a document deleted in another window closes, and its content can be kept', async ({
  page,
  context,
}) => {
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await expectSavedElements(page, 1);

  const other = await context.newPage();
  await other.goto('./');
  await other.getByRole('treeitem', { name: 'Untitled' }).focus();
  await other.keyboard.press('Delete');
  await other.getByRole('button', { name: 'Delete draft' }).click();
  await expectSavedElements(other, 0);
  await other.close();

  await page.bringToFront();
  await drawWithPen(page, line({ x: 400, y: 500 }, { x: 550, y: 500 }));
  await expect(page.getByText('was deleted in another window')).toBeVisible();
  await expect(tab(page, 'Untitled')).toBeHidden();

  await page.getByRole('button', { name: 'Keep a copy' }).click();
  await expect(tab(page, 'Untitled')).toBeVisible();
  await expectInk(page, ON_STROKE);
  await expectSavedElements(page, 2);
});
