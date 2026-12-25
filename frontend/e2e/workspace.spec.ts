import { expect, type Page } from '@playwright/test';
import { API_URL, run, stubAgent } from './support/agentApi.ts';
import {
  createDraft,
  expectInk,
  expectSavedElements,
  openEmptyDraft,
  openNotebook,
  tab,
  tool,
} from './support/app.ts';
import { createPdf } from './support/createPdf.ts';
import { addFiles } from './support/explorer.ts';
import { drawWithPen, line } from './support/input.ts';
import { test } from './support/test.ts';

const STROKE = line({ x: 400, y: 400 }, { x: 550, y: 400 });
const ON_STROKE = { x: 470, y: 400 };

const question = (page: Page) => page.getByRole('textbox', { name: 'Ask the assistant' });

/** Deletes a document in a second window, while the first one still shows it. */
async function deleteInOtherWindow(page: Page, title: string, button: string): Promise<void> {
  const other = await page.context().newPage();
  await other.goto('./');
  await openNotebook(other);
  await other.getByRole('treeitem', { name: title, exact: true }).focus();
  await other.keyboard.press('Delete');
  await other.getByRole('button', { name: button }).click();
  await expect(other.getByRole('treeitem', { name: title, exact: true })).toBeHidden();
  await other.close();
  await page.bringToFront();
}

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
  await openNotebook(reopened);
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
}) => {
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await expectSavedElements(page, 1);

  await deleteInOtherWindow(page, 'Untitled', 'Delete draft');
  await drawWithPen(page, line({ x: 400, y: 500 }, { x: 550, y: 500 }));
  await expect(page.getByText('was deleted in another window')).toBeVisible();
  await expect(tab(page, 'Untitled')).toBeHidden();

  await page.getByRole('button', { name: 'Keep a copy' }).click();
  await expect(tab(page, 'Untitled')).toBeVisible();
  await expectInk(page, ON_STROKE);
  await expectSavedElements(page, 2);
});

test('a PDF deleted in another window can be kept, with its pages', async ({ page }) => {
  await openEmptyDraft(page);
  const chooser = page.waitForEvent('filechooser');
  await addFiles(page, 'Upload PDF');
  const buffer = createPdf([['Problem 1', 'List all subsets of S.']]);
  await (await chooser).setFiles({ name: 'Sheet.pdf', mimeType: 'application/pdf', buffer });
  const heading = { x: 395, y: 220 };
  await expectInk(page, heading);
  await expectSavedElements(page, 1);

  await deleteInOtherWindow(page, 'Sheet', 'Delete PDF');
  await drawWithPen(page, line({ x: 600, y: 600 }, { x: 750, y: 600 }));
  await page.getByRole('button', { name: 'Keep a copy' }).click();
  await expectSavedElements(page, 2);
  await page.reload();
  await expect(tab(page, 'Sheet')).toBeVisible();
  await expectInk(page, heading);
  await expectInk(page, { x: 670, y: 600 });
});

test('a question is still in the field after a reload, sent or not', async ({ page }) => {
  await stubAgent(page, () => run('Eight.'));
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await question(page).fill('How many subsets?');
  await page.reload();
  await expect(question(page)).toHaveValue('How many subsets?');

  // The page goes away before the answer is there.
  await page.route(`${API_URL}/api/agent/runs`, () => {});
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(question(page)).toHaveValue('');
  await page.reload();
  await expect(question(page)).toHaveValue('How many subsets?');

  await page.unroute(`${API_URL}/api/agent/runs`);
  await stubAgent(page, () => run('Eight.'));
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Eight.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Eight.')).toBeVisible();
  await expect(question(page)).toHaveValue('');
});

test('an answer that arrives after its document was closed is saved', async ({ page }) => {
  await stubAgent(page, () => run('Eight.'));
  let answer = () => {};
  const isAnswered = new Promise<void>((resolve) => (answer = resolve));
  await page.route(`${API_URL}/api/agent/runs`, async (route) => {
    await isAnswered;
    await route.fallback();
  });
  await openEmptyDraft(page);
  await drawWithPen(page, STROKE);
  await page.getByRole('button', { name: 'Show assistant' }).click();
  await question(page).fill('How many subsets?');
  const asked = page.waitForRequest(`${API_URL}/api/agent/runs`);
  await page.getByRole('button', { name: 'Send' }).click();
  await asked;
  await page.getByRole('button', { name: 'Close Untitled' }).click();
  await expect(tab(page, 'Untitled')).toBeHidden();
  answer();
  await expect(page.getByText('The answer is in the chat')).toBeVisible();

  await page.reload();
  await page.getByRole('main').getByRole('button', { name: 'Untitled' }).click();
  await expect(page.getByRole('log').getByText('Eight.')).toBeVisible();
});

test('a copied picture outlives the document it was copied from', async ({ page }) => {
  await openEmptyDraft(page);
  const canvas = page.getByRole('application', { name: 'Canvas' });
  await canvas.evaluate(async (element) => {
    const picture = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
    picture.getContext('2d')?.fillRect(0, 0, 300, 200);
    const blob = await new Promise<Blob>((done) => picture.toBlob((png) => done(png as Blob)));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([blob], 'photo.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  });
  await expectSavedElements(page, 1);
  // What Ctrl+C puts into the clipboard, without the clipboard of the computer the tests run on.
  await page.keyboard.press('Control+a');
  const format = 'application/x-innki-elements+json';
  const copied = await canvas.evaluate((element, type) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true }));
    return clipboardData.getData(type);
  }, format);

  await createDraft(page, 'Untitled 2');
  await page.getByRole('treeitem', { name: 'Untitled', exact: true }).focus();
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Delete draft' }).click();
  await expectSavedElements(page, 0);

  await canvas.evaluate(
    (element, [type, data]) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData(type, data);
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
    },
    [format, copied] as const,
  );
  await expectSavedElements(page, 1);
  await page.reload();
  await expect(tool(page, 'Pen')).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('The canvas is not on the page.');
  // The picture is black. Without its file, it would be an empty frame.
  await expectInk(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
});
